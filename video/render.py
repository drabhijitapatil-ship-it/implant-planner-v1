"""Render the 16:9 Implanr presentation video (frames piped to ffmpeg)."""
import subprocess, wave, json, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import imageio_ffmpeg

W, H, FPS = 1920, 1080, 30
FF = imageio_ffmpeg.get_ffmpeg_exe()
R = "/app/video/raw/"
CASE = R + "procedures_69cfb036a19e1d1819e0f6fd.png"
ALBUM = R + "procedures_album_69cfb036a19e1d1819e0f6fd.png"
FOLLOW = R + "procedures_followup_69cfb036a19e1d1819e0f6fd?n=1.png"
SURV = R + "admin_survival-analytics.png"
STUDY = R + "research_6ad07eb890c380516294b7d8.png"
AUDIT = R + "admin_audit-log.png"
CHAT = R + "ai_chat.png"
CASEAI = R + "case_ai_full.png"

BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
F_KICK = ImageFont.truetype(BOLD, 26)
F_TITLE = ImageFont.truetype(BOLD, 66)
F_BUL = ImageFont.truetype(REG, 34)
F_SMALL = ImageFont.truetype(BOLD, 28)
F_TAG = ImageFont.truetype(BOLD, 44)
F_SUB = ImageFont.truetype(REG, 32)

TEAL = (77, 208, 196)
WHITE = (255, 255, 255)
SOFT = (200, 216, 236)

SCENES = [
    dict(id="s1", kind="intro"),
    dict(id="s2", kick="01 · STRUCTURED WORKFLOW", title="A protocol for every phase",
         bullets=["Phase 1 · Diagnosis & treatment planning", "Phase 2–3 · Surgery, healing & second stage",
                  "Phase 4 · Impressions & final prosthesis", "Phase 5 · Follow-up & maintenance"],
         phones=[(CASE, 3700, 4050)]),
    dict(id="s3", kick="02 · SUPERVISED & DOCUMENTED", title="Faculty approval at every step",
         bullets=["Supervisor & In-charge sign-off per phase", "Implant traceability: GTIN, lot, serial",
                  "Torque, ISQ & clinical data captured as you work"],
         phones=[(CASE, 0, 120), (CASE, 8560, 8700)]),
    dict(id="sai", kick="03 · AI ASSISTANCE", title="AI built into every case",
         bullets=["Case-aware AI assistant on every case", "AI-generated clinical diagnosis, fully editable",
                  "AI patient summary, editable & in the case PDF", "Identifiers removed before any AI processing"],
         phones=[(CHAT, 0, 0), [(CASEAI, 6900, 7250), (CASEAI, 21640, 22300)]]),
    dict(id="s4", kick="04 · IMPLANT INFORMATION CARD", title="A unique card for every patient",
         bullets=["Implant system, size & components", "Card number with issue history",
                  "Shareable PDF for any future clinician"],
         phones=[(CASE, 1150, 1450)]),
    dict(id="s5", kick="05 · CASE PHOTO ALBUM", title="Presentation- & publication-ready",
         bullets=["Standard photo protocol per procedure", "Auto-built album: cover, pages & layouts",
                  "PDF · PNG · PowerPoint after faculty approval"],
         phones=[(ALBUM, 0, 500), (ALBUM, 4348, 4348)]),
    dict(id="s6", kick="06 · FOLLOW-UP & MAINTENANCE", title="Every implant stays under review",
         bullets=["Structured recalls: soft tissue, probing, radiographs", "Prosthesis & occlusion checks",
                  "Institution-wide implant survival analytics"],
         phones=[(FOLLOW, 0, 1100), (SURV, 0, 300)]),
    dict(id="s7", kick="07 · RESEARCH MODULE", title="Routine cases become research",
         bullets=["Protocol, eligibility, schedule & team", "Blinded radiograph measurement",
                  "Data queries, synopsis & de-identified export"],
         phones=[(STUDY, 0, 500)]),
    dict(id="s8", kick="08 · PATIENT-DATA SAFETY", title="Built on HIPAA-aligned safeguards",
         bullets=["Role-based access to every case", "Full audit trail, retained 180 days",
                  "Auto-logout & identifiers removed before AI", "Secure cloud storage"],
         phones=[(AUDIT, 0, 700)]),
    dict(id="s9", kind="outro"),
]

