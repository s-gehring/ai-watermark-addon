import base64
import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE_PATH = ROOT / "src" / "background" / "sora-logo.json"
SOURCE = "https://raw.githubusercontent.com/wiltodelta/remove-ai-watermarks/5677c22a6b1ce7231a7dd0eb324cba6875f37864/data/fixtures/visible/sora/provider-original.mp4"
VIDEO_SIZE = (704, 1280)
LOGO_SIZE = (144, 52)
LOGOS = {1: (30, 84), 3.5: (544, 606)}
HEADROOM = 8
COLUMNS, ROWS = 48, 17
GLYPH_LEVEL = 0.45


def logo_contrast(seconds, corner):
    command = ["ffmpeg", "-nostdin", "-v", "error", "-ss", str(seconds), "-i", SOURCE, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    raw = subprocess.run(command, check=True, capture_output=True).stdout
    width, height = VIDEO_SIZE
    rgb = np.frombuffer(raw, np.uint8).reshape(height, width, 3)
    (left, top), (columns, rows) = corner, LOGO_SIZE
    contrast = -np.log(255 + HEADROOM - rgb[top : top + rows, left : left + columns].min(axis=2).astype(np.float64))
    return (contrast - np.median(contrast)) / contrast.std()


def build():
    shared = np.minimum(*(logo_contrast(seconds, corner) for seconds, corner in LOGOS.items()))
    low, high = np.percentile(shared, (40, 97))
    contrast = np.clip((shared - low) / (high - low), 0, 1)
    glyphs = Image.fromarray(np.uint8(255 * (contrast > GLYPH_LEVEL))).filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.MaxFilter(5))
    contrast = np.where(np.asarray(glyphs) > 0, contrast, 0)
    reduced = np.asarray(Image.fromarray(contrast.astype(np.float32)).resize((COLUMNS, ROWS), Image.Resampling.BOX))
    values = np.uint8(np.round(255 * np.clip(reduced, 0, 1)))
    TEMPLATE_PATH.write_text(json.dumps({"width": COLUMNS, "height": ROWS, "contrast": base64.b64encode(values.tobytes()).decode()}) + "\n")


if __name__ == "__main__":
    build()
