"""Builds the five Jeff's Junk bin drop-off confirmation email mockups (A-E).

Run from anywhere:  python3 email-mockups/confirm/build.py
Needs: Pillow, git, and the branch origin/review-email-art fetched
(git fetch origin review-email-art). Writes A/ .. E/ next to this file, each with
its pictures, email.html (pictures as cid:attN, for sending), preview.html
(pictures as files, for a browser), email.txt (plain-text version) and
manifest.json (subject + the attachments in cid order).

Headlines and art are pictures. Names, dates and rules stay live text.
"""
import json, math, shutil, subprocess, html
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
FONTS = HERE / 'fonts'
S = 2                       # pictures are drawn at 2x for sharp phone screens
W = 600                     # email width in CSS pixels
WW = W * S

# ---------------------------------------------------------------- the facts
F = dict(
    name='Sarah', bin_size='14 yard', drop_day='Monday', drop_date='Dec 14',
    drop_full='Mon Dec 14', pick_day='Monday', pick_date='Dec 21', pick_full='Mon Dec 21',
    duration='7 days', address='48 Maple Grove Crescent, Innisfil', side='Left side',
    phone='705-333-7767',
)
NO_LIST = ['Hazardous Waste', 'Medical Waste', 'Tires', 'Propane Tanks', 'Paints, Liquid or Solvents']

# ---------------------------------------------------------------- art + fonts
def art(src):
    """'review:NAME' = assets/email/NAME on the review-email-art branch; else a repo path."""
    if src.startswith('review:'):
        blob = subprocess.run(['git', '-C', str(REPO), 'show', 'origin/review-email-art:assets/email/' + src[7:]],
                              capture_output=True, check=True).stdout
        return Image.open(BytesIO(blob)).convert('RGBA')
    return Image.open(REPO / src).convert('RGBA')

def v2(name):
    """The ChatGPT redraws of 2026-12-11 (see CHATGPT-PROMPTS.md)."""
    return art(f'email-mockups/confirm/art-v2/{name}')

def trim(im, thresh=12):
    return im.crop(im.getchannel('A').point(lambda a: 255 if a > thresh else 0).getbbox())

def trim_white(im, thresh=10):
    """Crops a picture shot on plain white down to the product and its shadow."""
    diff = ImageChops.difference(im.convert('RGB'), Image.new('RGB', im.size, (255, 255, 255)))
    return im.crop(diff.convert('L').point(lambda v: 255 if v > thresh else 0).getbbox())

def rounded(im, radius, bg):
    """Rounds a photo's corners onto a flat background colour (no transparency in email)."""
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=radius, fill=255)
    out = Image.new('RGBA', im.size, rgba(bg))
    out.paste(im, (0, 0), m)
    return out

def driveway(width_css, bg, radius=0):
    """The hero photo: the green bin on the left side of a driveway (3:2)."""
    im = fit_width(v2('driveway-day.png'), width_css * S)
    return rounded(im, radius * S, bg) if radius else im

