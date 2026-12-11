"""Makes a send copy of a built mockup email with at most 10 pictures.

    python email-mockups/pack_for_send.py email-mockups/confirm/F

The Gmail connector attaches at most 10 files to one email. This copy:
1. joins pictures that sit in back-to-back rows into one picture (padding and background
   included), so it looks the same and the words stay live text;
2. only if that is not enough, turns the fewest text rows that sit between pictures into
   pictures of themselves (drawn by headless Chrome at 2x), never a row with a link in it,
   so the phone button stays tappable.
The built email itself is not changed: this is only for sending tests. Writes FOLDER/send/
(email.html, manifest.json, pictures) and fails if it is still over 10 pictures.
"""
import json, re, sys, shutil, subprocess, tempfile
from pathlib import Path
from PIL import Image, ImageChops

S = 2
LIMIT = 10
CHROME = r'C:/Program Files/Google/Chrome/Application/chrome.exe'
START = re.compile(r'^<tr><td bgcolor="(#[0-9A-Fa-f]{6})" align="center" style="padding:([^"]*);">', re.M)
IMG_ROW = re.compile(r'<tr><td bgcolor="(#[0-9A-Fa-f]{6})" align="center" style="padding:([^;]*);">'
                     r'<img src="cid:att(\d+)" width="600" height="\d+" alt="([^"]*)"[^>]*></td></tr>\n$')
END = '</table>\n</td></tr></table></body>'

def pads(p):
    v = [int(x.replace('px', '')) for x in p.split()]
    return (v[0], v[2]) if len(v) >= 3 else (v[0], v[0])

class Row:
    """kind: 'pic' (one full-width picture), 'gif', or 'html'. cids: pictures it uses."""
    def __init__(self, text, files):
        self.text, self.cids = text, set(int(c) for c in re.findall(r'cid:att(\d+)', text))
        self.bg = START.match(text).group(1)
        m = IMG_ROW.match(text)
        self.kind = 'html'
        if m:
            self.kind = 'gif' if files[int(m.group(3))].endswith('.gif') else 'pic'
            self.pad, self.alt = pads(m.group(2)), m.group(4)

def count(rows, flat=frozenset()):
    """Pictures the email would need if the rows in `flat` became pictures too."""
    pics, run = set(), False
    for i, r in enumerate(rows):
        if r.kind == 'pic' or i in flat:
            if not run:
                pics.add(('run', i))
            run = True
        else:
            run = False
            pics |= {('cid', c) for c in r.cids}
    return len(pics)

def render(row_html, folder, files):
    """Draws one HTML row at 2x on magenta and trims the magenta away."""
    html = re.sub(r'cid:att(\d+)', lambda m: (folder / files[int(m.group(1))]).resolve().as_uri(), row_html)
    page = ('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#FF00FF;">'
            f'<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;">{html}</table></body></html>')
    with tempfile.TemporaryDirectory() as tmp:
        src, shot = Path(tmp) / 'row.html', Path(tmp) / 'row.png'
        src.write_text(page, encoding='utf-8')
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
                        f'--force-device-scale-factor={S}', '--window-size=600,3000', f'--screenshot={shot}', src.as_uri()],
                       check=True, capture_output=True)
        im = Image.open(shot).convert('RGB')
    box = ImageChops.difference(im, Image.new('RGB', im.size, (255, 0, 255))).getbbox()
    return im.crop((0, 0, 600 * S, box[3]))

def main(folder):
    folder = Path(folder)
    out = folder / 'send'
    if out.exists():
        shutil.rmtree(out)
    out.mkdir()
    html = (folder / 'email.html').read_text(encoding='utf-8')
    man = json.loads((folder / 'manifest.json').read_text(encoding='utf-8'))
    files = [a['file'] for a in man['attachments']]
    starts = [m.start() for m in START.finditer(html)]
    end = html.index(END)
    rows = [Row(html[a:b], files) for a, b in zip(starts, starts[1:] + [end])]
    # choose text rows to draw as pictures, fewest first, until it fits
    flat = set()
    while count(rows, flat) > LIMIT:
        options = [i for i, r in enumerate(rows) if r.kind == 'html' and i not in flat and 'href=' not in r.text]
        best = min(options, key=lambda i: (count(rows, flat | {i}), len(rows[i].text)))
        if count(rows, flat | {best}) >= count(rows, flat):
            raise SystemExit(f'{folder}: cannot get under {LIMIT + 1} pictures')
        flat.add(best)
    # build the new rows
    new, att, run = [], [], []
    def close_run():
        if not run:
            return
        if len(run) == 1 and run[0][0].kind == 'pic' and run[0][1] is None:
            new.append(run[0][0].text)              # a lone picture stays as it was
        else:
            blocks = []
            for r, im in run:
                if im is None:
                    pic = Image.open(folder / files[next(iter(r.cids))]).convert('RGBA')
                    top, bottom = r.pad
                    im = Image.new('RGB', (pic.width, pic.height + (top + bottom) * S), r.bg)
                    im.paste(pic, (0, top * S), pic)        # see-through headings sit on the row colour
                blocks.append(im)
            full = Image.new('RGB', (600 * S, sum(b.height for b in blocks)))
            y = 0
            for b in blocks:
                full.paste(b, (0, y)); y += b.height
            name = f'joined-{len(att)}.jpg'
            full.save(out / name, quality=88, optimize=True, progressive=True)
            alt = '. '.join(r.alt for r, _ in run if getattr(r, 'alt', ''))
            new.append(f'<tr><td bgcolor="{run[0][0].bg}" align="center" style="padding:0;"><img src="cid:J{name}" width="600" '
                       f'height="{full.height // S}" alt="{alt}" border="0" style="display:block;width:100%;'
                       f'max-width:600px;height:auto;margin:0 auto;border:0;"></td></tr>\n')
            att.append(name)
        run.clear()
    for i, r in enumerate(rows):
        if r.kind == 'pic':
            run.append((r, None))
        elif i in flat:
            run.append((r, render(r.text, folder, files)))
        else:
            close_run()
            new.append(r.text)
    close_run()
    html = html[:starts[0]] + ''.join(new) + html[end:]
    # number the pictures in order of first use
    order, manifest = {}, []
    def renum(m):
        key = m.group(1)
        if key not in order:
            order[key] = len(manifest)
            if key.startswith('J'):
                manifest.append({'file': key[1:], 'mime': 'image/jpeg'})
            else:
                a = man['attachments'][int(key[3:])]
                shutil.copy(folder / a['file'], out / a['file'])
                manifest.append(a)
        return f'"cid:att{order[key]}"'
    html = re.sub(r'"cid:(att\d+|Jjoined-\d+\.jpg)"', renum, html)
    (out / 'email.html').write_text(html, encoding='utf-8')
    prev = html
    for i, a in enumerate(manifest):
        prev = prev.replace(f'"cid:att{i}"', f'"{a["file"]}"')
    (out / 'preview.html').write_text(prev, encoding='utf-8')
    (out / 'manifest.json').write_text(json.dumps({'subject': man['subject'], 'attachments': manifest},
                                                  indent=2, ensure_ascii=False), encoding='utf-8')
    size = sum((out / a['file']).stat().st_size for a in manifest)
    print(f'{folder}: {len(manifest)} pictures ({len(files)} before), {len(flat)} text rows drawn, {size / 1024:.0f} KB')
    if len(manifest) > LIMIT:
        raise SystemExit(f'{folder}: still {len(manifest)} pictures')

if __name__ == '__main__':
    main(sys.argv[1])
