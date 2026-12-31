"""
Step 2 (GPU): turn the stems into notes, curves and features. Draws no conclusions.

Per song, stored in <workdir>/features/<id>.npz:
  - vocals: sung notes (GAME) and the raw pitch curve (pYIN)
  - accompaniment: notes and drum hits (dettato), a second pass without the drums to check them
    against, and how strong each note is in each stem
  - loudness of the mix and of every stem; onset strength, chroma and tuning for tempo and key
Songs that already have a file are skipped, so an interrupted run picks up where it left off. After
changing how the features are read, only measure.py has to be rerun.

Usage: python scripts/audio/extract.py [workdir, default samples/.analysis]
Run separate.py first. Requires the models in samples/.models (see docs/AUDIO.md, section 6).
"""

import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf
import torch
import torchaudio.functional as AF
import yaml

SR = 44100
SR_LOW = 22050  # accompaniment analysis
SR_PITCH = 16000  # makes 10 ms a whole number of samples
MODELS = Path(__file__).resolve().parents[2] / "samples" / ".models"
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
STEMS = ["bass", "guitar", "piano", "other"]  # the pitched ones, in the order of note_stems
CPU_JOBS = 4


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


def load_accompaniment_transcriber():
    os.environ["DETTATO_WEIGHTS"] = str(MODELS / "dettato")  # local copies only, never the Hub
    from dettato import Dettato

    return Dettato.from_pretrained(DEVICE)


def read_stems(folder: Path) -> dict[str, np.ndarray]:
    """Every stem as (2, samples)"""
    files = sorted(folder.glob("*.flac"))
    with ThreadPoolExecutor(len(files)) as pool:
        return dict(zip([f.stem for f in files], pool.map(lambda f: sf.read(f, dtype="float32")[0].T, files)))


def transcribe_vocals(model, vocals: np.ndarray) -> np.ndarray:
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


