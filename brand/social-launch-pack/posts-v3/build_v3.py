#!/usr/bin/env python3
"""Build ChemistTasker launch posts v3 from REAL Australian pharmacy photos.
v2: IG 1080x1080 square (pack standard), FB 1200x630, LI 1200x627,
TikTok 1080x1920 vertical. Focal-point crops - no blurred fill, no
letterboxing. No text, no logo, no URL on any image. Only a thin
brand-gradient strip (magenta #CD06BA -> violet #421CAD -> cyan #01C2D9
-> blue #028DE0) at the bottom edge.
"""
from PIL import Image, ImageEnhance
import os

BASE = os.path.expanduser(
    "~/workspace/goals/chemisttasker-marketing-accounts/files/social-launch-pack/posts-v3")
SRC = os.path.join(BASE, "sources")

# (source file, focal point x,y as fractions - the person/subject to keep centred)
POSTS = {
    "01-launch-both-sides": ("01-team-mvcp-staff-2025.webp", (0.55, 0.50)),
    "02-for-owners": ("02-dispensary-jo-flags.jpg", (0.58, 0.50)),
    "03-for-locums": ("03-intern-young-pharmacist.jpg", (0.52, 0.45)),
    "04-how-it-works": ("04-pharmacy-interior-prescriptions.jpg", (0.48, 0.50)),
    "05-invitation": ("05-team-mvcp-three.jpg", (0.50, 0.50)),
}

SIZES = {
    "instagram": (1080, 1080),   # square, as in the v2 pack
    "facebook": (1200, 630),
    "linkedin": (1200, 627),
    "tiktok": (1080, 1920),      # 9:16 vertical
}

BRAND = [(0xCD, 0x06, 0xBA), (0x42, 0x1C, 0xAD),
         (0x01, 0xC2, 0xD9), (0x02, 0x8D, 0xE0)]


def gradient_strip(w, h=16):
    strip = Image.new("RGB", (w, h))
    px = strip.load()
    n = len(BRAND)
    for x in range(w):
        t = x / max(w - 1, 1) * (n - 1)
        i = min(int(t), n - 2)
        f = t - i
        c = tuple(int(BRAND[i][k] + (BRAND[i + 1][k] - BRAND[i][k]) * f) for k in range(3))
        for y in range(h):
            px[x, y] = c
    return strip


def focal_cover(img, tw, th, fx, fy):
    """Crop to target aspect around the focal point, then resize."""
    sw, sh = img.size
    target = tw / th
    src_aspect = sw / sh
    if src_aspect > target:  # too wide: crop width
        cw = int(sh * target)
        ch = sh
    else:  # too tall: crop height
        cw = sw
        ch = int(sw / target)
    cx = int(fx * sw)
    cy = int(fy * sh)
    x0 = max(0, min(sw - cw, cx - cw // 2))
    y0 = max(0, min(sh - ch, cy - ch // 2))
    return img.crop((x0, y0, x0 + cw, y0 + ch)).resize((tw, th), Image.LANCZOS)


def prep(path):
    img = Image.open(path).convert("RGB")
    img = ImageEnhance.Color(img).enhance(1.06)
    img = ImageEnhance.Contrast(img).enhance(1.03)
    img = ImageEnhance.Sharpness(img).enhance(1.15)
    return img


for name, (srcfile, (fx, fy)) in POSTS.items():
    src = prep(os.path.join(SRC, srcfile))
    print(name, "source", src.size)
    for plat, (tw, th) in SIZES.items():
        out = focal_cover(src, tw, th, fx, fy)
        w, h = out.size
        out.paste(gradient_strip(w, 16), (0, h - 16))
        dest = os.path.join(BASE, plat, f"{name}.jpg")
        out.save(dest, "JPEG", quality=90)
        print("  ", plat, out.size, os.path.getsize(dest), "bytes")
print("DONE")
