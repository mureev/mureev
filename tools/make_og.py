#!/usr/bin/env python3
"""Run python3 tools/make_og.py with Pillow from the repository root.

The published card uses Menlo Bold. DejaVu Sans Mono Bold is a portable
fallback for previews. Keep the name and role inside the central square.
"""
from math import sin
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

BG = "#081514"
ROWS = (
    ".CCCCC.MM...MM",
    "CC.....MMM.MMM",
    "CC.....MMMMMMM",
    "CC.....MM.M.MM",
    "CC.....MM...MM",
    "CC.....MM...MM",
    "CC.....MM...MM",
    ".CCCCC.MM...MM",
)
INK = ("#edffff", "#83eaff", "#609bff", "#9381ff",
       "#fff9ec", "#ff96c6", "#ff5fb8", "#ff95dc")


def pixels():
    for y, row in enumerate(ROWS, 4):
        for x, cell in enumerate(row, 1):
            if cell != ".":
                yield x, y, INK[y - 4]


def font(size):
    menlo = Path("/System/Library/Fonts/Menlo.ttc")
    if menlo.exists():
        return ImageFont.truetype(str(menlo), size, index=1)
    return ImageFont.truetype("DejaVuSansMono-Bold.ttf", size)


def card():
    image = Image.new("RGB", (1200, 630), BG)
    draw = ImageDraw.Draw(image)
    for x in range(20, 1200, 40):
        for y in range(20, 630, 40):
            if abs(x - 600) > 310:
                draw.point((x, y), "#83a79a")
    for x, y, color in pixels():
        left = 600 + (x - 8) * 16 + (12 - y) * 3 - 12
        top = 60 + (y - 4) * 14
        draw.rectangle((left + 6, top + 9, left + 21, top + 22), "#593083")
        draw.rectangle((left, top, left + 15, top + 12), color)
    for x in range(0, 1200, 5):
        for i, ink in enumerate(("#503193", "#a14cd5", "#fc56ac", "#ff987e", "#ffda7c", "#fffed4")):
            y = 520 + 48 * sin(x / 110 + i * 0.45) + i * 6
            draw.rectangle((x, y, x + 2, y + 3), ink)
    for label, y, size, color in (
        ("Constantine", 263, 76, "#edffff"),
        ("Mureev", 348, 76, "#edffff"),
        ("Engineering Leader", 444, 40, "#74f6c1"),
    ):
        draw.text((600, y), label, font=font(size), fill=color, anchor="mm")
    return image


if __name__ == "__main__":
    card().save("content/assets/og.png", optimize=True)
