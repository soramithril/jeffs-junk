// furniture-photo-count — the AI's first count on the Furniture Quote page (Jake, 2026-12-04).
// The page sends the customer's photos; Gemini says which items from OUR furniture price
// list it can see and how many, plus anything it sees that is not on the list. It never
// prices anything and never saves anything: the page shows the count and asks the person
// quoting whether it is right before a single item goes on the quote.
//
// Body: {photos:[Cloudinary URLs]}. Answer: {items:[line], other:[line], looked_at}, where a line is
// {name, qty, look, photos, spots}: look = a few words to tell it apart ("brown, left side"), photos = the
// numbers of the photos it shows in (1 = the first one sent), clearest view first. Pieces that are
// in different photos come as separate lines, so a name can repeat. spots = where to draw it:
// [{photo, box: [top, left, bottom, right]}], each 0 to 1000 across that photo.
// `name` in items is always an exact name from furniture_prices (the schema's enum).
// GEMINI_API_KEY is the same Edge Function secret ai-advisor and photo-estimate use.
// Deployed with verify_jwt on; the signed-in check below keeps it to staff.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

const CORS = {
  'Access-Control-Allow-Origin': 'https://soramithril.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SECRET_KEY = Deno.env.get('SB_SECRET_KEY')!;
const db = createClient(Deno.env.get('SUPABASE_URL')!, SECRET_KEY);
const MODEL = 'gemini-3.5-flash';   // same model photo-estimate reads photos with
const MAX_PHOTOS = 10;              // same cap as photo-estimate; keeps each call small
// Only our own Cloudinary account's pictures are fetched, so this can't be pointed elsewhere.
const PHOTO_HOST = 'https://res.cloudinary.com/dglezca2l/';

function scrub(s: string) { return s.replace(/key=[\w-]+/g, 'key=***'); }

async function photoPart(url: string) {
  // Cloudinary resizes on the way out; 1024px is plenty to recognise furniture.
  const r = await fetch(url.replace('/upload/', '/upload/w_1024,q_auto,f_jpg/'));
  if (!r.ok) throw new Error('photo ' + r.status);
  return { inline_data: { mime_type: 'image/jpeg', data: encodeBase64(new Uint8Array(await r.arrayBuffer())) } };
}

async function countItems(photos: string[], key: string) {
  const list = await db.from('furniture_prices').select('name').eq('active', true).order('name');
  if (list.error) throw list.error;
  const names = list.data.map((r) => r.name as string);

  const fields = { qty: { type: 'INTEGER' }, look: { type: 'STRING' }, spots: { type: 'ARRAY', items: { type: 'OBJECT', properties: { photo: { type: 'INTEGER' }, box_2d: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['photo', 'box_2d'] } } };
  const line = { type: 'OBJECT', properties: { name: { type: 'STRING' }, ...fields }, required: ['name', 'qty', 'look', 'spots'] };
  const schema = {
    type: 'OBJECT',
    properties: {
      items: { type: 'ARRAY', items: { ...line, properties: { name: { type: 'STRING', enum: names }, ...fields } } },
      other: { type: 'ARRAY', items: line },
    },
    required: ['items', 'other'],
  };

  const prompt = [
    "You count furniture for Jeff's Junk, which picks up donated furniture for a furniture bank in Barrie, Ontario.",
    'The customer sent these photos of the furniture they want picked up.',
    'items: every piece of furniture in the photos that matches a name on our price list, with how many. Use the closest matching name; pick by size where the list has sizes (for example by number of seats, or bed size).',
    'other: anything the customer plainly wants taken that has no reasonable match on the price list, named in a few plain words, with how many.',
    'Count each physical item once, even when it shows in several photos. Count sets piece by piece (four dining chairs are qty 4).',
    'spots: every place the line shows, clearest view first: photo is the photo number, box_2d is a tight box around it as [ymin, xmin, ymax, xmax], each 0 to 1000. When a line has several pieces, give each piece its own box, or one box around them when they stand together. Give pieces that are in different photos separate lines, even when they have the same name. A piece you already listed is never listed again for another photo: add a spot for that photo to its line.',
    'look: two to five plain words that tell the piece apart in its photo, such as its colour and where it stands.',
    'Leave out the room itself, fixtures, and small clutter. If you are not reasonably sure an item is there, leave it out.',
    'Our price list: ' + names.join('; ') + '.',
  ].join('\n');

  const t0 = Date.now();
  const parts: unknown[] = [{ text: prompt }, ...(await Promise.all(photos.map(photoPart))).flatMap((p, i) => [{ text: 'Photo ' + (i + 1) + ':' }, p])];
  const t1 = Date.now();
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      // Low thinking: on the default a count of 6 photos took 45 s (2026-12-30).
      generationConfig: { temperature: 0.2, maxOutputTokens: 8000, thinkingConfig: { thinkingLevel: 'low' }, responseMimeType: 'application/json', responseSchema: schema },
    }),
  });
  if (!resp.ok) throw new Error('gemini ' + resp.status + ': ' + (await resp.text()).slice(0, 400));
  const data = await resp.json();
  console.log(`furniture-photo-count: ${photos.length} photos fetched in ${t1 - t0} ms, counted in ${Date.now() - t1} ms`);
  // Gemini 3.x can return thinking parts before the answer; take every non-thought part.
  const text = ((data?.candidates?.[0]?.content?.parts ?? []) as Array<Record<string, unknown>>)
    .filter((p) => p.thought !== true && typeof p.text === 'string').map((p) => p.text as string).join('');
  const finish = data?.candidates?.[0]?.finishReason ?? '';
  if (!text) throw new Error('gemini gave no answer (finishReason ' + finish + ')');
  if (finish === 'MAX_TOKENS') throw new Error('gemini answer was cut off');
  type Line = { name: string; qty: number; look: string; spots: { photo: number; box_2d: number[] }[] };
  const seen = JSON.parse(text) as { items: Line[]; other: Line[] };
  const real = (lines: Line[]) => lines.filter((l) => l.qty > 0)
    .map((l) => {
      const there = l.spots.filter((s) => s.photo >= 1 && s.photo <= photos.length);
      // A box that makes no sense is left out; the item still belongs to that photo.
      const boxed = there.filter(({ box_2d: b }) => b.length === 4 && b.every((n) => n >= 0 && n <= 1000) && b[2] > b[0] && b[3] > b[1]);
      return { name: l.name, qty: l.qty, look: l.look, photos: [...new Set(there.map((s) => s.photo))], spots: boxed.map((s) => ({ photo: s.photo, box: s.box_2d })) };
    });
  return { items: real(seen.items), other: real(seen.other) };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: CORS });
  const json = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  try {
    // Staff only. verify_jwt also passes the publishable key every visitor has, so
    // confirm a real signed-in user — the same check ai-advisor and places-proxy make.
    const userResp = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', {
      headers: { Authorization: req.headers.get('authorization') || '', apikey: SECRET_KEY },
    });
    if (!userResp.ok) return json({ error: 'not_signed_in' }, 401);

    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) return json({ error: 'not_configured' });

    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const photos = Array.isArray(body.photos) ? body.photos as unknown[] : [];
    if (!photos.length) return json({ error: 'no_photos' }, 400);
    if (!photos.every((u) => typeof u === 'string' && u.startsWith(PHOTO_HOST) && u.includes('/upload/'))) {
      return json({ error: 'bad_photo_url' }, 400);
    }
    const looked = (photos as string[]).slice(0, MAX_PHOTOS);
    return json({ ...await countItems(looked, key), looked_at: looked.length });
  } catch (e) {
    const msg = scrub(String((e as Error).message));
    console.error('furniture-photo-count', msg);
    return json({ error: 'exception', detail: msg }, 500);
  }
});
