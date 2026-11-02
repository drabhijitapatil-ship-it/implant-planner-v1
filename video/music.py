"""Procedurally generated (royalty-free, original) ambient music bed + voice ducking mix."""
import wave
import numpy as np

SR = 48000
# Soft progression in C major: Cmaj9 – Am9 – Fmaj9 – G6/9 (MIDI notes)
CHORDS = [[48, 55, 64, 67, 71, 74], [45, 52, 60, 64, 67, 71], [41, 48, 57, 60, 64, 67], [43, 50, 59, 62, 64, 69]]
ARP = [[72, 76, 79, 83], [69, 72, 76, 79], [69, 72, 76, 77], [71, 74, 76, 79]]
BAR = 8.0


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def movavg(x, k):
    c = np.cumsum(np.concatenate([np.zeros(1), x]))
    y = (c[k:] - c[:-k]) / k
    pad = len(x) - len(y)
    return np.concatenate([np.full(pad // 2, y[0]), y, np.full(pad - pad // 2, y[-1])])


def lowpass(x, k=24):
    return movavg(x, k)


def music(seconds):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    L = np.zeros(n); Rr = np.zeros(n)
    nb = int(np.ceil(seconds / BAR)) + 1
    for b in range(nb):
        ch = CHORDS[b % 4]
        s0 = int((b * BAR - 1.5) * SR); s1 = int(((b + 1) * BAR + 1.5) * SR)
        s0c, s1c = max(0, s0), min(n, s1)
        if s0c >= s1c:
            continue
        tt = t[s0c:s1c]
        loc = (np.arange(s0c, s1c) - s0) / SR
        env = np.clip(loc / 2.5, 0, 1) * np.clip((BAR + 3.0 - loc) / 2.5, 0, 1)
        env = np.sin(env * np.pi / 2) ** 2
        for i, m in enumerate(ch):
            fq = hz(m)
            amp = 0.11 if i == 0 else 0.06
            v = amp * (np.sin(2 * np.pi * fq * tt) + 0.35 * np.sin(2 * np.pi * 2 * fq * tt + 0.3))
            det = amp * 0.8 * np.sin(2 * np.pi * fq * 1.003 * tt + i)
            L[s0c:s1c] += (v + det * 0.6) * env
            Rr[s0c:s1c] += (v * 0.8 + det) * env
        # gentle bell arpeggio, one note per second, very soft
        for k in range(8):
            m = ARP[b % 4][k % 4] + (12 if k == 6 else 0)
            st = int((b * BAR + k) * SR)
            ln = int(2.6 * SR)
            if st >= n:
                continue
            e = min(n, st + ln)
            tl = np.arange(e - st) / SR
            note = 0.035 * np.sin(2 * np.pi * hz(m) * tl) * np.exp(-tl * 1.6) * np.clip(tl / 0.01, 0, 1)
            pan = 0.35 + 0.3 * ((k % 3) / 2)
            L[st:e] += note * (1 - pan); Rr[st:e] += note * pan
    L, Rr = lowpass(L), lowpass(Rr)
    # fade in/out
    fi, fo = int(2.5 * SR), int(3.0 * SR)
    for ch in (L, Rr):
        ch[:fi] *= np.linspace(0, 1, fi); ch[-fo:] *= np.linspace(1, 0, fo)
    peak = max(np.abs(L).max(), np.abs(Rr).max())
    return np.stack([L, Rr], 1) / peak


def mix_with_music(voice16, vsr, out_path):
    v = voice16.astype(np.float32) / 32768.0
    n = int(len(v) / vsr * SR)
    v = np.interp(np.arange(n) * vsr / SR, np.arange(len(v)), v)
    m = music(n / SR)[:n]
    # ducking: envelope of voice (smoothed), music 0.16 in gaps → 0.07 under speech
    env = movavg(np.abs(v), int(0.25 * SR))
    speaking = np.clip(env / 0.02, 0, 1)
    speaking = movavg(speaking, int(0.4 * SR))
    gain = 0.16 - 0.09 * speaking
    out = m * gain[:, None] + np.stack([v, v], 1) * 0.95
    out = np.clip(out, -1, 1)
    with wave.open(out_path, "wb") as o:
        o.setnchannels(2); o.setsampwidth(2); o.setframerate(SR)
        o.writeframes((out * 32767).astype(np.int16).tobytes())
