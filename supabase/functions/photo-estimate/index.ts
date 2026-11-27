// photo-estimate — the AI read of a Needs quoting request (Jake, 2026-11-27).
// Fired by the photo_quotes_posted trigger with {secret, id}. Sends the photos to Gemini
// with our own item sizes (furniture_prices.vol, the same cubic feet the Furniture Quote
// calculator uses, against its 800 ft3 truck) and stores what it saw in photo_quote_ai:
// the items, total cubic feet, anything that changes the price, a one-line summary.
// A dollar suggestion is added only once photo_price_fit() has 30 priced requests to
// learn from — a straight line through the team's own prices against the AI's cubic feet.
//
// {secret, dry:true, photos:[urls], note?, service?} runs the same read without saving,
// for testing. `secret` is push_config.trigger_secret, like send-push.
// GEMINI_API_KEY is the same Edge Function secret the AI Advisor uses. Deployed with
// verify_jwt off: only the database trigger calls this, and the secret locks it.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SB_SECRET_KEY')!);
const MODEL = 'gemini-3.5-flash';
const TRUCK_FT3 = 800;       // usable box, same as DRDC_CAP in app-drdcalc.js
const MAX_PHOTOS = 10;       // enough to see a load; keeps each call small
const LEARN_FROM = 30;       // priced requests before a dollar figure is suggested

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          ft3_each: { type: 'NUMBER' },
        },
        required: ['name', 'qty', 'ft3_each'],
      },
    },
    total_ft3: { type: 'NUMBER' },
    flags: { type: 'ARRAY', items: { type: 'STRING' } },
    summary: { type: 'STRING' },
  },
  required: ['items', 'total_ft3', 'flags', 'summary'],
};

function scrub(s: string) { return s.replace(/key=[\w-]+/g, 'key=***'); }

async function photoPart(url: string) {
  // Cloudinary resizes on the way out; 1024px is plenty to recognise furniture.
  const small = url.includes('/upload/') ? url.replace('/upload/', '/upload/w_1024,q_auto,f_jpg/') : url;
  const r = await fetch(small);
  if (!r.ok) throw new Error('photo ' + r.status + ': ' + url);
  return { inline_data: { mime_type: 'image/jpeg', data: encodeBase64(new Uint8Array(await r.arrayBuffer())) } };
}

async function readPhotos(photos: string[], note: string, service: string) {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const sizes = await db.from('furniture_prices').select('name,vol').eq('active', true).gt('vol', 0).order('name');
  if (sizes.error) throw sizes.error;
  const sizeList = sizes.data.map((s) => `${s.name}: ${s.vol}`).join('; ');

  const prompt = [
    "You size junk removal jobs for Jeff's Junk, a junk removal company in Barrie, Ontario.",
    `The customer sent these photos of what they want taken away. The truck box holds ${TRUCK_FT3} cubic feet.`,
    `Service asked for: ${service}.`,
    note ? `What the office was told: ${note}` : '',
    `Our own sizes, in cubic feet, for common items — use these when an item matches: ${sizeList}.`,
    'For anything else, estimate its cubic feet as loaded on a truck (not flat-packed).',
    'List every item to be removed once, even if it shows in several photos. For loose piles (bags, boxes, debris), estimate the pile.',
    'flags: short notes on anything that changes the price or the job, for example "Fridge or freezer (freon)", "Mattress", "Tires", "Paint or chemicals", "Very heavy item", "Stairs or basement", "Hard to reach", "Needs taking apart". Empty if none.',
    'summary: one plain sentence for the team, like "Couch, fridge and about 10 boxes from a basement."',
    'total_ft3 is the sum of qty × ft3_each.',
  ].filter(Boolean).join('\n');

  const parts: unknown[] = [{ text: prompt }];
  for (const u of photos.slice(0, MAX_PHOTOS)) parts.push(await photoPart(u));

  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 8000, responseMimeType: 'application/json', responseSchema: SCHEMA },
    }),
  });
  if (!resp.ok) throw new Error('gemini ' + resp.status + ': ' + scrub((await resp.text()).slice(0, 400)));
  const data = await resp.json();
  // Gemini 3.x can return thinking parts before the answer; take every non-thought part.
  const text = ((data?.candidates?.[0]?.content?.parts ?? []) as Array<Record<string, unknown>>)
    .filter((p) => p.thought !== true && typeof p.text === 'string').map((p) => p.text as string).join('');
  const finish = data?.candidates?.[0]?.finishReason ?? '';
  if (!text) throw new Error('gemini gave no answer (finishReason ' + finish + ')');
  if (finish === 'MAX_TOKENS') throw new Error('gemini answer was cut off');
  return JSON.parse(text) as { items: { name: string; qty: number; ft3_each: number }[]; total_ft3: number; flags: string[]; summary: string };
}

async function suggest(ft3: number) {
  const r = await db.rpc('photo_price_fit');
  if (r.error) throw r.error;
  const f = r.data[0];
  if (!f || f.n < LEARN_FROM || f.slope == null) return { price: null, price_high: null, based_on: f ? f.n : 0 };
  const mid = Number(f.intercept) + Number(f.slope) * ft3;
  const spread = Number(f.spread);
  const r5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);
  return { price: r5(mid * (1 - spread)), price_high: r5(mid * (1 + spread)), based_on: f.n };
}

Deno.serve(async (req) => {
  const body = await req.json().catch(() => ({}));
  const cfg = await db.from('push_config').select('trigger_secret').eq('id', 1).single();
  if (cfg.error || !cfg.data.trigger_secret || body.secret !== cfg.data.trigger_secret) {
    return new Response('forbidden', { status: 403 });
  }

  if (body.dry) {
    try {
      const seen = await readPhotos(body.photos, body.note || '', body.service || 'Junk Removal');
      return Response.json({ seen, truck_pct: Math.round(seen.total_ft3 / TRUCK_FT3 * 100), suggestion: await suggest(seen.total_ft3) });
    } catch (e) {
      return Response.json({ error: scrub(String((e as Error).message)) }, { status: 500 });
    }
  }

  const q = await db.from('photo_quotes').select('id,photos,note,service').eq('id', body.id).single();
  if (q.error) return new Response('no such photo quote', { status: 404 });
  try {
    const seen = await readPhotos(q.data.photos, q.data.note || '', q.data.service);
    const s = await suggest(seen.total_ft3);
    const w = await db.from('photo_quote_ai').update({
      status: 'done', items: seen.items, total_ft3: seen.total_ft3, flags: seen.flags, summary: seen.summary,
      price: s.price, price_high: s.price_high, based_on: s.based_on, error: null, updated_at: new Date().toISOString(),
    }).eq('request_id', q.data.id);
    if (w.error) throw w.error;
    return Response.json({ ok: true });
  } catch (e) {
    const msg = scrub(String((e as Error).message));
    console.error('photo-estimate', q.data.id, msg);
    await db.from('photo_quote_ai').update({ status: 'error', error: msg, updated_at: new Date().toISOString() }).eq('request_id', q.data.id);
    return Response.json({ error: msg }, { status: 500 });
  }
});
