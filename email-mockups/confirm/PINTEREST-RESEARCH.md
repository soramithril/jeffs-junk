# Pinterest research: marketing emails → Jeff's Junk (2026-12-11)

Looked at: Pinterest searches "order confirmation email design" and "booking confirmation
email design", plus the four boards Jake picked (Sound / BTR Nation / RUVI, Suja / Remedy,
MUZE, Hala Pop). Mockup **F** in this folder puts the findings into one confirmation email.

## What the good ones do

| Pattern | Seen in | In F? |
|---|---|---|
| Small spaced-out line over a huge one-word headline ("H E R E ' S  Y O U R / 15% OFF") | Sound, RUVI | Yes: "Y O U R  B I N  I S / BOOKED!" |
| Product breaks out of its frame (hand out of the photo, can falling into an arch) | Sound, Hala Pop, Suja | Yes: arch photo straddles green and cream; truck stands on its panel |
| Arch-shaped and wavy picture edges instead of boxes | Hala Pop, Suja, Sound | Yes: arch hero, two wave edges |
| Round fact bubbles with curly lines pointing at the product | BTR Nation | Yes: "14 YARD / FILL TO THE TOP / 8 AM–8 PM" round the real bin |
| A step tracker under the headline (ordered → shipped → delivered) | Etsy, Crocs, YETI, Skechers, "You're officially in!" | Yes: Booked ✓ → Drop-off ↓ → Pick-up ↑ (same arrows as the app's bin guy) |
| ✓ / ✗ pill lists ("ours vs theirs") | Remedy, MUZE | Yes: ✓ "what CAN go in" (website's list) above the ✗ "what can't" |
| A round sticker on the photo | many | Yes: "14 YARD" sticker on the arch |
| Reviews with stars ("What others say", "Loved by 2,800+") | all four | Yes: 4.9 ★ from 271 Google reviews + three real quotes |
| A row of three icons ("Low calorie · Always vegan · Live & raw") | Remedy, MUZE | Yes: No driveway marks · Simcoe County · Since 1992 |
| Floating props round the edges (fruit, cinnamon) | BTR, Remedy, RUVI | Yes: ChatGPT cut-outs (armchair, chair, rug, boxes, lamp) in art-v2/junk-floating.png |
| Dashed coupon box + pill button | Sound, BTR, RUVI | No — money lives in QuickBooks; only if Jake wants a referral offer |

## Where each new fact came from (2026-12-11)

- **✓ list** (Yard waste · Clear-outs · Moving or right-sizing · Building-site waste) — the
  jeffsjunk.ca home page sections. Furniture isn't named, but the junk picture shows an
  armchair, chair, rug and lamp: **Jake to confirm** that's fine in a bin.
- **Reviews** — the Google Business Profile, read the same day, quoted word for word:
  Cindy (bin deliveries), Susan O. (praises Kelly), Diego L. (contracting business). The
  rating (4.9) and count (271) change — refresh them before anything goes live.
- **"No driveway marks"** — bin rental page: the crew places wood under the bin.
- **"Simcoe County and the surrounding area"** — home page.
- **"Since 1992"** — the website's own search description. **Jake to confirm** the year.
- **14 yard "Most popular", 20 yard "Construction"** — bin rental page. The 4 yard is left out
  of the spring email on purpose: the website calls it "yard waste only" but the office email
  says 4 or 7 yard for dirt and concrete — **Jake to say which is right**.
- **Pick-up reminder and junk removal wording** — the office's own templates in the app
  ("Pick-up Scheduled", "Appointment Confirmation", and the extension template's "If you need
  the bin longer, just give us a call or reply to this email").

## When F goes live

The sticker ("14 YARD") and the bubbles are pictures, so the app needs one set per bin size
(drawn once by `build.py`). Everything that changes per booking (name, dates, address, side)
stays live text, as in A–E.

## Other places the same look works

Built 2026-12-11 in `email-mockups/more/` (run `python email-mockups/more/build.py`): the pick-up
reminder, the junk removal confirmation, the spring clean-up email and three square posts.
The spring email is marketing, so it carries an unsubscribe line (Canada's anti-spam law needs
one on anything sent to past customers); the link is a placeholder.

- **Pick-up reminder** ("Bin day is tomorrow!") — same tracker with step 3 lit, the 8 AM rule
  in yellow, the call button.
- **Junk removal booking confirmation** — same layout, truck hero instead of the bin.
- **Review request** (sister branch `review-email-art`) — stars, "What others say" band, the
  green glove, arch photo.
- **Spring clean-up email to past customers** — big kicker headline, bin sizes as product
  cards with "Book now" pills, the three-icon row.
- **Facebook / Instagram posts** — the arch photo + sticker + kicker headline crops straight to
  a square post; the fact-bubble bin works as a carousel slide.
