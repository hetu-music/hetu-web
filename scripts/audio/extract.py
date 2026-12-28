"""
Step 1 (GPU): turn audio into features that can be analysed repeatedly. Draws no conclusions.

Per song: decode, separate vocals from accompaniment (BS-RoFormer HyperACE v2), transcribe the
vocals into notes (GAME), then store the notes, accompaniment chroma, onset strength and loudness
in <workdir>/features/<id>.npz. Songs that already have a file are skipped, so an interrupted run
picks up where it left off. After changing a measuring method only measure.py has to be rerun.

Usage: python scripts/audio/extract.py [workdir, default samples/.analysis]
Run `pnpm audio:songs` first to create songs.json. Requires ffmpeg, and the models in
samples/.models (see docs/AUDIO.md, section 6).
"""

import json
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import librosa
import numpy as np
import torch
import torchaudio.functional as AF
import yaml

SR = 44100
SR_LOW = 22050  # accompaniment analysis
CHUNK = 960000  # samples the separator was trained on, about 22s
MODELS = Path(__file__).resolve().parents[2] / "samples" / ".models"
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


class TupleLoader(yaml.SafeLoader):
    """The separator's config contains python tuples, which SafeLoader rejects"""


TupleLoader.add_constructor("tag:yaml.org,2002:python/tuple", lambda self, node: tuple(self.construct_sequence(node)))


def load_separator():
    root = MODELS / "hyperace"
    sys.path.insert(0, str(root))
    from bs_roformer import BSRoformer

    model = BSRoformer(**yaml.load((root / "config.yaml").read_text(), TupleLoader)["model"])
    model.load_state_dict(torch.load(root / "voc.ckpt", map_location="cpu", weights_only=True))
    return model.eval().to(DEVICE)


def load_transcriber():
    root = MODELS / "GAME-1.0-large"
    sys.path.insert(0, str(MODELS / "GAME"))
    from inference.me_infer import SegmentationEstimationInferenceModel
    from lib.config.schema import InferenceConfig, ModelConfig

    cfg = yaml.safe_load((root / "config.yaml").read_text())
    model = SegmentationEstimationInferenceModel(
        ModelConfig.model_validate(cfg["model"], scope=0), InferenceConfig.model_validate(cfg["inference"], scope=0)
    )
    ckpt = torch.load(root / "model.pt", map_location="cpu", weights_only=True)
    model.load_state_dict(ckpt["state_dict"] | (ckpt.get("ema_state_dict") or {}))
    return model.eval().to(DEVICE)


def decode(song: dict) -> torch.Tensor:
    """Decode to 44.1 kHz stereo. Tags appended to a file make ffmpeg fail harmlessly, so check the duration instead"""
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", song["file"], "-map", "0:a:0", "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    ).stdout
    x = torch.from_numpy(np.frombuffer(out, np.float32).copy().reshape(-1, 2).T)
    seconds = x.shape[1] / SR
    if abs(seconds - song["duration"]) > 2:
        raise ValueError(f"incomplete decode: {seconds:.1f}s, expected {song['duration']:.1f}s")
    return x


def separate(model, x: torch.Tensor) -> torch.Tensor:
    """Vocals of a stereo mix, from half-overlapping chunks cross-faded with a Hann window"""
    step = CHUNK // 2
    n = x.shape[1]
    y = torch.nn.functional.pad(x, (step, step + -(n + step) % step))
    window = torch.hann_window(CHUNK).clamp_min(1e-4)
    out, weight = torch.zeros_like(y), torch.zeros(y.shape[1])
    with torch.inference_mode(), torch.autocast(DEVICE, torch.float16, enabled=DEVICE == "cuda"):
        for s in range(0, y.shape[1] - CHUNK + 1, step):
            out[:, s : s + CHUNK] += model(y[None, :, s : s + CHUNK].to(DEVICE))[0].float().cpu() * window
            weight[s : s + CHUNK] += window
    return (out / weight)[:, step : step + n]