def truck_on_white(width_css):
    """The fixed Hino with the green bin, on its own white studio floor, for white sections."""
    t = trim_white(v2('truck-34.png')).convert('RGB').point(lambda v: 255 if v >= 248 else v)  # studio white -> page white
    t = fit_width(t.convert('RGBA'), width_css * S)
    im = Image.new('RGBA', (WW, t.height + 20 * S), (255, 255, 255, 255))
    im.alpha_composite(t, ((WW - t.width) // 2, 0))
    return im

def font(name, px):
    path = {'anton': FONTS / 'Anton-Regular.ttf', 'bebas': FONTS / 'BebasNeue-Regular.ttf',
            'archivo': FONTS / 'ArchivoBlack-Regular.ttf', 'caprasimo': FONTS / 'Caprasimo-Regular.ttf',
            'inter': '/usr/share/fonts/opentype/inter/Inter-Black.otf'}[name]
    return ImageFont.truetype(str(path), px)

def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def rgba(h, a=255):
    return hexrgb(h) + (a,)

def fit_width(im, w):
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)

def pickup():
    """The 3D white pickup with the JEFF'S JUNK sign, without the file's own floor shadow
    (grey and speckly on dark backgrounds): under the body only solid pixels stay."""
    im = art('assets/tv-truck.png').crop((0, 0, 1250, PICKUP_TYRES))
    a = im.getchannel('A')
    floor = a.crop((0, PICKUP_BODY, im.width, im.height)).point(lambda v: 255 if v >= 235 else 0)
    a.paste(floor, (0, PICKUP_BODY))
    im.putalpha(a)
    return trim(im)

def shadow_ellipse(size, box, alpha=110, blur=28):
    sh = Image.new('L', size, 0)
    ImageDraw.Draw(sh).ellipse(box, fill=alpha)
    return sh.filter(ImageFilter.GaussianBlur(blur))

def paste_with_shadow(canvas, obj, x, y, shadow_alpha=110, shadow_h=0.12, colour=(0, 0, 0)):
    sh_h = int(obj.height * shadow_h)
    box = (x + obj.width * 0.06, y + obj.height - sh_h * 0.7, x + obj.width * 0.94, y + obj.height + sh_h * 0.5)
    m = shadow_ellipse(canvas.size, box, shadow_alpha)
    canvas.paste(Image.new('RGBA', canvas.size, colour + (255,)), (0, 0), m)
    canvas.alpha_composite(obj, (int(x), int(y)))

# ---------------------------------------------------------------- headlines
def parse(line):
    """'YOUR BIN IS *BOOKED!*' -> [('YOUR BIN IS ', False), ('BOOKED!', True)]"""
    parts, hl = [], False
    for i, chunk in enumerate(line.split('*')):
        if chunk:
            parts.append((chunk, hl))
        hl = not hl
    return parts

def headline(lines, fnt, fg, width=WW, align='center', pad=48 * S, gap=1.0, hl=None, bg=None, top=0, bottom=0):
    """Draws headline lines. hl = dict(fg=, bg=None, pad=, radius=, fill=None, underline=None).
    Returns (image RGBA, info) where info has 'mask' (L, area of the highlighted word) and
    'underlines' (list of (x0, x1, y, thickness)) so animations can redraw parts."""
    hl = hl or {}
    asc = -fnt.getbbox('H', anchor='ls')[1]          # cap height
    lh = int(fnt.size * gap)
    h = top + lh * (len(lines) - 1) + asc + bottom + int(fnt.size * 0.28)
    im = Image.new('RGBA', (width, h), rgba(bg) if bg else (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    mask = Image.new('L', im.size, 0)
    md = ImageDraw.Draw(mask)
    unders = []
    for i, line in enumerate(lines):
        segs = parse(line)
        room = hl.get('pad', 14 * S) if hl.get('bg') else 0      # keeps a box off its neighbours
        total = sum(fnt.getlength(t) + (2 * room if is_hl else 0) for t, is_hl in segs)
        x = {'center': (width - total) / 2, 'left': pad}[align]
        base = top + asc + lh * i
        for text, is_hl in segs:
            if is_hl:
                x += room
            w = fnt.getlength(text)
            t_strip = text.strip()
            lead = fnt.getlength(text[:len(text) - len(text.lstrip())])
            wx, ww = x + lead, fnt.getlength(t_strip)
            if is_hl and hl.get('bg'):
                p = hl.get('pad', 14 * S)
                box = (wx - p, base - asc - p, wx + ww + p, base + p)
                d.rounded_rectangle(box, radius=hl.get('radius', 10 * S), fill=rgba(hl['bg']))
                md.rounded_rectangle(box, radius=hl.get('radius', 10 * S), fill=255)
            if is_hl and hl.get('underline'):
                th = hl.get('u_th', 14 * S)
                unders.append((wx, wx + ww, base + hl.get('u_off', 16 * S), th))
                d.rounded_rectangle((wx, base + hl.get('u_off', 16 * S), wx + ww, base + hl.get('u_off', 16 * S) + th),
                                    radius=th // 2, fill=rgba(hl['underline']))
            colour = hl.get('fg', fg) if is_hl else fg
            if is_hl and hl.get('fill'):
                tm = Image.new('L', im.size, 0)
                ImageDraw.Draw(tm).text((x, base), text, font=fnt, anchor='ls', fill=255)
                grad = vertical_gradient(im.size, hl['fill'], base - asc, base)
                im.paste(grad, (0, 0), tm)
                if not hl.get('bg'):
                    mask.paste(255, (0, 0), tm)
            else:
                d.text((x, base), text, font=fnt, anchor='ls', fill=rgba(colour))
                if is_hl and not hl.get('bg'):
                    ImageDraw.Draw(mask).text((x, base), text, font=fnt, anchor='ls', fill=255)
            x += w + (room if is_hl else 0)
    return im, {'mask': mask, 'underlines': unders}

def vertical_gradient(size, stops, y0, y1):
    """stops: list of hex colours spread evenly from y0 to y1."""
    g = Image.new('RGBA', size)
    px = g.load()
    cols = [hexrgb(c) for c in stops]
    for y in range(size[1]):
        t = min(max((y - y0) / max(y1 - y0, 1), 0), 1) * (len(cols) - 1)
        i = min(int(t), len(cols) - 2); f = t - i
        c = tuple(int(cols[i][k] + (cols[i + 1][k] - cols[i][k]) * f) for k in range(3)) + (255,)
        for x in range(size[0]):
            px[x, y] = c
    return g

# ---------------------------------------------------------------- GIF motion
def save_gif(frames, durations, path, bg, colors=160):
    """One shared palette for every frame, so the first frame (the still that Outlook
    shows) and the moving frames match exactly. The palette entry nearest the background
    is set to the exact background colour, so the GIF blends into its table cell."""
    rgb = [f.convert('RGB') for f in frames]
    strip = Image.new('RGB', (rgb[0].width, rgb[0].height * len(rgb)))
    for i, f in enumerate(rgb):
        strip.paste(f, (0, i * f.height))
    pal = strip.quantize(colors=colors, method=Image.Quantize.MEDIANCUT)
    target = hexrgb(bg)
    entries = pal.getpalette()[:colors * 3]
    for i in range(colors):                      # every near-background shade becomes the exact one
        if sum((entries[i * 3 + k] - target[k]) ** 2 for k in range(3)) < 150:
            entries[i * 3:i * 3 + 3] = list(target)
    pal.putpalette(entries)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in rgb]
    q[0].save(path, save_all=True, append_images=q[1:], duration=durations, loop=0, optimize=True, disposal=1)

def shine_frames(base, mask, n=12, band=70 * S, colour=(255, 255, 255), strength=150):
    """Frame 0 is the clean still; then a soft diagonal shine sweeps across the masked area."""
    bb = mask.getbbox()
    frames = [base]
    for k in range(n):
        cx = bb[0] - band + (bb[2] - bb[0] + 2 * band) * (k + 1) / (n + 1)
        layer = Image.new('L', base.size, 0)
        ImageDraw.Draw(layer).polygon([(cx - band / 2, bb[3]), (cx + band / 6, bb[3]),
                                       (cx + band / 2 + band * 0.6, bb[1]), (cx - band / 6 + band * 0.6, bb[1])],
                                      fill=strength)
        layer = ImageChops.multiply(layer.filter(ImageFilter.GaussianBlur(6 * S)), mask)
        f = base.copy()
        f.paste(Image.new('RGBA', f.size, colour + (255,)), (0, 0), layer)
        frames.append(f)
    frames.append(base)
    return frames, [2400] + [45] * n + [200]

# ---------------------------------------------------------------- shared pictures
def stacked_logo(width_css=230, on_dark=True):
    """The new website's logo (truck, Jeff's Junk, "We haul it all"). On dark backgrounds the
    words go white and the truck keeps its colours; on light ones nothing is changed."""
    im = v2('logo-stacked.png')
    if on_dark:
        box = (0, 245, im.width, im.height)          # everything under the truck
        words = im.crop(box)
        white = Image.new('RGBA', words.size, (255, 255, 255, 255))
        white.putalpha(words.getchannel('A'))
        im.paste(white, box)
    return fit_width(im, width_css * S)

def logo_pill(width_css=210, border=None):
    logo = trim(art('assets/jeffs-junk-logo.png'))
    w = width_css * S
    h = int(w * 0.44)
    pad = 6 * S
    im = Image.new('RGBA', (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    sh = Image.new('L', im.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle((pad, pad + 3 * S, pad + w, pad + h + 3 * S), radius=h // 2, fill=60)
    im.paste((0, 0, 0, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(4 * S)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((pad, pad, pad + w, pad + h), radius=h // 2, fill=(255, 255, 255, 255),
                        outline=rgba(border) if border else None, width=2 * S if border else 0)
    lg = fit_width(logo, int(w * 0.74))
    if lg.height > h * 0.8:
        lg = lg.resize((int(lg.width * h * 0.8 / lg.height), int(h * 0.8)), Image.LANCZOS)
    im.alpha_composite(lg, (pad + (w - lg.width) // 2, pad + (h - lg.height) // 2))
    return im

def overload_pic(bg, line_col, label_col, label_font):
    """The real 14 yard bin with a dashed FILL LINE level with its top edge."""
    b = trim(art('assets/tv-bin-14.png'))
    b = fit_width(b, 430 * S)
    top_pad = 70 * S
    im = Image.new('RGBA', (W * S, b.height + top_pad + 30 * S), rgba(bg))
    x = (im.width - b.width) // 2
    paste_with_shadow(im, b, x, top_pad, shadow_alpha=70, shadow_h=0.08)
    d = ImageDraw.Draw(im)
    y = top_pad + 2 * S
    for sx in range(40 * S, im.width - 40 * S, 26 * S):
        d.rounded_rectangle((sx, y - 3 * S, sx + 15 * S, y + 3 * S), radius=3 * S, fill=rgba(line_col))
    f = font(label_font, 26 * S)
    txt = 'FILL LINE — NOTHING ABOVE THE TOP'
    d.text((im.width / 2, y - 16 * S), txt, font=f, anchor='ms', fill=rgba(label_col))
    return im

def small_bin(src, bg, width_css=230):
    b = fit_width(trim(art(src)), width_css * S)
    im = Image.new('RGBA', (b.width + 20 * S, b.height + 24 * S), rgba(bg))
    paste_with_shadow(im, b, 10 * S, 8 * S, shadow_alpha=60, shadow_h=0.08)
    return im

def thumbs(bg, width_css=140):
    t = v2('thumbs-up-green.png')
    t = t.crop((0, 0, t.width, int(t.height * 0.78)))
    t = fit_width(trim(t), width_css * S)
    im = Image.new('RGBA', t.size, rgba(bg))
    im.alpha_composite(t)
    return im

def ticker(text, bg, fg, star_col, height_css=40):
    """Endless scrolling strip, drawn at 1x to stay light. First frame is a readable still."""
    f = font('bebas', 28)
    unit = Image.new('RGBA', (10, 10))
    pieces = [s.strip() for s in text.split('★') if s.strip()]
    gapw = 18
    widths = [f.getlength(p) for p in pieces]
    starw = 18
    period = int(sum(widths) + len(pieces) * (starw + 2 * gapw))
    h = height_css
    strip = Image.new('RGBA', (period * 3, h), rgba(bg))
    d = ImageDraw.Draw(strip)
    x = 0
    def star(cx, cy, r):
        """A five-point star drawn as a shape, so no font on the machine is needed."""
        pts = [(cx + (r if k % 2 == 0 else r * 0.42) * math.sin(k * math.pi / 5),
                cy - (r if k % 2 == 0 else r * 0.42) * math.cos(k * math.pi / 5)) for k in range(10)]
        d.polygon(pts, fill=rgba(star_col))
    while x < strip.width:
        for p, w in zip(pieces, widths):
            d.text((x, h / 2 + 10), p, font=f, anchor='ls', fill=rgba(fg))
            x += w + gapw
            star(x + starw / 2, h / 2 + 1, 9)
            x += starw + gapw
    step = 4
    n = period // step
    frames = [strip.crop((k * step, 0, k * step + W, h)) for k in range(n)]
    return frames, [1200] + [50] * (n - 1)

# ---------------------------------------------------------------- HTML pieces
class Pics:
    """Saves pictures into the direction's folder and hands out cid numbers in order."""
    def __init__(self, folder):
        self.folder, self.items = folder, []

    def add(self, im, name, fmt='png', quality=86):
        path = self.folder / name
        if fmt == 'jpg':
            im.convert('RGB').save(path, quality=quality, optimize=True, progressive=True)
        elif fmt == 'png':
            im.save(path, optimize=True)
        self.items.append({'file': name, 'mime': {'png': 'image/png', 'jpg': 'image/jpeg', 'gif': 'image/gif'}[fmt]})
        return len(self.items) - 1, im.width // S, im.height // S

    def gif(self, frames, durations, name, bg, colors=160, scale=S):
        save_gif(frames, durations, self.folder / name, bg, colors)
        self.items.append({'file': name, 'mime': 'image/gif'})
        return len(self.items) - 1, frames[0].width // scale, frames[0].height // scale

def img(pic, alt, style=''):
    idx, w, h = pic
    return (f'<img src="cid:att{idx}" width="{w}" height="{h}" alt="{html.escape(alt)}" border="0" '
            f'style="display:block;width:100%;max-width:{w}px;height:auto;margin:0 auto;border:0;{style}">')

def row(inner, bg, pad='0'):
    return f'<tr><td bgcolor="{bg}" align="center" style="padding:{pad};">{inner}</td></tr>\n'

def esc(s):
    return html.escape(s)

def build_body(T, P, pics):
    """Everything under the hero. T = theme colours/fonts, P = picture set."""
    t = T
    o = []
    # greeting
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:30px 32px 8px;font-family:{t['bfont']};color:{t['text']};text-align:{t['talign']};">
<div style="font-family:{t['hfont']};font-size:30px;line-height:36px;font-weight:900;color:{t['head']};">Hi {esc(F['name'])},</div>
<div style="font-size:18px;line-height:27px;padding-top:10px;">This is a confirmation that your <b>{esc(F['bin_size'])} bin</b> will be dropped off on <b>{esc(F['drop_full'])}</b>.</div>
</td></tr></table>''', t['body']))
    # date tiles
    def tile(label, day, date):
        return f'''<td width="48%" valign="top" bgcolor="{t['tile']}" style="border-radius:{t['radius']}px;border:{t['tile_border']};padding:18px 16px 20px;text-align:center;font-family:{t['bfont']};">
<div style="font-size:13px;line-height:16px;letter-spacing:2px;font-weight:700;color:{t['tile_label']};text-transform:uppercase;">{label}</div>
<div style="font-size:16px;line-height:22px;font-weight:700;color:{t['tile_sub']};padding-top:8px;">{day}</div>
<div style="font-family:{t['hfont']};font-size:38px;line-height:44px;font-weight:900;color:{t['tile_value']};">{date}</div></td>'''
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:14px 24px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
{tile(t['drop_label'], F['drop_day'], F['drop_date'])}<td width="4%" style="font-size:0;">&nbsp;</td>{tile(t['pick_label'], F['pick_day'], F['pick_date'])}
</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;"><tr>
<td bgcolor="{t['strip']}" style="border-radius:{t['radius']}px;padding:14px 20px;font-family:{t['bfont']};text-align:center;color:{t['strip_ink']};">
<span style="font-size:14px;letter-spacing:2px;font-weight:700;text-transform:uppercase;">Rental duration</span>&nbsp;&nbsp;
<span style="font-family:{t['hfont']};font-size:24px;font-weight:900;">{esc(F['duration'])}</span></td></tr></table>
</td></tr></table>''', t['body']))
    # address card
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:14px 24px 30px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="{t['card']}" style="border-radius:{t['radius']}px;border:{t['card_border']};padding:20px 22px;font-family:{t['bfont']};color:{t['text']};">
<div style="font-size:13px;letter-spacing:2px;font-weight:700;color:{t['label']};text-transform:uppercase;">Delivery address</div>
<div style="font-size:21px;line-height:28px;font-weight:800;color:{t['head']};padding:4px 0 14px;">{esc(F['address'])}</div>
<div style="font-size:13px;letter-spacing:2px;font-weight:700;color:{t['label']};text-transform:uppercase;">Where the bin goes</div>
<div style="padding:8px 0 12px;"><span style="display:inline-block;background-color:{t['pill']};color:{t['pill_ink']};font-size:17px;font-weight:800;padding:7px 16px;border-radius:30px;">{esc(F['side'])} of the driveway</span></div>
<div style="font-size:16px;line-height:24px;">Please ensure there is adequate space in your driveway ({esc(F['side'].lower())}).</div>
</td></tr></table></td></tr></table>''', t['body']))
    # what can't go in
    o.append(row(img(pics['h_cant'], "What can't go in the bin"), t['sec'], '30px 0 8px'))
    items = ''.join(f'''<tr><td style="padding:0 0 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td bgcolor="{t['item']}" style="border-radius:{t['radius']}px;padding:12px 14px;font-family:{t['bfont']};color:{t['item_ink']};">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="34" height="34" align="center" bgcolor="{t['num']}" style="border-radius:17px;color:{t['num_ink']};font-weight:900;font-size:16px;font-family:{t['bfont']};">{i}</td>
<td style="padding-left:14px;font-size:19px;line-height:24px;font-family:{t['bfont']};color:{t['item_ink']};"><b style="color:{t['no']};">NO</b> {esc(x)}</td></tr></table>
</td></tr></table></td></tr>''' for i, x in enumerate(NO_LIST, 1))
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:8px 24px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{items}</table></td></tr></table>''', t['sec']))
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:8px 24px 30px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="{t['note']}" style="border-radius:{t['radius']}px;padding:18px 18px 10px;font-family:{t['bfont']};color:{t['note_ink']};text-align:center;">
<div style="font-size:19px;line-height:27px;"><b>Dirt and/or concrete</b> are acceptable, <b>but</b> require a special bin <b>(4 yard or 7 yard bins only)</b>.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;"><tr>
<td width="50%" align="center" style="font-family:{t['bfont']};font-size:14px;font-weight:800;letter-spacing:1px;color:{t['note_ink']};">{img(pics['bin4'], '4 yard bin')}4 YARD</td>
<td width="50%" align="center" style="font-family:{t['bfont']};font-size:14px;font-weight:800;letter-spacing:1px;color:{t['note_ink']};">{img(pics['bin7'], '7 yard bin')}7 YARD</td>
</tr></table></td></tr></table></td></tr></table>''', t['sec']))
    # overload
    o.append(row(img(pics['h_over'], "Don't overload the bin"), t['sec2'], '30px 0 0'))
    o.append(row(img(pics['overload'], '14 yard bin with the fill line at the top edge'), t['sec2']))
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:6px 32px 34px;font-family:{t['bfont']};color:{t['sec2_ink']};text-align:center;">
<div style="font-family:{t['hfont']};font-size:24px;line-height:30px;font-weight:900;color:{t['sec2_head']};">Nothing higher than the top of the bin.</div>
<div style="font-size:17px;line-height:26px;padding-top:10px;">Overloading makes it unsafe to secure the bin and its contents during transportation. If bins are overloaded, our drivers may refuse to pick up any unsafe loads, and you may be subject to additional charges.</div>
</td></tr></table>''', t['sec2']))
    # timing
    o.append(row(img(pics['h_time'], 'When we show up'), t['sec3'], '30px 0 4px'))
    if 'time_pic' in pics:
        o.append(row(img(pics['time_pic'], "Jeff's Junk truck with a green bin"), t['sec3'], '10px 0 4px'))
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:6px 24px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="{t['time_card']}" style="border-radius:{t['radius']}px;border:{t['card_border']};padding:22px 22px;font-family:{t['bfont']};color:{t['time_ink']};text-align:center;">
<div style="font-family:{t['hfont']};font-size:44px;line-height:50px;font-weight:900;color:{t['time_big']};">8&nbsp;AM&nbsp;&ndash;&nbsp;8&nbsp;PM</div>
<div style="font-size:17px;line-height:25px;padding-top:8px;">Drops and pick-ups begin as early as 8 AM and can be as late as 8 PM. We do not give specific times for drops or pick-ups &mdash; bin delivery times are subject to driver availability, traffic and weather.</div>
<div style="font-size:18px;line-height:26px;font-weight:800;padding-top:12px;color:{t['time_big']};">Please have your bin ready for pick-up as early as 8 AM.</div>
</td></tr></table></td></tr></table>''', t['sec3']))
    # questions
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:30px 24px;font-family:{t['bfont']};text-align:center;">
<div style="font-size:15px;letter-spacing:2px;font-weight:700;text-transform:uppercase;color:{t['call_label']};">Questions? Call the office</div>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:12px auto 0;"><tr><td bgcolor="{t['call_btn']}" style="border-radius:40px;padding:14px 34px;">
<a href="tel:7053337767" style="font-family:{t['hfont']};font-size:34px;line-height:40px;font-weight:900;color:{t['call_ink']};text-decoration:none;">{F['phone']}</a></td></tr></table>
</td></tr></table>''', t['call_bg']))
    # sign-off (its own colours where the body is dark, so the green glove never sits on green)
    s_bg, s_text, s_head = t.get('sign', t['body']), t.get('sign_text', t['text']), t.get('sign_head', t['head'])
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="padding:26px 10px 26px 32px;font-family:{t['bfont']};color:{s_text};">
<div style="font-size:18px;line-height:26px;">Thank you for choosing Jeff&rsquo;s Junk!</div>
<div style="font-family:{t['hfont']};font-size:24px;line-height:30px;font-weight:900;color:{s_head};padding-top:6px;">From everyone at Jeff&rsquo;s&nbsp;Junk</div></td>
<td width="140" valign="bottom" style="padding:16px 20px 0 0;">{img(pics['thumbs'], 'Thumbs up')}</td></tr></table>''', s_bg))
    # footer
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:26px 24px 30px;font-family:{t['bfont']};color:{t['foot_ink']};font-size:14px;line-height:22px;text-align:center;">
<div style="width:150px;margin:0 auto 12px;">{img(pics['logo_small'], "Jeff's Junk")}</div>
<b>Jeff&rsquo;s Junk</b> &middot; Bin rentals and junk removal<br>92 Davidson Street, Unit 2, Barrie, ON<br>
<span style="color:{t['foot_ink']};">{F['phone']}</span> &middot; <a href="https://jeffsjunk.ca" style="color:{t['foot_link']};text-decoration:underline;">jeffsjunk.ca</a>
</td></tr></table>''', t['foot']))
    return ''.join(o)

def page(T, hero_rows, body, title, extra_top='', extra_bottom=''):
    pre = (f"{F['bin_size'].capitalize()} bin · Drop-off {F['drop_full']} · Pick-up {F['pick_full']} · "
           f"Rental duration {F['duration']}")
    return f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>{esc(title)}</title></head>
<body style="margin:0;padding:0;" bgcolor="{T['outer']}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">{esc(pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="{T['outer']}"><tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;" bgcolor="{T['body']}">
{extra_top}{hero_rows}{body}{extra_bottom}</table>
</td></tr></table></body></html>
'''

def plain_text():
    no = '\n'.join(f'{i}. NO {x}' for i, x in enumerate(NO_LIST, 1))
    return f'''Hi {F['name']},

This is a confirmation that your {F['bin_size']} bin will be dropped off on {F['drop_full']}.

Delivery address: {F['address']}
Rental duration: {F['duration']}
Scheduled pick-up: {F['pick_full']}

Please ensure there is adequate space in your driveway ({F['side'].lower()}).

MATERIALS THAT CAN'T GO IN THE BIN
{no}
Dirt and/or concrete are acceptable, but require a special bin (4 yard or 7 yard bins only).

DO NOT OVERLOAD THE BIN
Please don't load material higher than the top of the bin. Overloading makes it unsafe to secure the bin and its contents during transportation. If bins are overloaded, our drivers may refuse to pick up any unsafe loads, and you may be subject to additional charges.

TIMING
Bin delivery times are subject to driver availability, traffic and weather. We do not give specific times for drops or pick-ups. Drops and pick-ups begin as early as 8 AM and can be as late as 8 PM, so please have your bin ready for pick-up as early as 8 AM.

Questions? Call the office at {F['phone']}.

Thank you for choosing Jeff's Junk!
From everyone at Jeff's Junk

Jeff's Junk - Bin rentals and junk removal
92 Davidson Street, Unit 2, Barrie, ON
jeffsjunk.ca
'''

# ---------------------------------------------------------------- the five directions
STACK_BLACK = "'Arial Black','Helvetica Neue',Arial,sans-serif"
STACK_BODY = "Arial,'Helvetica Neue',Helvetica,sans-serif"
GREEN, GREEN_DK = '#00853E', '#006B31'
PICKUP_BODY, PICKUP_TYRES = 600, 700   # rows in assets/tv-truck.png: bottom of the body, under the tyres

def section_headers(P, fnt_name, px, fg, hl, words=None, over_fg=None, over_hl=None):
    """The three section titles. over_fg: title colour for the overload section when it
    sits on a different colour block from the other two."""
    words = words or ["WHAT *CAN’T* GO IN", "DON’T *OVERLOAD* IT", 'WHEN WE *SHOW UP*']
    out = {}
    for key, text in zip(['h_cant', 'h_over', 'h_time'], words):
        colour = over_fg if key == 'h_over' and over_fg else fg
        style = over_hl if key == 'h_over' and over_hl else hl
        im, _ = headline([text], font(fnt_name, px * S), colour, hl=style, top=18 * S, bottom=8 * S)
        out[key] = P.add(im, key + '.png')
    return out

def shared(P, T):
    pics = {}
    pics['bin4'] = P.add(small_bin('assets/bin-4yd.png', T['note']), 'bin-4yd.jpg', 'jpg')
    pics['bin7'] = P.add(small_bin('assets/bin-7yd.png', T['note']), 'bin-7yd.jpg', 'jpg')
    pics['overload'] = P.add(overload_pic(T['sec2'], T['fill_line'], T['fill_label'], T['fill_font']), 'overload.jpg', 'jpg')
    pics['thumbs'] = P.add(thumbs(T.get('sign', T['body'])), 'thumbs.jpg', 'jpg')
    return pics

def base_theme(**kw):
    t = dict(talign='left', radius=18, bfont=STACK_BODY, hfont=STACK_BLACK,
             drop_label='Drop-off', pick_label='Pick-up', fill_font='archivo')
    t.update(kw)
    return t

FOREST = '#0E3A24'          # deep brand green, the dark background for B
YELLOW = '#FFD84A'          # highlight only: behind or on words, never a background

def stage(obj, width_css, bg, top=8, bottom=30, shadow=(20, 45, 30), shadow_alpha=95):
    """A product cut-out on a plain light stage, so green trucks and bins never sit on green."""
    obj = fit_width(obj, width_css * S)
    im = Image.new('RGBA', (WW, obj.height + (top + bottom) * S), rgba(bg))
    paste_with_shadow(im, obj, (WW - obj.width) // 2, top * S, shadow_alpha=shadow_alpha, colour=shadow)
    return im

def bin14():
    return trim(art('assets/tv-bin-14.png'))

# ---- A: bold green, chunky Impact-style
def build_A(P):
    STAGE = '#F2F6F3'
    T = base_theme(outer='#E6F2EA', body='#FFFFFF', text='#1B2A20', head=GREEN_DK, label=GREEN,
                   tile=GREEN, tile_border='0', tile_label=YELLOW, tile_sub='#FFFFFF', tile_value='#FFFFFF',
                   strip='#E3F2E8', strip_ink=GREEN_DK, card='#F2F6F3', card_border='2px solid #D5EADB',
                   pill=GREEN, pill_ink='#FFFFFF', sec='#FFFFFF', item='#F2F6F3', item_ink='#1B2A20',
                   num=GREEN, num_ink='#FFFFFF', no='#C8322B', note='#F2F6F3', note_ink='#1B2A20',
                   sec2=STAGE, sec2_ink='#1B2A20', sec2_head=GREEN_DK, fill_line=GREEN, fill_label=GREEN_DK,
                   sec3='#FFFFFF', time_card='#F2F6F3', time_ink='#1B2A20', time_big=GREEN_DK,
                   call_bg=GREEN, call_label='#FFFFFF', call_btn='#FFFFFF', call_ink=GREEN_DK,
                   foot='#F2F6F3', foot_ink='#3D5245', foot_link=GREEN, hfont="Impact,'Arial Black',sans-serif")
    pics = {}
    pics['logo'] = P.add(stacked_logo(), 'logo.png')
    hl = dict(fg=GREEN_DK, bg=YELLOW, pad=12 * S, radius=12 * S)
    base, info = headline(['YOUR BIN IS', '*BOOKED!*'], font('anton', 112 * S), '#FFFFFF', hl=hl, bg=GREEN,
                          gap=1.12, top=22 * S, bottom=34 * S)
    frames, durs = shine_frames(base, info['mask'])
    pics['head'] = P.gif(frames, durs, 'headline.gif', GREEN)
    pics['hero'] = P.add(driveway(600, GREEN), 'driveway.jpg', 'jpg', quality=82)
    pics['time_pic'] = P.add(truck_on_white(440), 'truck.jpg', 'jpg', quality=84)
    pics['logo_small'] = P.add(stacked_logo(150, on_dark=False), 'logo-footer.png')
    pics.update(section_headers(P, 'anton', 52, GREEN_DK, dict(fg=GREEN_DK, bg=YELLOW, pad=8 * S, radius=8 * S)))
    pics.update(shared(P, T))
    hero_rows = (row(img(pics['logo'], "Jeff's Junk"), GREEN, '28px 0 16px') +
                 row(img(pics['head'], 'Your bin is booked!'), GREEN) +
                 row(img(pics['hero'], "A green Jeff's Junk bin on the left side of a driveway"), GREEN))
    return page(T, hero_rows, build_body(T, P, pics), "Your bin is booked!")

# ---- B: deep green with gold (premium; the brand's own green instead of black)
def build_B(P):
    GOLD, CARD, LINE = '#E3B54A', '#144B30', '#3E6B45'
    T = base_theme(outer='#082717', body=FOREST, text='#E8EFE9', head='#FFFFFF', label=GOLD,
                   tile=CARD, tile_border=f'1px solid {LINE}', tile_label=GOLD, tile_sub='#B8CDBE', tile_value='#FFFFFF',
                   strip=CARD, strip_ink='#F3D98C', card=CARD, card_border=f'1px solid {LINE}',
                   pill=GOLD, pill_ink='#1C1606', sec=FOREST, item=CARD, item_ink='#E8EFE9',
                   num=GOLD, num_ink='#1C1606', no='#FF8F7A', note='#F4EEDC', note_ink='#1F2A1F',
                   sec2='#F4EEDC', sec2_ink='#2B3A2D', sec2_head=FOREST, fill_line='#B8862A', fill_label=FOREST,
                   sec3=FOREST, time_card=CARD, time_ink='#E8EFE9', time_big='#F3D98C',
                   call_bg='#0A2E1C', call_label=GOLD, call_btn=GOLD, call_ink='#1C1606',
                   foot='#0A2E1C', foot_ink='#A9BDB0', foot_link='#F3D98C', fill_font='bebas', talign='center',
                   sign='#F4EEDC', sign_text='#2B3A2D', sign_head=FOREST)
    gold_fill = ['#FFF0B8', '#F1C75A', '#C58F22', '#F6D77A']
    pics = {}
    pics['logo'] = P.add(stacked_logo(), 'logo.png')
    base, info = headline(['YOUR BIN IS', '*CONFIRMED*'], font('anton', 104 * S), '#FFFFFF',
                          hl=dict(fill=gold_fill), bg=FOREST, gap=1.12, top=24 * S, bottom=6 * S)
    frames, durs = shine_frames(base, info['mask'], colour=(255, 250, 225), strength=210, band=50 * S)
    pics['head'] = P.gif(frames, durs, 'headline.gif', FOREST)
    # the bin on a cream card (products on light, never green on green), the card on the forest green
    lit = stage(bin14(), 430, '#F4EEDC', top=34, bottom=34)
    card = rounded(lit.crop((24 * S, 0, WW - 24 * S, lit.height)), 24 * S, FOREST)
    hero = Image.new('RGBA', (WW, card.height + 12 * S), rgba(FOREST))
    hero.alpha_composite(card, (24 * S, 12 * S))
    pics['hero'] = P.add(hero, 'bin.jpg', 'jpg', quality=88)
    pics['logo_small'] = pics['logo']
    pics.update(section_headers(P, 'anton', 50, '#FFFFFF', dict(fill=gold_fill), over_fg=FOREST,
                                over_hl=dict(fill=['#C99A2E', '#9C6E12', '#B8862A'])))
    pics.update(shared(P, T))
    hero_rows = (row(img(pics['logo'], "Jeff's Junk"), FOREST, '30px 0 16px') +
                 row(img(pics['head'], 'Your bin is confirmed'), FOREST) +
                 row(img(pics['hero'], "Jeff's Junk 14 yard bin"), FOREST))
    return page(T, hero_rows, build_body(T, P, pics), 'Your bin is confirmed')

# ---- C: friendly cream postcard, rounded retro font
def build_C(P):
    CREAM, INK, ORANGE, MUSTARD = '#F6ECD7', '#21573A', '#E0592A', '#F2B234'
    T = base_theme(outer='#EADFC6', body=CREAM, text='#3B3226', head=INK, label=ORANGE,
                   tile='#FFFBF2', tile_border=f'2px solid {INK}', tile_label=ORANGE, tile_sub='#6B5E4A', tile_value=INK,
                   strip=INK, strip_ink='#FFF4DC', card='#FFFBF2', card_border=f'2px solid {INK}',
                   pill=INK, pill_ink='#FFF4DC', sec=CREAM, item='#FFFBF2', item_ink='#3B3226',
                   num=ORANGE, num_ink='#FFFFFF', no=ORANGE, note='#FFFBF2', note_ink='#3B3226',
                   sec2='#EFE2C4', sec2_ink='#3B3226', sec2_head=INK, fill_line=ORANGE, fill_label=INK,
                   sec3=CREAM, time_card='#FFFBF2', time_ink='#3B3226', time_big=INK,
                   call_bg=INK, call_label=MUSTARD, call_btn='#FFF4DC', call_ink=INK,
                   foot='#EADFC6', foot_ink='#5E533F', foot_link=INK, radius=22,
                   hfont="'Cooper Black','Cooper Std',Georgia,serif", fill_font='caprasimo')
    pics = {}
    pics['logo'] = P.add(stacked_logo(on_dark=False), 'logo.png')
    fnt = font('caprasimo', 84 * S)
    lines = ['Your bin is', '*on its way!*']
    words, _ = headline(lines, fnt, INK, hl=dict(fg=ORANGE), gap=1.1, top=24 * S, bottom=30 * S)
    _, info = headline(lines, fnt, INK, hl=dict(fg=ORANGE, underline=MUSTARD, u_off=12 * S, u_th=12 * S),
                       gap=1.1, top=24 * S, bottom=30 * S)
    (x0, x1, y, th), = info['underlines']

    def swash(frac):
        """Mustard swash under "on its way!", drawn frac of the way across, words on top."""
        f = Image.new('RGBA', words.size, rgba(CREAM))
        ImageDraw.Draw(f).rounded_rectangle((x0, y, x0 + max((x1 - x0) * frac, th), y + th), radius=th // 2, fill=rgba(MUSTARD))
        f.alpha_composite(words)
        return f
    frames = [swash(1)] + [swash(k / 12) for k in range(1, 13)] + [swash(1)]
    durs = [2600] + [45] * 12 + [200]
    pics['head'] = P.gif(frames, durs, 'headline.gif', CREAM)
    # postcard: the real bins scene, white border, little tilt, a stamp and a postmark
    sc = v2('bins-yard.png')                     # square; bins fill rows ~14%-94%
    photo = sc.crop((0, int(sc.height * 0.12), sc.width, int(sc.height * 0.12) + int(sc.width * 0.8)))
    photo = fit_width(photo, 470 * S)
    bw = 14 * S
    card = Image.new('RGBA', (photo.width + 2 * bw, photo.height + 2 * bw + 34 * S), (255, 253, 247, 255))
    card.alpha_composite(photo, (bw, bw))
    ImageDraw.Draw(card).text((card.width // 2, card.height - 14 * S), 'Greetings from the Jeff’s Junk yard!',
                              font=font('caprasimo', 20 * S), anchor='ms', fill=rgba(INK))
    card = card.rotate(-2.2, resample=Image.BICUBIC, expand=True)
    hero = Image.new('RGBA', (WW, card.height + 50 * S), rgba(CREAM))
    sh = Image.new('L', hero.size, 0)
    sh.paste(card.getchannel('A').point(lambda a: 80 if a else 0), ((WW - card.width) // 2 + 6 * S, 20 * S))
    hero.paste((60, 40, 10, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(10 * S)))
    hero.alpha_composite(card, ((WW - card.width) // 2, 10 * S))
    # stamp
    st_w, st_h = 120 * S, 140 * S
    stamp = Image.new('RGBA', (st_w, st_h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stamp)
    sd.rectangle((0, 0, st_w, st_h), fill=(255, 253, 247, 255))
    r = 6 * S
    for xx in range(0, st_w + 1, 2 * r + 2 * S):
        sd.ellipse((xx - r, -r, xx + r, r), fill=(0, 0, 0, 0)); sd.ellipse((xx - r, st_h - r, xx + r, st_h + r), fill=(0, 0, 0, 0))
    for yy in range(0, st_h + 1, 2 * r + 2 * S):
        sd.ellipse((-r, yy - r, r, yy + r), fill=(0, 0, 0, 0)); sd.ellipse((st_w - r, yy - r, st_w + r, yy + r), fill=(0, 0, 0, 0))
    sd.rectangle((12 * S, 12 * S, st_w - 12 * S, st_h - 12 * S), fill=rgba('#DDEFE2'))
    pk = fit_width(pickup(), st_w - 30 * S)
    stamp.alpha_composite(pk, ((st_w - pk.width) // 2, 22 * S))
    sd.text((st_w // 2, st_h - 22 * S), 'BARRIE ON', font=font('caprasimo', 13 * S), anchor='ms', fill=rgba(INK))
    # stamp over the trees top-left and postmark on the empty gravel bottom-right:
    # the bins run from the back right to the front left, so both stay off the decals
    stamp = stamp.rotate(-6, resample=Image.BICUBIC, expand=True)
    hero.alpha_composite(stamp, (22 * S, 0))
    # round postmark, on a paper-coloured disc so it reads over the photo
    pm = Image.new('RGBA', hero.size, (0, 0, 0, 0))
    pd = ImageDraw.Draw(pm)
    cx, cy, rr = WW - 112 * S, 10 * S + card.height - 118 * S, 44 * S
    pd.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=(255, 253, 247, 235), outline=rgba(ORANGE), width=4 * S)
    pd.ellipse((cx - rr + 8 * S, cy - rr + 8 * S, cx + rr - 8 * S, cy + rr - 8 * S), outline=rgba(ORANGE), width=2 * S)
    pd.text((cx, cy - 7 * S), 'BIN', font=font('caprasimo', 19 * S), anchor='mm', fill=rgba(ORANGE))
    pd.text((cx, cy + 14 * S), 'BOOKED', font=font('caprasimo', 13 * S), anchor='mm', fill=rgba(ORANGE))
    pm = pm.rotate(-8, resample=Image.BICUBIC, center=(cx, cy))
    hero.alpha_composite(pm)
    pics['hero'] = P.add(hero, 'postcard.jpg', 'jpg', quality=86)
    pics['logo_small'] = pics['logo']
    pics.update(section_headers(P, 'caprasimo', 44, INK, dict(fg=ORANGE),
                                words=["What *can’t* go in", "Don’t *overload* it", 'When we *show up*']))
    pics.update(shared(P, T))
    hero_rows = (row(img(pics['logo'], "Jeff's Junk"), CREAM, '28px 0 16px') +
                 row(img(pics['head'], 'Your bin is on its way!'), CREAM) +
                 row(img(pics['hero'], "Postcard of green Jeff's Junk bins"), CREAM))
    return page(T, hero_rows, build_body(T, P, pics), 'Your bin is on its way!')

# ---- D: big show: ticker and motion on brand green, yellow only on words
def build_D(P):
    INK, STAGE = '#0B3D22', '#F3F8F4'
    T = base_theme(outer='#0B3D22', body='#FFFFFF', text='#1B2A20', head=INK, label=GREEN,
                   tile=GREEN, tile_border='0', tile_label=YELLOW, tile_sub='#D9F0E0', tile_value='#FFFFFF',
                   strip=INK, strip_ink='#FFFFFF', card=STAGE, card_border='0',
                   pill=INK, pill_ink=YELLOW, sec='#FFFFFF', item=STAGE, item_ink='#1B2A20',
                   num=INK, num_ink=YELLOW, no='#C8322B', note=STAGE, note_ink='#1B2A20',
                   sec2=STAGE, sec2_ink='#1B2A20', sec2_head=INK, fill_line=GREEN, fill_label=INK,
                   sec3='#FFFFFF', time_card=INK, time_ink='#FFFFFF', time_big=YELLOW,
                   call_bg=GREEN, call_label='#FFFFFF', call_btn='#FFFFFF', call_ink=INK,
                   foot=STAGE, foot_ink='#4A5A50', foot_link=GREEN, radius=14, fill_font='bebas',
                   hfont="Impact,'Arial Black',sans-serif", talign='center')
    pics = {}
    tf, td = ticker('BIN CONFIRMED ★ JEFF’S JUNK ★ SEE YOU SOON', GREEN, '#FFFFFF', YELLOW)
    pics['ticker'] = P.gif(tf, td, 'ticker.gif', GREEN, colors=8, scale=1)
    pics['logo'] = P.add(stacked_logo(on_dark=False), 'logo.png')
    hl = dict(fg=INK, bg=YELLOW, pad=12 * S, radius=10 * S)
    base, info = headline(['BIN DAY IS', '*COMING!*'], font('anton', 118 * S), INK, hl=hl, bg='#FFFFFF', gap=1.12,
                          top=20 * S, bottom=26 * S)
    frames, durs = shine_frames(base, info['mask'])
    pics['head'] = P.gif(frames, durs, 'headline.gif', '#FFFFFF')
    truck = fit_width(trim(art('assets/truck-l7-original.png'), 128), 420 * S)
    hero = Image.new('RGBA', (WW, truck.height + 30 * S), rgba(STAGE))
    rays = Image.new('L', hero.size, 0)
    rd = ImageDraw.Draw(rays)
    cx, cy = WW / 2, hero.height * 0.55
    for k in range(18):
        a0 = k * 2 * math.pi / 18
        rd.polygon([(cx, cy), (cx + 1400 * S * math.cos(a0), cy + 1400 * S * math.sin(a0)),
                    (cx + 1400 * S * math.cos(a0 + 0.16), cy + 1400 * S * math.sin(a0 + 0.16))], fill=255)
    hero.paste(rgba('#E2F1E7'), (0, 0), rays.filter(ImageFilter.GaussianBlur(3 * S)))
    paste_with_shadow(hero, truck, (WW - truck.width) // 2, 6 * S, shadow_alpha=90, colour=(20, 45, 30))
    pics['hero'] = P.add(hero, 'truck.jpg', 'jpg', quality=86)
    pics['logo_small'] = pics['logo']
    pics.update(section_headers(P, 'anton', 52, INK, dict(fg=INK, bg=YELLOW, pad=8 * S, radius=8 * S)))
    pics.update(shared(P, T))
    tick = row(img(pics['ticker'], 'Bin confirmed'), GREEN)
    hero_rows = (row(img(pics['logo'], "Jeff's Junk"), '#FFFFFF', '26px 0 16px') +
                 row(img(pics['head'], 'Bin day is coming!'), '#FFFFFF') +
                 row(img(pics['hero'], "Jeff's Junk truck"), STAGE))
    return page(T, hero_rows, build_body(T, P, pics), 'Bin day is coming!', extra_top=tick, extra_bottom=tick)

# ---- E: clean white with tappable-looking tiles
def build_E(P):
    INK = '#14201A'
    T = base_theme(outer='#EEF1EF', body='#FFFFFF', text='#33403A', head=INK, label='#6B7A72',
                   tile='#F2F5F3', tile_border='1px solid #E1E7E3', tile_label=GREEN, tile_sub='#6B7A72', tile_value=INK,
                   strip='#F2F5F3', strip_ink=INK, card='#F2F5F3', card_border='1px solid #E1E7E3',
                   pill='#DDF1E4', pill_ink=GREEN_DK, sec='#FFFFFF', item='#F2F5F3', item_ink=INK,
                   num='#FFFFFF', num_ink=GREEN, no='#C8322B', note='#F2F5F3', note_ink='#1F3A2A',
                   sec2='#FFFFFF', sec2_ink='#33403A', sec2_head=INK, fill_line=GREEN, fill_label=GREEN_DK,
                   sec3='#FFFFFF', time_card='#F2F5F3', time_ink='#33403A', time_big=INK,
                   call_bg='#FFFFFF', call_label='#6B7A72', call_btn=GREEN, call_ink='#FFFFFF',
                   foot='#F2F5F3', foot_ink='#6B7A72', foot_link=GREEN, radius=20,
                   hfont="'Segoe UI',-apple-system,'Helvetica Neue',Arial,sans-serif")
    pics = {}
    pics['logo'] = P.add(stacked_logo(on_dark=False), 'logo.png')
    fnt = font('archivo', 78 * S)
    base, info = headline(["You’re", '*all set.*'], fnt, INK, hl=dict(fg=GREEN), bg='#FFFFFF', gap=1.12,
                          top=20 * S, bottom=26 * S)
    # a green "Confirmed" chip under the headline, whose tick draws itself in
    grown = Image.new('RGBA', (WW, base.height + 64 * S), (255, 255, 255, 255))
    grown.alpha_composite(base)
    base = grown
    cf = font('archivo', 22 * S)
    def draw_chip(progress):
        f = base.copy()
        d = ImageDraw.Draw(f)
        cw, ch = 210 * S, 52 * S
        x, y = (WW - cw) // 2, f.height - ch - 10 * S
        d.rounded_rectangle((x, y, x + cw, y + ch), radius=ch // 2, fill=rgba('#DDF1E4'))
        cx, cy, r = x + 30 * S, y + ch // 2, 17 * S
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=rgba(GREEN))
        pts = [(cx - 8 * S, cy + 1 * S), (cx - 2 * S, cy + 7 * S), (cx + 9 * S, cy - 6 * S)]
        seg = [pts[0]]
        p = progress * 2
        if p > 0:
            seg.append(tuple(pts[0][k] + (pts[1][k] - pts[0][k]) * min(p, 1) for k in range(2)))
        if p > 1:
            seg.append(tuple(pts[1][k] + (pts[2][k] - pts[1][k]) * (p - 1) for k in range(2)))
        if len(seg) > 1:
            d.line(seg, fill=(255, 255, 255, 255), width=4 * S, joint='curve')
        d.text((x + 56 * S, cy + 1 * S), 'CONFIRMED', font=cf, anchor='lm', fill=rgba(GREEN_DK))
        return f
    frames = [draw_chip(1.0)] + [draw_chip(k / 10) for k in range(0, 11)]
    durs = [2600] + [300] + [40] * 10
    pics['head'] = P.gif(frames, durs, 'headline.gif', '#FFFFFF')
    photo = driveway(552, '#FFFFFF', radius=24)
    hero = Image.new('RGBA', (WW, photo.height + 8 * S), (255, 255, 255, 255))
    hero.alpha_composite(photo, (24 * S, 0))
    pics['hero'] = P.add(hero, 'driveway.jpg', 'jpg', quality=82)
    pics['time_pic'] = P.add(truck_on_white(420), 'truck.jpg', 'jpg', quality=84)
    pics['logo_small'] = pics['logo']
    pics.update(section_headers(P, 'archivo', 38, INK, dict(fg=GREEN),
                                words=["What *can’t* go in", "Don’t *overload* it", 'When we *show up*']))
    pics.update(shared(P, T))
    hero_rows = (row(img(pics['logo'], "Jeff's Junk"), '#FFFFFF', '28px 0 16px') +
                 row(img(pics['head'], "You're all set. Confirmed."), '#FFFFFF') +
                 row(img(pics['hero'], "A green Jeff's Junk bin on the left side of a driveway"), '#FFFFFF'))
    return page(T, hero_rows, build_body(T, P, pics), "You're all set")

# ---- F: the "big brand" look from Jake's Pinterest picks (2026-12-11): a spaced line over a
#      huge headline, the photo in an arch that breaks out of the green, a progress tracker,
#      fact bubbles round the real bin, ✗ pills, wavy section edges, the truck breaking out
#      of its panel. Curves are pictures (email can't draw them); facts stay live text.
CREAM_F, INK_F, PALE_F = '#FBF6EA', '#0B3D22', '#A9D3B6'

def supersample(size, draw_fn, mode='RGBA', bg=(0, 0, 0, 0), k=3):
    """Draws at k times the size, then shrinks: smooth edges on curves Pillow can't anti-alias."""
    big = Image.new(mode, (size[0] * k, size[1] * k), bg)
    draw_fn(ImageDraw.Draw(big), k)
    return big.resize(size, Image.LANCZOS)

def wave(top, bottom, height_css=36, amp_css=10, waves=1.25, phase=0.0):
    """A soft wave from one section colour into the next."""
    size = (WW, height_css * S)
    def draw(d, k):
        w, h = size[0] * k, size[1] * k
        d.rectangle((0, 0, w, h), fill=rgba(bottom))
        pts = [(x, h / 2 + amp_css * S * k * math.sin(phase + x / w * waves * 2 * math.pi)) for x in range(0, w + 1, 6)]
        d.polygon([(0, 0)] + pts + [(w, 0)], fill=rgba(top))
    return supersample(size, draw)

def spaced(text, fnt, fill, tracking, width=WW, bg=None, pad_y=0):
    """A short line in widely spaced capitals (the 'H E R E ' S  Y O U R' look)."""
    widths = [fnt.getlength(c) for c in text]
    total = sum(widths) + tracking * (len(text) - 1)
    asc = -fnt.getbbox('H', anchor='ls')[1]
    im = Image.new('RGBA', (width, asc + 2 * pad_y), rgba(bg) if bg else (0, 0, 0, 0))
    d, x = ImageDraw.Draw(im), (width - total) / 2
    for c, w in zip(text, widths):
        d.text((x, pad_y + asc), c, font=fnt, anchor='ls', fill=rgba(fill))
        x += w + tracking
    return im

def arch_hero(bin_label):
    """The driveway photo in an arch with a white rim, straddling the green and the cream,
    and a round size sticker on the rim (one picture per bin size when this goes live)."""
    aw, ah = 420 * S, 440 * S
    src = v2('driveway-day.png')
    crop_w = int(src.height * aw / ah)
    photo = src.crop((0, 0, crop_w, src.height)).resize((aw, ah), Image.LANCZOS)
    def arch_mask(w, h):
        def draw(d, k):
            d.ellipse((0, 0, w * k, w * k), fill=255)
            d.rectangle((0, w * k // 2, w * k, h * k), fill=255)
        return supersample((w, h), draw, mode='L', bg=0)
    rim = 8 * S
    H = ah + rim * 2 + 40 * S
    hero = Image.new('RGBA', (WW, H), rgba(CREAM_F))
    hero.paste(rgba(GREEN), (0, 0, WW, int(H * 0.46)))
    x0, y0 = (WW - aw) // 2, 6 * S
    outer = arch_mask(aw + 2 * rim, ah + 2 * rim)
    sh = Image.new('L', hero.size, 0)
    sh.paste(outer.point(lambda v: v * 70 // 255), (x0 - rim + 6 * S, y0 + 14 * S))
    hero.paste((10, 40, 25, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(14 * S)))
    hero.paste((255, 255, 255, 255), (x0 - rim, y0), outer)
    hero.paste(photo, (x0, y0 + rim), arch_mask(aw, ah))
    # size sticker on the right-hand rim
    r = 56 * S
    cx, cy = x0 + aw - 6 * S, y0 + 150 * S
    def sticker(d, k):
        d.ellipse((0, 0, 2 * r * k, 2 * r * k), fill=(255, 255, 255, 255))
        d.ellipse((7 * S * k, 7 * S * k, (2 * r - 7 * S) * k, (2 * r - 7 * S) * k), outline=rgba(GREEN), width=4 * S * k)
    st = supersample((2 * r, 2 * r), sticker)
    sd = ImageDraw.Draw(st)
    num, word = bin_label.split(' ')
    sd.text((r, r + 8 * S), num, font=font('anton', 50 * S), anchor='ms', fill=rgba(GREEN_DK))
    sd.text((r, r + 32 * S), word.upper(), font=font('archivo', 15 * S), anchor='ms', fill=rgba(GREEN_DK))
    st = st.rotate(-10, resample=Image.BICUBIC, expand=True)
    hero.alpha_composite(st, (cx - st.width // 2, cy - st.height // 2))
    return hero

def tracker(done=1, bg=CREAM_F):
    """Three steps on one line: booked, drop-off (arrow down), pick-up (arrow up). Steps before
    `done` are ticked, step `done` is next (green ring), later ones are pale.
    Centres at 100, 300 and 500 css px so a three-column table of live dates lines up under it."""
    size = (WW, 74 * S)
    cy, r = 37 * S, 27 * S
    xs = [100 * S, 300 * S, 500 * S]
    def draw(d, k):
        K = lambda v: v * k
        d.rectangle((K(xs[0]), K(cy - 3 * S), K(xs[done]), K(cy + 3 * S)), fill=rgba(GREEN))
        for x in range(xs[done], xs[2], 20 * S):
            d.rounded_rectangle((K(x + 4 * S), K(cy - 3 * S), K(x + 14 * S), K(cy + 3 * S)), radius=K(3 * S), fill=rgba(PALE_F))
        for i, x in enumerate(xs):
            col = GREEN if i <= done else PALE_F
            d.ellipse((K(x - r), K(cy - r), K(x + r), K(cy + r)), fill=rgba(GREEN) if i < done else (255, 255, 255, 255),
                      outline=rgba(col), width=K(5 * S))
            if i < done:                                 # tick
                d.line([(K(x - 11 * S), K(cy + 1 * S)), (K(x - 3 * S), K(cy + 9 * S)), (K(x + 12 * S), K(cy - 8 * S))],
                       fill=(255, 255, 255, 255), width=K(5 * S), joint='curve')
            elif i:                                      # drop-off points down, pick-up up
                sgn = 1 if i == 1 else -1
                tail, neck, tip = cy - 11 * S * sgn, cy + 1 * S * sgn, cy + 13 * S * sgn
                d.rectangle((K(x - 3 * S), K(min(tail, neck)), K(x + 3 * S), K(max(tail, neck))), fill=rgba(col))
                d.polygon([(K(x - 10 * S), K(neck)), (K(x + 10 * S), K(neck)), (K(x), K(tip))], fill=rgba(col))
    return supersample(size, draw, bg=rgba(bg))

def bin_bubbles(bin_label):
    """The real bin with three round fact bubbles and curly lines pointing at it."""
    b = fit_width(bin14(), 360 * S)
    H = b.height + 130 * S
    im = Image.new('RGBA', (WW, H), rgba(CREAM_F))
    bx, by = (WW - b.width) // 2, 84 * S
    paste_with_shadow(im, b, bx, by, shadow_alpha=80, shadow_h=0.09, colour=(40, 35, 20))
    r = 50 * S
    # every line ends on bare steel (the hook end, the top corner, the plain right-hand end),
    # never on a decal; places measured on the 360 px wide bin
    bubbles = [((70 * S, 70 * S), bin_label.upper().split(' '), (bx + 40 * S, by + 90 * S)),
               ((530 * S, 66 * S), ['FILL TO', 'THE TOP'], (bx + 350 * S, by + 22 * S)),
               ((528 * S, H - 66 * S), ['8 AM –', '8 PM'], (bx + 345 * S, by + 130 * S))]
    lines = Image.new('RGBA', im.size, (0, 0, 0, 0))
    def draw(d, k):
        for (cx, cy), _, (tx, ty) in bubbles:
            ang = math.atan2(ty - cy, tx - cx)
            sx, sy = cx + (r + 6 * S) * math.cos(ang), cy + (r + 6 * S) * math.sin(ang)
            mx, my = (sx + tx) / 2, (sy + ty) / 2
            c1 = (mx + (sy - ty) * 0.35, my - (sx - tx) * 0.35)     # bend the line into a gentle S
            c2 = (mx - (sy - ty) * 0.35, my + (sx - tx) * 0.35)
            pts = []
            for i in range(41):
                t = i / 40
                px = (1-t)**3*sx + 3*(1-t)**2*t*c1[0] + 3*(1-t)*t*t*c2[0] + t**3*tx
                py = (1-t)**3*sy + 3*(1-t)**2*t*c1[1] + 3*(1-t)*t*t*c2[1] + t**3*ty
                pts.append((px * k, py * k))
            d.line(pts, fill=rgba(INK_F), width=3 * S * k, joint='curve')
            d.ellipse(((tx - 6 * S) * k, (ty - 6 * S) * k, (tx + 6 * S) * k, (ty + 6 * S) * k), fill=rgba(INK_F))
        for (cx, cy), _, _ in bubbles:
            d.ellipse(((cx - r) * k, (cy - r) * k, (cx + r) * k, (cy + r) * k), fill=(255, 255, 255, 255),
                      outline=rgba(GREEN), width=4 * S * k)
    im.alpha_composite(supersample(im.size, draw))
    d = ImageDraw.Draw(im)
    for (cx, cy), words, _ in bubbles:
        big = len(words[0]) <= 3
        f1 = font('anton', (40 if big else 22) * S)
        f2 = font('archivo', (14 if big else 15) * S)
        d.text((cx, cy + (6 if big else -3) * S), words[0], font=f1, anchor='ms', fill=rgba(GREEN_DK))
        d.text((cx, cy + (26 if big else 20) * S), words[1], font=f2 if big else font('anton', 22 * S), anchor='ms', fill=rgba(GREEN_DK))
    return im

def truck_breakout():
    """The truck standing on the top edge of a white panel; the panel carries on below as HTML."""
    t = fit_width(trim(v2('truck-34-cutout.png')), 440 * S)
    over = int(t.height * 0.72)                 # how much of the truck stands above the panel
    im = Image.new('RGBA', (WW, t.height + 6 * S), rgba(CREAM_F))
    ImageDraw.Draw(im).rounded_rectangle((24 * S, over, WW - 24 * S, im.height + 40 * S), radius=26 * S, fill=(255, 255, 255, 255))
    paste_with_shadow(im, t, (WW - t.width) // 2, 0, shadow_alpha=60, shadow_h=0.07, colour=(30, 40, 30))
    return im

# The five junk cut-outs in art-v2/junk-floating.png (ChatGPT, see-through background):
# where each one sits on the sheet, found by tracing the solid areas.
JUNK_BOXES = dict(armchair=(36, 12, 708, 612), boxes=(756, 18, 1224, 552), rug=(426, 528, 858, 1236),
                  lamp=(852, 564, 1236, 1230), chair=(0, 594, 444, 1242))

def main_part(im, k=4):
    """Keeps only the biggest solid shape in a cut-out (drops corners of the neighbouring pieces)."""
    a = im.getchannel('A').resize((im.width // k, im.height // k)).point(lambda v: 255 if v > 40 else 0)
    w, h = a.size
    px, seen, best = a.load(), set(), []
    for y in range(h):
        for x in range(w):
            if px[x, y] and (x, y) not in seen:
                part, stack = [], [(x, y)]
                seen.add((x, y))
                while stack:
                    cx, cy = stack.pop()
                    part.append((cx, cy))
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny] and (nx, ny) not in seen:
                            seen.add((nx, ny)); stack.append((nx, ny))
                if len(part) > len(best):
                    best = part
    keep = Image.new('L', (w, h), 0)
    kp = keep.load()
    for x, y in best:
        kp[x, y] = 255
    keep = keep.resize(im.size, Image.NEAREST).filter(ImageFilter.MaxFilter(2 * k + 1))
    im.putalpha(ImageChops.multiply(im.getchannel('A'), keep))
    return im

def junk(name, width_css, angle=0):
    im = fit_width(trim(main_part(v2('junk-floating.png').crop(JUNK_BOXES[name]))), width_css * S)
    return im.rotate(angle, resample=Image.BICUBIC, expand=True) if angle else im

def junk_into_bin(bg):
    """Household junk tumbling into the real 14 yard bin: the lower pieces sit behind the
    bin's front wall, so they read as going in."""
    b = fit_width(bin14(), 400 * S)
    H = 210 * S + b.height + 26 * S
    im = Image.new('RGBA', (WW, H), rgba(bg))
    bx, by = (WW - b.width) // 2, 210 * S
    for name, w, ang, cx, cy in (('armchair', 170, 12, 150, 112), ('boxes', 118, -10, 455, 96),
                                 ('rug', 120, 38, 330, 222), ('chair', 104, -16, 220, 214),
                                 ('lamp', 66, 16, 505, 200)):
        p = junk(name, w, ang)
        im.alpha_composite(p, (cx * S - p.width // 2, cy * S - p.height // 2))
    paste_with_shadow(im, b, bx, by, shadow_alpha=80, shadow_h=0.09, colour=(40, 35, 20))
    return im

def junk_cluster(bg):
    """The five junk pieces floating in a loose arc, no bin (for emails that already show one)."""
    H = 300 * S
    im = Image.new('RGBA', (WW, H), rgba(bg))
    for name, w, ang, cx, cy in (('armchair', 190, 9, 130, 170), ('chair', 108, -14, 268, 118),
                                 ('rug', 118, 28, 368, 186), ('boxes', 128, -9, 478, 118),
                                 ('lamp', 66, 14, 548, 218)):
        p = junk(name, w, ang)
        im.alpha_composite(p, (cx * S - p.width // 2, cy * S - p.height // 2))
    return im

def promise_icons(bg):
    """Three round icons for three true promises, centred at 100, 300 and 500 css px so a
    three-column table of live text lines up under them: wood under the bin, the area we
    serve, how long we've been at it."""
    size = (WW, 84 * S)
    cy, r = 42 * S, 36 * S
    xs = [100 * S, 300 * S, 500 * S]
    white, g = (255, 255, 255, 255), rgba(GREEN)
    def draw(d, k):
        K = lambda v: v * k
        for x in xs:
            d.ellipse((K(x - r), K(cy - r), K(x + r), K(cy + r)), fill=g)
        x = xs[0]                                   # bin sitting on two planks
        d.polygon([(K(x - 20 * S), K(cy - 12 * S)), (K(x + 20 * S), K(cy - 12 * S)), (K(x + 16 * S), K(cy + 6 * S)),
                   (K(x - 20 * S), K(cy + 6 * S))], fill=white)
        for px in (x - 22 * S, x + 2 * S):
            d.rounded_rectangle((K(px), K(cy + 10 * S), K(px + 20 * S), K(cy + 16 * S)), radius=K(2 * S), fill=white)
        x = xs[1]                                   # map pin
        d.ellipse((K(x - 14 * S), K(cy - 22 * S), K(x + 14 * S), K(cy + 6 * S)), fill=white)
        d.polygon([(K(x - 12 * S), K(cy - 2 * S)), (K(x + 12 * S), K(cy - 2 * S)), (K(x), K(cy + 20 * S))], fill=white)
        d.ellipse((K(x - 5 * S), K(cy - 13 * S), K(x + 5 * S), K(cy - 3 * S)), fill=g)
        x = xs[2]                                   # calendar
        d.rounded_rectangle((K(x - 19 * S), K(cy - 15 * S), K(x + 19 * S), K(cy + 19 * S)), radius=K(5 * S), fill=white)
        d.rectangle((K(x - 19 * S), K(cy - 7 * S), K(x + 19 * S), K(cy - 4 * S)), fill=g)
        for px in (x - 10 * S, x + 10 * S):
            d.rounded_rectangle((K(px - 2 * S), K(cy - 21 * S), K(px + 2 * S), K(cy - 10 * S)), radius=K(2 * S), fill=white)
    im = supersample(size, draw, bg=rgba(bg))
    ImageDraw.Draw(im).text((xs[2], cy + 16 * S), '’92', font=font('anton', 19 * S), anchor='ms', fill=g)
    return im

# Real Google reviews (Jeff's Junk Bin Rentals / Junk Removal profile, read 2026-12-11), quoted
# word for word, first name + last initial only. The rating and count change: refresh them
# from the profile before any of this goes live.
REVIEWS = [("Their communication has been excellent, their timing has been reliable, and their "
            "customer service has been second to none.", 'Cindy', 'Bin rentals'),
           ("What a great team! Kelly in the office was very helpful and explained everything clearly.",
            'Susan O.', 'Google review'),
           ("Jeff’s Junk is my go-to for my contracting business’s disposal needs!", 'Diego L.', 'Contractor')]
RATING, RATING_COUNT = '4.9', '271'

def reviews_html(bg, quotes=REVIEWS):
    """The rating line and quote cards (live text, so the words stay real and searchable)."""
    B = STACK_BODY
    cards = ''.join(f'''<tr><td style="padding:0 24px 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td bgcolor="#FFFFFF" style="border-radius:24px;border:2px solid #E7DFCB;padding:18px 22px 18px;font-family:{B};">
<div style="font-family:Georgia,serif;font-size:46px;line-height:30px;color:{GREEN};font-weight:700;">&ldquo;</div>
<div style="font-size:18px;line-height:27px;color:#2E2A22;padding-top:2px;">{esc(q)}</div>
<div style="padding-top:10px;font-size:14px;font-weight:800;letter-spacing:1px;color:{GREEN};text-transform:uppercase;">
<span style="color:#E0A800;letter-spacing:2px;">&#9733;&#9733;&#9733;&#9733;&#9733;</span>&nbsp;&nbsp;{esc(who)} &middot; <span style="color:#7A8A7E;">{esc(what)}</span></div>
</td></tr></table></td></tr>''' for q, who, what in quotes)
    return row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:0 24px 18px;font-family:{B};">
<span style="font-family:{STACK_BLACK};font-size:52px;line-height:56px;font-weight:900;color:{INK_F};">{RATING}</span>
<span style="font-size:26px;color:#E0A800;letter-spacing:3px;">&nbsp;&#9733;&#9733;&#9733;&#9733;&#9733;</span>
<div style="font-size:15px;font-weight:800;letter-spacing:2px;color:#5E6B60;text-transform:uppercase;padding-top:2px;">from {RATING_COUNT} Google reviews</div>
</td></tr>{cards}</table>''', bg, '0 0 18px')

PROMISES = [('No driveway marks', 'we put wood under every bin'),
            ('Simcoe County', 'and the surrounding area'),
            ('Since 1992', 'based in Barrie')]

def promises_html(bg, pic):
    B = STACK_BODY
    cols = ''.join(f'''<td width="33%" align="center" valign="top" style="padding:8px 6px 0;font-family:{B};">
<div style="font-family:{STACK_BLACK};font-size:17px;line-height:21px;font-weight:900;color:{INK_F};">{a}</div>
<div style="font-size:14px;line-height:19px;color:#5E6B60;padding-top:3px;">{b}</div></td>''' for a, b in PROMISES)
    return (row(img(pic, 'Wood under every bin, serving Simcoe County, since 1992'), bg, '6px 0 0')
            + row(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{cols}</tr></table>', bg, '0 0 30px'))

# What the website says the bins are for (jeffsjunk.ca home page, read 2026-12-11).
YES_LIST = ['Yard waste', 'Clear-outs', 'Moving or right-sizing', 'Building-site waste']

def pills_html(items, mark, mark_bg):
    B = STACK_BODY
    return ''.join(f'''<tr><td align="center" style="padding:0 24px 10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;"><tr>
<td bgcolor="#FFFFFF" style="border-radius:40px;border:2px solid #EADFC9;padding:9px 12px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="34" height="34" align="center" bgcolor="{mark_bg}" style="border-radius:17px;color:#FFFFFF;font-family:{B};font-size:17px;font-weight:900;">{mark}</td>
<td style="padding-left:14px;font-family:{B};font-size:19px;font-weight:800;color:{INK_F};">{x}</td></tr></table></td></tr></table></td></tr>''' for x in items)

def build_F(P):
    T = dict(outer='#E4EFE7', body=CREAM_F)
    hl = dict(fg=GREEN, underline=YELLOW, u_off=10 * S, u_th=11 * S)
    pics = {}
    pics['logo'] = P.add(stacked_logo(), 'logo.png')
    # spaced line + huge headline, one GIF with a shine across BOOKED!
    kick = spaced("YOUR BIN IS", font('archivo', 24 * S), '#DDF1E4', 14 * S, bg=GREEN, pad_y=6 * S)
    word, info = headline(['*BOOKED!*'], font('anton', 150 * S), '#FFFFFF', hl=dict(fg=YELLOW), bg=GREEN, top=4 * S, bottom=0)
    base = Image.new('RGBA', (WW, kick.height + word.height + 18 * S), rgba(GREEN))
    base.alpha_composite(kick, (0, 22 * S))
    base.alpha_composite(word, (0, kick.height + 18 * S))
    mask = Image.new('L', base.size, 0)
    mask.paste(info['mask'], (0, kick.height + 18 * S))
    frames, durs = shine_frames(base, mask)
    pics['head'] = P.gif(frames, durs, 'headline.gif', GREEN)
    pics['hero'] = P.add(arch_hero(F['bin_size']), 'driveway.jpg', 'jpg', quality=82)
    pics['track'] = P.add(tracker(), 'tracker.png')
    hd = lambda text, name: P.add(headline([text], font('anton', 52 * S), INK_F, hl=hl, top=18 * S, bottom=14 * S)[0], name)
    pics['h_bin'] = hd('MEET YOUR *BIN*', 'h_bin.png')
    pics['bubbles'] = P.add(bin_bubbles(F['bin_size']), 'bin.jpg', 'jpg', quality=84)
    pics['h_can'] = hd('WHAT *CAN* GO IN', 'h_can.png')
    pics['junk'] = P.add(junk_cluster(CREAM_F), 'junk.jpg', 'jpg', quality=82)
    pics['h_cant'] = hd('WHAT *CAN’T* GO IN', 'h_cant.png')
    pics['bin4'] = P.add(small_bin('assets/bin-4yd.png', '#FFFFFF', 200), 'bin-4yd.jpg', 'jpg')
    pics['bin7'] = P.add(small_bin('assets/bin-7yd.png', '#FFFFFF', 200), 'bin-7yd.jpg', 'jpg')
    pics['w1'] = P.add(wave(CREAM_F, GREEN), 'wave1.png')
    pics['h_time'] = P.add(headline(['WHEN WE *SHOW UP*'], font('anton', 52 * S), '#FFFFFF',
                                    hl=dict(fg=YELLOW), bg=GREEN, top=22 * S, bottom=10 * S)[0], 'h_time.png')
    pics['w2'] = P.add(wave(GREEN, CREAM_F, phase=math.pi), 'wave2.png')
    pics['h_rev'] = hd('YOUR *NEIGHBOURS* SAY', 'h_rev.png')
    pics['icons'] = P.add(promise_icons(CREAM_F), 'promises.png')
    pics['truck'] = P.add(truck_breakout(), 'truck.jpg', 'jpg', quality=84)
    pics['thumbs'] = P.add(thumbs(CREAM_F), 'thumbs.jpg', 'jpg')
    B = STACK_BODY
    def cell(html_, bg, pad):
        return row(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:{pad};font-family:{B};">{html_}</td></tr></table>', bg)
    o = []
    o.append(row(img(pics['logo'], "Jeff's Junk"), GREEN, '26px 0 0'))
    o.append(row(img(pics['head'], 'Your bin is booked!'), GREEN))
    o.append(row(img(pics['hero'], "A green Jeff's Junk 14 yard bin on the left side of a driveway"), CREAM_F))
    o.append(cell(f'''<div style="font-family:{STACK_BLACK};font-size:30px;line-height:36px;font-weight:900;color:{INK_F};text-align:center;">Hi {esc(F['name'])}!</div>
<div style="font-size:18px;line-height:27px;color:#3B3226;text-align:center;padding-top:8px;">This is a confirmation that your <b>{esc(F['bin_size'])} bin</b> will be dropped off on <b>{esc(F['drop_full'])}</b>.</div>''', CREAM_F, '22px 32px 14px'))
    o.append(row(img(pics['track'], 'Booked, then drop-off, then pick-up'), CREAM_F, '6px 0 0'))
    step = lambda label, day, col: f'''<td width="33%" align="center" valign="top" style="font-family:{B};padding:6px 4px 0;">
<div style="font-size:12px;letter-spacing:2px;font-weight:800;color:{col};text-transform:uppercase;">{label}</div>
<div style="font-family:{STACK_BLACK};font-size:20px;line-height:26px;font-weight:900;color:{INK_F};padding-top:2px;">{day}</div></td>'''
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
{step('Booked', 'Done', GREEN)}{step('Drop-off', esc(F['drop_full']), GREEN)}{step('Pick-up', esc(F['pick_full']), '#5E8F6E')}
</tr></table>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:16px auto 0;"><tr><td bgcolor="{INK_F}" style="border-radius:30px;padding:9px 22px;font-family:{B};color:#FFFFFF;font-size:15px;font-weight:800;letter-spacing:1px;">
RENTAL DURATION&nbsp;&nbsp;<span style="color:{YELLOW};">{esc(F['duration'].upper())}</span></td></tr></table>''', CREAM_F, '0 0 30px'))
    o.append(row(img(pics['h_bin'], 'Meet your bin'), CREAM_F, '10px 0 0'))
    o.append(row(img(pics['bubbles'], '14 yard bin. Drops 8 AM to 8 PM. Fill to the top, never over.'), CREAM_F))
    o.append(cell(f'''<div style="font-family:{STACK_BLACK};font-size:22px;line-height:28px;font-weight:900;color:{INK_F};text-align:center;">Nothing higher than the top of the bin.</div>
<div style="font-size:17px;line-height:26px;color:#3B3226;text-align:center;padding-top:8px;">Overloading makes it unsafe to secure the bin and its contents during transportation. If bins are overloaded, our drivers may refuse to pick up any unsafe loads, and you may be subject to additional charges.</div>''', CREAM_F, '4px 32px 6px'))
    o.append(cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:24px;border:2px solid #E7DFCB;padding:20px 22px;font-family:{B};">
<div style="font-size:13px;letter-spacing:2px;font-weight:800;color:{GREEN};text-transform:uppercase;">Delivery address</div>
<div style="font-size:21px;line-height:28px;font-weight:800;color:{INK_F};padding:4px 0 12px;">{esc(F['address'])}</div>
<span style="display:inline-block;background-color:{GREEN};color:#FFFFFF;font-size:16px;font-weight:800;padding:7px 16px;border-radius:30px;">{esc(F['side'])} of the driveway</span>
<div style="font-size:16px;line-height:24px;color:#3B3226;padding-top:10px;">Please ensure there is adequate space in your driveway ({esc(F['side'].lower())}).</div>
</td></tr></table>''', CREAM_F, '14px 24px 30px'))
    o.append(row(img(pics['h_can'], 'What can go in'), CREAM_F, '6px 0 0'))
    o.append(row(img(pics['junk'], 'An old armchair, boxes, a chair, a rug and a lamp'), CREAM_F))
    o.append(row(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{pills_html(YES_LIST, "&#10003;", GREEN)}</table>', CREAM_F, '6px 0 20px'))
    o.append(row(img(pics['h_cant'], "What can't go in"), CREAM_F, '6px 0 6px'))
    o.append(row(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{pills_html([esc(x) for x in NO_LIST], "&#10005;", "#C8322B")}</table>', CREAM_F))
    o.append(cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:24px;border:2px solid #E7DFCB;padding:18px 18px 10px;font-family:{B};text-align:center;color:#3B3226;">
<div style="font-family:{STACK_BLACK};font-size:22px;line-height:28px;font-weight:900;color:{INK_F};">Dirt or concrete?</div>
<div style="font-size:17px;line-height:25px;padding-top:6px;">Yes &mdash; in a special bin: <b>4 yard or 7 yard bins only</b>.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;"><tr>
<td width="50%" align="center" style="font-size:14px;font-weight:800;letter-spacing:1px;color:{INK_F};">{img(pics['bin4'], '4 yard bin')}4 YARD</td>
<td width="50%" align="center" style="font-size:14px;font-weight:800;letter-spacing:1px;color:{INK_F};">{img(pics['bin7'], '7 yard bin')}7 YARD</td></tr></table>
</td></tr></table>''', CREAM_F, '10px 24px 26px'))
    o.append(row(img(pics['w1'], ''), GREEN))
    o.append(row(img(pics['h_time'], 'When we show up'), GREEN))
    o.append(cell(f'''<div style="font-family:{STACK_BLACK};font-size:46px;line-height:52px;font-weight:900;color:#FFFFFF;text-align:center;">8&nbsp;AM&nbsp;&ndash;&nbsp;8&nbsp;PM</div>
<div style="font-size:17px;line-height:25px;color:#DDF1E4;text-align:center;padding-top:8px;">Drops and pick-ups begin as early as 8&nbsp;AM and can be as late as 8&nbsp;PM. We do not give specific times for drops or pick-ups &mdash; bin delivery times are subject to driver availability, traffic and weather.</div>
<div style="font-size:18px;line-height:26px;font-weight:800;color:{YELLOW};text-align:center;padding-top:12px;">Please have your bin ready for pick-up as early as 8&nbsp;AM.</div>''', GREEN, '4px 32px 10px'))
    o.append(row(img(pics['w2'], ''), CREAM_F))
    o.append(row(img(pics['h_rev'], 'Your neighbours say'), CREAM_F, '14px 0 4px'))
    o.append(reviews_html(CREAM_F))
    o.append(promises_html(CREAM_F, pics['icons']))
    o.append(row(img(pics['truck'], "Jeff's Junk truck with a green bin"), CREAM_F, '8px 0 0'))
    o.append(cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:0 0 26px 26px;padding:6px 20px 26px;text-align:center;font-family:{B};">
<div style="font-size:15px;letter-spacing:2px;font-weight:800;color:{GREEN};text-transform:uppercase;">Questions? Call the office</div>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:12px auto 0;"><tr><td bgcolor="{GREEN}" style="border-radius:40px;padding:14px 34px;">
<a href="tel:7053337767" style="font-family:{STACK_BLACK};font-size:32px;line-height:38px;font-weight:900;color:#FFFFFF;text-decoration:none;">{F['phone']}</a></td></tr></table>
</td></tr></table>''', CREAM_F, '0 24px 10px'))
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="padding:26px 10px 26px 32px;font-family:{B};color:#3B3226;">
<div style="font-size:18px;line-height:26px;">Thank you for choosing Jeff&rsquo;s Junk!</div>
<div style="font-family:{STACK_BLACK};font-size:24px;line-height:30px;font-weight:900;color:{INK_F};padding-top:6px;">From everyone at Jeff&rsquo;s&nbsp;Junk</div></td>
<td width="140" valign="bottom" style="padding:16px 20px 0 0;">{img(pics['thumbs'], 'Thumbs up')}</td></tr></table>''', CREAM_F))
    o.append(row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:26px 24px 30px;font-family:{B};color:#DDF1E4;font-size:14px;line-height:22px;text-align:center;">
<div style="width:150px;margin:0 auto 12px;">{img(pics['logo'], "Jeff's Junk")}</div>
<b style="color:#FFFFFF;">Jeff&rsquo;s Junk</b> &middot; Bin rentals and junk removal<br>92 Davidson Street, Unit 2, Barrie, ON<br>
{F['phone']} &middot; <a href="https://jeffsjunk.ca" style="color:{YELLOW};text-decoration:underline;">jeffsjunk.ca</a>
</td></tr></table>''', INK_F))
    return page(T, '', ''.join(o), 'Your bin is booked!')

BUILDERS = dict(A=build_A, B=build_B, C=build_C, D=build_D, E=build_E, F=build_F)

def main():
    for key, fn in BUILDERS.items():
        folder = HERE / key
        if folder.exists():
            shutil.rmtree(folder)                    # send/ goes too: it is out of date once this is rebuilt
        folder.mkdir()
        P = Pics(folder)
        doc = fn(P)
        (folder / 'email.html').write_text(doc, encoding='utf-8')
        prev = doc
        for i, it in enumerate(P.items):
            prev = prev.replace(f'"cid:att{i}"', f'"{it["file"]}"')
        (folder / 'preview.html').write_text(prev, encoding='utf-8')
        (folder / 'email.txt').write_text(plain_text(), encoding='utf-8')
        manifest = {'subject': f'TEST – Bin drop-off confirmation ({key})', 'attachments': P.items}
        (folder / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
        total = sum((folder / it['file']).stat().st_size for it in P.items)
        print(f'{key}: {len(P.items)} pictures, {total / 1024:.0f} KB, html {len(doc.encode()) / 1024:.0f} KB')

if __name__ == '__main__':
    main()
