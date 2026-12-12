"""More emails and social posts in design F's "big brand" look (Jake's Pinterest picks, 2026-12-11).

Run from anywhere:  python email-mockups/more/build.py
Uses the pictures and helpers of email-mockups/confirm/build.py (same needs: Pillow, git, and
origin/review-email-art fetched). Writes, next to this file:
  pickup/   bin pick-up reminder        (office wording: the "Pick-up Scheduled" template)
  junk/     junk removal confirmation   (office wording: the "Appointment Confirmation" template)
  spring/   spring clean-up email       (wording from jeffsjunk.ca; a marketing email)
  social/   three 1080 x 1080 posts
Each email folder holds email.html (pictures as cid:attN), preview.html, email.txt and manifest.json,
like the confirmation mockups.

Facts only: office wording is kept word for word, website lines come from jeffsjunk.ca, reviews are
real Google reviews. No prices. The sample customer (Sarah, Maple Grove Crescent) is made up.
"""
import json, math, shutil, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'confirm'))
from build import *          # noqa: F401,F403  (the confirmation builder's pictures and helpers)
from build import F as FACTS
OUT = Path(__file__).resolve().parent        # set after the import, which brings its own HERE

JUNK = dict(date='Tue Dec 15', time='10:00 AM')          # sample junk removal booking
B = STACK_BODY
BODY_INK = '#3B3226'

# ---------------------------------------------------------------- shared pieces
def kicker(text, width=WW):
    """The spaced line over the big headline, squeezed until it fits."""
    for px, track in ((24, 14), (22, 10), (20, 8), (18, 6)):
        fnt = font('archivo', px * S)
        if sum(fnt.getlength(c) for c in text) + track * S * (len(text) - 1) <= width - 48 * S:
            break
    return spaced(text, fnt, '#DDF1E4', track * S, width=width, bg=GREEN, pad_y=6 * S)

def big_head(P, kick, lines, px=150):
    """Kicker + huge headline on green, as one GIF with a shine across the yellow words."""
    while max(font('anton', px * S).getlength(l.replace('*', '')) for l in lines) > WW - 56 * S:
        px -= 4
    k = kicker(kick)
    word, info = headline(lines, font('anton', px * S), '#FFFFFF', hl=dict(fg=YELLOW), bg=GREEN,
                          top=4 * S, bottom=0, gap=0.98)
    base = Image.new('RGBA', (WW, k.height + word.height + 18 * S), rgba(GREEN))
    base.alpha_composite(k, (0, 22 * S))
    base.alpha_composite(word, (0, k.height + 18 * S))
    mask = Image.new('L', base.size, 0)
    mask.paste(info['mask'], (0, k.height + 18 * S))
    frames, durs = shine_frames(base, mask)
    return P.gif(frames, durs, 'headline.gif', GREEN)

def section_head(P, text, name, bg=CREAM_F):
    hl = dict(fg=GREEN, underline=YELLOW, u_off=10 * S, u_th=11 * S)
    return P.add(headline([text], font('anton', 52 * S), INK_F, hl=hl, bg=bg, top=18 * S, bottom=14 * S)[0], name)

def green_head(P, text, name):
    return P.add(headline([text], font('anton', 52 * S), '#FFFFFF', hl=dict(fg=YELLOW), bg=GREEN,
                          top=22 * S, bottom=10 * S)[0], name)

def day(s):
    """A date that never breaks across two lines."""
    return esc(s).replace(' ', '&nbsp;')

def cell(html_, bg, pad):
    return row(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:{pad};font-family:{B};">{html_}</td></tr></table>', bg)

def hello(sentence):
    return cell(f'''<div style="font-family:{STACK_BLACK};font-size:30px;line-height:36px;font-weight:900;color:{INK_F};text-align:center;">Hi {esc(FACTS['name'])}!</div>
<div style="font-size:18px;line-height:27px;color:{BODY_INK};text-align:center;padding-top:8px;">{sentence}</div>''', CREAM_F, '22px 32px 14px')

def call_button(bg, ink):
    return f'''<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:12px auto 0;"><tr><td bgcolor="{bg}" style="border-radius:40px;padding:14px 34px;">
<a href="tel:7053337767" style="font-family:{STACK_BLACK};font-size:32px;line-height:38px;font-weight:900;color:{ink};text-decoration:none;">{FACTS['phone']}</a></td></tr></table>'''

def email_button(line, ink='#FFFFFF', face=STACK_BLACK):
    """Outlined "Book by email" button under the phone number: on a laptop there is nothing to tap-to-call."""
    return f'''<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:14px auto 0;"><tr><td style="border-radius:40px;border:2px solid {line};padding:10px 28px;">
<a href="mailto:hello@jeffsjunk.ca?subject=Book%20a%20bin" style="font-family:{face};font-size:19px;line-height:24px;font-weight:900;color:{ink};text-decoration:none;">Book by email</a></td></tr></table>'''

def call_card():
    return cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:26px;border:2px solid #E7DFCB;padding:22px 20px 26px;text-align:center;font-family:{B};">
<div style="font-size:15px;letter-spacing:2px;font-weight:800;color:{GREEN};text-transform:uppercase;">Questions? Call the office</div>
{call_button(GREEN, '#FFFFFF')}</td></tr></table>''', CREAM_F, '10px 24px 10px')

def sign_off(pic, thanks='Thank you for choosing Jeff&rsquo;s Junk!'):
    return row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="padding:26px 10px 26px 32px;font-family:{B};color:{BODY_INK};">
<div style="font-size:18px;line-height:26px;">{thanks}</div>
<div style="font-family:{STACK_BLACK};font-size:24px;line-height:30px;font-weight:900;color:{INK_F};padding-top:6px;">From everyone at Jeff&rsquo;s&nbsp;Junk</div></td>
<td width="140" valign="bottom" style="padding:16px 20px 0 0;">{img(pic, 'Thumbs up')}</td></tr></table>''', CREAM_F)

