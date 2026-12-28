-- One oil change, saved everywhere at once (Jake, 2026-12-28).
-- The oil record lives on the truck (vehicles.oil_*) and on its "Oil Change" schedule (what
-- the Vehicles page, the phone app and the nightly reader count from). The two old buttons
-- each wrote only one of them, so a truck could be marked done and still show overdue.
-- These two functions are now the only way in: all of it saves, or none of it.

create or replace function public.record_oil_change(p_vid text, p_date date, p_km integer, p_every_km integer)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v vehicles%rowtype;
  s maintenance_schedules%rowtype;
  had_schedule boolean;
  now_km integer;
  v_log_id uuid;
begin
  if p_date is null or p_date > (now() at time zone 'America/Toronto')::date then raise exception 'The oil change date cannot be in the future'; end if;
  if p_km is null or p_km <= 0 then raise exception 'The odometer reading is missing'; end if;
  if p_every_km is null or p_every_km < 1000 then raise exception 'The km between oil changes must be at least 1,000'; end if;

  select * into strict v from vehicles where vid = p_vid for update;
  select * into s from maintenance_schedules where vid = p_vid and maintenance_type = 'Oil Change' for update;
  had_schedule := found;
  select odometer_km into now_km from vehicle_odometers where vid = p_vid;

  update vehicles set oil_date = p_date, oil_km = p_km, oil_interval = p_every_km where vid = p_vid;
  if not had_schedule then
    insert into maintenance_schedules (vid, maintenance_type, interval_km) values (p_vid, 'Oil Change', p_every_km);
  end if;
  update maintenance_schedules
     set interval_km = p_every_km, last_service_km = p_km, last_service_date = p_date,
         next_due_km = p_km + p_every_km, updated_at = now(),
         status = case when now_km >= p_km + p_every_km then 'overdue'
                       when now_km >= p_km + p_every_km - round(p_every_km * 0.1) then 'due' else 'ok' end
   where vid = p_vid and maintenance_type = 'Oil Change';

  insert into vehicle_service_log (vid, done_at, kind, detail)
  values (p_vid, p_date, '🛢️ Oil change', 'at ' || to_char(p_km, 'FM999,999,999') || ' km')
  returning id into v_log_id;

  return jsonb_build_object('log_id', v_log_id,
    'vehicle', jsonb_build_object('oil_date', v.oil_date, 'oil_km', v.oil_km, 'oil_interval', v.oil_interval),
    'schedule', case when had_schedule then to_jsonb(s) end);
end $$;

-- Undo: p_saved is exactly what record_oil_change returned.
create or replace function public.undo_oil_change(p_vid text, p_saved jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare was maintenance_schedules%rowtype;
begin
  delete from vehicle_service_log where id = (p_saved->>'log_id')::uuid and vid = p_vid;
  if not found then raise exception 'That oil change was already taken back'; end if;
  update vehicles set oil_date = (p_saved->'vehicle'->>'oil_date')::date,
                      oil_km = (p_saved->'vehicle'->>'oil_km')::integer,
                      oil_interval = (p_saved->'vehicle'->>'oil_interval')::integer
   where vid = p_vid;
  if jsonb_typeof(p_saved->'schedule') = 'object' then
    was := jsonb_populate_record(null::maintenance_schedules, p_saved->'schedule');
    update maintenance_schedules
       set interval_km = was.interval_km, last_service_km = was.last_service_km, last_service_date = was.last_service_date,
           next_due_km = was.next_due_km, status = was.status, updated_at = now()
     where vid = p_vid and maintenance_type = 'Oil Change';
  else
    delete from maintenance_schedules where vid = p_vid and maintenance_type = 'Oil Change';
  end if;
end $$;

revoke all on function public.record_oil_change(text, date, integer, integer) from public, anon;
revoke all on function public.undo_oil_change(text, jsonb) from public, anon;
grant execute on function public.record_oil_change(text, date, integer, integer) to authenticated;
grant execute on function public.undo_oil_change(text, jsonb) to authenticated;
