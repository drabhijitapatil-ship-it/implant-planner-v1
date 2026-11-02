"""Render the ~3-minute 'Implanr Launch' video (16:9), reusing the 1-minute scenes."""
import subprocess, wave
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
OUT = "/app/video/Implanr_Launch_Video.mp4"

BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
ITAL = "/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf"
SERIF = "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"
f = lambda p, s: ImageFont.truetype(p, s)
F_KICK, F_TITLE, F_BUL, F_SMALL = f(BOLD, 26), f(BOLD, 66), f(REG, 34), f(BOLD, 28)
F_TAG, F_SUB, F_HDR = f(BOLD, 44), f(REG, 32), f(BOLD, 20)
F_BIG, F_STAT, F_CAP = f(SERIF, 70), f(BOLD, 110), f(REG, 30)
F_CARD_T, F_CARD_B, F_NUM, F_DATE = f(BOLD, 34), f(REG, 26), f(BOLD, 28), f(BOLD, 22)
F_STMT, F_ITAL = f(SERIF, 76), f(ITAL, 46)

TEAL, WHITE, SOFT = (77, 208, 196), (255, 255, 255), (200, 216, 236)
CARD, CARD_LINE = (22, 58, 104), (52, 96, 150)

PRESENTER = "Dr. Abhijit Patil · Associate Professor, Dept of Prosthodontics · Developer of Implanr"
HEADER = "BHARATI VIDYAPEETH (DU) DENTAL COLLEGE & HOSPITAL, PUNE"

# ---------------------------------------------------------------- scenes
SCENES = [
    dict(id="L1", kind="title"),
    dict(id="P1", kind="separator", part="PART 1", heading="The Clinical Question", sub="The problem statement"),
    dict(id="L2", kind="cards", kick="THE PROBLEM IS NOT OURS ALONE", title="Thousands of implants. Almost no record.",
         cards=[("1", "The record scatters", "A paper file, a student's notebook, photos on a personal phone, scans on a hard disk."),
                ("2", "The people move on", "The postgraduate leaves in three years. The patient is asked to return for ten."),
                ("3", "The question goes unanswered", "Of every implant we have placed, how many still serve the patient today?")]),
    dict(id="P2", kind="separator", part="PART 2", heading="The Research Question", sub="The problem statement"),
    dict(id="L3", kind="stats", kick="THE TEN-YEAR EVIDENCE", title="India is almost absent from the evidence",
         stats=[("1 of 364", "ten-year implant survival studies in the indexed literature comes from India"),
                ("< 2%", "87 of 5,269 studies reporting implant survival or failure are Indian"),
                ("28%", "of 1,456 implants at Griffith University were unusable in a survival study")]),
    dict(id="L4", kind="statement", lines=["This is not a failure of skill.", "It is a failure of record-keeping."]),
    dict(id="P3", kind="separator", part="PART 3", heading="How Implanr Works and Changes This Landscape", sub="The solution"),
    dict(id="L5", kind="cards", kick="WHAT IMPLANR DOES", title="One record. From day one to year ten.",
         cards=[("1", "Planning", "Examination, scans and the plan for the tooth"),
                ("2", "Surgery", "Checklist, the exact implant used, how firmly it sits"),
                ("3", "Healing", "Is it stable? Checked and recorded, not assumed"),
                ("4", "The new tooth", "The crown made, fitted and photographed"),
                ("5", "Lifelong care", "Recalls and X-rays, year after year")],
         foot="A stage cannot close until complete — and cannot advance until the supervising teacher signs it."),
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
    dict(id="L6", kick="07 · RESEARCH, BUILT IN", title="Treatment and research: one job",
         bullets=["Define the research question once", "Data collect themselves from routine cases",
                  "Ethics approval & consent built in", "Export a clean dataset or an MDS dissertation"],
         phones=[(STUDY, 500, 1400)]),
    dict(id="s8", kick="08 · PATIENT-DATA SAFETY", title="Built on HIPAA-aligned safeguards",
         bullets=["Role-based access to every case", "Full audit trail, retained 180 days",
                  "Auto-logout & identifiers removed before AI", "Secure cloud storage"],
         phones=[(AUDIT, 0, 700)]),
    dict(id="P4", kind="separator", part="PART 4", heading="What Implanr Will Achieve", sub="The goal"),
    dict(id="L7", kind="cards", kick="WHY NOW", title="Four clocks are already running",
         cards=[("MARCH 2026", "The regulator has changed", "The National Dental Commission replaced the DCI; a rating board now rates colleges on auditable clinical data."),
                ("AUGUST 2026", "A national framework is being drafted", "A patient-safety framework for dental implants and implant materials is under consideration."),
                ("UNDER REVIEW", "A National Implant Registry", "Under the National Medical Devices Policy 2023 — hospitals will have to supply the data."),
                ("IN FORCE", "The device rules apply today", "Dental implants are Class C notified medical devices; unique device identification is coming.")],
         foot="Australia and New Zealand already run a dental implant registry. India has no equivalent."),
    dict(id="L8", kind="stats", kick="THE LAUNCH", title="What begins here today",
         stats=[("1st", "dental college in India to put this into practice"), ("3", "departments"), ("6", "months of pilot")]),
    dict(id="L9", kind="checklist", kick="IN SIX MONTHS", title="Our college will hold something it has never held",
         items=["Every implant recorded completely — device, surgeon, supervisor, images, outcome",
                "Supervision of postgraduates that is signed, dated and provable",
                "Patients on a recall schedule the system chases, not memory",
                "A dataset ready for dissertations, publication and any national registry"]),
    dict(id="L10", kind="vision", text="If every dental college in India did this, our country would have, for the first time, its own evidence on how implants perform in Indian patients."),
    dict(id="s9", kind="outro"),
]

