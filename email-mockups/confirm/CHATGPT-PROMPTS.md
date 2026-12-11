# New pictures for the confirmation emails — ChatGPT prompts

Jake asked (2026-12-11) for the weak pictures to be redone in ChatGPT, judged as a senior
marketing designer would. This has to run from a Claude session on Jake's PC, because only
that can drive Chrome. Cloud sessions can't reach ChatGPT.

## Why each picture is being redone

| Picture now | Problem | Replace with |
|---|---|---|
| (none, new) | No picture shows what the email promises: a bin in a driveway | `driveway-day.png` |
| `assets/truck-bin-original.png` (side-view truck) | Bin far too short for the truck; soft/blurry. Already dropped from the emails | `truck-side.png` |
| `review:truck-green-bin.png` (white-cab Hino) | Best truck so far, but ChatGPT made up a licence-style number on the door ("MCC # ECA-…") | `truck-34.png` |
| `review:bins-scene.png` (C's postcard) | Green bins on a bright green floor (green on green); stickers differ from bin to bin | `bins-yard.png` |
| `review:thumbs-up.png` | Neon lime glove, not the brand green | `thumbs-up-green.png` |

Brand rules for every prompt: bins and bin bodies are always GREEN (#00853E family), never
black. Decals copy the reference exactly: the white vintage pickup logo with the
"JEFF'S JUNK.ca" sign, "BIN RENTAL", "& JUNK REMOVAL", "705-333-7767". No other words,
numbers, licence plates, watermarks or people. Photoreal, not cartoon.

## How to run it

1. In ChatGPT (image generation), start one new chat per picture.
2. Upload the reference files listed with each prompt (from this repo), then paste the prompt.
3. Check the result against the rules above: green bin, decals spelled right, phone number
   705-333-7767, nothing invented. Re-ask until it's clean.
4. Download at the largest size. Save into `email-mockups/confirm/art-v2/` with the file
   name given. Commit and push to the `confirm-email-mockups` branch.
5. Then `build.py` is switched over to the new pictures (A, D, E heroes; C postcard;
   sign-off glove) and the five emails are rebuilt and re-checked.

## 1. `driveway-day.png` — the hero: the bin in a driveway

References: `assets/tv-bin-14.png`, `assets/jeffs-junk-logo.png`

> Photorealistic daytime photograph of a typical detached house in Barrie, Ontario. A green
> 14-yard roll-off dumpster sits on the LEFT side of the paved driveway (left as seen from
> the street), parallel to the house, with room for a car beside it. The dumpster must match
> the uploaded reference exactly: same bright green paint, same white decals in the same
> places (vintage white pickup with the "JEFF'S JUNK.ca" sign, "BIN RENTAL", "JEFF'S",
> "JUNK.ca", "& JUNK REMOVAL", "705-333-7767"). Clear blue sky, soft late-morning light,
> tidy lawn, no snow. Camera at eye level from the end of the driveway, dumpster filling
> about half the frame, some sky above. No people, no vehicles, no other text, no
> watermark. Landscape 3:2.

## 2. `truck-side.png` — clean side view, bin the right length

References: `review-email-art` branch `assets/email/truck-green-bin.png`, `assets/tv-bin-14.png`

> Photorealistic studio side view (straight profile, facing left) of the roll-off truck in
> the first reference: white Hino cab with the green lower door panel and the
> "JEFF'S JUNK.ca" door logo. It is carrying the green 14-yard roll-off bin from the second
> reference. The bin runs the full length of the truck bed, from just behind the cab to
> the rear of the chassis, and sits as tall as the cab roof. Decals as in the reference,
> spelled correctly. Plain white seamless background with a soft shadow under the wheels.
> No licence plate, no registration or MCC numbers, no other text. Landscape 16:9.

## 3. `truck-34.png` — the A/E hero, fixed

References: `review-email-art` branch `assets/email/truck-green-bin.png`

> Recreate the uploaded truck photo as closely as possible: same angle, same white Hino cab,
> same green bin and decals. Remove the small text "MCC # ECA-..." from the lower door and
> any other registration numbers. Plain white seamless background with a soft floor shadow.
> Keep everything else identical. Landscape 16:9.

## 4. `bins-yard.png` — C's postcard

References: `review-email-art` branch `assets/email/bins-scene.png`, `assets/tv-bin-14.png`

> Photorealistic photo of five green roll-off dumpsters of different sizes neatly lined up
> in a clean gravel or light-grey concrete yard on a sunny day, soft shadows. Every bin
> carries identical decals from the second reference, in the same positions (vintage white
> pickup with the "JEFF'S JUNK.ca" sign, "BIN RENTAL", "JEFF'S", "JUNK.ca",
> "& JUNK REMOVAL", "705-333-7767"). Slightly high camera angle. No green floor, no people,
> no other text. Square 1:1.

## 5. `thumbs-up-green.png` — the sign-off glove

References: `review-email-art` branch `assets/email/thumbs-up.png`

> Same photo as the reference — a gloved hand giving a thumbs-up, dark green sleeve — but the
> glove's coloured parts are the deeper brand green #00853E instead of neon lime. Black
> textured palm as before. Plain light-grey background. Portrait 3:4.
