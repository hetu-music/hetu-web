"""
Step 2 (CPU only): derive tempo, key, mode, vocal range and energy curve from the features and
write <workdir>/results.json.

Takes seconds for the whole library, so rerun it freely. When a change affects results, bump
VERSION and check accuracy again as described in docs/AUDIO.md, section 6.

Usage: python scripts/audio/measure.py [workdir, default samples/.analysis]
"""

import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

VERSION = "1"
KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]  # must match the check on the table
SCALE = np.array([1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1.0])  # scale degrees 1-7 within the 12 semitones
FPS = 100  # vocal feature frames per second
MIN_MARGIN = 0.02  # leave the key blank below this gap between the top two; usually a modulation


def sung_lines(lyrics: str | None) -> list[tuple[float, int]]:
    """(time, length) of each sung line. Drops "role: name" credit lines; a line with several timestamps counts once per timestamp"""
    out = []
    for raw in (lyrics or "").splitlines():
        text = re.sub(r"\[.*?\]", "", raw).strip()
        if text and not re.match(r"^[^，。]{1,8}\s*[:：]", text):
            out += [(int(m) * 60 + float(s), len(text)) for m, s in re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", raw)]
    return sorted(out)


def windows(lines, frames: int, length) -> np.ndarray:
    """Frames where lyrics are sung. Flutes and the like leak into the vocal stem during intros and interludes, so ignore those"""
    mask = np.zeros(frames, bool)
    for i, (t, n) in enumerate(lines):
        end = min(lines[i + 1][0] if i + 1 < len(lines) else frames / FPS, t + length(n))
        mask[int(max(0, t - 0.2) * FPS) : int(end * FPS)] = True
    return mask


def tempo(onset: np.ndarray) -> float:
    """Autocorrelate onset strength: the best tempo lines up at many multiples of a beat"""
    fps = 22050 / 128
    o = np.maximum(onset - np.median(onset), 0)
    o = o - o.mean()
    n = 1 << int(np.ceil(np.log2(2 * len(o))))
    ac = np.fft.irfft(np.abs(np.fft.rfft(o, n)) ** 2)[: len(o)]
    ac /= ac[0]
    bpm = np.arange(50, 180, 0.05)
    lag = 60 / bpm * fps
    # quarter and half beats rule out 4:3 confusions
    beats = ((0.25, 0.5), (0.5, 0.8), (1, 1), (2, 1), (4, 1.2), (8, 1), (16, 0.8), (32, 0.6))
    score = sum(np.interp(lag * k, np.arange(len(ac)), ac) * w for k, w in beats)
    # half and double tempo are both plausible, so lean towards 85
    score = score * np.exp(-0.5 * (np.log2(bpm / 85) / 0.7) ** 2)
    peaks = [i for i in range(1, len(bpm) - 1) if score[i - 1] < score[i] >= score[i + 1]]
    best = round(float(bpm[max(peaks, key=lambda i: score[i])]), 2)
    return round(best) if abs(best - round(best)) <= 0.1 else best


def last_note(midi, voiced, sung, db, lines) -> int | None:
    """Pitch class of the last note held for 0.3s in the final line. In practice almost always degree 1 or 6"""
    if not lines:
        return None
    start = int(lines[-1][0] * FPS)
    floor = np.percentile(db[voiced & sung], 50) - 14 if (voiced & sung).any() else 0
    i = min(len(midi), int((lines[-1][0] + 9) * FPS)) - 1
    while i > start:
        if voiced[i]:
            end = i
            while i > start and voiced[i - 1] and abs(midi[i - 1] - np.median(midi[i : end + 1])) < 0.6:
                i -= 1
            if end - i >= 30 and np.median(db[i : end + 1]) > floor:
                return round(float(np.median(midi[i : end + 1]))) % 12
        i -= 1
    return None


def key(midi, voiced, sung, chroma, last) -> tuple[int, float]:
    """Which note is "1=": share of accompaniment and vocals inside each scale, averaged over 20s windows, then the last note"""
    sec = 2048 / 22050
    chroma = chroma / (chroma.sum(0) + 1e-9)
    total = []
    for t in np.arange(0, max(len(midi) / FPS - 10, 1), 10.0):
        acc = chroma[:, int(t / sec) : int((t + 20) / sec)].mean(1)
        s = slice(int(t * FPS), int((t + 20) * FPS))
        notes = np.round(midi[s][voiced[s] & sung[s]]).astype(int) % 12
        voice = np.bincount(notes, minlength=12) / len(notes) if len(notes) > 200 else acc
        total.append([0.5 * (np.roll(SCALE, k) @ acc) + 0.5 * (np.roll(SCALE, k) @ voice) for k in range(12)])
    score = np.mean(total, axis=0)
    if last is not None:
        # keys a fifth apart differ by one note, so the scale alone is ambiguous; the last note being 1 or 6 settles it
        score[last] += 0.03
        score[(last + 3) % 12] += 0.03
    order = np.argsort(-score)
    return int(order[0]), float(score[order[0]] - score[order[1]])


def vocal_range(midi, voiced, sung, db, tonic: int) -> dict:
    """Lowest, median and highest steady notes. Not accurate enough yet (see docs/AUDIO.md), so write.ts does not store them"""
    ok = voiced & sung
    notes, i = [], 0  # (start, duration, midi, loudness)
    ref = np.percentile(db[ok], 90) if ok.any() else 0
    while i < len(midi):
        if not ok[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(midi) and ok[j + 1] and abs(midi[j + 1] - np.median(midi[i : j + 1])) < 0.6:
            j += 1
        pitch = round(float(np.median(midi[i : j + 1])))
        if j - i >= 11 and SCALE[(pitch - tonic) % 12]:
            notes.append((i / FPS, (j - i + 1) / FPS, pitch, float(np.median(db[i : j + 1])) - ref))
        i = j + 1
    good = []
    for p in sorted({n[2] for n in notes}):
        same = [n for n in notes if n[2] == p and n[3] > -14]
        # counts as sung only if it occurs twice, or once both long and loud
        if len(same) >= 2 or any(n[1] >= 0.4 and n[3] > -8 for n in same):
            good.append(max(same, key=lambda n: n[1]))
    if not good:
        return {}
    middle = np.repeat([n[2] for n in notes], [max(1, int(n[1] * 10)) for n in notes])
    return {
        "vocal_low_midi": good[0][2],
        "vocal_median_midi": int(np.median(middle)),
        "vocal_high_midi": good[-1][2],
        "vocal_low_at": round(good[0][0], 1),
        "vocal_high_at": round(good[-1][0], 1),
    }


def energy(mix_rms: np.ndarray) -> list[int]:
    """Split the song into 200 equal parts: the loudest is 100, 30 dB or more below it is 0"""
    power = np.array([p.mean() for p in np.array_split(mix_rms.astype(float) ** 2, 200)])
    db = 10 * np.log10(power + 1e-12)
    return np.clip(np.round((db - db.max() + 30) / 30 * 100), 0, 100).astype(int).tolist()


def measure(args: tuple[dict, Path]) -> dict:
    song, path = args
    z = np.load(path)
    midi, db = z["midi"], z["voice_db"]
    voiced = (z["confidence"] > 0.5) & (db > np.percentile(db, 99) - 30)
    lines = sung_lines(song["lyrics"])
    # without lyrics it is most likely instrumental and the vocal stem holds only leakage, so ignore it
    sung = windows(lines, len(midi), lambda n: 9)
    last = last_note(midi, voiced, sung, db, lines)
    tonic, margin = key(midi, voiced, sung, z["chroma"], last)
    sure = margin >= MIN_MARGIN
    mode = {0: "major", 9: "minor"}.get((last - tonic) % 12) if last is not None else None
    result = {
        "song_id": song["id"],
        "title": song["title"],
        "bpm": tempo(z["onset"]),
        "key_do": KEYS[tonic] if sure else None,
        "key_mode": mode if sure else None,
        "key_margin": round(margin, 3),
        "energy_curve": energy(z["mix_rms"]),
    }
    # duets and choruses: no telling who sings, so skip the range
    if song["solo"]:
        result |= vocal_range(midi, voiced, windows(lines, len(midi), lambda n: max(4, n * 0.6)), db, tonic)
    return result


def main() -> None:
    work = Path(sys.argv[1] if len(sys.argv) > 1 else "samples/.analysis")
    songs = json.loads((work / "songs.json").read_text(encoding="utf-8"))
    jobs = [(s, p) for s in songs if (p := work / "features" / f"{s['id']}.npz").exists()]
    with ProcessPoolExecutor(6) as pool:
        results = list(pool.map(measure, jobs))
    data = {
        "analyzer_version": VERSION,
        "analyzed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "songs": results,
    }
    (work / "results.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    blank = [f"#{r['song_id']}" for r in results if not r["key_do"]]
    no_mode = [f"#{r['song_id']}" for r in results if r["key_do"] and not r["key_mode"]]
    print(f"measured {len(results)}, no features yet for {len(songs) - len(results)}")
    print(f"key left blank ({len(blank)}): {' '.join(blank)}")
    print(f"mode unknown ({len(no_mode)}): {' '.join(no_mode)}")


if __name__ == "__main__":
    main()
