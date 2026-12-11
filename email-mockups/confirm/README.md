# Bin drop-off confirmation email — five mockups (A–E)

Designed versions of the drop-off confirmation the office sends today as plain text.
Each one has a sister among the 2026-12-04 review-request emails:

| | Look | Main picture | Motion |
|---|---|---|---|
| A | Bold green, chunky headline | The bin on the left of a driveway (photo); the Hino truck in "When we show up" | Shine across "BOOKED!" |
| B | Dark with gold | The 14 yard bin on a cream card | Gold shimmer on "CONFIRMED" |
| C | Cream postcard, rounded retro font | Five bins in a gravel yard as a postcard, stamp + postmark kept off the decals | Swash draws under "on its way!" |
| D | Big show, yellow | Green Hino truck on yellow rays | Scrolling ticker top and bottom, shine on "COMING!" |
| E | Clean white, tappable tiles | The driveway photo with round corners; the Hino truck in "When we show up" | Tick draws into the "Confirmed" chip |
| F | Big-brand look from Jake's Pinterest picks (see PINTEREST-RESEARCH.md) | Driveway photo in an arch breaking out of the green, size sticker; bin with fact bubbles; truck standing on its panel | Shine across "BOOKED!" |

All five share the same facts, in the same order: Hi {name} → drop-off and pick-up date
tiles → rental duration → address and driveway side → what can't go in (with the real
4 and 7 yard bins beside the dirt/concrete rule) → don't overload (the real 14 yard bin
with a fill line) → 8 AM–8 PM timing → office phone → sign-off → footer. The wording
follows the office's current email and rules. No prices, no owner names.

Sample customer: Sarah, 14 yard bin, 48 Maple Grove Crescent, Innisfil (made up),
drop-off Mon Dec 14, pick-up Mon Dec 21, 7 days, left side of the driveway.

## What's in each folder

- `email.html` — the email to send. Pictures are `cid:att0`, `cid:att1`… in the order
  `manifest.json` lists them (that order is what the Gmail connector expects).
- `preview.html` — the same email with plain picture paths, to open in a browser.
- `email.txt` — plain-text version, sent alongside the HTML.
- `manifest.json` — subject line and the picture list.
- the pictures (PNG/JPG for stills, GIF for motion; every GIF's first frame is a
  finished still, which is all Outlook on Windows shows).

Each email is under 1 MB of pictures (D, with the ticker, is the largest at ~790 KB).

## Rebuild

```bash
git fetch origin review-email-art
python3 email-mockups/confirm/build.py
node email-mockups/confirm/shoot.js /some/folder 600 1
```

`build.py` reads the ChatGPT redraws from `art-v2/` (see `CHATGPT-PROMPTS.md`), the rest
from `assets/` on this branch. The sign-off glove is green on light in every email (B's
sign-off band is cream for that reason). Without node, headless Chrome takes the same
screenshots: `chrome --headless=new --window-size=600,9000 --screenshot=out.png file:///.../A/preview.html`. `shoot.js` takes full-height screenshots of every
`preview.html` (Playwright) and fails if a picture doesn't load.

## Fonts

The review emails were built on Windows with Impact, Cooper Black and Segoe UI Black.
This build ran on Linux, so it uses close open-licence fonts (in `fonts/`, SIL OFL):
Anton (for Impact), Bebas Neue (ticker), Archivo Black (for Segoe UI Black) and
Caprasimo (made as a Cooper Black look-alike). These only matter for the headline
pictures; the live text uses fonts every phone has.

## Email-safe rules followed

Tables 600 px wide; colours on `bgcolor` (the Gmail connector drops `background:`
styles); the phone number is printed as text as well as linked (it drops `tel:` links);
headlines and art are pictures, names, dates and rules are live text.
