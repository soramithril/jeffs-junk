// send-push — web push notifications for the Jeff's Junk dashboard.
// Actions (POST JSON):
//   {action:'public-key'}                     -> returns the VAPID public key; generates
//                                                the keypair + trigger secret on first call.
//   {action:'notify', secret, event, ...}     -> sends pushes for an event. `secret` must
//                                                match push_config.trigger_secret (only the
//                                                DB trigger / cron jobs know it).
// Events (recipients per Jake, 2026-07-10):
//   quote-created {name, city}  -> Jeff
//   daily-bins                  -> Jeff, Barbara, Jake (counts today's bin drops + pickups)
//   message {id}                -> the person it was sent to, or for an Everyone post every
//                                  device except the sender's (2026-11-25, staff messages;
//                                  fired by the messages_notify trigger)
//   photo-quote {id}            -> the quoting team (photo_quoter_ids()): the office posted
//                                  photos that need a price (2026-11-26, Needs quoting)
//   photo-priced {id}           -> whoever posted the request: one of the quoting team put
//                                  in a price (id is the photo_quote_prices row, 2026-11-27)
//   visit-answered {id}         -> the quoting team except whoever did the visit: a quote visit
//                                  was answered, put in your price (jobs.job_id, 2026-12-15)
//   visit-soon {id}             -> the quoting team: a quote visit starts in about an hour
//                                  (fired by remind_quote_visits() every 5 min, 2026-12-15)
//   visits-today                -> each of the quoting team: their own quote visits today, plus
//                                  any nobody is assigned to (8 AM, morning_quote_visits())
//   new-permits {call, other, towns} -> the Prospects team (Josh, Jake): permits that came in since
//                                  yesterday, counted by new_permits_alert() at 8 AM (2026-12-17)
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

// 2026-11-03: reads with the SB_SECRET_KEY secret, not the auto-injected
// SUPABASE_SERVICE_ROLE_KEY - that one is the retired legacy key, refused since
// 2026-11-02. Deployed with verify_jwt off: the dashboard calls this with the
// publishable key (not a JWT) and the trigger/cron send no key at all; 'notify'
// is locked by push_config.trigger_secret above, and 'public-key' is public anyway.
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SB_SECRET_KEY')!);

const RECIPIENTS: Record<string, string[]> = {
  'quote-created': ['jeff@jeffwhitegroup.com'],
  'daily-bins': ['jeff@jeffwhitegroup.com', 'barbara@jeffwhitegroup.com', 'jakewhite97@hotmail.com', 'soramithril@gmail.com'],
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
};

function b64u(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getConfig() {
  let { data } = await db.from('push_config').select('*').eq('id', 1).maybeSingle();
  if (!data) {
    // First run: generate the VAPID keypair + trigger secret server-side so the
    // private key never leaves the database.
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey) as { d: string };
    const row = {
      id: 1,
      vapid_public_key: b64u(raw),
      vapid_private_key: jwk.d,
      trigger_secret: b64u(crypto.getRandomValues(new Uint8Array(24))),
    };
    const ins = await db.from('push_config').insert(row).select().single();
    if (ins.error) {  // lost a race with another instance — use theirs
      const rr = await db.from('push_config').select('*').eq('id', 1).single();
      data = rr.data;
    } else {
      data = ins.data;
    }
  }
  return data!;
}

function sendTo(cfg: Record<string, string>, subs: Record<string, string>[], title: string, msg: string, url: string) {
  webpush.setVapidDetails('mailto:hello@jeffsjunk.ca', cfg.vapid_public_key, cfg.vapid_private_key);
  return Promise.all(subs.map((s) =>
    webpush.sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify({ title, body: msg, url }),
    ).then(() => 'ok').catch(async (e: { statusCode?: number; message?: string }) => {
      if (e.statusCode === 404 || e.statusCode === 410) {  // device unsubscribed
        await db.from('push_subscriptions').delete().eq('id', s.id);
        return 'expired';
      }
      console.error('push failed:', s.email, e.statusCode, e.message);
      return 'error';
    })
  ));
}

