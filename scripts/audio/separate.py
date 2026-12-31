"""
Step 1 (GPU): split every song into stems. Slow, and only needed again when a separator changes.

Per song: decode, take the vocals out (BS-RoFormer HyperACE v2; accompaniment = mix - vocals), then
split the accompaniment into drums, bass, guitar, piano and other (BS-RoFormer SW). The stems are
stored as FLAC in <workdir>/stems/<id>/. Songs that already have a folder are skipped, so an
interrupted run picks up where it left off.

Usage: python scripts/audio/separate.py [workdir, default samples/.analysis]
Run `pnpm audio:songs` first to create songs.json. Requires ffmpeg, and the models in
samples/.models (see docs/AUDIO.md, section 6).
"""

import importlib.util
import json
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import yaml

SR = 44100
MODELS = Path(__file__).resolve().parents[2] / "samples" / ".models"
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
VOCAL_CHUNK = 960000  # samples the vocal separator was trained on, about 22s


class TupleLoader(yaml.SafeLoader):
    """The separators' configs contain python tuples, which SafeLoader rejects"""


TupleLoader.add_constructor("tag:yaml.org,2002:python/tuple", lambda self, node: tuple(self.construct_sequence(node)))


def load(folder: str, weights: str) -> tuple[torch.nn.Module, dict]:
    root = MODELS / folder
    # Both separators keep their code in a file of the same name, so load it by path
    spec = importlib.util.spec_from_file_location(f"{folder}_roformer", root / "bs_roformer.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    config = yaml.load((root / "config.yaml").read_text(encoding="utf-8"), TupleLoader)
    model = module.BSRoformer(**config["model"])
    state = torch.load(root / weights, map_location="cpu", weights_only=True)
    model.load_state_dict(state.get("state_dict", state))
    return model.eval().to(DEVICE), config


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


def separate(model, x: torch.Tensor, chunk: int) -> torch.Tensor:
    """Run a separator over a stereo mix in half-overlapping chunks cross-faded with a Hann window"""
    step = chunk // 2
    n = x.shape[1]
    y = torch.nn.functional.pad(x, (step, step + -(n + step) % step))
    window = torch.hann_window(chunk).clamp_min(1e-4)
    out, weight = None, torch.zeros(y.shape[1])
    with torch.inference_mode(), torch.autocast(DEVICE, torch.float16, enabled=DEVICE == "cuda"):
        for s in range(0, y.shape[1] - chunk + 1, step):
            part = model(y[None, :, s : s + chunk].to(DEVICE))[0].float().cpu()
            if out is None:
                out = torch.zeros(*part.shape[:-1], y.shape[1])
            out[..., s : s + chunk] += part * window
            weight[s : s + chunk] += window
    return (out / weight)[..., step : step + n]


def save(folder: Path, stems: dict[str, torch.Tensor]) -> None:
    tmp = folder.with_name(folder.name + ".tmp")  # rename when done, so an interrupt never leaves half a song
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    for name, x in stems.items():
        sf.write(tmp / f"{name}.flac", x.T.numpy(), SR, subtype="PCM_16")
    tmp.replace(folder)


def main() -> None:
    work = Path(sys.argv[1] if len(sys.argv) > 1 else "samples/.analysis")
    out = work / "stems"
    out.mkdir(exist_ok=True)
    songs = json.loads((work / "songs.json").read_text(encoding="utf-8"))
    todo = [s for s in songs if not (out / str(s["id"])).exists()]
    print(f"{len(songs)} songs, {len(todo)} to separate, device {DEVICE}", flush=True)
    if not todo:
        return
    sys.path.insert(0, str(MODELS / "hyperace"))  # both models import their attention layer from here
    vocal_model, _ = load("hyperace", "voc.ckpt")
    stem_model, config = load("sw", "BS-Rofo-SW-Fixed.ckpt")
    names = [n.lower() for n in config["training"]["instruments"]]
    failed, saving = [], []

    with ThreadPoolExecutor(1) as decoder, ThreadPoolExecutor(1) as writer:
        nxt = decoder.submit(decode, todo[0])
        for i, song in enumerate(todo):
            current = nxt
            nxt = decoder.submit(decode, todo[i + 1]) if i + 1 < len(todo) else None
            start = time.time()
            try:
                x = current.result()
                vocals = separate(vocal_model, x, VOCAL_CHUNK)
                accompaniment = x - vocals
                split = dict(zip(names, separate(stem_model, accompaniment, config["audio"]["chunk_size"])))
                del split["vocals"]  # next to nothing left in it
                stems = {"vocals": vocals, "accompaniment": accompaniment, **split}
                saving.append((song, writer.submit(save, out / str(song["id"]), stems)))
                if len(saving) > 1:  # keep queued audio from filling up memory
                    saving[-2][1].exception()
                print(f"[{i + 1}/{len(todo)}] #{song['id']} {time.time() - start:.0f}s", flush=True)
            except Exception as e:  # noqa: BLE001  one bad song must not stop the rest
                failed.append((song, e))
        failed += [(s, f.exception()) for s, f in saving if f.exception()]

    for song, e in failed:
        print(f"failed #{song['id']}: {e!a}")
    print(f"separated {len(todo) - len(failed)}, failed {len(failed)}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
