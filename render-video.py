#!/usr/bin/env python3
"""Render a terminal-style mp4 from flow-log.txt (Cantina #1131 evidence video).
Authored 2026-12-09. Usage: python3 render-video.py [logfile] [outfile]
Reveals log lines progressively in a terminal window; final frame holds 4s.
"""
import sys, os, textwrap
from PIL import Image, ImageDraw, ImageFont

LOG = sys.argv[1] if len(sys.argv) > 1 else "flow-log.txt"
OUT = sys.argv[2] if len(sys.argv) > 2 else "devnet-flow.mp4"
W, H = 1280, 720
BG = (18, 18, 24); FG = (220, 220, 220); DIM = (140, 140, 150); ACCENT = (120, 220, 160)
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 17)
LH = 23; X0, Y0 = 24, 56; MAXLINES = (H - Y0 - 20) // LH; WRAP = 118

raw = open(LOG).read().splitlines()
lines = []
for ln in raw:
    lines.extend(textwrap.wrap(ln, WRAP) or [""])

os.makedirs("frames", exist_ok=True)
def frame(visible, path):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 40], fill=(32, 32, 42))
    d.text((16, 11), "Cantina #1131 — PumpSwap boost_buy_and_burn Devnet flow", font=FONT, fill=ACCENT)
    start = max(0, len(visible) - MAXLINES)
    for i, ln in enumerate(visible[start:]):
        color = ACCENT if ln.startswith("STEP") or "VERDICT" in ln else FG
        if ln.startswith("[") and "sig=" in ln: color = (170, 210, 255)
        d.text((X0, Y0 + i * LH), ln, font=FONT, fill=color)
    img.save(path)

# reveal in chunks of 3 lines per frame at 5fps -> ~0.6s per chunk
paths = []
n = 0
for i in range(0, len(lines) + 1, 3):
    p = f"frames/f{n:05d}.png"; frame(lines[:i], p); paths.append(p); n += 1
for _ in range(20):  # hold final frame 4s
    p = f"frames/f{n:05d}.png"; frame(lines, p); paths.append(p); n += 1

with open("frames/list.txt", "w") as f:
    for p in paths: f.write(f"file '{os.path.basename(p)}'\nduration 0.2\n")
    f.write(f"file '{os.path.basename(paths[-1])}'\n")
os.system(f"ffmpeg -y -f concat -safe 0 -i frames/list.txt -vf 'fps=5,format=yuv420p' -c:v libx264 -preset medium -crf 20 {OUT} >/dev/null 2>&1")
print(f"wrote {OUT} from {len(lines)} lines, {len(paths)} frames")