def footer(logo, extra=''):
    return row(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:26px 24px 30px;font-family:{B};color:#DDF1E4;font-size:14px;line-height:22px;text-align:center;">
<div style="width:150px;margin:0 auto 12px;">{img(logo, "Jeff's Junk")}</div>
<b style="color:#FFFFFF;">Jeff&rsquo;s Junk</b> &middot; Bin rentals and junk removal<br>92 Davidson Street, Unit 2, Barrie, ON<br>
{FACTS['phone']} &middot; <a href="https://jeffsjunk.ca" style="color:{YELLOW};text-decoration:underline;">jeffsjunk.ca</a>{extra}
</td></tr></table>''', INK_F)

def doc(pre, body, title, side='#E4EFE7'):
    """side = the colour either side of the 600px column on a laptop; phones never show it."""
    return f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>{esc(title)}</title></head>
<body style="margin:0;padding:0;" bgcolor="{side}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">{esc(pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="{side}"><tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;" bgcolor="{CREAM_F}">
{body}</table>
</td></tr></table></body></html>
'''

def split_bg(H, frac=0.46):
    im = Image.new('RGBA', (WW, H), rgba(CREAM_F))
    im.paste(rgba(GREEN), (0, 0, WW, int(H * frac)))
    return im

def card_hero(obj_css=480):
    """The Hino with the bin on a white card that straddles the green and the cream."""
    t = trim_white(v2('truck-34.png')).convert('RGB').point(lambda v: 255 if v >= 248 else v)
    t = fit_width(t.convert('RGBA'), obj_css * S)
    cw, ch = 540 * S, t.height + 44 * S
    im = split_bg(ch + 40 * S)
    x0, y0 = (WW - cw) // 2, 8 * S
    sh = Image.new('L', im.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle((x0 + 6 * S, y0 + 14 * S, x0 + cw + 6 * S, y0 + ch + 14 * S), radius=30 * S, fill=70)
    im.paste((10, 40, 25, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(14 * S)))
    ImageDraw.Draw(im).rounded_rectangle((x0, y0, x0 + cw, y0 + ch), radius=30 * S, fill=(255, 255, 255, 255))
    im.alpha_composite(t, ((WW - t.width) // 2, y0 + 22 * S))
    return im

def junk_hero():
    """The junk floating over the green-to-cream split (brown things on green, never green on green)."""
    H = 330 * S
    im = split_bg(H, 0.5)
    for name, w, ang, cx, cy in (('armchair', 210, 9, 140, 190), ('chair', 118, -14, 290, 120),
                                 ('rug', 128, 28, 392, 200), ('boxes', 140, -9, 492, 120),
                                 ('lamp', 70, 14, 560, 238)):
        p = junk(name, w, ang)
        x, y = cx * S - p.width // 2, cy * S - p.height // 2
        sh = shadow_ellipse(im.size, (x + p.width * 0.15, y + p.height * 0.92, x + p.width * 0.85, y + p.height * 1.04), 55, 10 * S)
        im.paste((20, 40, 25, 255), (0, 0), sh)
        im.alpha_composite(p, (x, y))
    return im

def step_cols(steps):
    cols = ''.join(f'''<td width="33%" align="center" valign="top" style="font-family:{B};padding:6px 4px 0;">
<div style="font-size:12px;letter-spacing:2px;font-weight:800;color:{col};text-transform:uppercase;">{label}</div>
<div style="font-family:{STACK_BLACK};font-size:20px;line-height:26px;font-weight:900;color:{INK_F};padding-top:2px;">{day}</div></td>''' for label, day, col in steps)
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{cols}</tr></table>'

def pills(items, mark='&#10003;', mark_bg=GREEN):
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{pills_html(items, mark, mark_bg)}</table>'

def write_email(key, builder):
    folder = OUT / key
    if folder.exists():
        shutil.rmtree(folder)                        # send/ goes too: it is out of date once this is rebuilt
    folder.mkdir()
    P = Pics(folder)
    html_, subject, text = builder(P)
    (folder / 'email.html').write_text(html_, encoding='utf-8')
    prev = html_
    for i, it in enumerate(P.items):
        prev = prev.replace(f'"cid:att{i}"', f'"{it["file"]}"')
    (folder / 'preview.html').write_text(prev, encoding='utf-8')
    (folder / 'email.txt').write_text(text, encoding='utf-8')
    manifest = {'subject': subject, 'attachments': P.items}
    (folder / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
    total = sum((folder / it['file']).stat().st_size for it in P.items)
    print(f'{key}: {len(P.items)} pictures, {total / 1024:.0f} KB, html {len(html_.encode()) / 1024:.0f} KB')

# ---------------------------------------------------------------- the pick-up reminder
def build_pickup(P):
    pics = dict(logo=P.add(stacked_logo(), 'logo.png'),
                head=big_head(P, 'YOUR PICK-UP IS', ['*' + FACTS['pick_full'].upper() + '*']))
    pics['hero'] = P.add(card_hero(), 'truck.jpg', 'jpg', quality=84)
    pics['track'] = P.add(tracker(done=2), 'tracker.png')
    pics['h_ready'] = section_head(P, 'GET IT *READY*', 'h_ready.png')
    pics['fill'] = P.add(overload_pic(CREAM_F, GREEN, INK_F, 'anton'), 'fill-line.jpg', 'jpg', quality=84)
    pics['w1'] = P.add(wave(CREAM_F, GREEN), 'wave1.png')
    pics['h_long'] = green_head(P, 'NEED IT *LONGER?*', 'h_longer.png')
    pics['w2'] = P.add(wave(GREEN, CREAM_F, phase=math.pi), 'wave2.png')
    pics['thumbs'] = P.add(thumbs(CREAM_F), 'thumbs.jpg', 'jpg')
    o = [row(img(pics['logo'], "Jeff's Junk"), GREEN, '26px 0 0'),
         row(img(pics['head'], f"Your pick-up is {FACTS['pick_full']}"), GREEN),
         row(img(pics['hero'], "Jeff's Junk truck with a green bin"), CREAM_F),
         hello(f"This is a reminder that we will be picking up your bin on <b>{day(FACTS['pick_full'])}</b>."),
         row(img(pics['track'], 'Booked and dropped off; pick-up next'), CREAM_F, '6px 0 0'),
         row(step_cols([('Booked', 'Done', GREEN), ('Drop-off', 'Done', GREEN), ('Pick-up', esc(FACTS['pick_full']), GREEN)]), CREAM_F, '0 0 26px'),
         row(img(pics['h_ready'], 'Get it ready'), CREAM_F, '10px 0 0'),
         cell(f'<div style="font-size:18px;line-height:27px;color:{BODY_INK};text-align:center;">Please ensure the bin is accessible and nothing is blocking it.</div>', CREAM_F, '0 32px 8px'),
         row(img(pics['fill'], 'The bin with a fill line at its top edge'), CREAM_F),
         row(pills(['Nothing blocking the bin', 'Nothing higher than the top', 'Ready as early as 8&nbsp;AM']), CREAM_F, '4px 0 24px'),
         row(img(pics['w1'], ''), GREEN),
         row(img(pics['h_long'], 'Need it longer?'), GREEN),
         cell(f'''<div style="font-size:18px;line-height:27px;color:#DDF1E4;text-align:center;">If you need the bin longer, just give us a call or reply to this email.</div>
{call_button('#FFFFFF', GREEN_DK)}''', GREEN, '4px 32px 22px'),
         row(img(pics['w2'], ''), CREAM_F),
         sign_off(pics['thumbs'], 'Thank you for using Jeff&rsquo;s Junk!'),
         footer(pics['logo'])]
    text = f'''Hi {FACTS['name']},

This is a reminder that we will be picking up your bin on {FACTS['pick_full']}.

Please ensure the bin is accessible and nothing is blocking it.
Nothing higher than the top of the bin. Please have your bin ready for pick-up as early as 8 AM.

Need it longer? If you need the bin longer, just give us a call or reply to this email: {FACTS['phone']}.

Thank you for using Jeff's Junk!
From everyone at Jeff's Junk

Jeff's Junk - Bin rentals and junk removal
92 Davidson Street, Unit 2, Barrie, ON
jeffsjunk.ca
'''
    pre = f"Your bin pick-up: {FACTS['pick_full']} · have it ready as early as 8 AM"
    return doc(pre, ''.join(o), 'Your pick-up is coming up'), 'TEST – Bin pick-up reminder (F look)', text

# ---------------------------------------------------------------- the junk removal confirmation
def build_junk(P):
    pics = dict(logo=P.add(stacked_logo(), 'logo.png'),
                head=big_head(P, 'YOUR JUNK REMOVAL IS', ['*BOOKED!*']))
    pics['hero'] = P.add(junk_hero(), 'junk.jpg', 'jpg', quality=82)
    pics['h_ready'] = section_head(P, 'GET IT *READY*', 'h_ready.png')
    pics['h_rev'] = section_head(P, 'YOUR *NEIGHBOURS* SAY', 'h_rev.png')
    pics['thumbs'] = P.add(thumbs(CREAM_F), 'thumbs.jpg', 'jpg')
    fact = lambda label, value: f'''<div style="font-size:13px;letter-spacing:2px;font-weight:800;color:{GREEN};text-transform:uppercase;">{label}</div>
<div style="font-size:21px;line-height:28px;font-weight:800;color:{INK_F};padding:4px 0 14px;">{value}</div>'''
    o = [row(img(pics['logo'], "Jeff's Junk"), GREEN, '26px 0 0'),
         row(img(pics['head'], 'Your junk removal is booked!'), GREEN),
         row(img(pics['hero'], 'An old armchair, a chair, a rug, boxes and a lamp'), CREAM_F),
         hello(f"This is a confirmation of your junk removal appointment on <b>{day(JUNK['date'])}</b>."),
         cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:24px;border:2px solid #E7DFCB;padding:20px 22px 6px;font-family:{B};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="50%" valign="top">{fact('Date', esc(JUNK['date']))}</td><td width="50%" valign="top">{fact('Time', esc(JUNK['time']))}</td></tr></table>
{fact('Address', esc(FACTS['address']))}</td></tr></table>''', CREAM_F, '10px 24px 26px'),
         row(img(pics['h_ready'], 'Get it ready'), CREAM_F, '6px 0 0'),
         cell(f'<div style="font-family:{STACK_BLACK};font-size:22px;line-height:30px;font-weight:900;color:{INK_F};text-align:center;">Please have the items accessible for our crew.</div>', CREAM_F, '0 40px 30px'),
         row(img(pics['h_rev'], 'Your neighbours say'), CREAM_F, '10px 0 4px'),
         reviews_html(CREAM_F, REVIEWS[1:]),           # Cindy's is about bin deliveries
         call_card(),
         sign_off(pics['thumbs']),
         footer(pics['logo'])]
    text = f'''Hi {FACTS['name']},

This is a confirmation of your junk removal appointment on {JUNK['date']}.

Time: {JUNK['time']}
Address: {FACTS['address']}

Please have the items accessible for our crew.

Questions? Call the office at {FACTS['phone']}.

Thank you for choosing Jeff's Junk!
From everyone at Jeff's Junk

Jeff's Junk - Bin rentals and junk removal
92 Davidson Street, Unit 2, Barrie, ON
jeffsjunk.ca
'''
    pre = f"Junk removal · {JUNK['date']} at {JUNK['time']} · {FACTS['address']}"
    return doc(pre, ''.join(o), 'Your junk removal is booked!'), 'TEST – Junk removal confirmation (F look)', text

# ---------------------------------------------------------------- the spring clean-up email
SIZES = [('assets/bin-14yd.png', '14 YARD', 'Most popular'),
         ('assets/bin-20yd.png', '20 YARD', 'Construction')]

def build_spring(P):
    pics = dict(logo=P.add(stacked_logo(), 'logo.png'),
                head=big_head(P, 'IT’S TIME FOR A', ['*SPRING*', 'CLEAN-UP'], px=140))
    pics['w0'] = P.add(wave(GREEN, CREAM_F), 'wave0.png')
    pics['hero'] = P.add(junk_into_bin(CREAM_F), 'junk-into-bin.jpg', 'jpg', quality=82)
    pics['h_size'] = section_head(P, 'PICK YOUR *SIZE*', 'h_size.png')
    bins = [small_bin(src, '#FFFFFF', 230) for src, _, _ in SIZES]
    tall = max(b.height for b in bins)
    for i, b in enumerate(bins):                     # same height, standing on one line
        im = Image.new('RGBA', (b.width, tall), (255, 255, 255, 255))
        im.alpha_composite(b, (0, tall - b.height))
        pics[f'size{i}'] = P.add(im, f'size-{i}.jpg', 'jpg')
    pics['h_can'] = section_head(P, 'WHAT *CAN* GO IN', 'h_can.png')
    pics['h_rev'] = section_head(P, 'YOUR *NEIGHBOURS* SAY', 'h_rev.png')
    pics['icons'] = P.add(promise_icons(CREAM_F), 'promises.png')
    pics['w1'] = P.add(wave(CREAM_F, GREEN), 'wave1.png')
    pics['h_book'] = green_head(P, 'BOOK YOUR *BIN*', 'h_book.png')
    pics['w2'] = P.add(wave(GREEN, INK_F, phase=math.pi), 'wave2.png')
    sizes = ''.join(f'''<td width="50%" align="center" valign="top" style="padding:0 6px;font-family:{B};">{img(pics[f'size{i}'], label.title() + ' bin')}
<div style="font-family:{STACK_BLACK};font-size:18px;font-weight:900;color:{INK_F};padding-top:4px;">{label}</div>
<div style="font-size:14px;color:#5E6B60;padding-top:2px;">{note}</div></td>''' for i, (_, label, note) in enumerate(SIZES))
    o = [row(img(pics['logo'], "Jeff's Junk"), GREEN, '26px 0 0'),
         row(img(pics['head'], "It's time for a spring clean-up"), GREEN),
         row(img(pics['w0'], ''), CREAM_F),
         row(img(pics['hero'], 'An armchair, boxes, a chair, a rug and a lamp going into a green Jeff’s Junk bin'), CREAM_F, '8px 0 0'),
         cell(f'''<div style="font-family:{STACK_BLACK};font-size:30px;line-height:36px;font-weight:900;color:{INK_F};text-align:center;">We leave it, <span style="color:{GREEN};">you load it!</span></div>
<div style="font-size:18px;line-height:27px;color:{BODY_INK};text-align:center;padding-top:10px;">Whether it&rsquo;s spring or fall prep, our bins can handle whatever you can fit in them. Our crew drops off the bin with wood under it, so it doesn&rsquo;t mark your driveway.</div>''', CREAM_F, '18px 32px 26px'),
         row(img(pics['h_size'], 'Pick your size'), CREAM_F, '6px 0 4px'),
         cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:24px;border:2px solid #E7DFCB;padding:16px 8px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{sizes}</tr></table></td></tr></table>''', CREAM_F, '6px 24px 26px'),
         row(img(pics['h_can'], 'What can go in'), CREAM_F, '6px 0 6px'),
         row(pills(YES_LIST), CREAM_F, '0 0 6px'),
         cell(f'<div style="font-size:15px;line-height:22px;color:#5E6B60;text-align:center;">Not in any bin: hazardous or medical waste, tires, propane tanks, paints, liquids or solvents.</div>', CREAM_F, '4px 40px 26px'),
         row(img(pics['h_rev'], 'Your neighbours say'), CREAM_F, '10px 0 4px'),
         reviews_html(CREAM_F),
         promises_html(CREAM_F, pics['icons']),
         row(img(pics['w1'], ''), GREEN),
         row(img(pics['h_book'], 'Book your bin'), GREEN),
         cell(f'''<div style="font-size:18px;line-height:27px;color:#DDF1E4;text-align:center;">Call the office and we&rsquo;ll get a bin to your driveway.</div>
{call_button('#FFFFFF', GREEN_DK)}
<div style="font-size:16px;line-height:24px;color:#DDF1E4;text-align:center;padding-top:14px;">or visit <a href="https://jeffsjunk.ca" style="color:{YELLOW};font-weight:800;text-decoration:underline;">jeffsjunk.ca</a></div>''', GREEN, '4px 32px 20px'),
         row(img(pics['w2'], ''), INK_F),
         footer(pics['logo'], '<br><br><span style="color:#9FC2AB;font-size:12px;line-height:18px;">You&rsquo;re getting this because you&rsquo;ve rented a bin from us. '
                              '<a href="#unsubscribe" style="color:#9FC2AB;text-decoration:underline;">Unsubscribe</a></span>')]
    text = f'''It's time for a spring clean-up!

We leave it, you load it! Whether it's spring or fall prep, our bins can handle whatever you can fit in them. Our crew drops off the bin with wood under it, so it doesn't mark your driveway.

PICK YOUR SIZE
4 yard - yard waste only
14 yard - most popular
20 yard - construction

WHAT CAN GO IN
Yard waste, clear-outs, moving or right-sizing, building-site waste.
Not in any bin: hazardous or medical waste, tires, propane tanks, paints, liquids or solvents.

{RATING} stars from {RATING_COUNT} Google reviews.

Book your bin: call the office at {FACTS['phone']} or visit jeffsjunk.ca

Jeff's Junk - Bin rentals and junk removal
92 Davidson Street, Unit 2, Barrie, ON

You're getting this because you've rented a bin from us. Unsubscribe: (link)
'''
    pre = 'We leave it, you load it! Bins for yard waste, clear-outs and moves.'
    return doc(pre, ''.join(o), 'Spring clean-up'), 'TEST – Spring clean-up (F look)', text

# ---------------------------------------------------------------- the Christmas bin blitz
# The office is off from Christmas Eve until Mon Jan 4, 2027 (Jake, 2026-12-11), so a bin dropped
# before the break stays out until we're back. The deal wording is a proposal for Jake and Sam.
XMAS = dict(last_drop='Wed Dec 23', back='Mon Jan 4', offer_ends='Dec 23')
XMAS_GOOD_FOR = ['Holiday clear-outs', 'Boxes and packaging', 'Year-end renos', 'Moving or right-sizing']

RED, RED_DK = '#C8102E', '#970B21'

def string_lights(im, y0, lit=0, bg=GREEN):
    """A string of lights swooping across the width; bulbs take turns being bright."""
    wire = lambda x: y0 + 22 * S * math.sin(math.pi * x / (WW / 2)) ** 2
    d = ImageDraw.Draw(im)
    d.line([(x, wire(x)) for x in range(0, WW + 1, S)], fill=(10, 46, 28, 255), width=3 * S)
    cols = [('#FF4B42', '#A5231F'), (YELLOW, '#B8922A'), ('#FFFFFF', '#A9C9B5'), ('#62C4FF', '#2F7CA8')]
    for i, x in enumerate(range(22 * S, WW, 50 * S)):
        y, c = wire(x), cols[i % 4][0 if i % 2 == lit else 1]
        if i % 2 == lit:                             # a flat two-step halo stays light in a GIF
            for r, mix in ((21, 0.16), (15, 0.3)):
                g, k = hexrgb(bg), hexrgb(c)
                tint = tuple(int(g[n] + (k[n] - g[n]) * mix) for n in range(3)) + (255,)
                d.ellipse((x - r * S, y + (18 - r) * S, x + r * S, y + (18 + r) * S), fill=tint)
        d.rounded_rectangle((x - 5 * S, y - 2 * S, x + 5 * S, y + 8 * S), radius=2 * S, fill=(10, 46, 28, 255))
        d.ellipse((x - 9 * S, y + 6 * S, x + 9 * S, y + 32 * S), fill=rgba(c))

def snow_cap(width, seed, thick=9):
    """A lumpy strip of settled snow to lay along a top edge."""
    import random
    r = random.Random(seed)
    size = (width, thick * 3 * S)
    def draw(d, k):
        base = size[1] * k * 0.55
        d.rounded_rectangle((0, base - 5 * S * k, width * k, base + 4 * S * k), radius=4 * S * k, fill=(255, 255, 255, 255))
        x = 0
        while x < width:
            w, h = r.uniform(26, 62) * S, r.uniform(0.6, 1.0) * thick * S
            d.ellipse((x * k, base - h * k, (x + w) * k, base + h * 0.95 * k), fill=(255, 255, 255, 255))
            x += w * 0.6
    return supersample(size, draw)

def flakes(n, seed, period):
    """Flakes as (x, y, size, sway, six-armed?), laid out so the fall repeats every period."""
    import random
    r = random.Random(seed)
    return [(r.uniform(0, WW), r.uniform(0, period), r.uniform(1.5, 4.2) * S, r.uniform(2, 7) * S,
             r.uniform(0, 6.28), r.random() < 0.22) for _ in range(n)]

def draw_snow(im, fl, t, period, keep_out):
    """Snow at moment t (0 to 1); t = 1 lands exactly on t = 0, so the loop has no jump.
    Nothing is drawn inside the keep_out boxes (logo, white words), where a flake looks like a smudge."""
    d = ImageDraw.Draw(im)
    for x, y, k, sway, ph, star in fl:
        cx = x + sway * math.sin(ph + 2 * math.pi * t)
        cy = (y + t * period) % period
        while cy < im.height + 20 * S:
            if any(x0 < cx < x1 and y0 < cy < y1 for x0, y0, x1, y1 in keep_out):
                pass
            elif star:
                for a in range(3):
                    q, L = a * math.pi / 3 + ph, k * 2.4
                    d.line((cx - L * math.cos(q), cy - L * math.sin(q), cx + L * math.cos(q), cy + L * math.sin(q)),
                           fill=(255, 255, 255, 255), width=max(2, int(0.9 * S)))
            else:
                d.ellipse((cx - k, cy - k, cx + k, cy + k), fill=(255, 255, 255, 255))
            cy += period

def christmas_header(P):
    """Lights, logo, and the headline on a red ribbon with snow on it, all while it snows (one GIF)."""
    logo = stacked_logo(300)
    lx, ly = (WW - logo.width) // 2, 74 * S
    o = ly + logo.height                             # everything under the logo hangs from here
    H = o + 310 * S
    period = H // 2
    top = Image.new('RGBA', (WW, H), (0, 0, 0, 0))   # everything that sits in front of the snow
    top.alpha_composite(logo, (lx, ly))
    top.alpha_composite(spaced('THE HOLIDAY BIN BLITZ', font('archivo', 22 * S), '#FFFFFF', 8 * S), (0, o + 30 * S))
    d = ImageDraw.Draw(top)
    d.text((WW / 2, o + 154 * S), 'KEEP IT THE', font=font('anton', 100 * S), anchor='ms', fill=(255, 255, 255, 255))
    x0, x1, y0, y1 = 34 * S, WW - 34 * S, o + 176 * S, o + 282 * S
    for sx, e in ((x0, -1), (x1, 1)):                # folded swallow tails behind the band
        out, inn = sx + e * 30 * S, sx - e * 22 * S
        d.polygon([(inn, y0 + 16 * S), (out, y0 + 16 * S), (out - e * 16 * S, (y0 + y1) / 2 + 16 * S), (out, y1 + 16 * S), (inn, y1 + 16 * S)],
                  fill=rgba(RED_DK))
        d.polygon([(sx, y1), (inn, y1), (inn, y1 + 16 * S)], fill=(92, 6, 20, 255))
    d.rectangle((x0, y0, x1, y1), fill=rgba(RED))
    d.text((WW / 2, y1 - 17 * S), 'WHOLE BREAK', font=font('anton', 88 * S), anchor='ms', fill=(255, 255, 255, 255))
    cap = snow_cap(x1 - x0 + 6 * S, 4)
    top.alpha_composite(cap, (x0 - 3 * S, y0 - int(cap.height * 0.62)))
    fl, frames, n = flakes(46, 12, period), [], 20
    for i in range(n):
        f = Image.new('RGBA', (WW, H), rgba(GREEN))
        draw_snow(f, fl, i / n, period, keep_out=[(lx - 8 * S, ly - 6 * S, WW - lx + 8 * S, o + 8 * S), (52 * S, o + 8 * S, WW - 52 * S, o + 183 * S)])
        string_lights(f, 14 * S, 0 if i < n // 2 else 1)
        f.alpha_composite(top)
        frames.append(f)
    return P.gif(frames, [120] * n, 'headline.gif', GREEN, colors=64)

def christmas_photo():
    """The gift-wrapped bin on a snowy driveway, settling into a drift of the next section's colour."""
    im = fit_width(v2('driveway-christmas.png'), WW)
    drift = supersample((WW, 46 * S), lambda d, k: d.polygon(
        [(0, 46 * S * k)] + [(x * k, (24 + 9 * math.sin(x / WW * 5.2 + 0.6) + 5 * math.sin(x / WW * 13)) * S * k) for x in range(0, WW + 1, 4)]
        + [(WW * k, 46 * S * k)], fill=rgba(CREAM_F)))
    im.alpha_composite(drift, (0, im.height - drift.height))
    return im

def candy_stripe(h=14):
    """Red and white candy-cane stripes, tiled so both ends match."""
    def draw(d, k):
        hh, step = h * S * k, 24 * S * k
        d.rectangle((0, 0, WW * k, hh), fill=(255, 255, 255, 255))
        for x in range(-2 * step, WW * k + step, step):
            d.polygon([(x, hh), (x + step // 2, hh), (x + step // 2 + hh, 0), (x + hh, 0)], fill=rgba(RED))
    return supersample((WW, h * S), draw)

def snowy_trees():
    """A line of snow-topped pines on a snowy hill: the cream section above, the green one below."""
    import random
    r = random.Random(7)
    size = (WW, 150 * S)
    hill = lambda x: (122 + 7 * math.sin(x / W * 7 + 1)) * S
    trees = sorted(((x + r.uniform(-8, 8), r.uniform(62, 112)) for x in range(6, W, 37)), key=lambda q: -q[1])
    def draw(d, k):
        d.rectangle((0, 0, size[0] * k, size[1] * k), fill=rgba(CREAM_F))
        for n, (x, h) in enumerate(trees):
            foot, col = hill(x) / S + 6, ('#0E3A24', '#14532F', '#0B4A2A')[n % 3]
            for lv in range(3):                      # widest branches first, each with snow on top
                ty, by = foot - h + h * 0.24 * lv, foot - h + h * (0.46 + 0.27 * lv)
                hw = h * (0.17 + 0.085 * lv)
                pt = lambda px, py: (px * S * k, py * S * k)
                d.polygon([pt(x, ty), pt(x + hw, by), pt(x - hw, by)], fill=rgba(col))
                sw, sy = hw * 0.36, ty + (by - ty) * 0.36
                d.polygon([pt(x, ty - 1), pt(x + sw, sy), pt(x + sw * 0.45, sy - 3), pt(x, sy + 3), pt(x - sw * 0.5, sy - 3), pt(x - sw, sy)],
                          fill=(255, 255, 255, 255))
        for off, col in ((0, '#FFFFFF'), (9 * S, GREEN)):
            d.polygon([(0, size[1] * k)] + [(x * k, (hill(x / S) + off) * k) for x in range(0, WW + 1, 4)] + [(size[0] * k, size[1] * k)], fill=rgba(col))
    return supersample(size, draw)

def santa_thumbs(width_css=150):
    t = v2('thumbs-up-santa.png')
    t = fit_width(trim(t.crop((0, 0, t.width, int(t.height * 0.86)))), width_css * S)
    im = Image.new('RGBA', t.size, rgba(CREAM_F))
    im.alpha_composite(t)
    return im

def xmas_head(P, text, name):
    hl = dict(fg=RED, underline=GREEN, u_off=10 * S, u_th=9 * S)
    return P.add(headline([text], font('anton', 52 * S), INK_F, hl=hl, bg=CREAM_F, top=18 * S, bottom=14 * S)[0], name)

def build_christmas(P):
    pics = dict(head=christmas_header(P), logo=P.add(stacked_logo(150), 'logo.png'))
    pics['hero'] = P.add(christmas_photo(), 'gift-bin.jpg', 'jpg', quality=84)
    pics['stripe'] = P.add(candy_stripe(), 'stripe.png')
    pics['h_deal'] = xmas_head(P, 'HOW THE *BLITZ* WORKS', 'h_deal.png')
    pics['h_good'] = xmas_head(P, 'GOOD *FOR*', 'h_good.png')
    pics['trees'] = P.add(snowy_trees(), 'trees.png')
    pics['h_book'] = P.add(headline(['BOOK BY *DEC 23*'], font('anton', 56 * S), '#FFFFFF',
                                    hl=dict(fg='#FFFFFF', bg=RED, pad=10 * S, radius=8 * S), bg=GREEN, top=16 * S, bottom=8 * S)[0], 'h_book.png')
    pics['w2'] = P.add(wave(GREEN, CREAM_F, phase=math.pi), 'wave2.png')
    pics['thumbs'] = P.add(santa_thumbs(), 'thumbs.jpg', 'jpg')
    o = [row(img(pics['head'], "Jeff's Junk. The Holiday Bin Blitz: keep it the whole break"), GREEN),
         row(img(pics['stripe'], ''), '#FFFFFF'),
         row(img(pics['hero'], "A green Jeff's Junk bin wrapped in a big red bow on a snowy driveway at Christmas"), CREAM_F),
         cell(f'''<div style="font-family:{STACK_BLACK};font-size:30px;line-height:36px;font-weight:900;color:{INK_F};text-align:center;">Clear it out before the <span style="color:{RED};">new year!</span></div>
<div style="font-size:18px;line-height:27px;color:{BODY_INK};text-align:center;padding-top:10px;">We&rsquo;re off from Christmas Eve until <b>{day('Monday, January 4')}</b>. Get a bin dropped off before the break and keep it the whole time we&rsquo;re away. Fill it at your own pace over the holidays, and we&rsquo;ll pick it up when we&rsquo;re back.</div>''', CREAM_F, '18px 32px 24px'),
         row(img(pics['h_deal'], 'How the blitz works'), CREAM_F, '6px 0 4px'),
         cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:24px;border:3px dashed {RED};padding:20px 8px 18px;">
{step_cols([('Drop-off', 'By&nbsp;' + day(XMAS['last_drop']), GREEN), ('Keep it', 'All&nbsp;break', GREEN), ('Pick-up', 'From&nbsp;' + day(XMAS['back']), GREEN)])}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 14px 2px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="{RED}" style="border-radius:30px;padding:12px 24px;font-family:{STACK_BLACK};font-size:21px;line-height:27px;font-weight:900;color:#FFFFFF;text-align:center;">Up to 3 weeks for the price of&nbsp;1</td></tr></table>
</td></tr></table></td></tr></table>''', CREAM_F, '6px 24px 10px'),
         cell(f'<div style="font-size:15px;line-height:22px;color:#5E6B60;text-align:center;">Our usual rental is 7 days. Book a drop-off by {day(XMAS["last_drop"])} and the days over the break are on us.</div>', CREAM_F, '4px 40px 26px'),
         row(img(pics['h_good'], 'Good for'), CREAM_F, '6px 0 6px'),
         row(pills(XMAS_GOOD_FOR), CREAM_F, '0 0 6px'),
         cell(f'<div style="font-size:15px;line-height:22px;color:#5E6B60;text-align:center;">Not in any bin: hazardous or medical waste, tires, propane tanks, paints, liquids or solvents.</div>', CREAM_F, '4px 40px 26px'),
         row(img(pics['trees'], ''), GREEN),
         row(img(pics['h_book'], 'Book by Dec 23'), GREEN),
         cell(f'''<div style="font-size:18px;line-height:27px;color:#DDF1E4;text-align:center;">The Blitz ends {day(XMAS['offer_ends'])}, our last drop-off day before the break. Call the office to book.</div>
{call_button('#FFFFFF', RED)}
{email_button('#FFFFFF')}
<div style="font-size:16px;line-height:24px;color:#DDF1E4;text-align:center;padding-top:14px;">or visit <a href="https://jeffsjunk.ca" style="color:{YELLOW};font-weight:800;text-decoration:underline;">jeffsjunk.ca</a></div>''', GREEN, '4px 32px 20px'),
         row(img(pics['w2'], ''), CREAM_F),
         sign_off(pics['thumbs'], 'Merry Christmas and happy new year!'),
         row(img(pics['stripe'], ''), '#FFFFFF'),
         footer(pics['logo'], '<br><br><span style="color:#9FC2AB;font-size:12px;line-height:18px;">Office closed Dec 24 to Jan 3. Back Monday, January 4.<br>'
                              'You&rsquo;re getting this because you&rsquo;ve rented a bin from us. '
                              '<a href="#unsubscribe" style="color:#9FC2AB;text-decoration:underline;">Unsubscribe</a></span>')]
    text = f'''THE HOLIDAY BIN BLITZ - keep it the whole break

Clear it out before the new year! We're off from Christmas Eve until Monday, January 4. Get a bin dropped off before the break and keep it the whole time we're away. Fill it at your own pace over the holidays, and we'll pick it up when we're back.

HOW THE BLITZ WORKS
Drop-off: by {XMAS['last_drop']}
Keep it: all break
Pick-up: from {XMAS['back']}
Up to 3 weeks for the price of 1. Our usual rental is 7 days; book a drop-off by {XMAS['last_drop']} and the days over the break are on us.

GOOD FOR
Holiday clear-outs, boxes and packaging, year-end renos, moving or right-sizing.
Not in any bin: hazardous or medical waste, tires, propane tanks, paints, liquids or solvents.

The Blitz ends {XMAS['offer_ends']}, our last drop-off day before the break.
Book: call the office at {FACTS['phone']}, email hello@jeffsjunk.ca or visit jeffsjunk.ca

Merry Christmas and happy new year!
From everyone at Jeff's Junk

Jeff's Junk - Bin rentals and junk removal
92 Davidson Street, Unit 2, Barrie, ON
Office closed Dec 24 to Jan 3. Back Monday, January 4.

You're getting this because you've rented a bin from us. Unsubscribe: (link)
'''
    pre = 'Get a bin before Christmas Eve and keep it the whole break. Up to 3 weeks for the price of 1.'
    return doc(pre, ''.join(o), 'The Holiday Bin Blitz', side=INK_F), 'TEST – Holiday Bin Blitz (F look)', text

# ---------------------------------------------------------------- "Ho Ho Haul": the super Christmassy one
NAVY, GOLD = '#04153A', ['#FFF0B8', '#F2C14E', '#C98A1B']
PAPER = '#FFF9EA'

def snowy_word(im, text, fnt, y, fill, seed):
    """A centred word with snow settled on the top of every letter. fill = a colour or gradient stops."""
    import random
    r = random.Random(seed)
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).text((WW / 2, y), text, font=fnt, anchor='ms', fill=255)
    stops = fill if isinstance(fill, list) else [fill, fill]
    im.paste(vertical_gradient(im.size, stops, y - fnt.size * 0.86, y), (0, 0), m)
    snow, bb = Image.new('L', im.size, 0), m.getbbox()
    waves = [(r.uniform(0.012, 0.03) / S * 2, r.uniform(0, 6.28)) for _ in range(3)]
    for x in range(bb[0], bb[2]):                    # what is left of a column after sliding it down = its top edge
        deep = int((9 + 1.6 * sum(math.sin(x * f + ph) for f, ph in waves)) * S)
        col = m.crop((x, 0, x + 1, im.height))
        slid = Image.new('L', col.size, 0)
        slid.paste(col, (0, deep))
        snow.paste(ImageChops.subtract(col, slid), (x, 0))
    snow = ImageChops.offset(snow, 0, -3 * S).filter(ImageFilter.MaxFilter(2 * S + 1)).filter(ImageFilter.GaussianBlur(2.2 * S))
    im.paste((255, 255, 255, 255), (0, 0), snow.point(lambda v: max(0, min(255, (v - 96) * 4))))

def snowing(P, top, bg, keep_out, colors=64, lights=True):
    """top (see-through) with snow falling behind it on a flat colour, and the lights taking turns."""
    period, n = top.height // 2, 20
    fl, frames = flakes(50, 21, period), []
    for i in range(n):
        f = Image.new('RGBA', top.size, rgba(bg))
        draw_snow(f, fl, i / n, period, keep_out)
        if lights:
            string_lights(f, 14 * S, 0 if i < n // 2 else 1, bg)
        f.alpha_composite(top)
        frames.append(f)
    return P.gif(frames, [120] * n, 'headline.gif', bg, colors=colors)

def fade_top(im, colour, h):
    """Melts the top of a photo into a flat colour, so a header above it has no seam."""
    g = Image.linear_gradient('L').rotate(180).resize((im.width, h))
    im.paste(rgba(colour), (0, 0, im.width, h), g)
    return im

def drift_bottom(im, colour, snow_css=12):
    """A bank of white snow along the bottom of a photo, then the next section's colour."""
    H = 58 * S
    line = lambda x, off: (20 + off + 8 * math.sin(x / WW * 6 + 0.4) + 4 * math.sin(x / WW * 14)) * S
    def draw(d, k):
        for off, col in ((0, '#FFFFFF'), (snow_css, colour)):
            d.polygon([(0, H * k)] + [(x * k, line(x, off) * k) for x in range(0, WW + 1, 4)] + [(WW * k, H * k)], fill=rgba(col))
    im.alpha_composite(supersample((WW, H), draw), (0, im.height - H))
    return im

def santa_header(P):
    top = Image.new('RGBA', (WW, 470 * S), (0, 0, 0, 0))
    logo = stacked_logo(230)
    lx = (WW - logo.width) // 2
    top.alpha_composite(logo, (lx, 72 * S))
    top.alpha_composite(spaced('SANTA’S GOT A NEW SLEIGH', font('archivo', 19 * S), '#FFE9A8', 6 * S), (0, 240 * S))
    snowy_word(top, 'HO HO HAUL!', font('anton', 126 * S), 428 * S, ['#FF4A55', '#E01C33', '#B40E25'], 3)
    return snowing(P, top, NAVY, [(lx - 8 * S, 64 * S, WW - lx + 8 * S, 225 * S), (20 * S, 225 * S, WW - 20 * S, 440 * S)], colors=224)

def ornaments():
    """Three glass baubles hanging at 100, 300 and 500 css px, over a three-column table of live text."""
    im = Image.new('RGBA', (WW, 170 * S), rgba(CREAM_F))
    for n, (cx, drop, dark, light) in enumerate(((100, 62, '#A50E25', '#FF6B74'), (300, 78, '#B67A12', '#FFE08A'), (500, 62, '#00602D', '#4CC480'))):
        r, x, y = 46, cx * S, (drop + 46) * S
        ball = Image.new('RGBA', (2 * r * S, 2 * r * S), rgba(dark))
        glow = Image.new('L', ball.size, 0)
        ImageDraw.Draw(glow).ellipse((4 * S, 0, 64 * S, 60 * S), fill=255)
        ball.paste(rgba(light), (0, 0), glow.filter(ImageFilter.GaussianBlur(15 * S)))
        m = supersample(ball.size, lambda d, k: d.ellipse((0, 0, ball.width * k - 1, ball.height * k - 1), fill=255), mode='L', bg=0)
        hang = supersample(im.size, lambda d, k: (
            d.line((x * k, 0, x * k, (drop - 8) * S * k), fill=rgba('#C98A1B'), width=2 * S * k),
            d.rounded_rectangle(((x - 9 * S) * k, (drop - 10) * S * k, (x + 9 * S) * k, (drop + 5) * S * k), radius=3 * S * k, fill=rgba('#D9A032'))))
        im.alpha_composite(hang)
        im.paste(ball, (x - r * S, drop * S), m)
        d = ImageDraw.Draw(im)
        d.text((x, y + 17 * S), str(n + 1), font=font('anton', 46 * S), anchor='ms', fill=(255, 255, 255, 255))
    return im

def deal_pill(bg=RED, ink='#FFFFFF'):
    return f'''<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr><td bgcolor="{bg}" style="border-radius:30px;padding:12px 24px;font-family:{STACK_BLACK};font-size:21px;line-height:27px;font-weight:900;color:{ink};text-align:center;">Up to 3 weeks for the price of&nbsp;1</td></tr></table>'''

def xmas_footer(logo):
    return footer(logo, '<br><br><span style="color:#9FC2AB;font-size:12px;line-height:18px;">Office closed Dec 24 to Jan 3. Back Monday, January 4.<br>'
                        'You&rsquo;re getting this because you&rsquo;ve rented a bin from us. '
                        '<a href="#unsubscribe" style="color:#9FC2AB;text-decoration:underline;">Unsubscribe</a></span>')

XMAS_FOOT_TEXT = '''Jeff's Junk - Bin rentals and junk removal
92 Davidson Street, Unit 2, Barrie, ON
Office closed Dec 24 to Jan 3. Back Monday, January 4.

You're getting this because you've rented a bin from us. Unsubscribe: (link)
'''

def build_santa(P):
    pics = dict(head=santa_header(P), logo=P.add(stacked_logo(150), 'logo.png'))
    pics['hero'] = P.add(drift_bottom(fade_top(fit_width(v2('santa-sleigh.png'), WW), NAVY, 60 * S), RED_DK), 'sleigh.jpg', 'jpg', quality=84)
    pics['stripe'] = P.add(candy_stripe(), 'stripe.png')
    pics['h_list'] = xmas_head(P, 'SANTA’S *LIST*', 'h_list.png')
    pics['h_how'] = xmas_head(P, 'HOW IT *WORKS*', 'h_how.png')
    pics['balls'] = P.add(ornaments(), 'ornaments.jpg', 'jpg', quality=88)
    pics['trees'] = P.add(snowy_trees(), 'trees.png')
    pics['h_book'] = P.add(headline(['BOOK BY *DEC 23*'], font('anton', 56 * S), '#FFFFFF',
                                    hl=dict(fg='#FFFFFF', bg=RED, pad=10 * S, radius=8 * S), bg=GREEN, top=16 * S, bottom=8 * S)[0], 'h_book.png')
    pics['w2'] = P.add(wave(GREEN, CREAM_F, phase=math.pi), 'wave2.png')
    pics['thumbs'] = P.add(santa_thumbs(), 'thumbs.jpg', 'jpg')
    def list_card(title, note, items, mark, col):
        lines = ''.join(f'''<tr><td width="26" valign="top" style="font-family:{B};font-size:17px;line-height:24px;font-weight:900;color:{col};padding:5px 0;">{mark}</td>
<td style="font-family:{B};font-size:16px;line-height:22px;font-weight:700;color:{INK_F};padding:5px 0;">{x}</td></tr>''' for x in items)
        return f'''<td width="50%" valign="top" style="padding:0 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="{col}" align="center" style="border-radius:18px 18px 0 0;padding:12px 6px;font-family:{STACK_BLACK};font-size:20px;line-height:24px;font-weight:900;color:#FFFFFF;">{title}
<div style="font-family:{B};font-size:13px;line-height:18px;font-weight:700;">{note}</div></td></tr>
<tr><td bgcolor="#FFFFFF" valign="top" style="border:2px solid {col};border-top:0;border-radius:0 0 18px 18px;padding:10px 12px 14px;"><table role="presentation" cellpadding="0" cellspacing="0">{lines}</table></td></tr></table></td>'''
    o = [row(img(pics['head'], "Jeff's Junk. Santa's got a new sleigh: Ho Ho Haul!"), NAVY),
         row(img(pics['hero'], "Santa flying a green Jeff's Junk bin as his sleigh, pulled by reindeer over a snowy town"), RED_DK),
         cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="{PAPER}" style="border:4px double #C98A1B;border-radius:10px;padding:26px 26px 22px;font-family:Georgia,'Times New Roman',serif;color:#3B2A1A;font-size:19px;line-height:30px;">
<div style="font-size:25px;line-height:32px;font-weight:700;font-style:italic;color:{RED};padding-bottom:10px;">Dear Simcoe County,</div>
I&rsquo;ve made my list and checked it twice, and everybody wants the same thing this year: <b>more&nbsp;room.</b><br><br>
So I called my friends at Jeff&rsquo;s Junk. They&rsquo;ll drop a bin in your driveway before Christmas Eve, and you can keep it the <b>whole break</b>. Fill it between the turkey and the leftovers.
<div style="font-family:'Brush Script MT','Segoe Script',Georgia,cursive;font-size:38px;line-height:44px;color:{RED};padding-top:14px;">Santa</div>
<div style="font-size:15px;line-height:22px;font-style:italic;">P.S. The reindeer say hi.</div></td></tr></table>''', RED_DK, '14px 24px 34px'),
         row(img(pics['stripe'], ''), '#FFFFFF'),
         row(img(pics['h_how'], 'How it works'), CREAM_F, '18px 0 0'),
         row(img(pics['balls'], 'Three Christmas ornaments numbered 1, 2 and 3'), CREAM_F),
         row(step_cols([('Drop-off', 'By&nbsp;' + day(XMAS['last_drop']), RED), ('Keep it', 'All&nbsp;break', '#9A6510'), ('Pick-up', 'From&nbsp;' + day(XMAS['back']), GREEN)]), CREAM_F, '0 0 20px'),
         row(deal_pill(), CREAM_F, '0 24px 10px'),
         cell(f'<div style="font-size:15px;line-height:22px;color:#5E6B60;text-align:center;">Our usual rental is 7 days. The days over the break are on us.</div>', CREAM_F, '4px 40px 22px'),
         row(img(pics['h_list'], "Santa's list"), CREAM_F, '6px 0 6px'),
         cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{list_card('The nice list', 'Toss it in', XMAS_GOOD_FOR + ['Yard waste'], '&#10003;', GREEN)}{list_card('The naughty list', 'Not in any bin', [esc(x) for x in NO_LIST], '&#10005;', RED)}</tr></table>''', CREAM_F, '4px 18px 24px'),
         row(img(pics['trees'], ''), GREEN),
         row(img(pics['h_book'], 'Book by Dec 23'), GREEN),
         cell(f'''<div style="font-size:18px;line-height:27px;color:#DDF1E4;text-align:center;">No chimney needed, just a driveway. Call the office and we&rsquo;ll get your bin there before the big guy shows&nbsp;up.</div>
{call_button('#FFFFFF', RED)}
{email_button('#FFFFFF')}
<div style="font-size:16px;line-height:24px;color:#DDF1E4;text-align:center;padding-top:14px;">or visit <a href="https://jeffsjunk.ca" style="color:{YELLOW};font-weight:800;text-decoration:underline;">jeffsjunk.ca</a></div>''', GREEN, '4px 32px 20px'),
         row(img(pics['w2'], ''), CREAM_F),
         sign_off(pics['thumbs'], 'Merry Christmas to all, and to all a good haul!'),
         row(img(pics['stripe'], ''), '#FFFFFF'),
         xmas_footer(pics['logo'])]
    text = f'''HO HO HAUL! Santa's got a new sleigh.

Dear Simcoe County,
I've made my list and checked it twice, and everybody wants the same thing this year: more room.
So I called my friends at Jeff's Junk. They'll drop a bin in your driveway before Christmas Eve, and you can keep it the whole break. Fill it between the turkey and the leftovers.
- Santa
P.S. The reindeer say hi.

HOW IT WORKS
1. Drop-off: by {XMAS['last_drop']}
2. Keep it: all break
3. Pick-up: from {XMAS['back']}
Up to 3 weeks for the price of 1. Our usual rental is 7 days. The days over the break are on us.

THE NICE LIST: {', '.join(XMAS_GOOD_FOR).lower()}, yard waste.
THE NAUGHTY LIST (not in any bin): {', '.join(NO_LIST).lower()}.

Book by {XMAS['offer_ends']}: call the office at {FACTS['phone']}, email hello@jeffsjunk.ca or visit jeffsjunk.ca

Merry Christmas to all, and to all a good haul!
From everyone at Jeff's Junk

''' + XMAS_FOOT_TEXT
    return doc('Santa traded in the sleigh for a bin. Keep yours the whole break.', ''.join(o), 'Ho Ho Haul!', side=NAVY), 'TEST – Ho Ho Haul (super Christmas)', text

# ---------------------------------------------------------------- the snow globe: the classy one
def globe_gif(P, bg, px=560):
    """The snow globe with snow really falling inside the glass (drawn at px wide to stay light)."""
    import random
    g = v2('snow-globe.png')
    k = px / g.width
    still = Image.new('RGBA', g.size, rgba(bg))
    still.alpha_composite(g)
    still = still.resize((px, round(g.height * k)), Image.LANCZOS)
    r, n, y0, y1 = random.Random(5), 16, 40, 960
    period = (y1 - y0) / 2
    fl = [(r.uniform(90, 1150), r.uniform(0, period), r.uniform(3.2, 6.5), r.uniform(4, 14), r.uniform(0, 6.28)) for _ in range(34)]
    decals = [(160, 465, 315, 590), (380, 475, 572, 645), (584, 495, 782, 620)]
    frames = []
    for i in range(n):
        f = still.copy()
        layer = Image.new('RGBA', f.size, (0, 0, 0, 0))
        d, t = ImageDraw.Draw(layer), i / n
        for x, y, s, sway, ph in fl:
            for rep in (0, 1):
                cx, cy = x + sway * math.sin(ph + 2 * math.pi * t), y0 + (y + t * period) % period + rep * period
                if math.hypot(cx - 618, cy - 500) > 490 or any(a - 6 < cx < c + 6 and b - 6 < cy < e + 6 for a, b, c, e in decals):
                    continue
                d.ellipse(((cx - s) * k, (cy - s) * k, (cx + s) * k, (cy + s) * k), fill=(255, 255, 255, 235))
        f.alpha_composite(layer)
        frames.append(f)
    return P.gif(frames, [110] * n, 'snow-globe.gif', bg, colors=200, scale=1)

def build_globe(P):
    bg, serif = '#0E3A24', "Georgia,'Times New Roman',serif"
    gold = '#F2CE7A'
    pics = dict(logo=P.add(stacked_logo(210), 'logo.png'))
    f = ImageFont.truetype('C:/Windows/Fonts/georgiab.ttf', 66 * S)
    pics['head'] = P.add(headline(['Give yourself', '*more room*'], f, '#FFFFFF', hl=dict(fill=GOLD), bg=bg, top=10 * S, bottom=4 * S, gap=1.12)[0], 'headline.png')
    pics['globe'] = globe_gif(P, bg)
    rule = f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td height="1" bgcolor="#C98A1B" style="font-size:0;line-height:1px;">&nbsp;</td></tr></table>'
    col = lambda a, b: f'''<td width="33%" align="center" valign="top" style="font-family:{serif};padding:18px 4px;"><div style="font-size:15px;line-height:20px;font-style:italic;color:{gold};">{a}</div>
<div style="font-size:20px;line-height:27px;font-weight:700;color:#FFFFFF;padding-top:3px;">{b}</div></td>'''
    o = [row(img(pics['logo'], "Jeff's Junk"), bg, '36px 0 18px'),
         row(img(pics['head'], 'Give yourself more room'), bg),
         row(img(pics['globe'], "A snow globe with a green Jeff's Junk bin wrapped in a red bow on a snowy driveway"), bg, '6px 20px 0'),
         cell(f'''<div style="font-family:{serif};font-size:20px;line-height:32px;color:#F3EBD8;text-align:center;">The best present this year might be an empty garage. Have a bin dropped off before Christmas Eve, keep it the whole break, and start the new year with space to&nbsp;breathe.</div>''', bg, '26px 44px 26px'),
         cell(rule + f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{col("Dropped off", "By&nbsp;" + day(XMAS["last_drop"]))}{col("Yours for", "The&nbsp;break")}{col("Picked up", "From&nbsp;" + day(XMAS["back"]))}</tr></table>' + rule, bg, '0 32px 26px'),
         cell(f'''<div style="font-family:{serif};font-size:25px;line-height:34px;font-weight:700;color:{gold};text-align:center;">Up to 3 weeks for the price of&nbsp;1</div>
<div style="font-family:{serif};font-size:16px;line-height:24px;font-style:italic;color:#CFE0D3;text-align:center;padding-top:4px;">Our usual rental is 7 days. The days over the break are on us.</div>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:24px auto 0;"><tr><td bgcolor="{RED}" style="border-radius:40px;border:2px solid {gold};padding:14px 34px;"><a href="tel:7053337767" style="font-family:{serif};font-size:30px;line-height:36px;font-weight:700;color:#FFFFFF;text-decoration:none;">{FACTS['phone']}</a></td></tr></table>
{email_button(gold, face=serif)}
<div style="font-family:{serif};font-size:17px;line-height:26px;color:#F3EBD8;text-align:center;padding-top:14px;">Call the office by {day(XMAS['offer_ends'])}, or visit <a href="https://jeffsjunk.ca" style="color:{gold};font-weight:700;text-decoration:underline;">jeffsjunk.ca</a></div>''', bg, '0 32px 40px'),
         cell(f'''<div style="font-family:{serif};font-size:24px;line-height:34px;font-weight:700;font-style:italic;color:{RED};text-align:center;">Merry Christmas and a happy new year</div>
<div style="font-family:{serif};font-size:17px;line-height:26px;color:{BODY_INK};text-align:center;padding-top:4px;">From everyone at Jeff&rsquo;s Junk</div>''', CREAM_F, '30px 32px 30px'),
         xmas_footer(pics['logo'])]
    text = f'''GIVE YOURSELF MORE ROOM

The best present this year might be an empty garage. Have a bin dropped off before Christmas Eve, keep it the whole break, and start the new year with space to breathe.

Dropped off: by {XMAS['last_drop']}
Yours for: the break
Picked up: from {XMAS['back']}
Up to 3 weeks for the price of 1. Our usual rental is 7 days. The days over the break are on us.

Call the office by {XMAS['offer_ends']}: {FACTS['phone']}, email hello@jeffsjunk.ca or visit jeffsjunk.ca

Merry Christmas and a happy new year
From everyone at Jeff's Junk

''' + XMAS_FOOT_TEXT
    return doc('The best present this year might be an empty garage.', ''.join(o), 'Give yourself more room', side='#0A2C1B'), 'TEST – Snow globe (classy Christmas)', text

# ---------------------------------------------------------------- the giveaway (a draft: Jake is still deciding)
# Two ways in, Jake's numbers (Dec 11): booking a bin = 100 entries, each Instagram comment = 1.
# The comment is the free way in. Contest lawyers say a free way should give the same chance as buying
# (gowlingwlg.com, "Demystifying contest laws in Canada", 2023), so every comment counts, with no limit.
GIVE = dict(closes='Sun Dec 20', draw='Mon Dec 21', deliver='Wed Dec 23')
PRIZES = [('Grand prize', 'A big-screen TV'), ('Second prize', 'A power tool set')]

def build_giveaway(P):
    bg = '#87000F'
    top = Image.new('RGBA', (WW, 440 * S), (0, 0, 0, 0))
    logo = stacked_logo(220)
    lx = (WW - logo.width) // 2
    top.alpha_composite(logo, (lx, 70 * S))
    top.alpha_composite(spaced('THE JEFF’S JUNK CHRISTMAS', font('archivo', 19 * S), '#FFE9A8', 6 * S), (0, 232 * S))
    snowy_word(top, 'GIVEAWAY', font('anton', 140 * S), 416 * S, GOLD, 8)
    pics = dict(head=snowing(P, top, bg, [(lx - 8 * S, 64 * S, WW - lx + 8 * S, 220 * S), (20 * S, 220 * S, WW - 20 * S, 430 * S)], colors=224))
    pics['logo'] = P.add(stacked_logo(150), 'logo.png')
    pics['hero'] = P.add(drift_bottom(fade_top(fit_width(v2('gift-pile.png'), WW), bg, 46 * S), CREAM_F, 0), 'gifts.jpg', 'jpg', quality=84)
    pics['stripe'] = P.add(candy_stripe(), 'stripe.png')
    pics['h_prize'] = xmas_head(P, 'WHAT YOU COULD *WIN*', 'h_prize.png')
    pics['h_enter'] = xmas_head(P, 'HOW TO *ENTER*', 'h_enter.png')
    def way(n, unit, title, note, col):
        return f'''<tr><td style="padding:0 0 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#FFFFFF" style="border-radius:20px;border:2px solid #E7DFCB;padding:14px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="92" height="78" align="center" bgcolor="{col}" style="border-radius:16px;font-family:{STACK_BLACK};font-size:32px;line-height:34px;font-weight:900;color:#FFFFFF;">{n}<div style="font-family:{B};font-size:12px;line-height:16px;font-weight:800;letter-spacing:1px;">{unit}</div></td>
<td valign="middle" style="padding-left:16px;font-family:{B};"><div style="font-family:{STACK_BLACK};font-size:20px;line-height:25px;font-weight:900;color:{INK_F};">{title}</div><div style="font-size:15px;line-height:21px;color:#4F5B52;padding-top:2px;">{note}</div></td>
</tr></table></td></tr></table></td></tr>'''
    prizes = ''.join(f'''<td width="50%" valign="top" style="padding:0 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#FFFFFF" style="border:3px dashed {RED};border-radius:20px;padding:18px 10px 18px;font-family:{B};">
<div style="font-size:13px;letter-spacing:2px;font-weight:800;color:{RED};text-transform:uppercase;">{a}</div><div style="font-family:{STACK_BLACK};font-size:21px;line-height:27px;font-weight:900;color:{INK_F};padding-top:5px;">{b}</div></td></tr></table></td>''' for a, b in PRIZES)
    o = [cell('<div style="font-size:14px;line-height:20px;font-weight:800;color:#3B2A00;text-align:center;">DRAFT FOR JAKE &middot; prizes, entry numbers and rules are not final</div>', YELLOW, '8px 16px'),
         row(img(pics['head'], "The Jeff's Junk Christmas Giveaway"), bg),
         row(img(pics['hero'], "A green Jeff's Junk bin with a big red bow, surrounded by wrapped presents"), CREAM_F),
         cell(f'''<div style="font-family:{STACK_BLACK};font-size:30px;line-height:37px;font-weight:900;color:{INK_F};text-align:center;">Book a bin. <span style="color:{RED};">You could win&nbsp;big.</span></div>
<div style="font-size:18px;line-height:27px;color:{BODY_INK};text-align:center;padding-top:10px;">Get in by <b>{day(GIVE['closes'])}</b>. We draw the winners on {day(GIVE['draw'])} and bring the prizes to their door on <b>{day(GIVE['deliver'])}</b>, in time for the&nbsp;tree.</div>''', CREAM_F, '14px 32px 22px'),
         row(img(pics['h_prize'], 'What you could win'), CREAM_F),
         cell(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{prizes}</tr></table>', CREAM_F, '6px 18px 24px'),
         row(img(pics['h_enter'], 'How to enter'), CREAM_F),
         cell(f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
{way('100', 'ENTRIES', 'Book a bin', 'Entered automatically when you book by ' + day(GIVE['closes']) + '.', GREEN)}
{way('1', 'ENTRY', 'Comment on our video', 'On Instagram @jeffsjunkbarrie. It&rsquo;s free, and every comment is another entry.', RED)}</table>
<div style="font-family:{STACK_BLACK};font-size:19px;line-height:26px;font-weight:900;color:{INK_F};text-align:center;padding-top:4px;">Do both for more chances to&nbsp;win</div>''', CREAM_F, '6px 24px 16px'),
         row(img(pics['stripe'], ''), '#FFFFFF'),
         cell(f'''<div style="font-family:{STACK_BLACK};font-size:26px;line-height:33px;font-weight:900;color:#FFFFFF;text-align:center;">Book now, get 100&nbsp;entries</div>
{call_button('#FFFFFF', RED)}
{email_button('#FFFFFF')}
<div style="font-size:16px;line-height:24px;color:#DDF1E4;text-align:center;padding-top:14px;">or visit <a href="https://jeffsjunk.ca" style="color:{YELLOW};font-weight:800;text-decoration:underline;">jeffsjunk.ca</a></div>''', GREEN, '28px 32px 30px'),
         cell(f'''<div style="font-size:13px;line-height:20px;color:#5E6B60;text-align:center;">No purchase necessary. Closes {day(GIVE['closes'])}, 11:59&nbsp;pm ET. Ontario residents, 18+. Two prizes, approximate value $(to fill in) in total. Chances of winning depend on how many entries we get. Winners must correctly answer a math skill-testing question. Not sponsored, endorsed or run by Instagram. Full rules: jeffsjunk.ca/(link).</div>''', CREAM_F, '20px 32px 22px'),
         xmas_footer(pics['logo'])]
    text = f'''DRAFT FOR JAKE - prizes, entry numbers and rules are not final

THE JEFF'S JUNK CHRISTMAS GIVEAWAY
Book a bin. You could win big.
Get in by {GIVE['closes']}. We draw the winners on {GIVE['draw']} and bring the prizes to their door on {GIVE['deliver']}.

WHAT YOU COULD WIN
''' + ''.join(f'{a}: {b}\n' for a, b in PRIZES) + f'''
HOW TO ENTER
100 entries: book a bin by {GIVE['closes']}
1 entry: comment on our video on Instagram @jeffsjunkbarrie. It's free, and every comment is another entry.
Do both for more chances to win.

Book: {FACTS['phone']}, hello@jeffsjunk.ca or jeffsjunk.ca

No purchase necessary. Closes {GIVE['closes']}, 11:59 pm ET. Ontario residents, 18+. Two prizes, approximate value $(to fill in) in total. Chances of winning depend on how many entries we get. Winners must correctly answer a math skill-testing question. Not sponsored, endorsed or run by Instagram. Full rules: jeffsjunk.ca/(link).

''' + XMAS_FOOT_TEXT
    return doc('Book a bin and get 100 entries. Prizes delivered Dec 23.', ''.join(o), 'Christmas Giveaway', side='#5E000B'), 'TEST – Christmas Giveaway (draft)', text

# ---------------------------------------------------------------- social posts (1080 x 1080)
SQ = 1080
ARIAL_B = 'C:/Windows/Fonts/arialbd.ttf'

def wrap(text, fnt, maxw):
    lines, cur = [], ''
    for word in text.split():
        test = (cur + ' ' + word).strip()
        if fnt.getlength(test) <= maxw:
            cur = test
        else:
            lines.append(cur); cur = word
    return lines + [cur]

def sq_head(lines, px, colour, hl_col, width=SQ):
    """A centred headline for a square; shrinks until it fits."""
    while max(font('anton', px).getlength(l.replace('*', '')) for l in lines) > width - 90:
        px -= 4
    return headline(lines, font('anton', px), colour, width=width, hl=dict(fg=hl_col), gap=0.98)[0]

def sq_strip(im, y, bg):
    """Bottom strip: logo pill, phone and website."""
    d = ImageDraw.Draw(im)
    d.rectangle((0, y, SQ, SQ), fill=rgba(bg))
    lg = fit_width(logo_pill(150), 230)
    im.alpha_composite(lg, (50, y + (SQ - y - lg.height) // 2))
    f = font('anton', 54)
    ink = '#FFFFFF' if bg in (GREEN, INK_F) else INK_F
    d.text((SQ - 50, y + (SQ - y) // 2 - 4), FACTS['phone'], font=f, anchor='rs', fill=rgba(ink))
    d.text((SQ - 50, y + (SQ - y) // 2 + 34), 'jeffsjunk.ca', font=font('archivo', 26), anchor='rs',
           fill=rgba(YELLOW if ink == '#FFFFFF' else GREEN))

def social_load_it():
    im = Image.new('RGBA', (SQ, SQ), rgba(GREEN))
    k = spaced('WE LEAVE IT,', font('archivo', 34), '#DDF1E4', 16, width=SQ)
    im.alpha_composite(k, (0, 60))
    h = sq_head(['*YOU LOAD IT!*'], 150, '#FFFFFF', YELLOW)
    im.alpha_composite(h, (0, 100))
    # the driveway photo in an arch with a white rim, sitting on the cream band
    ImageDraw.Draw(im).rectangle((0, 620, SQ, SQ), fill=rgba(CREAM_F))
    aw, ah, rim = 520, 560, 12
    src = v2('driveway-day.png')
    photo = src.crop((0, 0, int(src.height * aw / ah), src.height)).resize((aw, ah), Image.LANCZOS)
    def arch(w, h):
        return supersample((w, h), lambda d, k: (d.ellipse((0, 0, w * k, w * k), fill=255),
                                                d.rectangle((0, w * k // 2, w * k, h * k), fill=255)), mode='L', bg=0)
    x0, y0 = (SQ - aw) // 2, 290
    im.paste((255, 255, 255, 255), (x0 - rim, y0 - rim), arch(aw + 2 * rim, ah + 2 * rim))
    visible = min(ah, 860 - y0)
    m = arch(aw, ah).crop((0, 0, aw, visible))
    im.paste(photo.crop((0, 0, aw, visible)), (x0, y0), m)
    sq_strip(im, 860, INK_F)
    return im

def social_review():
    im = Image.new('RGBA', (SQ, SQ), rgba(CREAM_F))
    d = ImageDraw.Draw(im)
    d.text((SQ // 2, 215), RATING, font=font('anton', 190), anchor='ms', fill=rgba(INK_F))
    def star(cx, cy, r, col):
        pts = [(cx + (r if k % 2 == 0 else r * 0.42) * math.sin(k * math.pi / 5),
                cy - (r if k % 2 == 0 else r * 0.42) * math.cos(k * math.pi / 5)) for k in range(10)]
        d.polygon(pts, fill=rgba(col))
    for i in range(5):
        star(SQ // 2 - 190 + i * 95, 272, 34, '#E0A800')
    d.text((SQ // 2, 345), f'FROM {RATING_COUNT} GOOGLE REVIEWS', font=font('archivo', 30), anchor='ms', fill=rgba('#5E6B60'))
    # quote card
    q, who, _ = REVIEWS[0]
    f = ImageFont.truetype(ARIAL_B, 42)
    lines = wrap(q, f, 840)
    top, lh = 385, 58
    ch = 150 + lh * len(lines) + 50
    d.rounded_rectangle((60, top, SQ - 60, top + ch), radius=40, fill=(255, 255, 255, 255), outline=rgba('#E7DFCB'), width=4)
    d.text((110, top + 110), '“', font=ImageFont.truetype('C:/Windows/Fonts/georgiab.ttf', 120), anchor='ls', fill=rgba(GREEN))
    for i, line in enumerate(lines):
        d.text((110, top + 150 + i * lh), line, font=f, anchor='ls', fill=rgba('#2E2A22'))
    d.text((110, top + 150 + len(lines) * lh + 30), who.upper() + ' · GOOGLE REVIEW', font=font('archivo', 28), anchor='ls', fill=rgba(GREEN))
    sq_strip(im, 880, GREEN)
    return im

def social_spring():
    im = Image.new('RGBA', (SQ, SQ), rgba(CREAM_F))
    ImageDraw.Draw(im).rectangle((0, 0, SQ, 330), fill=rgba(GREEN))
    k = spaced('IT’S TIME FOR A', font('archivo', 32), '#DDF1E4', 14, width=SQ)
    im.alpha_composite(k, (0, 56))
    h = sq_head(['*SPRING* CLEAN-UP'], 150, '#FFFFFF', YELLOW)
    im.alpha_composite(h, (0, 104))
    w = wave(GREEN, CREAM_F).resize((SQ, 60), Image.LANCZOS)
    im.alpha_composite(w, (0, 322))
    pic = junk_into_bin(CREAM_F)
    pic = pic.resize((int(pic.width * 520 / pic.height), 520), Image.LANCZOS)
    im.alpha_composite(pic, ((SQ - pic.width) // 2, 375))
    sq_strip(im, 900, GREEN)
    return im

def write_social():
    folder = OUT / 'social'
    folder.mkdir(exist_ok=True)
    for name, fn in (('we-leave-it', social_load_it), ('google-review', social_review), ('spring-clean-up', social_spring)):
        fn().convert('RGB').save(folder / f'{name}.jpg', quality=90, optimize=True)
        print(f'social/{name}.jpg')

EMAILS = dict(pickup=build_pickup, junk=build_junk, spring=build_spring, christmas=build_christmas,
              santa=build_santa, globe=build_globe, giveaway=build_giveaway)

if __name__ == '__main__':
    # python build.py            -> every email and the social posts
    # python build.py christmas  -> just the emails named
    for key in sys.argv[1:] or EMAILS:
        write_email(key, EMAILS[key])
    if not sys.argv[1:]:
        write_social()
