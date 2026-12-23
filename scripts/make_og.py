"""Generate the AEGIS-SAR Open Graph share image (1200x630, tactical dark)."""

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
BG = (2, 6, 23)        # slate-950
PANEL = (15, 23, 42)   # slate-900
LINE = (30, 41, 59)    # slate-800
CYAN = (34, 211, 238)
EMERALD = (52, 211, 153)
INK = (241, 245, 249)
INK2 = (148, 163, 184)

img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)

# faint grid
for x in range(0, W, 60):
    d.line([(x, 0), (x, H)], fill=(15, 23, 42), width=1)
for y in range(0, H, 60):
    d.line([(0, y), (W, y)], fill=(15, 23, 42), width=1)

# left radar mark
cx, cy = 200, 300
for r, col in [(150, (21, 94, 117)), (100, (14, 118, 144)), (52, CYAN)]:
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=4)
d.line([(cx, cy), (cx + 105, cy - 105)], fill=CYAN, width=6)
d.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill=CYAN)
d.ellipse([cx + 52, cy - 58, cx + 72, cy - 38], fill=EMERALD)  # detection blip

try:
    f_title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 64)
    f_mono = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 26)
    f_mono_b = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 30)
    f_small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 22)
except OSError:
    f_title = f_mono = f_mono_b = f_small = ImageFont.load_default()

TX = 430
d.text((TX, 210), "AEGIS-SAR", font=f_title, fill=INK)
d.text((TX, 300), "// DUAL-BAND L+S FOPEN TIP-AND-CUE", font=f_mono_b, fill=CYAN)
d.text((TX, 355), "Deterministic physics kernel · 5-gate confounder control", font=f_mono, fill=INK2)
d.text((TX, 392), "Persisted runs · AI Agent Handoff Pack exports", font=f_mono, fill=INK2)

# bottom chips
chips = [
    ("NISAR L-BAND · ASF L2-GCOV (P05036)", 430),
    ("ISRO S-BAND · BHOONIDHI L2-S-GCOV (P00500)", 430 + 480),
]
d.rounded_rectangle([430, 500, 430 + 440, 556], radius=12, fill=PANEL, outline=(30, 41, 59), width=2)
d.rounded_rectangle([900, 500, 900 + 470, 556], radius=12, fill=PANEL, outline=(30, 41, 59), width=2)
d.text((452, 514), "NISAR L-BAND · ASF L2-GCOV P05036", font=f_small, fill=INK2)
d.text((922, 514), "ISRO S-BAND · BHOONIDHI L2-S-GCOV P00500", font=f_small, fill=INK2)

# top status line
d.ellipse([60, 60, 76, 76], fill=EMERALD)
d.text((92, 58), "JOINT_OBSERVATION=TRUE · 20m UTM · ENGINE v3.0.0", font=f_small, fill=INK2)
d.line([(60, 110), (1140, 110)], fill=LINE, width=2)

img.save("/home/z/my-project/aegis-sar/public/og.png", optimize=True)
print("og.png written", img.size)
