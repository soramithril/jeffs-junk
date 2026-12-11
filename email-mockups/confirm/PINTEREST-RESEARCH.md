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
| ✓ / ✗ pill lists ("ours vs theirs") | Remedy, MUZE | Half: ✗ pills for what can't go in (see "Needs Jake" below) |
| A round sticker on the photo | many | Yes: "14 YARD" sticker on the arch |
| Reviews with stars ("What others say", "Loved by 2,800+") | all four | **No** — needs real reviews |
| A row of three icons ("Low calorie · Always vegan · Live & raw") | Remedy, MUZE | **No** — needs claims Jake signs off |
| Floating props round the edges (fruit, cinnamon) | BTR, Remedy, RUVI | No — could be junk items (old chair, boxes) drawn in ChatGPT |
| Dashed coupon box + pill button | Sound, BTR, RUVI | No — money lives in QuickBooks; only if Jake wants a referral offer |

## Needs Jake before it goes further

1. **"What CAN go in" list** — F only has the ✗ side. A ✓ side (furniture, renovation
   debris, yard waste…) would make it a true "ours vs theirs", but only with the office's real list.
2. **Reviews** — two or three real Google reviews, with first name + initial, to fill a
   "What your neighbours say" band. Never made up.
3. **Three-icon row** — three short true claims, e.g. "Local Barrie crew", "Drop-offs 8 AM–8 PM",
   "4 to 20 yard bins" (sizes to be confirmed).
4. **Floating junk** — OK to have ChatGPT draw cut-out junk (chair, mattress, boxes) to scatter
   round the edges the way the drink emails scatter fruit?

## When F goes live

The sticker ("14 YARD") and the bubbles are pictures, so the app needs one set per bin size
(drawn once by `build.py`). Everything that changes per booking (name, dates, address, side)
stays live text, as in A–E.

## Other places the same look works

- **Pick-up reminder** ("Bin day is tomorrow!") — same tracker with step 3 lit, the 8 AM rule
  in yellow, the call button.
- **Junk removal booking confirmation** — same layout, truck hero instead of the bin.
- **Review request** (sister branch `review-email-art`) — stars, "What others say" band, the
  green glove, arch photo.
- **Spring clean-up email to past customers** — big kicker headline, bin sizes as product
  cards with "Book now" pills, the three-icon row.
- **Facebook / Instagram posts** — the arch photo + sticker + kicker headline crops straight to
  a square post; the fact-bubble bin works as a carousel slide.
