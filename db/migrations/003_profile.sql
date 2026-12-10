-- The training-profile rules of netlify/functions/lib/profile.js (parseProfile, profileWrite), in SQL.
--
--   validate_profile(jsonb)            the field errors parseProfile returns, or the clean profile
--   save_profile(mode, profile jsonb)  validate, then write the typed columns of `preferences`
--
-- Only save_profile is callable by a signed-in person (through /rest/v1/rpc/save_profile). The
-- helpers are internal: EXECUTE is revoked from public, anon and authenticated, so they are
-- reachable only from code that runs as the owner. Every function fixes `search_path = ''` and
-- schema-qualifies every name it uses, so nothing a caller controls can be resolved in its place.
--
-- The messages are the ones parseProfile writes, character for character: the frontend shows them.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The size of a JSON value written compactly (JSON.stringify), which is how the 8 KB cap is
-- measured in JavaScript. jsonb::text adds a space after every comma and colon, so it cannot be
-- used directly.
create function public.jsonb_compact_bytes(j jsonb) returns bigint
language plpgsql immutable
set search_path = ''
as $$
declare
  total bigint;
begin
  case jsonb_typeof(j)
    when 'object' then
      select 2 + coalesce(sum(octet_length(to_jsonb(e.k)::text) + 1 + public.jsonb_compact_bytes(e.v)), 0)
               + greatest(count(*) - 1, 0)
        into total from jsonb_each(j) as e(k, v);
    when 'array' then
      select 2 + coalesce(sum(public.jsonb_compact_bytes(a.v)), 0) + greatest(count(*) - 1, 0)
        into total from jsonb_array_elements(j) as a(v);
    else
      total := octet_length(j::text);
  end case;
  return total;
end
$$;

-- The value as a whole number, or NULL when it is not a JSON number with no fraction
-- (Number.isInteger: 3 and 3.0 are, "3" and 2.5 are not).
create function public.profile_whole(v jsonb) returns numeric
language sql immutable
set search_path = ''
as $$
  select case when jsonb_typeof(v) = 'number' then
    case when (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric) then (v #>> '{}')::numeric end
  end
$$;

-- checkList: the error message for a list of strings against the allowed values, or NULL when the
-- list is fine. As in JavaScript, the last offending element decides the message.
create function public.profile_check_list(value jsonb, allowed text[], label text) returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  msg  text;
  seen text[] := '{}';
  item text;
begin
  if jsonb_typeof(value) is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(value) e where jsonb_typeof(e) <> 'string') then
    return 'must be a list of strings';
  end if;
  for item in select jsonb_array_elements_text(value) loop
    if not (item = any (allowed)) then
      msg := format('unknown %s "%s"', label, item);
    elsif item = any (seen) then
      msg := format('duplicate %s "%s"', label, item);
    end if;
    seen := seen || item;
  end loop;
  return msg;
end
$$;

-- value.trim() === "" in JavaScript: the whitespace set is Unicode's, not just the space.
create function public.profile_is_blank(value text) returns boolean
language sql immutable
set search_path = ''
as $$
  select value ~ '^[\s   -   　﻿]*$'
$$;

-- ---------------------------------------------------------------------------
-- validate_profile
-- Returns { ok: true, profile } with every field present (optional lists default to [], optional
-- notes to null), or { ok: false, errors: { field: message } }.
-- ---------------------------------------------------------------------------
create function public.validate_profile(input jsonb) returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  experience_values constant text[] := array['beginner', 'intermediate', 'advanced'];
  goal_values       constant text[] := array['powerbuilding', 'hypertrophy', 'strength', 'fat_loss', 'maintenance', 'general_fitness'];
  minutes_values    constant numeric[] := array[30, 45, 60, 75, 90, 120];
  injury_values     constant text[] := array['shoulder', 'elbow', 'wrist', 'lower-back', 'knee', 'hip', 'neck', 'other'];
  field_names       constant text[] := array['experience', 'goal', 'days_min', 'days_max', 'session_minutes',
                                             'equipment', 'avoid_equipment', 'injuries', 'injury_note',
                                             'avoid_note', 'favourites_note', 'remarks'];
  note_names        constant text[] := array['injury_note', 'avoid_note', 'favourites_note', 'remarks'];
  max_text          constant int := 500;
  max_bytes         constant int := 8192;

  catalog     text[];
  errors      jsonb := '{}'::jsonb;
  notes       jsonb := '{}'::jsonb;
  k           text;
  msg         text;
  v           jsonb;
  days_min    numeric;
  days_max    numeric;
  minutes     numeric;
  equipment_ok boolean;
  equipment   jsonb;
  avoid       jsonb := '[]'::jsonb;
  injuries    jsonb := '[]'::jsonb;
  outside     text;