def transcribe(model, vocals: np.ndarray) -> np.ndarray:
    """Sung notes as rows of (start, duration, fractional midi, loudness in dB)"""
    from inference.slicer2 import Slicer

    # Slicing and thresholds are GAME's own defaults
    slicer = Slicer(sr=SR, threshold=-40.0, min_length=1000, min_interval=200, max_sil_kept=100)
    torch.manual_seed(0)  # boundary sampling is random
    notes = []
    for part in slicer.slice(vocals):
        wave = torch.from_numpy(part["waveform"].copy())[None].to(DEVICE)
        with torch.inference_mode():
            durations, presence, pitch = model(
                waveform=wave,
                known_durations=torch.tensor([[wave.shape[1] / SR]], device=DEVICE),
                boundary_threshold=torch.tensor(0.2, device=DEVICE),
                boundary_radius=torch.tensor(round(0.02 / model.timestep), device=DEVICE),
                score_threshold=torch.tensor(0.2, device=DEVICE),
                language=torch.tensor([4], device=DEVICE),  # zh in lang_map.json
                t=torch.arange(8, device=DEVICE) / 8,
            )
        durations = durations[0].cpu().numpy()
        starts = part["offset"] + np.concatenate([[0], np.cumsum(durations)[:-1]])
        for start, dur, sung, midi in zip(starts, durations, presence[0].tolist(), pitch[0].tolist()):
            if sung and dur > 0:
                x = vocals[int(start * SR) : int((start + dur) * SR)]
                notes.append((start, dur, midi, 10 * np.log10(np.mean(x**2) + 1e-12)))
    return np.array(notes, np.float32).reshape(-1, 4)


def save(path: Path, inst: np.ndarray, features: dict) -> None:
    """Add the accompaniment features: onset strength (tempo), chroma (key) and overall tuning offset"""
    onset = librosa.onset.onset_strength(y=inst, sr=SR_LOW, hop_length=128)
    harmonic = librosa.effects.harmonic(inst)
    tuning = float(librosa.estimate_tuning(y=harmonic, sr=SR_LOW))
    chroma = librosa.feature.chroma_cqt(y=harmonic, sr=SR_LOW, tuning=tuning, hop_length=2048)
    tmp = path.with_suffix(".tmp.npz")  # rename when done, so an interrupt never leaves half a file
    np.savez_compressed(tmp, **features, onset=onset.astype(np.float32), chroma=chroma.astype(np.float32), tuning=tuning)
    tmp.replace(path)


def main() -> None:
    work = Path(sys.argv[1] if len(sys.argv) > 1 else "samples/.analysis")
    out = work / "features"
    out.mkdir(exist_ok=True)
    songs = json.loads((work / "songs.json").read_text(encoding="utf-8"))
    todo = [s for s in songs if not (out / f"{s['id']}.npz").exists()]
    print(f"{len(songs)} songs, {len(todo)} to do, device {DEVICE}", flush=True)
    separator, transcriber = load_separator(), load_transcriber()
    failed, pending = [], []

    with ThreadPoolExecutor(1) as decoder, ProcessPoolExecutor(2) as cpu:
        nxt = decoder.submit(decode, todo[0]) if todo else None
        for i, song in enumerate(todo):
            current = nxt
            nxt = decoder.submit(decode, todo[i + 1]) if i + 1 < len(todo) else None
            start = time.time()
            try:
                x = current.result()
                vocals = separate(separator, x)
                features = {
                    "notes": transcribe(transcriber, vocals.mean(0).numpy()),
                    "mix_rms": librosa.feature.rms(y=x.mean(0).numpy(), frame_length=4096, hop_length=441)[0],
                }
                inst = AF.resample((x - vocals).mean(0), SR, SR_LOW).numpy()
                pending.append((song, cpu.submit(save, out / f"{song['id']}.npz", inst, features)))
                if len(pending) > 3:  # keep queued audio from filling up memory
                    pending[-4][1].exception()
                print(f"[{i + 1}/{len(todo)}] #{song['id']} {time.time() - start:.0f}s", flush=True)
            except Exception as e:  # noqa: BLE001  one bad song must not stop the rest
                failed.append((song, e))
        failed += [(s, f.exception()) for s, f in pending if f.exception()]

    for song, e in failed:
        print(f"failed #{song['id']}: {e!a}")
    print(f"done {len(todo) - len(failed)}, failed {len(failed)}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