# ---------------------------------------------------------------- audio + timing
LEAD, TAIL = 0.2, 0.35
pcm, t = [], 0.0
for s in SCENES:
    w = wave.open(f"/app/video/audio/a_{s['id']}.wav")
    data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    sr = w.getframerate()
    extra = {"title": 0.35, "outro": 0.35, "statement": 0.35, "vision": 0.35, "separator": 0.9}.get(s.get("kind"), 0.0)
    s["speech"] = len(data) / sr
    s["start"], s["dur"] = t, LEAD + len(data) / sr + TAIL + extra
    pcm += [np.zeros(int(LEAD * sr), np.int16), data, np.zeros(int((TAIL + extra) * sr), np.int16)]
    t += s["dur"]
TOTAL = t
from music import mix_with_music
mix_with_music(np.concatenate(pcm), sr, "/app/video/voice_launch.wav")
print("total seconds", round(TOTAL, 2), flush=True)


# ---------------------------------------------------------------- helpers
def ease(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


def rounded_mask(w, h, r):
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
    return m


def wrap(d, text, font, width):
    words, lines, cur = text.split(), [], ""
    for wd in words:
        test = (cur + " " + wd).strip()
        if d.textlength(test, font=font) > width and cur:
            lines.append(cur); cur = wd
        else:
            cur = test
    return lines + [cur]


def background():
    y = np.linspace(0, 1, H)[:, None]
    x = np.linspace(0, 1, W)[None, :]
    top, bot = np.array([10, 30, 62]), np.array([16, 52, 96])
    base = top[None, None, :] * (1 - y[..., None]) + bot[None, None, :] * y[..., None]
    glow = np.exp(-(((x - 0.75) ** 2) / 0.08 + ((y - 0.45) ** 2) / 0.18))[..., None] * np.array([30, 80, 110])
    img = Image.fromarray(np.clip(base + glow, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, W, 56), fill=(8, 22, 46))
    d.text((120, 18), "IMPLANR", font=F_HDR, fill=TEAL)
    d.text((240, 18), "·   " + HEADER, font=F_HDR, fill=SOFT)
    return img


BG = background()
LOGO = Image.open("/app/video/logo.jpg").convert("RGB")
_cache = {}


def scaled(path):
    if path not in _cache:
        im = Image.open(path).convert("RGB")
        k = 400 / im.size[0]
        _cache[path] = (im.resize((400, int(im.size[1] * k)), Image.LANCZOS), k)
    return _cache[path]


SW, SH, BEZ, RAD = 400, 866, 14, 54
PW, PH = SW + 2 * BEZ, SH + 2 * BEZ
SCREEN_MASK, PHONE_MASK = rounded_mask(SW, SH, RAD - BEZ), rounded_mask(PW, PH, RAD)
SHADOW = Image.new("RGBA", (PW + 120, PH + 120), (0, 0, 0, 0))
ImageDraw.Draw(SHADOW).rounded_rectangle((60, 75, 60 + PW, 75 + PH), RAD, fill=(0, 0, 0, 150))
SHADOW = SHADOW.filter(ImageFilter.GaussianBlur(28))


def phone(path, y):
    src, k = scaled(path)
    y = int(max(0, min(y * k, src.size[1] - SH)))
    ph = Image.new("RGB", (PW, PH), (14, 16, 22))
    ph.paste(src.crop((0, y, SW, y + SH)), (BEZ, BEZ), SCREEN_MASK)
    ImageDraw.Draw(ph).rounded_rectangle((PW // 2 - 60, BEZ + 8, PW // 2 + 60, BEZ + 34), 13, fill=(14, 16, 22))
    return ph


def fade_paste(img, layer, xy, a):
    if a <= 0:
        return
    l = layer.copy()
    l.putalpha(l.split()[3].point(lambda v: int(v * a)))
    img.paste(l, xy, l)


def head_layer(kick, title, width=1680):
    lay = Image.new("RGBA", (width, 200), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.text((0, 0), kick, font=F_KICK, fill=TEAL)
    d.rectangle((0, 46, 80, 50), fill=TEAL)
    y = 72
    for ln in wrap(d, title, F_TITLE, width):
        d.text((0, y), ln, font=F_TITLE, fill=WHITE); y += 78
    return lay


def text_layer(s):
    lay = Image.new("RGBA", (820, 760), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.text((0, 0), s["kick"], font=F_KICK, fill=TEAL)
    d.rectangle((0, 46, 80, 50), fill=TEAL)
    y = 80
    for ln in wrap(d, s["title"], F_TITLE, 800):
        d.text((0, y), ln, font=F_TITLE, fill=WHITE); y += 78
    y += 30
    for b in s["bullets"]:
        d.ellipse((4, y + 13, 18, y + 27), fill=TEAL)
        d.text((38, y), b, font=F_BUL, fill=SOFT); y += 62
    return lay


def card_layers(s):
    n = len(s["cards"])
    gap = 28
    cw = (W - 240 - gap * (n - 1)) // n
    ch = 420 if n == 4 else (360 if n < 4 else 320)
    out = []
    for num, t1, body in s["cards"]:
        lay = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        d.rounded_rectangle((0, 0, cw - 1, ch - 1), 22, fill=CARD + (235,), outline=CARD_LINE, width=2)
        y = 30
        if len(num) <= 2:
            d.ellipse((28, y, 84, y + 56), fill=TEAL)
            tw = d.textlength(num, font=F_NUM)
            d.text((56 - tw / 2, y + 12), num, font=F_NUM, fill=(8, 30, 60))
            y += 80
        else:
            d.rounded_rectangle((28, y, 28 + d.textlength(num, font=F_DATE) + 28, y + 40), 20, fill=TEAL)
            d.text((42, y + 8), num, font=F_DATE, fill=(8, 30, 60))
            y += 64
        for ln in wrap(d, t1, F_CARD_T, cw - 56):
            d.text((28, y), ln, font=F_CARD_T, fill=WHITE); y += 42
        y += 10
        for ln in wrap(d, body, F_CARD_B, cw - 56):
            d.text((28, y), ln, font=F_CARD_B, fill=SOFT); y += 34
        out.append(lay)
    return out, cw, ch, gap


def stat_layers(s):
    n = len(s["stats"])
    gap = 36
    cw = (W - 240 - gap * (n - 1)) // n
    out = []
    for big, cap in s["stats"]:
        lay = Image.new("RGBA", (cw, 380), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        d.rounded_rectangle((0, 0, cw - 1, 379), 24, fill=CARD + (235,), outline=CARD_LINE, width=2)
        d.text((40, 40), big, font=F_STAT, fill=TEAL)
        y = 190
        for ln in wrap(d, cap, F_CAP, cw - 80):
            d.text((40, y), ln, font=F_CAP, fill=SOFT); y += 40
        out.append(lay)
    return out, cw, gap


for s in SCENES:
    if "bullets" in s:
        s["layer"] = text_layer(s)
    if "kick" in s and s.get("kind") in ("cards", "stats", "checklist"):
        s["head"] = head_layer(s["kick"], s["title"])
    if s.get("kind") == "cards":
        s["cl"], s["cw"], s["ch"], s["gap"] = card_layers(s)
    if s.get("kind") == "stats":
        s["sl"], s["sw"], s["sgap"] = stat_layers(s)


def brand_badge(img):
    img.paste(LOGO.resize((64, 64), Image.LANCZOS), (120, 900), rounded_mask(64, 64, 14))
    ImageDraw.Draw(img).text((200, 915), "Implanr", font=F_SMALL, fill=WHITE)


def centered(d, y, txt, font, col):
    d.text(((W - d.textlength(txt, font=font)) / 2, y), txt, font=font, fill=col)


# ---------------------------------------------------------------- scene renderers
def r_title(img, s, t):
    a = ease(t / 0.9)
    size = 470
    card = Image.new("RGB", (size, size), (255, 255, 255))
    card.paste(LOGO.resize((size - 40, size - 40), Image.LANCZOS), (20, 20))
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    lay.paste(card, (150, 300 + int(30 * (1 - a))), rounded_mask(size, size, 48))
    fade_paste(img, lay, (0, 0), a)
    tl = Image.new("RGBA", (1100, 700), (0, 0, 0, 0))
    d = ImageDraw.Draw(tl)
    d.text((0, 0), "Implanr", font=f(BOLD, 96), fill=WHITE)
    y = 130
    for ln in wrap(d, "The AI-powered digital implant workflow and research platform", f(BOLD, 46), 1050):
        d.text((0, y), ln, font=f(BOLD, 46), fill=TEAL); y += 58
    y += 20
    for ln in wrap(d, "Built for dental colleges: end-to-end implant case planning, supervised clinical training, documentation, long-term outcome surveillance and research analytics", F_SUB, 1050):
        d.text((0, y), ln, font=F_SUB, fill=SOFT); y += 42
    y += 26
    x = 0
    for chip in ("PLAN", "VISUALIZE", "RESTORE"):
        tw = d.textlength(chip, font=F_HDR)
        d.rounded_rectangle((x, y, x + tw + 36, y + 42), 21, outline=TEAL, width=2)
        d.text((x + 18, y + 10), chip, font=F_HDR, fill=TEAL); x += tw + 56
    y += 80
    d.text((0, y), "Dr. Abhijit Patil · Associate Professor, Dept of Prosthodontics", font=f(BOLD, 28), fill=WHITE)
    d.text((0, y + 40), "Developer of Implanr", font=f(REG, 28), fill=SOFT)
    fade_paste(img, tl, (700, 290 + int(30 * (1 - ease((t - 0.3) / 0.9)))), ease((t - 0.3) / 0.9))


def r_cards(img, s, t):
    fade_paste(img, s["head"], (120, 110 + int(25 * (1 - ease(t / 0.7)))), ease(t / 0.7))
    n = len(s["cl"])
    hdr_h = 110 + 72 + 78 * len(wrap(ImageDraw.Draw(img), s["title"], F_TITLE, 1680))
    y0 = max(hdr_h + 50, 360)
    span = max(1.0, s["dur"] - 2.2)
    for i, lay in enumerate(s["cl"]):
        ti = 0.6 + span * i / n
        a = ease((t - ti) / 0.6)
        fade_paste(img, lay, (120 + i * (s["cw"] + s["gap"]), y0 + int(40 * (1 - a))), a)
    if s.get("foot"):
        a = ease((t - (0.6 + span)) / 0.6)
        lay = Image.new("RGBA", (W - 240, 80), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        d.rounded_rectangle((0, 0, W - 241, 79), 18, fill=(255, 255, 255, 28), outline=TEAL, width=2)
        d.text((32, 22), s["foot"], font=f(BOLD, 30), fill=WHITE)
        fade_paste(img, lay, (120, y0 + s["ch"] + 50), a)
    brand_badge(img)


def r_stats(img, s, t):
    fade_paste(img, s["head"], (120, 150 + int(25 * (1 - ease(t / 0.7)))), ease(t / 0.7))
    n = len(s["sl"])
    span = max(1.0, s["dur"] - 2.5)
    for i, lay in enumerate(s["sl"]):
        ti = 0.5 + span * i / n
        a = ease((t - ti) / 0.6)
        fade_paste(img, lay, (120 + i * (s["sw"] + s["sgap"]), 420 + int(40 * (1 - a))), a)
    brand_badge(img)


def r_statement(img, s, t):
    d = ImageDraw.Draw(img)
    l1, l2 = s["lines"]
    a1, a2 = ease((t - 0.1) / 0.6), ease((t - 1.6) / 0.6)
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    centered(ImageDraw.Draw(lay), 400, l1, F_STMT, WHITE)
    fade_paste(img, lay, (0, int(20 * (1 - a1))), a1)
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    centered(ImageDraw.Draw(lay), 520, l2, F_STMT, TEAL)
    fade_paste(img, lay, (0, int(20 * (1 - a2))), a2)


def r_checklist(img, s, t):
    fade_paste(img, s["head"], (120, 110 + int(25 * (1 - ease(t / 0.7)))), ease(t / 0.7))
    span = max(1.0, s["dur"] - 2.2)
    n = len(s["items"])
    for i, it in enumerate(s["items"]):
        a = ease((t - (0.6 + span * i / n)) / 0.6)
        lay = Image.new("RGBA", (W - 240, 110), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        d.rounded_rectangle((0, 0, W - 241, 96), 20, fill=CARD + (235,), outline=CARD_LINE, width=2)
        d.ellipse((28, 26, 72, 70), fill=TEAL)
        d.line((40, 49, 48, 58, 62, 38), fill=(8, 30, 60), width=5)
        d.text((100, 30), it, font=f(REG, 34), fill=WHITE)
        fade_paste(img, lay, (120 + int(40 * (1 - a)), 380 + i * 120), a)
    brand_badge(img)


def r_vision(img, s, t):
    a = ease((t - 0.1) / 1.0)
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    lines = wrap(d, s["text"], F_ITAL, 1400)
    y = 540 - len(lines) * 32
    for ln in lines:
        centered(d, y, ln, F_ITAL, WHITE); y += 64
    d.rectangle((W // 2 - 60, y + 30, W // 2 + 60, y + 34), fill=TEAL)
    fade_paste(img, lay, (0, int(20 * (1 - a))), a)


def r_outro(img, s, t):
    a = ease(t / 0.9)
    size = int(380 + 40 * a)
    card = Image.new("RGB", (size, size), (255, 255, 255))
    card.paste(LOGO.resize((size - 40, size - 40), Image.LANCZOS), (20, 20))
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    lay.paste(card, ((W - size) // 2, 150 + int(30 * (1 - a))), rounded_mask(size, size, 48))
    d = ImageDraw.Draw(lay)
    centered(d, 640, "Structured.  Supervised.  Documented.", F_TAG, WHITE)
    centered(d, 710, "Plan  ·  Visualize  ·  Restore", F_SUB, TEAL)
    centered(d, 800, PRESENTER, f(REG, 28), SOFT)
    fade_paste(img, lay, (0, 0), a)


def r_app(img, s, t):
    phones = s["phones"]
    xs = [1280] if len(phones) == 1 else [1010, 1440]
    for i, spec in enumerate(phones):
        a = ease((t - 0.15 - 0.25 * i) / 0.8)
        specs = spec if isinstance(spec, list) else [spec]
        seg = s["dur"] / len(specs)
        j = min(int(t // seg), len(specs) - 1)

        def shot(j, tt):
            path, y0, y1 = specs[j]
            return phone(path, y0 + (y1 - y0) * ease(max(0.0, (tt - 0.9) / max(0.1, seg - 1.6))))
        ph = shot(j, t - j * seg)
        if j + 1 < len(specs) and t - j * seg > seg - 0.4:
            ph = Image.blend(ph, shot(j + 1, 0.0), (t - j * seg - (seg - 0.4)) / 0.4)
        px, py = xs[i], 70 + (24 if i == 1 else 0) + int(80 * (1 - a))
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        lay.paste(SHADOW, (px - 60, py - 60), SHADOW)
        lay.paste(ph, (px, py), PHONE_MASK)
        fade_paste(img, lay, (0, 0), a)
    a = ease((t - 0.05) / 0.7)
    fade_paste(img, s["layer"], (120, 260 + int(30 * (1 - a))), a)
    brand_badge(img)


def r_separator(img, s, t):
    a = ease((t - 0.05) / 0.8)
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    centered(d, 330, s["part"], f(BOLD, 34), TEAL)
    d.rectangle((W // 2 - 50, 385, W // 2 + 50, 389), fill=TEAL)
    lines = wrap(d, s["heading"], f(SERIF, 88), 1500)
    y = 430
    for ln in lines:
        centered(d, y, ln, f(SERIF, 88), WHITE); y += 104
    centered(d, y + 30, s["sub"].upper(), f(BOLD, 26), SOFT)
    # four-part progress dots
    k = int(s["part"][-1])
    for i in range(4):
        cx = W // 2 - 90 + i * 60
        col = TEAL if i + 1 == k else (70, 100, 140)
        d.ellipse((cx - 10, y + 110, cx + 10, y + 130), fill=col)
    fade_paste(img, lay, (0, int(24 * (1 - a))), a)


RENDER = dict(separator=r_separator, title=r_title, cards=r_cards, stats=r_stats, statement=r_statement, checklist=r_checklist,
              vision=r_vision, outro=r_outro)


import json, re
TEXT = {x["id"]: x["tts"] for x in json.load(open("/app/video/script.json")) + json.load(open("/app/video/script_launch.json"))}


def chunks(text, maxc=70):
    parts = re.split(r"(?<=[.;:?!])\s+|(?<=,)\s+", text)
    out, cur = [], ""
    for p in parts:
        if cur and len(cur) + 1 + len(p) > maxc:
            out.append(cur); cur = p
        else:
            cur = (cur + " " + p).strip()
    if cur:
        out.append(cur)
    res = []
    for c in out:  # hard-split very long clauses
        while len(c) > maxc + 25:
            cut = c.rfind(" ", 0, maxc)
            res.append(c[:cut]); c = c[cut + 1:]
        res.append(c)
    return res


CAPS = []
for sc in SCENES:
    cs = chunks(TEXT[sc["id"]])
    tot = sum(len(c) for c in cs)
    t0 = sc["start"] + LEAD
    for c in cs:
        dur = sc["speech"] * len(c) / tot
        CAPS.append((t0, t0 + dur, c)); t0 += dur
CAP_FONT = f(BOLD, 36)


def draw_caption(img, T):
    cap = next((c for c in CAPS if c[0] <= T < c[1] + 0.15), None)
    if not cap:
        return
    d0 = ImageDraw.Draw(img)
    lines = wrap(d0, cap[2], CAP_FONT, 1240)
    tw = max(d0.textlength(l, font=CAP_FONT) for l in lines)
    bw, bh = int(tw + 60), 26 + 46 * len(lines)
    x, y = (W - bw) // 2, H - 40 - bh
    lay = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.rounded_rectangle((0, 0, bw - 1, bh - 1), 14, fill=(0, 0, 0, 175))
    for i, l in enumerate(lines):
        d.text(((bw - d.textlength(l, font=CAP_FONT)) / 2, 12 + 46 * i), l, font=CAP_FONT, fill=(255, 255, 255))
    img.paste(lay, (x, y), lay)


def srt_time(x):
    h, m = int(x // 3600), int(x % 3600 // 60)
    return f"{h:02d}:{m:02d}:{x % 60:06.3f}".replace(".", ",")


with open(OUT.replace(".mp4", ".srt"), "w") as fh:
    for i, (a, b, c) in enumerate(CAPS, 1):
        fh.write(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{c}\n\n")


def frame(s, t):
    img = BG.copy()
    RENDER.get(s.get("kind"), r_app)(img, s, t)
    ImageDraw.Draw(img).rectangle((0, H - 6, int(W * ((s["start"] + t) / TOTAL)), H), fill=TEAL)
    return img


if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1:  # preview stills: python render_launch.py <scene_id> <t> ...
        args = sys.argv[1:]
        for k in range(0, len(args), 2):
            s = next(x for x in SCENES if x["id"] == args[k])
            im = frame(s, float(args[k + 1])); draw_caption(im, s["start"] + float(args[k + 1])); im.resize((960, 540)).save(f"/app/video/stills/prev_{args[k]}.jpg", quality=80)
        sys.exit(0)
    XF = 0.4
    proc = subprocess.Popen([FF, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                             "-r", str(FPS), "-i", "-", "-i", "/app/video/voice_launch.wav", "-c:v", "libx264",
                             "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                             "-shortest", "-movflags", "+faststart", OUT], stdin=subprocess.PIPE)
    n = int(TOTAL * FPS)
    for k in range(n):
        T = k / FPS
        i = max(j for j, s in enumerate(SCENES) if s["start"] <= T + 1e-9)
        s = SCENES[i]
        tt = T - s["start"]
        img = frame(s, tt)
        if i + 1 < len(SCENES) and tt > s["dur"] - XF:
            img = Image.blend(img, frame(SCENES[i + 1], 0.0), (tt - (s["dur"] - XF)) / XF)
        draw_caption(img, T)
        if T > TOTAL - 0.6:
            img = Image.blend(img, Image.new("RGB", (W, H), (0, 0, 0)), (T - (TOTAL - 0.6)) / 0.6)
        proc.stdin.write(img.tobytes())
        if k % 600 == 0:
            print("frame", k, "/", n, flush=True)
    proc.stdin.close(); proc.wait()
    print("done", proc.returncode)