begin
  if jsonb_typeof(input) is distinct from 'object' then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_object('profile', 'must be an object'));
  end if;

  if public.jsonb_compact_bytes(input) > max_bytes then
    return jsonb_build_object(
      'ok', false,
      'errors', jsonb_build_object('profile', format('must be at most %s bytes', max_bytes)));
  end if;

  select coalesce(array_agg(c.key), '{}') into catalog from public.equipment_catalog c;

  for k in select jsonb_object_keys(input) loop
    if not (k = any (field_names)) then
      errors := errors || jsonb_build_object(k, 'unknown field');
    end if;
  end loop;

  if not coalesce(jsonb_typeof(input -> 'experience') = 'string' and (input ->> 'experience') = any (experience_values), false) then
    errors := errors || jsonb_build_object('experience', 'must be one of ' || array_to_string(experience_values, ', '));
  end if;
  if not coalesce(jsonb_typeof(input -> 'goal') = 'string' and (input ->> 'goal') = any (goal_values), false) then
    errors := errors || jsonb_build_object('goal', 'must be one of ' || array_to_string(goal_values, ', '));
  end if;

  days_min := public.profile_whole(input -> 'days_min');
  days_max := public.profile_whole(input -> 'days_max');
  if days_min is null or days_min not between 1 and 7 then
    errors := errors || jsonb_build_object('days_min', 'must be a whole number from 1 to 7');
    days_min := null;
  end if;
  if days_max is null or days_max not between 1 and 7 then
    errors := errors || jsonb_build_object('days_max', 'must be a whole number from 1 to 7');
    days_max := null;
  end if;
  if days_min is not null and days_max is not null and days_min > days_max then
    errors := errors || jsonb_build_object('days_min', 'must not be more than days_max');
  end if;

  minutes := public.profile_whole(input -> 'session_minutes');
  if minutes is null or not (minutes = any (minutes_values)) then
    errors := errors || jsonb_build_object('session_minutes', 'must be one of 30, 45, 60, 75, 90, 120');
  end if;

  msg := public.profile_check_list(input -> 'equipment', catalog, 'equipment key');
  equipment_ok := msg is null;
  if msg is not null then
    errors := errors || jsonb_build_object('equipment', msg);
  elsif jsonb_array_length(input -> 'equipment') = 0 then
    errors := errors || jsonb_build_object('equipment', 'pick at least one');
  end if;
  equipment := input -> 'equipment';

  if input ? 'avoid_equipment' then
    msg := public.profile_check_list(input -> 'avoid_equipment', catalog, 'equipment key');
    if msg is not null then
      errors := errors || jsonb_build_object('avoid_equipment', msg);
    else
      avoid := input -> 'avoid_equipment';
      if equipment_ok then
        select a.item into outside
          from jsonb_array_elements_text(avoid) with ordinality as a(item, n)
         where not (a.item in (select jsonb_array_elements_text(equipment)))
         order by a.n limit 1;
        if outside is not null then
          errors := errors || jsonb_build_object('avoid_equipment', format('"%s" is not in equipment', outside));
        end if;
      end if;
    end if;
  end if;

  if input ? 'injuries' then
    msg := public.profile_check_list(input -> 'injuries', injury_values, 'injury tag');
    if msg is not null then
      errors := errors || jsonb_build_object('injuries', msg);
    else
      injuries := input -> 'injuries';
    end if;
  end if;

  foreach k in array note_names loop
    v := input -> k;
    if v is null or jsonb_typeof(v) = 'null' then
      notes := notes || jsonb_build_object(k, null);
    elsif jsonb_typeof(v) <> 'string' then
      errors := errors || jsonb_build_object(k, 'must be text');
    elsif char_length(v #>> '{}') > max_text then
      errors := errors || jsonb_build_object(k, format('must be at most %s characters', max_text));
    elsif public.profile_is_blank(v #>> '{}') then
      notes := notes || jsonb_build_object(k, null);
    else
      notes := notes || jsonb_build_object(k, v #>> '{}');
    end if;
  end loop;

  if errors <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'errors', errors);
  end if;

  return jsonb_build_object(
    'ok', true,
    'profile', jsonb_build_object(
      'experience', input -> 'experience',
      'goal', input -> 'goal',
      'days_min', days_min::int,
      'days_max', days_max::int,
      'session_minutes', minutes::int,
      'equipment', equipment,
      'avoid_equipment', avoid,
      'injuries', injuries) || notes);
end
$$;

-- ---------------------------------------------------------------------------
-- save_profile
-- The caller is whoever auth.uid() says; nothing in the arguments names a person. They must be bound
-- to an allowed_users row (enrollment() does that on first sign-in) and not removed.
--   submit    insert or update the row, submitted_at = now (starts the 48-hour holding timer)
--   update    insert or update the row, keep an existing submitted_at
--   resubmit  update an existing row only, bump resubmit_count to 1
-- Returns { ok: true } or { ok: false, error, fields? } where error is invalid_profile (with the
-- field messages), not_enrolled, removed, not_found (resubmit without a row) or invalid_mode.
-- ---------------------------------------------------------------------------
create function public.save_profile(mode text, profile jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me         uuid := (select auth.uid());
  who        record;
  checked    jsonb;
  p          jsonb;
  stamp      text := to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS');
  eq_json    text;
  avoid_json text;
  inj_json   text;
  catalog_size int;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select a.slug, a.removed_at into who from public.allowed_users a where a.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if who.removed_at is not null then
    return jsonb_build_object('ok', false, 'error', 'removed');
  end if;

  if mode is null or mode not in ('submit', 'update', 'resubmit') then
    return jsonb_build_object('ok', false, 'error', 'invalid_mode');
  end if;

  checked := public.validate_profile(profile);
  if not (checked ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'error', 'invalid_profile', 'fields', checked -> 'errors');
  end if;
  p := checked -> 'profile';

  -- JSON.stringify(list): no spaces, so the stored text is the same bytes the functions wrote.
  select '[' || coalesce(string_agg(to_jsonb(x.item)::text, ',' order by x.n), '') || ']'
    into eq_json from jsonb_array_elements_text(p -> 'equipment') with ordinality as x(item, n);
  select '[' || coalesce(string_agg(to_jsonb(x.item)::text, ',' order by x.n), '') || ']'
    into avoid_json from jsonb_array_elements_text(p -> 'avoid_equipment') with ordinality as x(item, n);
  select '[' || coalesce(string_agg(to_jsonb(x.item)::text, ',' order by x.n), '') || ']'
    into inj_json from jsonb_array_elements_text(p -> 'injuries') with ordinality as x(item, n);
  select count(*)::int into catalog_size from public.equipment_catalog;

  if mode = 'resubmit' then
    update public.preferences set
      experience = p ->> 'experience',
      goal = p ->> 'goal',
      days_min = (p ->> 'days_min')::int,
      days_max = (p ->> 'days_max')::int,
      session_minutes = (p ->> 'session_minutes')::int,
      equipment_json = eq_json,
      avoid_equipment_json = avoid_json,
      injuries_json = inj_json,
      injury_note = p ->> 'injury_note',
      avoid_note = p ->> 'avoid_note',
      favourites_note = p ->> 'favourites_note',
      remarks = p ->> 'remarks',
      equipment_catalog_size = catalog_size,
      onboarding_complete = 1,
      submitted_at = stamp,
      resubmit_count = least(resubmit_count + 1, 1),
      updated_at = stamp
    where user_id = me;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
    return jsonb_build_object('ok', true);
  end if;

  insert into public.preferences as pr (
    user_id, slug, experience, goal, days_min, days_max, session_minutes, equipment_json,
    avoid_equipment_json, injuries_json, injury_note, avoid_note, favourites_note, remarks,
    equipment_catalog_size, onboarding_complete, submitted_at, updated_at)
  values (
    me, who.slug, p ->> 'experience', p ->> 'goal', (p ->> 'days_min')::int, (p ->> 'days_max')::int,
    (p ->> 'session_minutes')::int, eq_json, avoid_json, inj_json, p ->> 'injury_note',
    p ->> 'avoid_note', p ->> 'favourites_note', p ->> 'remarks', catalog_size, 1, stamp, stamp)
  on conflict (user_id) do update set
    experience = excluded.experience,
    goal = excluded.goal,
    days_min = excluded.days_min,
    days_max = excluded.days_max,
    session_minutes = excluded.session_minutes,
    equipment_json = excluded.equipment_json,
    avoid_equipment_json = excluded.avoid_equipment_json,
    injuries_json = excluded.injuries_json,
    injury_note = excluded.injury_note,
    avoid_note = excluded.avoid_note,
    favourites_note = excluded.favourites_note,
    remarks = excluded.remarks,
    equipment_catalog_size = excluded.equipment_catalog_size,
    onboarding_complete = 1,
    submitted_at = case when mode = 'update' then coalesce(pr.submitted_at, stamp) else stamp end,
    updated_at = stamp;

  return jsonb_build_object('ok', true);
end
$$;

-- ---------------------------------------------------------------------------
-- Privileges: nothing is callable by anon or by default (PUBLIC); only save_profile is granted, and
-- only to authenticated.
-- ---------------------------------------------------------------------------
revoke all on function public.jsonb_compact_bytes(jsonb) from public, anon, authenticated;
revoke all on function public.profile_whole(jsonb) from public, anon, authenticated;
revoke all on function public.profile_check_list(jsonb, text[], text) from public, anon, authenticated;
revoke all on function public.profile_is_blank(text) from public, anon, authenticated;
revoke all on function public.validate_profile(jsonb) from public, anon, authenticated;
revoke all on function public.save_profile(text, jsonb) from public, anon;
grant execute on function public.save_profile(text, jsonb) to authenticated;