# ---------- audio + timing ----------
LEAD, TAIL = 0.25, 0.4
pcm, t = [], 0.0
for s in SCENES:
    w = wave.open(f"/app/video/audio/a_{s['id']}.wav")
    data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    sr = w.getframerate()
    extra = 0.3 if s.get("kind") in ("intro", "outro") else 0.0
    s["start"], s["dur"] = t, LEAD + len(data) / sr + TAIL + extra
    pcm += [np.zeros(int(LEAD * sr), np.int16), data, np.zeros(int((TAIL + extra) * sr), np.int16)]
    t += s["dur"]
TOTAL = t
audio = np.concatenate(pcm)
with wave.open("/app/video/voice.wav", "wb") as o:
    o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr); o.writeframes(audio.tobytes())
print("total seconds", round(TOTAL, 2))

# ---------- static assets ----------
def background():
    y = np.linspace(0, 1, H)[:, None]
    x = np.linspace(0, 1, W)[None, :]
    top, bot = np.array([10, 30, 62]), np.array([16, 52, 96])
    base = top[None, None, :] * (1 - y[..., None]) + bot[None, None, :] * y[..., None]
    glow = np.exp(-(((x - 0.75) ** 2) / 0.08 + ((y - 0.45) ** 2) / 0.18))[..., None] * np.array([30, 80, 110])
    img = np.clip(base + glow, 0, 255).astype(np.uint8)
    return Image.fromarray(img, "RGB")

BG = background()
LOGO = Image.open("/app/video/logo.jpg").convert("RGB")
SCALE = 400 / 780
_cache = {}


def scaled(path):
    if path not in _cache:
        im = Image.open(path).convert("RGB")
        f = 400 / im.size[0]
        _cache[path] = (im.resize((400, int(im.size[1] * f)), Image.LANCZOS), f)
    return _cache[path]


SW, SH, BEZ, RAD = 400, 866, 14, 54
PW, PH = SW + 2 * BEZ, SH + 2 * BEZ


def rounded_mask(w, h, r):
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
    return m

SCREEN_MASK = rounded_mask(SW, SH, RAD - BEZ)
PHONE_MASK = rounded_mask(PW, PH, RAD)
SHADOW = Image.new("RGBA", (PW + 120, PH + 120), (0, 0, 0, 0))
ImageDraw.Draw(SHADOW).rounded_rectangle((60, 75, 60 + PW, 75 + PH), RAD, fill=(0, 0, 0, 150))
SHADOW = SHADOW.filter(ImageFilter.GaussianBlur(28))