// '13:30' -> '1:30'. A quote visit can be booked as 'anytime'.
function clock(t: string): string {
  if (t === 'anytime') return 'Anytime';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`;
}

// 8 AM: each quoter gets their own visits for today, plus any nobody is assigned to.
async function visitsToday(cfg: Record<string, string>) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
  const { data: jobs, error } = await db.from('jobs').select('name,city,junk_time,assigned_crew_ids,status')
    .eq('service', 'Junk Quote').eq('junk_date', today).order('junk_time');
  if (error) throw error;
  const visits = (jobs ?? []).filter((j) => j.status !== 'Cancelled');
  const { data: ids, error: idErr } = await db.rpc('photo_quoter_ids');
  if (idErr) throw idErr;
  const { data: people, error: pErr } = await db.from('user_profiles').select('id,username').in('id', ids ?? []);
  if (pErr) throw pErr;
  const { data: crew, error: cErr } = await db.from('crew_members').select('id,name').in('name', (people ?? []).map((p) => p.username));
  if (cErr) throw cErr;
  const line = (j: { junk_time: string | null; name: string; city: string | null }) =>
    [j.junk_time ? clock(j.junk_time) : null, j.name, j.city].filter(Boolean).join(' ');
  const open = visits.filter((j) => !(j.assigned_crew_ids ?? []).length);
  const sent: Record<string, unknown> = {};
  for (const p of people ?? []) {
    const me = (crew ?? []).find((c) => c.name === p.username);
    const mine = visits.filter((j) => me && (j.assigned_crew_ids ?? []).includes(me.id));
    if (!mine.length && !open.length) continue;
    const title = mine.length
      ? `\u{1F4CB} ${mine.length} quote visit${mine.length !== 1 ? 's' : ''} today`
      : '\u{1F4CB} Quote visits today';
    const parts = mine.map(line);
    if (open.length) parts.push(`Not assigned yet: ${open.map(line).join(', ')}`);
    const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', p.id);
    sent[p.username] = await sendTo(cfg, subs ?? [], title, parts.join(' · '), './jeff.html#quotes');
  }
  return new Response(JSON.stringify({ visits: visits.length, sent }), {
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const body = await req.json().catch(() => ({}));
  const cfg = await getConfig();

  if (body.action === 'public-key') {
    return new Response(JSON.stringify({ publicKey: cfg.vapid_public_key }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  if (body.action === 'notify') {
    if (!cfg.trigger_secret || body.secret !== cfg.trigger_secret) {
      return new Response('forbidden', { status: 403, headers: CORS });
    }
    if (body.event === 'visits-today') return visitsToday(cfg);
    let title = "Jeff's Junk";
    let msg = '';
    let url = './';
    let subsQuery = db.from('push_subscriptions').select('*');
    if (body.event === 'message') {
      const { data: m, error } = await db.from('messages').select('*').eq('id', body.id).single();
      if (error || !m) return new Response('no such message', { status: 404, headers: CORS });
      title = '\u{1F4AC} ' + m.sender_name + (m.recipient_id ? '' : ' to Everyone');
      const text = m.body.length > 140 ? m.body.slice(0, 139) + '…' : m.body;
      msg = (m.job_id ? `Job ${m.job_id}: ` : '') + text;
      subsQuery = m.recipient_id ? subsQuery.eq('user_id', m.recipient_id) : subsQuery.neq('user_id', m.sender_id);
    } else if (body.event === 'photo-quote') {
      const { data: q, error } = await db.from('photo_quotes').select('*').eq('id', body.id).single();
      if (error || !q) return new Response('no such photo quote', { status: 404, headers: CORS });
      const { data: ids, error: idErr } = await db.rpc('photo_quoter_ids');
      if (idErr) throw idErr;
      const n = q.photos.length;
      title = '\u{1F4F8} Needs quoting';
      msg = [q.customer_name, `${n} photo${n !== 1 ? 's' : ''}`, q.city].filter(Boolean).join(' · ');
      subsQuery = subsQuery.in('user_id', ids ?? []);
    } else if (body.event === 'photo-priced') {
      const { data: p, error } = await db.from('photo_quote_prices').select('*, photo_quotes(customer_name, created_by)').eq('id', body.id).single();
      if (error || !p) return new Response('no such price', { status: 404, headers: CORS });
      title = `\u{1F4B2} ${p.quoter_name} priced ${p.photo_quotes.customer_name}`;
      msg = [`$${p.price}${p.price_high ? '–$' + p.price_high : ''}`, p.note].filter(Boolean).join(' — ');
      subsQuery = subsQuery.eq('user_id', p.photo_quotes.created_by);
    } else if (body.event === 'quote-created') {
      title = '\u{1F4CB} New junk quote';
      msg = [body.name, body.city].filter(Boolean).join(' — ') || 'A new junk quote was booked.';
      subsQuery = subsQuery.in('email', RECIPIENTS[body.event]);
    } else if (body.event === 'daily-bins') {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
      const [dr, pu] = await Promise.all([
        db.from('jobs').select('job_id', { count: 'exact', head: true }).eq('bin_dropoff', today).neq('status', 'Cancelled'),
        db.from('jobs').select('job_id', { count: 'exact', head: true }).eq('bin_pickup', today).neq('status', 'Cancelled'),
      ]);
      const d = dr.count ?? 0, p = pu.count ?? 0;
      title = '\u{1F69B} Today’s bins';
      msg = `${d} bin drop${d !== 1 ? 's' : ''} · ${p} pickup${p !== 1 ? 's' : ''}`;
      subsQuery = subsQuery.in('email', RECIPIENTS[body.event]);
    } else if (body.event === 'visit-answered' || body.event === 'visit-soon') {
      const { data: j, error } = await db.from('jobs').select('job_id,name,city,junk_time,assigned_crew_ids').eq('job_id', body.id).single();
      if (error || !j) return new Response('no such quote visit', { status: 404, headers: CORS });
      const { data: ids, error: idErr } = await db.rpc('photo_quoter_ids');
      if (idErr) throw idErr;
      let to: string[] = ids ?? [];
      url = './jeff.html#quotes';
      if (body.event === 'visit-answered') {
        const { data: crew } = await db.from('crew_members').select('name').in('id', j.assigned_crew_ids ?? []);
        const who = (crew ?? []).map((c: { name: string }) => c.name);
        const { data: them } = await db.from('user_profiles').select('id').in('username', who.length ? who : ['-']);
        const skip = (them ?? []).map((u: { id: string }) => u.id);
        to = to.filter((id) => !skip.includes(id));
        title = '\u{1F64B} Your price is needed';
        msg = `${who.join(' and ') || 'Someone'} quoted ${j.name}${j.city ? ' in ' + j.city : ''}. Put in your price.`;
      } else {
        title = '\u23F0 Quote visit in an hour';
        msg = [j.junk_time, j.name, j.city].filter(Boolean).join(' · ');
      }
      subsQuery = subsQuery.in('user_id', to.length ? to : ['00000000-0000-0000-0000-000000000000']);
    } else if (body.event === 'new-permits') {
      const call = Number(body.call) || 0, other = Number(body.other) || 0;
      title = call
        ? `\u{1F4DE} ${call} new permit${call !== 1 ? 's' : ''} to call`
        : `\u{1F3E0} ${other} new permit${other !== 1 ? 's' : ''} came in`;
      msg = [body.towns, call && other ? `${other} more with no number` : ''].filter(Boolean).join(' · ');
      url = './jeff.html#prospects';
      const { data: team, error: tErr } = await db.from('user_profiles').select('id').in('username', ['Josh', 'Jake']);
      if (tErr) throw tErr;
      subsQuery = subsQuery.in('user_id', (team ?? []).map((u: { id: string }) => u.id));
    } else {
      return new Response('unknown event', { status: 400, headers: CORS });
    }

    const { data: subs } = await subsQuery;
    const results = await sendTo(cfg, subs ?? [], title, msg, url);
    return new Response(JSON.stringify({ recipients: subs?.length ?? 0, results }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  return new Response('bad request', { status: 400, headers: CORS });
});
