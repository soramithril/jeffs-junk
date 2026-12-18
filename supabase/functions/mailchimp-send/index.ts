// Mailchimp send — adds a Marketing list to a Mailchimp audience and tags it (office staff only).
// Nobody is emailed from here: Sam still writes and sends the campaign in Mailchimp, to the tag.
// MAILCHIMP_API_KEY must be set as an Edge Function secret (Supabase dashboard → Edge Functions
// → Secrets). Until it is, every call returns {error:'not_configured'} and the page says how.
//
// Modes:
//   audiences → {audiences:[{id,name,members}]}
//   add       → {audience, tag, people:[{email,name}]} at most 500 a call
//               ← {added, existing, failed:[{email,error}]}
// People already in the audience are never changed (their name, their subscribe status):
// they only get the tag. Someone who unsubscribed stays unsubscribed.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const CORS = {
  'Access-Control-Allow-Origin': 'https://soramithril.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const STAFF = ['developer', 'owner', 'lead', 'office'];
const MAX = 500;

async function mc(key: string, method: string, path: string, body?: unknown) {
  const dc = key.split('-')[1];
  if (!dc) throw new Error('MAILCHIMP_API_KEY has no data-centre suffix (it should end like -us21)');
  const r = await fetch('https://' + dc + '.api.mailchimp.com/3.0' + path, {
    method,
    headers: { Authorization: 'Basic ' + btoa('jj:' + key), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const out = await r.json();
  if (!r.ok) throw new Error('Mailchimp ' + r.status + ': ' + (out.detail || out.title || 'error'));
  return out;
}

// The tag is a Mailchimp "static segment": find it by name, or make it.
async function tagId(key: string, audience: string, tag: string): Promise<number> {
  const got = await mc(key, 'GET', '/lists/' + audience + '/segments?type=static&count=1000&fields=segments.id,segments.name');
  const hit = got.segments.find((s: { name: string }) => s.name.toLowerCase() === tag.toLowerCase());
  if (hit) return hit.id;
  const made = await mc(key, 'POST', '/lists/' + audience + '/segments', { name: tag, static_segment: [] });
  return made.id;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: CORS });
  const json = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  try {
    // Office staff only, checked against the caller's own sign-in.
    const auth = req.headers.get('authorization') || '';
    const tierResp = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/staff_tier', {
      method: 'POST',
      headers: { Authorization: auth, apikey: Deno.env.get('SUPABASE_ANON_KEY') || '', 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!tierResp.ok) return json({ error: 'not_signed_in' }, 401);
    if (STAFF.indexOf(await tierResp.json()) === -1) return json({ error: 'not_allowed' }, 403);

    const key = Deno.env.get('MAILCHIMP_API_KEY');
    if (!key) return json({ error: 'not_configured' });

    const body = await req.json();
    if (body.mode === 'audiences') {
      const got = await mc(key, 'GET', '/lists?count=100&fields=lists.id,lists.name,lists.stats.member_count');
      return json({ audiences: got.lists.map((l: { id: string; name: string; stats: { member_count: number } }) =>
        ({ id: l.id, name: l.name, members: l.stats.member_count })) });
    }

    if (body.mode !== 'add') return json({ error: 'bad_mode' }, 400);
    const audience = String(body.audience || ''), tag = String(body.tag || '').trim();
    const people = body.people as { email: string; name: string }[];
    if (!audience || !tag || !Array.isArray(people) || !people.length) return json({ error: 'missing audience, tag or people' }, 400);
    if (people.length > MAX) return json({ error: 'at most ' + MAX + ' people a call' }, 400);

    const res = await mc(key, 'POST', '/lists/' + audience, {
      update_existing: false,
      members: people.map((p) => {
        const parts = String(p.name || '').trim().split(/\s+/);
        return {
          email_address: p.email,
          status_if_new: 'subscribed',
          merge_fields: { FNAME: parts[0] || '', LNAME: parts.slice(1).join(' ') },
        };
      }),
    });
    const existing: string[] = [], failed: { email: string; error: string }[] = [];
    (res.errors || []).forEach((e: { email_address: string; error: string; error_code: string }) => {
      if (e.error_code === 'ERROR_CONTACT_EXISTS') existing.push(e.email_address);
      else failed.push({ email: e.email_address, error: e.error });
    });
    const toTag = (res.new_members || []).map((m: { email_address: string }) => m.email_address).concat(existing);
    if (toTag.length) {
      const id = await tagId(key, audience, tag);
      const t = await mc(key, 'POST', '/lists/' + audience + '/segments/' + id, { members_to_add: toTag });
      (t.errors || []).forEach((e: { email_addresses: string[]; error: string }) =>
        e.email_addresses.forEach((em) => failed.push({ email: em, error: 'not tagged: ' + e.error })));
    }
    return json({ added: (res.new_members || []).length, existing: existing.length, failed });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
