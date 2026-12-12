"""Sample win-back letter that looks handwritten but is printed from a list.

    python email-mockups/letter/build.py

Every letter (the character) gets its own small tilt, size and height, so no two a's match and
no two customers' notes come out the same. Names and dates here are made up.
"""
import math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).parent
ART = HERE.parent / 'confirm' / 'art-v2'
HAND = 'C:/Windows/Fonts/Inkfree.ttf'
INK, GREEN = (24, 42, 110), (0, 133, 62)

def write(im, text, x, y, size, seed, ink=INK, tilt=0.0, z=1):
    """One line of handwriting, starting at x on baseline y. z = zoom, for print. Returns where it ended."""
    r = random.Random(seed)
    f = ImageFont.truetype(HAND, size * 2)
    phase, start = r.uniform(0, 6.28), x
    for ch in text:
        if ch == ' ':
            x += size * r.uniform(0.27, 0.37)
            continue
        k = r.uniform(0.95, 1.05)
        g = Image.new('L', (size * 4, size * 4), 0)
        ImageDraw.Draw(g).text((size, size * 2.6), ch, font=f, anchor='ls', fill=255, stroke_width=max(1, size // 34))
        g = g.rotate(r.uniform(-2.6, 2.6), resample=Image.BICUBIC, center=(size * 1.5, size * 2))
        g = g.resize((round(size * 2 * k), round(size * 2 * k)), Image.LANCZOS)
        g = g.point(lambda v, a=r.uniform(0.84, 1.0): int(v * a))
        base = y + tilt * (x - start) + z * (1.5 * math.sin((x - start) / (130 * z) + phase) + r.uniform(-1.1, 1.1))
        im.paste(Image.new('RGB', g.size, ink), (round(x - size * 0.5 * k), round(base - size * 1.3 * k)), g)
        x += f.getlength(ch) / 2 * k + z * r.uniform(-0.5, 0.7)
    return x

def paper(w, h, colour, seed):
    im = Image.new('RGB', (w, h), colour)
    noise = Image.effect_noise((w, h), 9).convert('L')
    return Image.blend(im, Image.merge('RGB', [noise] * 3), 0.035)

def logo(w):
    im = Image.open(ART / 'logo-stacked.png').convert('RGBA')
    im = im.crop(im.getbbox())
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)

def note(name, when, what, hope, seed, z=1, blank=False):
    """blank = plain white behind the ink, for printing on real paper."""
    W, H = round(760 * z), round(1010 * z)
    im = Image.new('RGB', (W, H), 'white') if blank else paper(W, H, (255, 252, 243), seed)
    lg = logo(round(190 * z))
    im.paste(lg, ((W - lg.width) // 2, round(34 * z)), lg)
    y, n = 232 * z, 0
    lines = [f'Hi {name},', None, f'You booked {what} with us', f'back in {when}. Thank you!', hope, None,
             'If the junk has crept back in,', "here's 10% off your next one.", 'Just mention this note', 'when you call 705-333-7767.', None,
             'Thanks again,', "The crew at Jeff's Junk", None, "P.S. The air freshener's on us.", "We know what junk smells like!"]
    for ln in lines:
        if ln is None:
            y += 21 * z; continue
        n += 1
        write(im, ln, (70 + random.Random(seed * 50 + n).uniform(-4, 5)) * z, y, round(39 * z), seed * 100 + n,
              tilt=random.Random(seed + n).uniform(-0.010, 0.004), z=z)
        y += 49 * z
    d = ImageDraw.Draw(im)
    d.text((W / 2, H - 27 * z), "Don't want mail from us? Call 705-333-7767 and we'll take you off the list.", font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf', round(15 * z)), anchor='ms', fill=(120, 124, 118))
    return im

def envelope():
    W, H = 700, 400
    im = paper(W, H, (250, 247, 238), 9)
    write(im, "Jeff's Junk", 32, 58, 25, 31); write(im, '92 Davidson St, Unit 2, Barrie', 32, 90, 25, 32)
    for i, t in enumerate(('Dave Sample', '123 Example Street', 'Barrie, ON')):
        write(im, t, 235 + i * 5, 218 + i * 52, 42, 40 + i)
    d = ImageDraw.Draw(im)
    d.rectangle((W - 118, 26, W - 30, 134), outline=(150, 150, 145), width=2)
    d.multiline_text((W - 74, 80), 'real\nstamp', font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 19), anchor='mm', align='center', fill=(130, 130, 125))
    return im

def freshener():
    """A flat paper air freshener cut around the truck from the logo."""
    src = Image.open(ART / 'logo-stacked.png').convert('RGBA')
    src = src.crop(src.getbbox())
    a = src.getchannel('A')
    rows = [a.crop((0, y, src.width, y + 1)).getbbox() for y in range(src.height)]
    end = next(y for y in range(int(src.height * 0.2), src.height) if rows[y] is None)   # the gap under the truck
    t = src.crop((0, 0, src.width, end)); t = t.crop(t.getbbox())
    t = t.resize((330, round(t.height * 330 / t.width)), Image.LANCZOS)
    W, H = 420, t.height + 250
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.arc((W // 2 - 34, 4, W // 2 + 34, 150), 0, 360, fill=(235, 235, 230, 255), width=5)
    d.rounded_rectangle((10, 92, W - 10, H - 8), radius=46, fill=GREEN + (255,), outline=(255, 255, 255, 255), width=9)
    d.ellipse((W // 2 - 13, 108, W // 2 + 13, 134), fill=(60, 45, 36, 255))
    im.alpha_composite(t, ((W - t.width) // 2, 146))
    d.text((W / 2, H - 40), 'WE HAUL IT ALL', font=ImageFont.truetype(str(HERE.parent / 'confirm/fonts/Anton-Regular.ttf'), 46), anchor='ms', fill=(255, 255, 255, 255))
    return im

def lay(scene, obj, x, y, angle):
    obj = obj.convert('RGBA').rotate(angle, expand=True, resample=Image.BICUBIC)
    sh = Image.new('L', scene.size, 0)
    sh.paste(obj.getchannel('A').point(lambda v: v * 120 // 255), (x + 9, y + 15))
    scene.paste(Image.new('RGB', scene.size, (20, 12, 8)), (0, 0), sh.filter(ImageFilter.GaussianBlur(13)))
    scene.paste(obj, (x, y), obj)

def table(w, h):
    """A plain dark wood table top."""
    r, im = random.Random(2), Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    for i, y in enumerate(range(0, h, 190)):
        b = r.uniform(0.9, 1.08)
        d.rectangle((0, y, w, y + 190), fill=tuple(int(c * b) for c in (112, 78, 54)))
        for _ in range(46):
            yy, s = y + r.uniform(0, 190), r.uniform(0.84, 1.1)
            pts = [(x, yy + 3 * math.sin(x / 260 + i + yy)) for x in range(0, w + 20, 20)]
            d.line(pts, fill=tuple(int(c * b * s) for c in (112, 78, 54)), width=r.choice((1, 1, 2, 3)))
        d.line((0, y, w, y), fill=(62, 41, 28), width=3)
    return im.filter(ImageFilter.GaussianBlur(0.7))

def print_sheet(people):
    """Letter paper on its side at 300 dpi, two notes to a sheet: print in colour, cut down the middle."""
    page = Image.new('RGB', (3300, 2550), 'white')
    for i, who in enumerate(people):
        n = note(*who, z=2.1, blank=True)
        page.paste(n, (i * 1650 + (1650 - n.width) // 2, (2550 - n.height) // 2))
    ImageDraw.Draw(page).line((1650, 0, 1650, 60), fill=(190, 190, 190), width=2)      # cut marks
    ImageDraw.Draw(page).line((1650, 2490, 1650, 2550), fill=(190, 190, 190), width=2)
    return page

if __name__ == '__main__':
    a = note('Dave', 'June 2020', 'a bin', 'We hope the garage stayed clean.', 1)
    b = note('Karen', 'May 2022', 'a junk pick-up', 'We hope the basement stayed clear.', 2)
    a.save(HERE / 'letter-dave.png'); b.save(HERE / 'letter-karen.png')
    sheets = [print_sheet([('Dave', 'June 2020', 'a bin', 'We hope the garage stayed clean.', 1),
                           ('Karen', 'May 2022', 'a junk pick-up', 'We hope the basement stayed clear.', 2)]),
              print_sheet([('Mike', 'August 2021', 'a bin', 'We hope the reno turned out great.', 3),
                           ('Linda', 'October 2019', 'a bin', 'We hope the garage stayed clean.', 4)])]
    sheets[0].save(HERE / 'print-test.pdf', save_all=True, append_images=sheets[1:], resolution=300, quality=95)
    sheets[0].resize((1650, 1275), Image.LANCZOS).save(HERE.parent / 'letter' / 'print-test-page1.png')
    s = table(2060, 1500)
    lay(s, envelope(), 90, 1060, 3)
    lay(s, a, 70, 40, 1.6)
    lay(s, b, 1130, 70, -2.2)
    lay(s, freshener(), 1000, 1000, -9)
    s.save(HERE / 'letter-sample.png')
