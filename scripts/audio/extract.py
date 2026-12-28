"""
Step 1 (GPU): turn audio into features that can be analysed repeatedly. Draws no conclusions.

Per song: decode, separate vocals / drums / bass / other, then store vocal pitch, accompaniment
chroma, onset strength and loudness in <workdir>/features/<id>.npz. Songs that already have a file
are skipped, so an interrupted run picks up where it left off. After changing a measuring method
only measure.py has to be rerun.

Usage: python scripts/audio/extract.py [workdir, default samples/.analysis]
Run `pnpm audio:songs` first to create songs.json. Requires ffmpeg.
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
import torchcrepe
from demucs.apply import apply_model
from demucs.pretrained import get_model
from scipy.ndimage import median_filter

SR = 44100
SR_LOW = 22050  # accompaniment analysis
SR_VOICE = 16000  # what crepe expects
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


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


def accompaniment(drums: np.ndarray, bass: np.ndarray, other: np.ndarray) -> dict:
    """Accompaniment features: onset strength (tempo), chroma (key) and overall tuning offset"""
    onset = 0
    for stem, weight in ((drums, 1), (other, 1), (bass, 0.5)):
        if np.sqrt(np.mean(stem**2)) > 1e-3:  # an absent instrument only leaves residue
            e = librosa.onset.onset_strength(y=stem, sr=SR_LOW, hop_length=128)
            onset = onset + weight * e / (e.std() + 1e-9)
    mix = other + bass
    tuning = float(librosa.estimate_tuning(y=mix, sr=SR_LOW))
    chroma = librosa.feature.chroma_cqt(y=mix, sr=SR_LOW, tuning=tuning, hop_length=2048)
    return {"onset": np.asarray(onset, np.float32), "chroma": chroma.astype(np.float32), "tuning": tuning}


def save(path: Path, stems: dict, voice: dict) -> None:
    acc = accompaniment(stems["drums"], stems["bass"], stems["other"])
    midi = 69 + 12 * np.log2(voice.pop("f0") / 440) - acc["tuning"]
    tmp = path.with_suffix(".tmp.npz")  # rename when done, so an interrupt never leaves half a file
    np.savez_compressed(tmp, midi=median_filter(midi, 9), **voice, **acc)
    tmp.replace(path)


def main() -> None:
    work = Path(sys.argv[1] if len(sys.argv) > 1 else "samples/.analysis")
    out = work / "features"
    out.mkdir(exist_ok=True)
    songs = json.loads((work / "songs.json").read_text(encoding="utf-8"))
    todo = [s for s in songs if not (out / f"{s['id']}.npz").exists()]
    print(f"{len(songs)} songs, {len(todo)} to do, device {DEVICE}", flush=True)
    model = get_model("htdemucs").eval()
    failed, pending = [], []

    with ThreadPoolExecutor(1) as decoder, ProcessPoolExecutor(2) as cpu:
        nxt = decoder.submit(decode, todo[0]) if todo else None
        for i, song in enumerate(todo):
            current = nxt
            nxt = decoder.submit(decode, todo[i + 1]) if i + 1 < len(todo) else None
            start = time.time()
            try:
                x = current.result()
                mono = x.mean(0)
                mean, std = mono.mean(), mono.std()
                with torch.no_grad():
                    y = apply_model(model, ((x - mean) / std)[None], device=DEVICE, shifts=0, split=True, overlap=0.25)
                stems = dict(zip(model.sources, y[0].cpu() * std + mean))
                voice = AF.resample(stems["vocals"].mean(0), SR, SR_VOICE)
                f0, conf = torchcrepe.predict(
                    voice[None], SR_VOICE, 160, 65, 1000, "full",
                    decoder=torchcrepe.decode.viterbi, return_periodicity=True, batch_size=512, device=DEVICE,
                )  # fmt: skip
                f0 = f0[0].cpu().numpy()
                rms = librosa.feature.rms(y=voice.numpy(), frame_length=640, hop_length=160)[0][: len(f0)]
                features = {
                    "f0": f0,
                    "confidence": torchcrepe.filter.median(conf, 5)[0].cpu().numpy(),
                    "voice_db": 20 * np.log10(rms + 1e-9),
                    "mix_rms": librosa.feature.rms(y=mono.numpy(), frame_length=4096, hop_length=441)[0],
                }
                low = {k: AF.resample(v.mean(0), SR, SR_LOW).numpy() for k, v in stems.items() if k != "vocals"}
                pending.append((song, cpu.submit(save, out / f"{song['id']}.npz", low, features)))
                if len(pending) > 3:  # keep queued audio from filling up memory
                    pending[-4][1].exception()
                print(f"[{i + 1}/{len(todo)}] #{song['id']} {time.time() - start:.0f}s", flush=True)
            except Exception as e:  # noqa: BLE001  one bad song must not stop the rest
                failed.append((song, e))
            if DEVICE == "cuda":
                torch.cuda.empty_cache()
        failed += [(s, f.exception()) for s, f in pending if f.exception()]

    for song, e in failed:
        print(f"failed #{song['id']}: {e!a}")
    print(f"done {len(todo) - len(failed)}, failed {len(failed)}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
