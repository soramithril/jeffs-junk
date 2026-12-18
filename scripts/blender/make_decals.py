# Draws the truck sign-writing as transparent PNGs for the Blender truck (Jake, 2026-12-18).
# Run with the normal Python (needs Pillow): python scripts/blender/make_decals.py OUTDIR
# Layout copies the real bin sides: logo + BIN RENTAL on the left panel,
# JEFF'S JUNK.ca / & JUNK REMOVAL / phone on the right panel. Door: small logo + phone.
import sys, os
from PIL import Image, ImageDraw, ImageFont

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
here = os.path.dirname(os.path.abspath(__file__))
logo = Image.open(os.path.join(here, '..', '..', 'assets', 'jeffs-junk-logo.png')).convert('RGBA')
BIG = 'C:/Windows/Fonts/COOPBL.TTF'
WHITE = (255, 255, 255, 255)

def text(d, xy, s, size, anchor='mm'):
    d.text(xy, s, font=ImageFont.truetype(BIG, size), fill=WHITE, anchor=anchor)

def paste_logo(img, cx, cy, w):
    h = round(logo.height * w / logo.width)
    lg = logo.resize((w, h), Image.LANCZOS)
    img.alpha_composite(lg, (round(cx - w / 2), round(cy - h / 2)))
    return h

# Bin side: 2048 x 768, both panels.
side = Image.new('RGBA', (2048, 768), (0, 0, 0, 0))
d = ImageDraw.Draw(side)
lh = paste_logo(side, 470, 300, 720)
text(d, (470, 300 + lh / 2 + 90), 'BIN RENTAL', 112)
text(d, (1590, 190), "JEFF'S", 190)
text(d, (1590, 375), 'JUNK.ca', 190)
text(d, (1590, 530), '& JUNK REMOVAL', 80)
text(d, (1590, 660), '705-333-7767', 96)
side.save(os.path.join(out, 'decal_bin_side.png'))

# Cab door: 1024 x 640.
door = Image.new('RGBA', (1024, 640), (0, 0, 0, 0))
d = ImageDraw.Draw(door)
paste_logo(door, 512, 250, 820)
text(d, (512, 560), '705-333-7767', 118)
door.save(os.path.join(out, 'decal_door.png'))
print('decals written to', out)
