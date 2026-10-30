"""Image helpers for the Patient Photograph section (EXIF, edits, eye-band mask, variants)."""
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from PIL import Image, ImageDraw, ImageOps


try:  # HEIC support
    from pillow_heif import register_heif_opener
    register_heif_opener()
except Exception:  # pragma: no cover
    pass

def _open_image(path: Path) -> Image.Image:
    img = Image.open(path)
    img = ImageOps.exif_transpose(img)
    return img.convert("RGB")


def apply_edits(img: Image.Image, edit_state: Optional[Dict[str, Any]]) -> Image.Image:
    es = edit_state or {}
    crop = es.get("crop")
    if crop and all(k in crop for k in ("x", "y", "w", "h")) and crop["w"] > 0.05 and crop["h"] > 0.05:
        W, H = img.size
        box = (int(crop["x"] * W), int(crop["y"] * H), int((crop["x"] + crop["w"]) * W), int((crop["y"] + crop["h"]) * H))
        img = img.crop(box)
    rot = int(es.get("rotation") or 0) % 360
    if rot:
        img = img.rotate(-rot, expand=True)
    if es.get("mirror"):
        img = ImageOps.mirror(img)
    return img


def apply_mask(img: Image.Image, face_mask: Optional[Dict[str, Any]]) -> Image.Image:
    rects = (face_mask or {}).get("rects") or []
    if not rects:
        return img
    d = ImageDraw.Draw(img)
    W, H = img.size
    for r in rects:
        d.rectangle([r["x"] * W, r["y"] * H, (r["x"] + r["w"]) * W, (r["y"] + r["h"]) * H], fill=(10, 10, 10))
    return img


def fit_long_edge(img: Image.Image, long_edge: int) -> Image.Image:
    W, H = img.size
    if max(W, H) <= long_edge:
        return img
    scale = long_edge / max(W, H)
    return img.resize((max(1, int(W * scale)), max(1, int(H * scale))), Image.LANCZOS)


def _exif_datetime(path: Path) -> Optional[datetime]:
    try:
        exif = Image.open(path).getexif()
        raw = exif.get(36867) or exif.get(306)  # DateTimeOriginal / DateTime
        if raw:
            return datetime.strptime(str(raw)[:19], "%Y:%m:%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except Exception:
        pass
    return None


# ───────────────────────────── models ─────────────────────────────
