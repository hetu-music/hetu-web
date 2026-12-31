"""
Step 3 (CPU only): turn the features into what the database stores. Conclusions (tempo, key, vocal
range) go to <workdir>/results.json, the notes and curves of each part to <workdir>/parts/<id>.json.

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

VERSION = "4"
KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]  # must match the check on the table
SCALE = np.array([1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1.0])  # scale degrees 1-7 within the 12 semitones
LINE_SECONDS = 9  # a sung line is over by then, even without a next line
STEMS = ["bass_like", "guitar_like", "piano_like", "other"]
CURVE_MARGIN = 0.1  # seconds of pitch curve kept on either side of a sung note; later is mostly reverb
SAME_ONSET = 0.05  # seconds between the two passes for a note to count as confirmed
MIN_MARGIN = 0.02  # leave the key blank below this gap between the top two; usually a modulation


def sung_lines(lyrics: str | None) -> list[tuple[float, int]]:
    """(time, length) of each sung line. Drops "role: name" credit lines; a line with several timestamps counts once per timestamp"""
    out = []
    for raw in (lyrics or "").splitlines():
        text = re.sub(r"\[.*?\]", "", raw).strip()
        if text and not re.match(r"^[^，。]{1,8}\s*[:：]", text):
            out += [(int(m) * 60 + float(s), len(text)) for m, s in re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", raw)]
    return sorted(out)


def in_lines(notes: np.ndarray, lines, length) -> np.ndarray:
    """Notes that fall inside sung lines. Instruments can leak into the vocal stem during intros and interludes"""
    keep = np.zeros(len(notes), bool)
    middle = notes[:, 0] + notes[:, 1] / 2
    for i, (t, n) in enumerate(lines):
        end = min(lines[i + 1][0] if i + 1 < len(lines) else np.inf, t + length(n))
        keep |= (middle >= t - 0.2) & (middle < end)
    return notes[keep]


def tempo(onset: np.ndarray) -> float | None:
    """Autocorrelate onset strength: the best tempo lines up at many multiples of a beat"""
    fps = 22050 / 128
    o = np.maximum(onset - np.median(onset), 0)
    o = o - o.mean()
    n = 1 << int(np.ceil(np.log2(2 * len(o))))
    ac = np.fft.irfft(np.abs(np.fft.rfft(o, n)) ** 2)[: len(o)]
    if ac[0] < 1e-9:  # silent accompaniment
        return None
    ac /= ac[0]
    bpm = np.arange(50, 180, 0.05)
    lag = 60 / bpm * fps
    # quarter and half beats rule out 4:3 confusions
    beats = ((0.25, 0.5), (0.5, 0.8), (1, 1), (2, 1), (4, 1.2), (8, 1), (16, 0.8), (32, 0.6))
    score = sum(np.interp(lag * k, np.arange(len(ac)), ac) * w for k, w in beats)
    # half and double tempo are both plausible, so lean towards 85
    score = score * np.exp(-0.5 * (np.log2(bpm / 85) / 0.7) ** 2)
    peaks = [i for i in range(1, len(bpm) - 1) if score[i - 1] < score[i] >= score[i + 1]]
    if not peaks:
        return None
    best = round(float(bpm[max(peaks, key=lambda i: score[i])]), 2)
    return round(best) if abs(best - round(best)) <= 0.1 else best


def last_note(notes: np.ndarray, sung: np.ndarray, lines) -> int | None:
    """Pitch class of the last note held for 0.3s in the final line. In practice almost always degree 1 or 6"""
    if not len(sung):
        return None
    floor = np.median(sung[:, 3]) - 14
    # the closing note can be very long, so go by where it starts
    end = [n for n in notes if 0 <= n[0] - lines[-1][0] < LINE_SECONDS and n[1] >= 0.3 and n[3] > floor]
    return round(float(end[-1][2])) % 12 if end else None


def key(notes: np.ndarray, chroma: np.ndarray, last: int | None) -> tuple[int, float]:
    """Which note is "1=": share of accompaniment and vocals inside each scale, averaged over 20s windows, then the last note"""
    sec = 2048 / 22050
    chroma = chroma / (chroma.sum(0) + 1e-9)
    pitch = np.round(notes[:, 2]).astype(int) % 12
    total = []
    for t in np.arange(0, max(chroma.shape[1] * sec - 10, 1), 10.0):
        acc = chroma[:, int(t / sec) : int((t + 20) / sec)].mean(1)
        here = (notes[:, 0] >= t) & (notes[:, 0] < t + 20)
        sung = np.bincount(pitch[here], weights=notes[here, 1], minlength=12)
        voice = sung / sung.sum() if sung.sum() > 2 else acc
        total.append([0.5 * (np.roll(SCALE, k) @ acc) + 0.5 * (np.roll(SCALE, k) @ voice) for k in range(12)])
    score = np.mean(total, axis=0)
    if last is not None:
        # keys a fifth apart differ by one note, so the scale alone is ambiguous; the last note being 1 or 6 settles it
        score[last] += 0.03
        score[(last + 3) % 12] += 0.03
    order = np.argsort(-score)
    return int(order[0]), float(score[order[0]] - score[order[1]])


def vocal_range(notes: np.ndarray, tonic: int) -> dict:
    """Lowest, median and highest notes, ignoring very short, off-scale or very quiet ones"""
    if not len(notes):
        return {}
    pitch = np.round(notes[:, 2]).astype(int)
    loud = notes[:, 3] - np.percentile(notes[:, 3], 90)
    ok = (notes[:, 1] >= 0.12) & (SCALE[(pitch - tonic) % 12] > 0) & (loud > -17)
    good = []
    for p in np.unique(pitch[ok]):
        same = np.flatnonzero(ok & (pitch == p))
        good.append((int(p), float(notes[same[np.argmax(notes[same, 1])], 0])))
    if not good:
        return {}
    middle = np.repeat(pitch, np.maximum(1, (notes[:, 1] * 10).astype(int)))
    return {
        "vocal_low_midi": good[0][0],
        "vocal_median_midi": int(np.median(middle)),
        "vocal_high_midi": good[-1][0],
        "vocal_low_ms": round(good[0][1] * 1000),
        "vocal_high_ms": round(good[-1][1] * 1000),
    }


def fix_octaves(notes: np.ndarray, pitch: np.ndarray) -> np.ndarray:
    """
    GAME can hear a high passage an octave low, so raise notes that pYIN hears an octave higher.
    Never the other way round: where pYIN is an octave lower, it is pYIN that is wrong.
    """
    out = notes.copy()
    for i, (start, duration, midi, _) in enumerate(notes):
        curve = pitch[int(np.ceil((start + 0.02) * 100)) : int((start + duration - 0.02) * 100)]
        curve = curve[np.isfinite(curve)]
        if len(curve) >= 4 and abs(np.median(curve) - midi - 12) < 1:
            out[i, 2] += 12
    return out


def ints(x: np.ndarray) -> list[int]:
    return np.round(x).astype(int).tolist()


def note_columns(start: np.ndarray, duration: np.ndarray, pitch: np.ndarray, strength: np.ndarray) -> dict:
    """Milliseconds, hundredths of a semitone. Models can place a note slightly before 0 or give it no length"""
    return {
        "start_ms": ints(np.maximum(start * 1000, 0)),
        "duration_ms": ints(np.maximum(duration * 1000, 1)),
        "pitch": ints(pitch),
        "strength": ints(strength),
    }


def pitch_curve(pitch: np.ndarray, notes: np.ndarray) -> list[int | None]:
    """pYIN also draws lines through breaths and leakage, so keep it only around sung notes"""
    time = np.arange(len(pitch)) / 100
    sung = np.zeros(len(pitch), bool)
    for start, duration, *_ in notes:
        sung |= (time >= start - CURVE_MARGIN) & (time <= start + duration + CURVE_MARGIN)
    return [round(float(p) * 100) if k and np.isfinite(p) else None for p, k in zip(pitch, sung)]


def confirmed(notes: np.ndarray, second: np.ndarray) -> np.ndarray:
    """Whether the second pass has the same pitch starting at about the same time"""
    out = np.zeros(len(notes), bool)
    for midi in np.unique(notes[:, 2]):
        same = notes[:, 2] == midi
        onsets = second[second[:, 2] == midi, 0]
        if len(onsets):
            out[same] = np.abs(notes[same, 0][:, None] - onsets).min(1) <= SAME_ONSET
    return out


def parts(z, sung: np.ndarray, has_vocals: bool) -> list[dict]:
    """Rows of song_audio_parts (see docs/AUDIO.md)"""

    def loudness(stem: str) -> list[int]:
        return ints(np.clip(z[f"loudness_{stem}"] * 10, -1200, 0))

    out = [{"part": "mix", "loudness": loudness("mix")}]
    if has_vocals and len(sung):
        columns = note_columns(sung[:, 0], sung[:, 1], sung[:, 2] * 100, sung[:, 3])
        out.append({"part": "vocal", "loudness": loudness("vocals"), "pitch_curve": pitch_curve(z["pitch"], sung), **columns})
    notes, drums = z["accompaniment"].astype(float), z["drums"].astype(float)
    if len(notes):
        columns = note_columns(notes[:, 0], notes[:, 1] - notes[:, 0], notes[:, 2] * 100, notes[:, 3])
        sure = confirmed(notes, z["second_pass"].astype(float)).tolist()
        out.append({"part": "accompaniment", "loudness": loudness("accompaniment"), "confirmed": sure, **columns})
    # Which stem a note belongs to cannot be told reliably, so the stems only have loudness
    out += [{"part": name, "loudness": loudness(name.removesuffix("_like"))} for name in STEMS]
    if len(drums):
        columns = note_columns(drums[:, 0], drums[:, 1] - drums[:, 0], drums[:, 2], drums[:, 3])
        out.append({"part": "drums", "loudness": loudness("drums"), **columns})
    return out


def measure(args: tuple[dict, Path, Path]) -> dict:
    song, path, out = args
    z = np.load(path)
    raw = fix_octaves(z["notes"].astype(float), z["pitch"])
    notes = raw - [0, 0, z["tuning"], 0]
    lines = sung_lines(song["lyrics"])
    # without lyrics it is most likely instrumental and the vocal stem holds only leakage, so ignore it
    sung = in_lines(notes, lines, lambda n: LINE_SECONDS)
    last = last_note(notes, sung, lines)
    tonic, margin = key(sung, z["chroma"], last)
    sure = margin >= MIN_MARGIN
    mode = {0: "major", 9: "minor"}.get((last - tonic) % 12) if last is not None else None
    result = {
        "song_id": song["id"],
        "title": song["title"],
        "bpm": tempo(z["onset"]),
        # One segment for now: the key that takes up most of the song. Modulations are not detected
        "key_start_ms": [0] if sure else None,
        "key_do": [KEYS[tonic]] if sure else None,
        "key_mode": [mode] if sure else None,
        "key_margin": round(margin, 3),
    }
    # duets and choruses: no telling who sings, so skip the range
    if song["solo"]:
        result |= vocal_range(in_lines(notes, lines, lambda n: max(4, n * 0.6)), tonic)
    rows = parts(z, raw, bool(lines))
    (out / f"{song['id']}.json").write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")
    return result | {"notes": {r["part"]: len(r["start_ms"]) for r in rows if "start_ms" in r}}


def main() -> None:
    work = Path(sys.argv[1] if len(sys.argv) > 1 else "samples/.analysis")
    songs = json.loads((work / "songs.json").read_text(encoding="utf-8"))
    out = work / "parts"
    out.mkdir(exist_ok=True)
    jobs = [(s, p, out) for s in songs if (p := work / "features" / f"{s['id']}.npz").exists()]
    with ProcessPoolExecutor(6) as pool:
        results = list(pool.map(measure, jobs))
    data = {
        "analyzer_version": VERSION,
        "analyzed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "songs": results,
    }
    (work / "results.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    blank = [f"#{r['song_id']}" for r in results if not r["key_do"]]
    no_mode = [f"#{r['song_id']}" for r in results if r["key_do"] and not r["key_mode"][0]]
    print(f"measured {len(results)}, no features yet for {len(songs) - len(results)}")
    print(f"key left blank ({len(blank)}): {' '.join(blank)}")
    print(f"mode unknown ({len(no_mode)}): {' '.join(no_mode)}")
    silent = [f"#{r['song_id']}" for r in results if "vocal" not in r["notes"]]
    print(f"no vocals ({len(silent)}): {' '.join(silent)}")
    for r in results:
        print(f"  #{r['song_id']}: " + ", ".join(f"{k} {n}" for k, n in r["notes"].items()))


if __name__ == "__main__":
    main()
