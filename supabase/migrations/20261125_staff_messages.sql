-- Staff messages (Jake, 2026-11-25): people on different shifts leave each other notes.
-- A message goes to one person (recipient_id) or to Everyone (recipient_id null), and
-- can point at a job number. Kept forever: a message is a few hundred bytes, so even a
-- busy year is a few MB against a 59 MB database.
--
-- Who takes part: the people who use the dashboard (developer, owner, lead, office).
-- The Office TV, the crew iPad and the back-shop kiosk are not people and are left out.
--
-- message_reads is the one read mechanism for both kinds: a row per person per message
-- they have opened. It drives the unread badge and the "Seen by" line.
--
-- Every new message also buzzes phones through the send-push edge function (event
-- 'message'), the same way notify_new_junk_quote does for quotes.

create or replace function public.is_messenger()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.staff_tier() = any (array['developer','owner','lead','office']);
$$;
revoke all on function public.is_messenger() from public, anon;
grant execute on function public.is_messenger() to authenticated;

create table public.messages (
  id             bigint generated always as identity primary key,
  created_at     timestamptz not null default now(),
  sender_id      uuid not null,
  sender_name    text not null,
  recipient_id   uuid,               -- null = Everyone
  recipient_name text,
  body           text not null check (length(btrim(body)) between 1 and 2000),
  job_id         text                -- a job number (jobs.job_id), optional
);
create index messages_created_at_idx on public.messages (created_at desc);
create index messages_recipient_idx on public.messages (recipient_id);

create table public.message_reads (
  message_id bigint not null references public.messages (id) on delete cascade,
  user_id    uuid not null default auth.uid(),
  read_at    timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- Names and sender come from the database, never from the browser, so nobody can
-- post as someone else or to someone who isn't a messenger.
create or replace function public.messages_fill_names()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.sender_id := auth.uid();
  select username into new.sender_name from user_profiles
   where id = new.sender_id and lower(role) = any (array['developer','owner','lead','office']);
  if new.sender_name is null then
    raise exception 'Only dashboard staff can send messages';
  end if;
  if new.recipient_id is not null then
    select username into new.recipient_name from user_profiles
     where id = new.recipient_id and lower(role) = any (array['developer','owner','lead','office']);
    if new.recipient_name is null then
      raise exception 'That person cannot receive messages';
    end if;
  else
    new.recipient_name := null;
  end if;
  return new;
end $$;

create trigger messages_fill_names
  before insert on public.messages
  for each row execute function public.messages_fill_names();

-- Phone buzz for each new message.
create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sec text;
begin
  select trigger_secret into sec from push_config where id = 1;
  if sec is null then return new; end if;   -- push not initialized yet
  perform net.http_post(
    url := 'https://okoqzbdyfjfgcdgmcamq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('action','notify','secret',sec,'event','message','id',new.id)
  );
  return new;
end $$;

create trigger messages_notify
  after insert on public.messages
  for each row execute function public.notify_new_message();

-- Who can be messaged. user_profiles only lets people read their own row, so the
-- list comes through here.
create or replace function public.message_people()
returns table (id uuid, name text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.username from user_profiles p
   where public.is_messenger()
     and lower(p.role) = any (array['developer','owner','lead','office'])
   order by p.username;
$$;
revoke all on function public.message_people() from public, anon;
grant execute on function public.message_people() to authenticated;

-- Unread count for the nav badge. Runs as the caller, so it only counts messages
-- the caller is allowed to see.
create or replace function public.message_unread_count()
returns integer
language sql
stable
set search_path = public
as $$
  select count(*)::int from messages m
   where m.sender_id <> auth.uid()
     and not exists (select 1 from message_reads r where r.message_id = m.id and r.user_id = auth.uid());
$$;
revoke all on function public.message_unread_count() from public, anon;
grant execute on function public.message_unread_count() to authenticated;

alter table public.messages enable row level security;
alter table public.message_reads enable row level security;

-- Messages: see Everyone posts, ones to you and ones from you. Post as yourself.
-- No edits and no deletes.
create policy messages_read on public.messages for select to authenticated
  using ((select public.is_messenger())
         and (recipient_id is null or recipient_id = auth.uid() or sender_id = auth.uid()));
create policy messages_insert on public.messages for insert to authenticated
  with check ((select public.is_messenger()));

-- Reads: see who has read the messages you can see. Mark your own reads only.
create policy message_reads_read on public.message_reads for select to authenticated
  using ((select public.is_messenger())
         and exists (select 1 from public.messages m where m.id = message_id));
create policy message_reads_insert on public.message_reads for insert to authenticated
  with check ((select public.is_messenger()) and user_id = auth.uid()
              and exists (select 1 from public.messages m where m.id = message_id));

revoke all on public.messages, public.message_reads from anon;
revoke update, delete on public.messages from authenticated;
revoke update, delete on public.message_reads from authenticated;

-- Live delivery while the dashboard is open (realtime honours the read policy above).
alter publication supabase_realtime add table public.messages;
