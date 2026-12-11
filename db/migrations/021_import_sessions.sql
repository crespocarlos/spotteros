-- Past workouts imported from another app's CSV export (Strong or Hevy), from Settings.
--
-- log_session() cannot write them: it runs as the caller, so the insert trigger sets logged_at to the server clock,
-- allows 20 sessions a day and adds sets only to a session under 24 hours old. import_sessions() is SECURITY DEFINER
-- instead, scoped to auth.uid(), and applies the same field rules itself plus its own limits:
--   at most 100 sessions per call and 400 sets per session (log_session's limit), and at most 5000 imported
--   sessions per person in all (answered as { ok: false, error: 'too_many' }, nothing written).
-- Idempotent like log_session: the app derives each client_id from the source file's date and workout name, so the
-- same file imported twice finds its sessions (`existing`) and writes nothing new.
--
-- `sessions.imported_from` marks an imported session with its source. The coach and the statistics count imported
-- sessions as the training they were: their sets feed the set history, plateaus and progress charts, and their days
-- the calendar. They carry no block_id and the block title "Imported from Strong|Hevy", so the app groups them as
-- blocks of their own; one dated inside the current block counts toward it, as a workout logged then would.
-- exercises_done lists the imported exercise ids; no planned day matches the source's workout names, so the
-- coach's skip rates read nothing from them. The mark lets a later change tell them apart, and lets a person undo
-- an import (remove_imported_sessions, below), for instance one read in the wrong unit.

alter table sessions add column imported_from text check (imported_from is null or imported_from in ('strong', 'hevy'));

-- ---------------------------------------------------------------------------
-- import_sessions(payload): { source: 'strong' | 'hevy', sessions: [{ client_id, workout, day, logged_at,
--   started_at?, duration_seconds?, exercises_done?, sets: [{ exercise_key, set_index, weight_kg, reps?, seconds?,
--   rpe? }] }] }
-- Returns { ok: true, created, existing } or { ok: false, error: 'not_enrolled' | 'too_many' }. Raises 42501 without
-- a subject, 22023 for a malformed payload, a time not in the format below or out of range, and CS409 for two
-- different sets with one exercise and set number (as log_session). A value that only fails its cast raises the
-- cast's own error: a client_id that is not a uuid 22P02, a stamp in the format that is not a real time (month 13)
-- 22008, a number field that is not a number 22P02. Any raise rolls back the whole call.
-- The 5000 cap counts the sessions already imported plus the payload's client ids the caller does not have yet, so
-- importing the same file again near the cap answers `existing`.
-- logged_at and started_at are ISO strings with milliseconds and a Z (the format the app compares), from
-- 2000-01-01 to a day ahead of the server clock; started_at is not after logged_at.
-- ---------------------------------------------------------------------------
create function public.import_sessions(payload jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me       uuid := (select auth.uid());
  src      text;
  list     jsonb;
  item     jsonb;
  sets     jsonb;
  s        jsonb;
  cid      uuid;
  sid      bigint;
  logged   text;
  started  text;
  created  integer := 0;
  existing integer := 0;
  stamp    constant text := '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$';
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.is_enrolled() then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'payload must be a JSON object' using errcode = '22023';
  end if;
  src := payload ->> 'source';
  if src is null or src not in ('strong', 'hevy') then
    raise exception 'source must be strong or hevy' using errcode = '22023';
  end if;
  list := payload -> 'sessions';
  if list is null or jsonb_typeof(list) <> 'array' or jsonb_array_length(list) not between 1 and 100 then
    raise exception 'sessions must be an array of 1 to 100 items' using errcode = '22023';
  end if;

  -- One import per person at a time, so the cap below sees the other one's rows.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  if (select count(*) from public.sessions x where x.user_id = me and x.imported_from is not null)
     + (select count(distinct lower(e ->> 'client_id')) from jsonb_array_elements(list) e
         where not exists (select 1 from public.sessions x where x.user_id = me and x.client_id::text = lower(e ->> 'client_id'))) > 5000 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  for item in select e from jsonb_array_elements(list) e loop
    if jsonb_typeof(item) <> 'object' then
      raise exception 'each session must be a JSON object' using errcode = '22023';
    end if;
    cid := (item ->> 'client_id')::uuid;
    if cid is null then
      raise exception 'client_id is required' using errcode = '22023';
    end if;
    logged := item ->> 'logged_at';
    started := item ->> 'started_at';
    -- The format first, in its own test, so a cast below never sees text that is not a stamp.
    if logged is null or logged !~ stamp then
      raise exception 'logged_at must be an ISO time from 2000 to today' using errcode = '22023';
    end if;
    if logged::timestamptz < '2000-01-01T00:00:00Z' or logged::timestamptz > now() + interval '1 day' then
      raise exception 'logged_at must be an ISO time from 2000 to today' using errcode = '22023';
    end if;
    if started is not null and started !~ stamp then
      raise exception 'started_at must be an ISO time not after logged_at' using errcode = '22023';
    end if;
    if started is not null and (started::timestamptz < '2000-01-01T00:00:00Z' or started > logged) then
      raise exception 'started_at must be an ISO time not after logged_at' using errcode = '22023';
    end if;
    sets := coalesce(nullif(item -> 'sets', 'null'::jsonb), '[]'::jsonb);
    if jsonb_typeof(sets) <> 'array' or jsonb_array_length(sets) > 400 then
      raise exception 'sets must be an array of at most 400 items' using errcode = '22023';
    end if;

    insert into public.sessions (user_id, workout, day, duration_seconds, logged_at, started_at, exercises_done, client_id, imported_from)
    values (
      me,
      item ->> 'workout',
      item ->> 'day',
      least(greatest(coalesce((item ->> 'duration_seconds')::integer, 0), 0), 86400),
      logged,
      started,
      nullif(item -> 'exercises_done', 'null'::jsonb)::text,
      cid,
      src
    )
    on conflict (user_id, client_id) do nothing
    returning id into sid;

    if sid is null then
      existing := existing + 1;
      continue;
    end if;
    created := created + 1;

    if exists (
      select 1 from jsonb_array_elements(sets) x
       group by x ->> 'exercise_key', (x ->> 'set_index')::integer
      having count(distinct ((x ->> 'weight_kg')::numeric, (x ->> 'reps')::integer, (x ->> 'seconds')::integer, x ->> 'rpe')) > 1
    ) then
      raise exception 'two different sets share one exercise and set number' using errcode = 'CS409';
    end if;

    for s in
      select distinct on (e ->> 'exercise_key', (e ->> 'set_index')::integer) e
        from jsonb_array_elements(sets) e
       order by e ->> 'exercise_key', (e ->> 'set_index')::integer
    loop
      insert into public.session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps, seconds, rpe)
      values (me, sid, s ->> 'exercise_key', (s ->> 'set_index')::integer, (s ->> 'weight_kg')::numeric, (s ->> 'reps')::integer, (s ->> 'seconds')::integer, (s ->> 'rpe')::numeric);
    end loop;
  end loop;
  return jsonb_build_object('ok', true, 'created', created, 'existing', existing);
end
$$;
revoke all on function public.import_sessions(jsonb) from public, anon;
grant execute on function public.import_sessions(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- remove_imported_sessions(source): undo the imports from one app. Deletes the caller's sessions whose
-- imported_from is `source` (their session_sets go with them: on delete cascade); sessions logged in the app and
-- the other source's imports stay. Returns { ok: true, removed } or { ok: false, error: 'not_enrolled' | 'invalid' };
-- raises 42501 without a subject. SECURITY DEFINER because `authenticated` holds no DELETE on sessions.
-- ---------------------------------------------------------------------------
create function public.remove_imported_sessions(source text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  n  integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.is_enrolled() then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if source is null or source not in ('strong', 'hevy') then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  delete from public.sessions s where s.user_id = me and s.imported_from = source;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'removed', n);
end
$$;
revoke all on function public.remove_imported_sessions(text) from public, anon;
grant execute on function public.remove_imported_sessions(text) to authenticated;