def phone(path, y):
    src, k = scaled(path)
    y = int(max(0, min(y * k, src.size[1] - SH)))
    scr = src.crop((0, y, SW, y + SH))
    ph = Image.new("RGB", (PW, PH), (14, 16, 22))
    ph.paste(scr, (BEZ, BEZ), SCREEN_MASK)
    d = ImageDraw.Draw(ph)
    d.rounded_rectangle((PW // 2 - 60, BEZ + 8, PW // 2 + 60, BEZ + 34), 13, fill=(14, 16, 22))  # notch
    return ph


def text_layer(s):
    lay = Image.new("RGBA", (820, 760), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.text((0, 0), s["kick"], font=F_KICK, fill=TEAL)
    d.rectangle((0, 46, 80, 50), fill=TEAL)
    # wrap title
    words, lines, cur = s["title"].split(), [], ""
    for wd in words:
        test = (cur + " " + wd).strip()
        if d.textlength(test, font=F_TITLE) > 800 and cur:
            lines.append(cur); cur = wd
        else:
            cur = test
    lines.append(cur)
    y = 80
    for ln in lines:
        d.text((0, y), ln, font=F_TITLE, fill=WHITE); y += 78
    y += 30
    for b in s["bullets"]:
        d.ellipse((4, y + 13, 18, y + 27), fill=TEAL)
        d.text((38, y), b, font=F_BUL, fill=SOFT); y += 62
    return lay

for s in SCENES:
    if "kick" in s:
        s["layer"] = text_layer(s)


def ease(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


def brand_badge(img):
    card = LOGO.resize((64, 64), Image.LANCZOS)
    m = rounded_mask(64, 64, 14)
    img.paste(card, (120, 960), m)
    ImageDraw.Draw(img).text((200, 975), "Implanr", font=F_SMALL, fill=WHITE)


def logo_card(img, t, line1, line2):
    a = ease(t / 0.9)
    size = int(380 + 40 * a)
    card = Image.new("RGB", (size, size), (255, 255, 255))
    lg = LOGO.resize((size - 40, size - 40), Image.LANCZOS)
    card.paste(lg, (20, 20))
    x, y = (W - size) // 2, 170 + int(30 * (1 - a))
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    layer.paste(card, (x, y), rounded_mask(size, size, 48))
    d = ImageDraw.Draw(layer)
    for txt, f, col, yy in ((line1, F_TAG, WHITE, 660), (line2, F_SUB, SOFT, 730)):
        tw = d.textlength(txt, font=f)
        d.text(((W - tw) / 2, yy + int(20 * (1 - ease((t - 0.4) / 0.8)))), txt, font=f, fill=col)
    alpha = layer.split()[3].point(lambda v: int(v * a))
    layer.putalpha(alpha)
    img.paste(layer, (0, 0), layer)


def frame(s, t):
    img = BG.copy()
    if s.get("kind") == "intro":
        logo_card(img, t, "Plan  ·  Visualize  ·  Restore", "An AI-assisted implant treatment, training, and research platform for dental colleges")
        return img
    if s.get("kind") == "outro":
        logo_card(img, t, "Structured.  Supervised.  Documented.", "Implanr — implant education, end to end")
        return img
    p = t / s["dur"]
    phones = s["phones"]
    xs = [1280] if len(phones) == 1 else [1010, 1440]
    for i, spec in enumerate(phones):
        a = ease((t - 0.15 - 0.25 * i) / 0.8)
        specs = spec if isinstance(spec, list) else [spec]
        seg = s["dur"] / len(specs)
        j = min(int(t // seg), len(specs) - 1)
        def shot(j, tt):
            path, y0, y1 = specs[j]
            sp = ease(max(0.0, (tt - 0.9) / max(0.1, seg - 1.6)))
            return phone(path, y0 + (y1 - y0) * sp)
        ph = shot(j, t - j * seg)
        if j + 1 < len(specs) and t - j * seg > seg - 0.4:
            ph = Image.blend(ph, shot(j + 1, 0.0), (t - j * seg - (seg - 0.4)) / 0.4)
        px = xs[i]
        py = (H - PH) // 2 + (30 if i == 1 else -10) + int(80 * (1 - a))
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        lay.paste(SHADOW, (px - 60, py - 60), SHADOW)
        lay.paste(ph, (px, py), PHONE_MASK)
        lay.putalpha(lay.split()[3].point(lambda v, a=a: int(v * a)))
        img.paste(lay, (0, 0), lay)
    a = ease((t - 0.05) / 0.7)
    tl = s["layer"].copy()
    tl.putalpha(tl.split()[3].point(lambda v: int(v * a)))
    img.paste(tl, (120, 250 + int(30 * (1 - a))), tl)
    brand_badge(img)
    # progress bar
    ImageDraw.Draw(img).rectangle((0, H - 6, int(W * ((s["start"] + t) / TOTAL)), H), fill=TEAL)
    return img


XF = 0.4
proc = subprocess.Popen([FF, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                         "-r", str(FPS), "-i", "-", "-i", "/app/video/voice.wav", "-c:v", "libx264", "-preset", "medium",
                         "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-shortest",
                         "-movflags", "+faststart", "/app/video/Implanr_Presentation_1min.mp4"], stdin=subprocess.PIPE)
n = int(TOTAL * FPS)
for k in range(n):
    T = k / FPS
    i = max(j for j, s in enumerate(SCENES) if s["start"] <= T + 1e-9)
    s = SCENES[i]
    t = T - s["start"]
    img = frame(s, t)
    if i + 1 < len(SCENES) and t > s["dur"] - XF:
        nxt = frame(SCENES[i + 1], 0.0)
        img = Image.blend(img, nxt, (t - (s["dur"] - XF)) / XF)
    if T > TOTAL - 0.6:
        img = Image.blend(img, Image.new("RGB", (W, H), (0, 0, 0)), (T - (TOTAL - 0.6)) / 0.6)
    proc.stdin.write(img.tobytes())
    if k % 300 == 0:
        print("frame", k, "/", n, flush=True)
proc.stdin.close(); proc.wait()
print("done", proc.returncode)