def transcribe_accompaniment(model, x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """
    (pitched notes, drum hits), each as rows of (start, end, midi, velocity) sorted by start.
    The instrument names the model gives are dropped: it calls a pipa an electric guitar.
    """
    tracks = model.transcribe(x.mean(0), SR).tracks
    if DEVICE == "cuda":
        torch.cuda.empty_cache()
    out = []
    for drums in (False, True):
        notes = np.concatenate([np.zeros((0, 4))] + [t.notes for t in tracks if t.is_drum == drums])
        out.append(notes[np.lexsort((notes[:, 2], notes[:, 0]))].astype(np.float32))
    return out[0], out[1]


def loudness(x: np.ndarray) -> np.ndarray:
    """dB relative to full scale, one value per 100 ms"""
    step = SR // 10
    mono = x.mean(0)
    mono = np.pad(mono, (0, -len(mono) % step))
    return 10 * np.log10(np.mean(mono.reshape(-1, step) ** 2, 1) + 1e-12)


def pitch_curve(vocals: np.ndarray) -> np.ndarray:
    """Fractional midi every 10 ms, NaN where pYIN hears no pitch. Done in 20s pieces to bound memory"""
    hop, piece, margin = 160, 2000, 50  # the last two in frames
    frames = len(vocals) // hop + 1
    out = np.full(frames, np.nan, np.float32)
    for start in range(0, frames, piece):
        first = max(0, start - margin)
        x = vocals[first * hop : (start + piece + margin) * hop]
        f0 = librosa.pyin(x, fmin=82, fmax=880, sr=SR_PITCH, frame_length=1536, hop_length=hop)[0]
        part = f0[start - first :][: min(piece, frames - start)]
        out[start : start + len(part)] = 69 + 12 * np.log2(part / 440)
    return out


def note_strength(notes: np.ndarray, stems: list[np.ndarray]) -> np.ndarray:
    """How strong each note's pitch is in each stem, in dB, over its first half second"""
    fps = SR_LOW / 512
    out = np.zeros((len(notes), len(stems)), np.float32)
    for j, y in enumerate(stems):
        c = np.abs(librosa.cqt(y, sr=SR_LOW, hop_length=512, fmin=librosa.midi_to_hz(21), n_bins=88, tuning=0))
        for i, (start, end, midi, _) in enumerate(notes):
            a = min(int(start * fps), c.shape[1] - 1)
            b = max(a + 2, int(min(end, start + 0.5) * fps))
            out[i, j] = 20 * np.log10(c[int(np.clip(midi - 21, 0, 87)), a:b].mean() + 1e-6)
    return out


def finish(path: Path, features: dict, vocals: np.ndarray, inst: np.ndarray, stems: list[np.ndarray]) -> None:
    """The CPU part, run in a worker process: pitch curve, stem strengths, tempo and key features"""
    onset = librosa.onset.onset_strength(y=inst, sr=SR_LOW, hop_length=128)
    harmonic = librosa.effects.harmonic(inst)
    tuning = float(librosa.estimate_tuning(y=harmonic, sr=SR_LOW))
    chroma = librosa.feature.chroma_cqt(y=harmonic, sr=SR_LOW, tuning=tuning, hop_length=2048)
    features |= {
        "pitch": pitch_curve(vocals),
        "note_stems": note_strength(features["accompaniment"], stems),
        "onset": onset.astype(np.float32),
        "chroma": chroma.astype(np.float32),
        "tuning": tuning,
    }
    tmp = path.with_suffix(".tmp.npz")  # rename when done, so an interrupt never leaves half a file
    np.savez_compressed(tmp, **features)
    tmp.replace(path)


def resample(x: np.ndarray, rate: int) -> np.ndarray:
    return AF.resample(torch.from_numpy(x.mean(0)), SR, rate).numpy()


def main() -> None:
    work = Path(sys.argv[1] if len(sys.argv) > 1 else "samples/.analysis")
    out = work / "features"
    out.mkdir(exist_ok=True)
    songs = json.loads((work / "songs.json").read_text(encoding="utf-8"))
    ready = [s for s in songs if (work / "stems" / str(s["id"])).exists()]
    todo = [s for s in ready if not (out / f"{s['id']}.npz").exists()]
    print(f"{len(songs)} songs, {len(songs) - len(ready)} not separated yet, {len(todo)} to do, device {DEVICE}", flush=True)
    if not todo:
        return
    singer, player = load_transcriber(), load_accompaniment_transcriber()
    failed, pending = [], []

    with ThreadPoolExecutor(1) as reader, ProcessPoolExecutor(CPU_JOBS) as cpu:
        nxt = reader.submit(read_stems, work / "stems" / str(todo[0]["id"]))
        for i, song in enumerate(todo):
            current = nxt
            nxt = reader.submit(read_stems, work / "stems" / str(todo[i + 1]["id"])) if i + 1 < len(todo) else None
            start = time.time()
            try:
                x = current.result()
                accompaniment, drums = transcribe_accompaniment(player, x["accompaniment"])
                second, _ = transcribe_accompaniment(player, x["accompaniment"] - x["drums"])
                features = {
                    "notes": transcribe_vocals(singer, x["vocals"].mean(0)),
                    "accompaniment": accompaniment,
                    "second_pass": second,
                    "drums": drums,
                    "loudness_mix": loudness(x["vocals"] + x["accompaniment"]),
                    **{f"loudness_{k}": loudness(x[k]) for k in ("vocals", "drums", *STEMS)},
                }
                vocals, inst = resample(x["vocals"], SR_PITCH), resample(x["accompaniment"], SR_LOW)
                stems = [resample(x[k], SR_LOW) for k in STEMS]
                pending.append((song, cpu.submit(finish, out / f"{song['id']}.npz", features, vocals, inst, stems)))
                if len(pending) > CPU_JOBS:  # keep queued audio from filling up memory
                    pending[-CPU_JOBS - 1][1].exception()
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
