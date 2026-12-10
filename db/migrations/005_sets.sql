-- Set logging: what a session holds (when it started, which block, which exercises were done, a
-- client id that makes a retry safe) and one row per set, plus the two functions the app calls
-- (log_session, last_sets). Expand-only: every new column on `sessions` is nullable, so the rows
-- that exist are untouched and the previous frontend keeps working.
--
-- enrollment() is replaced at the end only to add `session_sets` to the tables it moves with a
-- person (its test fails for a table with a user_id column that the function does not list).

-- ---------------------------------------------------------------------------
-- sessions: four nullable columns
-- ---------------------------------------------------------------------------
alter table sessions
  add column started_at     text check (started_at is null or started_at ~ '^\d{4}-\d\d-\d\dT'),
  add column block_id       bigint,   -- blocks.id as written into schedules.content; no foreign key (blocks is not readable by the app)
  add column exercises_done text check (exercises_done is null or jsonb_typeof(exercises_done::jsonb) = 'array'),
  add column client_id      uuid;

-- One client id per person: a retry of the same save, or a double Done, finds the session it made.
-- Several rows may have no client id (every session before this migration).
alter table sessions add constraint sessions_client_id_unique unique (user_id, client_id);

-- ---------------------------------------------------------------------------
-- session_sets
-- ---------------------------------------------------------------------------
create table session_sets (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid(),
  session_id   bigint not null references sessions (id) on delete cascade,
  exercise_key text not null check (btrim(exercise_key) <> '' and length(exercise_key) <= 100),
  set_index    integer not null check (set_index between 1 and 50),
  weight_kg    numeric(7, 2) not null check (weight_kg between 0 and 1000),  -- 0 for a bodyweight or timed set
  reps         integer check (reps is null or reps between 0 and 100),       -- null for a timed set
  seconds      integer check (seconds is null or seconds between 0 and 3600), -- only for a timed set
  rpe          numeric(3, 1) check (rpe is null or rpe between 1 and 10),
  created_at   text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  check (reps is not null or seconds is not null),
  unique (session_id, exercise_key, set_index)
);

create index idx_session_sets_user_key on session_sets (user_id, exercise_key, session_id desc);

alter table session_sets enable row level security;

-- For a request through the Data API: a set may be added only while its session is less than 24
-- hours old (logged_at is the server clock, set by sessions_before_insert) and a session holds at
-- most 400 sets. The owner connection (scripts, backfills) is not limited. SECURITY INVOKER: the
-- reads here go through the caller's row-level security, which is the caller's own rows.
create function public.session_sets_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  logged text;
begin
  if current_user in ('anon', 'authenticated') then
    select s.logged_at into logged from public.sessions s where s.id = new.session_id;
    if logged is null or logged < to_char((now() at time zone 'utc') - interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') then
      raise exception 'sets can only be added to a session logged in the last 24 hours' using errcode = '23514';
    end if;
    if (select count(*) from public.session_sets x where x.session_id = new.session_id) >= 400 then
      raise exception 'a session holds at most 400 sets' using errcode = '23514';
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.session_sets_before_insert() from public, anon, authenticated;

create trigger session_sets_before_insert before insert on session_sets
  for each row execute function public.session_sets_before_insert();

grant select, insert on session_sets to authenticated;

create policy session_sets_select_own on session_sets for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy session_sets_insert_own on session_sets for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.is_enrolled())
    and exists (select 1 from public.sessions s where s.id = session_id and s.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- log_session(payload): a session and its sets in one call, one transaction.
--   { client_id (uuid, required), workout, day, duration_seconds?, started_at?, block_id?,
--     exercise_end_at? (object), exercises_done? (array of keys),
--     sets?: [{ exercise_key, set_index, weight_kg, reps?, seconds?, rpe? }] }  (weight_kg is 0 for bodyweight and timed sets; a set needs reps or seconds)
-- Returns { id, created }. A second call with the same client_id returns the first session with
-- created = false and writes nothing, so a retry or a double Done makes one session. Any bad value
-- (a set out of bounds, say) raises and the whole call, the session included, is rolled back. A
-- repeated identical set is saved once; two different sets with one exercise_key and set_index raise
-- SQLSTATE CS409, which the app tells apart from a failure worth retrying.
-- SECURITY INVOKER: the table policies, the triggers and the 24-hour window apply to the caller.
-- ---------------------------------------------------------------------------
create function public.log_session(payload jsonb) returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
declare
  me   uuid := (select auth.uid());
  cid  uuid;
  sid  bigint;
  sets jsonb;
  s    jsonb;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'payload must be a JSON object' using errcode = '22023';
  end if;
  cid := (payload ->> 'client_id')::uuid;
  if cid is null then
    raise exception 'client_id is required' using errcode = '22023';
  end if;
  sets := coalesce(nullif(payload -> 'sets', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(sets) <> 'array' or jsonb_array_length(sets) > 400 then
    raise exception 'sets must be an array of at most 400 items' using errcode = '22023';
  end if;

  insert into public.sessions (workout, day, duration_seconds, exercise_end_at, started_at, block_id, exercises_done, client_id)
  values (
    payload ->> 'workout',
    payload ->> 'day',
    coalesce((payload ->> 'duration_seconds')::integer, 0),
    nullif(payload -> 'exercise_end_at', 'null'::jsonb)::text,
    payload ->> 'started_at',
    (payload ->> 'block_id')::bigint,
    nullif(payload -> 'exercises_done', 'null'::jsonb)::text,
    cid
  )
  on conflict (user_id, client_id) do nothing
  returning id into sid;

  if sid is null then
    select x.id into sid from public.sessions x where x.user_id = me and x.client_id = cid;
    return jsonb_build_object('id', sid, 'created', false);
  end if;

  -- The same set sent twice collapses to one; two different sets for one exercise and set number
  -- cannot both be saved, and say so with their own error code (CS409) instead of a unique violation.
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
    insert into public.session_sets (session_id, exercise_key, set_index, weight_kg, reps, seconds, rpe)
    values (sid, s ->> 'exercise_key', (s ->> 'set_index')::integer, (s ->> 'weight_kg')::numeric, (s ->> 'reps')::integer, (s ->> 'seconds')::integer, (s ->> 'rpe')::numeric);
  end loop;
  return jsonb_build_object('id', sid, 'created', true);
end
$$;
revoke all on function public.log_session(jsonb) from public, anon;
grant execute on function public.log_session(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- last_sets(keys): the sets of the latest session that has any, per exercise key (at most 100
-- keys). PostgREST returns at most 1000 rows per request, so "latest per exercise" is a function.
-- SECURITY INVOKER: row-level security limits both tables to the caller.
-- ---------------------------------------------------------------------------
create function public.last_sets(keys text[])
returns table (exercise_key text, session_id bigint, logged_at text, set_index integer, weight_kg numeric, reps integer, seconds integer, rpe numeric)
language sql stable security invoker
set search_path = ''
as $$
  with latest as (
    select distinct on (ss.exercise_key) ss.exercise_key, ss.session_id
      from public.session_sets ss
      join public.sessions s on s.id = ss.session_id
     where ss.exercise_key = any (keys[1:100])
     order by ss.exercise_key, s.logged_at desc, ss.session_id desc
  )
  select ss.exercise_key, ss.session_id, s.logged_at, ss.set_index, ss.weight_kg, ss.reps, ss.seconds, ss.rpe
    from latest l
    join public.session_sets ss on ss.session_id = l.session_id and ss.exercise_key = l.exercise_key
    join public.sessions s on s.id = ss.session_id
   order by ss.exercise_key, ss.set_index
$$;
revoke all on function public.last_sets(text[]) from public, anon;
grant execute on function public.last_sets(text[]) to authenticated;

-- enrollment(): unchanged from 004 except that session_sets moves with the person too.
create or replace function public.enrollment() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me           uuid := (select auth.uid());
  au           record;   -- the Supabase user behind the token
  r            record;   -- the allowed_users row
  pref         record;
  old_id       uuid;
  has_sched    boolean;
  catalog_size int;
  incomplete   boolean;
  outdated     boolean;
  equip_ok     boolean := false;
  j            jsonb;
  hold         text;
  body         jsonb;
  -- Tables with a user_id column that follows the person; a test fails when a table that has the
  -- column is neither here nor allowed_users itself.
  remap_tables constant text[] := array['sessions', 'schedules', 'schedule_history', 'preferences', 'blocks', 'session_notes', 'session_sets'];
  t            text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Found by id first, then by email (case-insensitive, spaces trimmed; Gmail dots and plus
  -- aliases are NOT treated as equal).
  select * into r from public.allowed_users a where a.user_id = me;
  if not found then
    select u.id, u.email, u.email_confirmed_at, u.raw_app_meta_data ->> 'provider' as provider
      into au from auth.users u where u.id = me;
    if not found or au.email is null or btrim(au.email) = '' then
      raise exception 'not signed in' using errcode = '42501';
    end if;
    -- Locked: two first calls for the same row run one after the other, and the second sees the bind.
    select * into r from public.allowed_users a
     where lower(btrim(a.email)) = lower(btrim(au.email))
     order by a.slug limit 1
     for update;
    if not found then
      return jsonb_build_object('state', 'unknown');
    end if;
  end if;

  -- A removed person is never bound, whatever id they sign in with.
  if r.removed_at is not null then
    return jsonb_build_object('state', 'removed', 'name', nullif(r.name, ''));
  end if;

  if r.user_id is distinct from me then
    -- Bound to another id: refuse when the row already moved once (so the data does not flip back and
    -- forth) or when that id is a live Supabase account (a second account with the same address must
    -- not take the data from the first). Only an id with no auth user, the Netlify Identity one, is
    -- moved automatically; a live account is released by hand (AGENTS.md, enrollment step 10), which
    -- leaves user_id null and so skips this check.
    if r.user_id is not null
       and (r.previous_user_id is not null
            or exists (select 1 from auth.users x where x.id = r.user_id)) then
      return jsonb_build_object('error', 'account_conflict');
    end if;

    -- The row is about to change: the address must be confirmed. (A person already bound to this id
    -- never gets here.) The provider is the one Supabase recorded, not a claim in the token.
    if au.email_confirmed_at is null
       or not coalesce(au.provider in ('google', 'email'), false)
       or lower(btrim(au.email)) <> lower(btrim(r.email))
       or (au.provider = 'google' and not exists (
             select 1 from auth.identities i
              where i.user_id = me and i.provider = 'google'
                and i.identity_data -> 'email_verified' = 'true'::jsonb)) then
      return jsonb_build_object('error', 'email_not_verified');
    end if;

    if r.user_id is null and r.previous_user_id is null then
      update public.allowed_users set user_id = me where slug = r.slug and user_id is null;
    else
      -- A row bound to an older id (the Netlify Identity one), or released by the old re-enrol
      -- command (no id, a previous id): the data moves to the new id, all of it or none.
      old_id := coalesce(r.user_id, r.previous_user_id);
      -- schedules.user_id references allowed_users.user_id, and the move fails in either statement
      -- order unless the foreign keys are checked only at the end (they are DEFERRABLE).
      set constraints all deferred;
      foreach t in array remap_tables loop
        execute format('update public.%I set user_id = $1 where user_id = $2', t) using me, old_id;
      end loop;
      if r.user_id is null then
        update public.allowed_users set user_id = me where slug = r.slug and user_id is null;
      else
        update public.allowed_users set user_id = me, previous_user_id = old_id
         where slug = r.slug and user_id = old_id and previous_user_id is null;
      end if;
      set constraints all immediate;
    end if;
  end if;

  -- An empty profile row for the person who just bound; a bound person already has (or lacks) theirs.
  if r.user_id is distinct from me then
    insert into public.preferences (user_id, slug) values (me, r.slug) on conflict do nothing;
  end if;

  -- ---- the state body (get-enrollment-state) ----
  select * into pref from public.preferences p where p.user_id = me;
  if not found then
    return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, ''));
  end if;
  has_sched := exists (select 1 from public.schedules s where s.user_id = me);

  -- Is the profile complete, and was the equipment saved against an older catalog?
  select count(*)::int into catalog_size from public.equipment_catalog;
  if pref.equipment_json is not null then
    j := pref.equipment_json::jsonb;
    equip_ok := jsonb_typeof(j) = 'array' and exists (
      select 1 from jsonb_array_elements(j) e
       where jsonb_typeof(e) = 'string' and (e #>> '{}') in (select key from public.equipment_catalog));
  end if;
  incomplete := not (
    pref.experience is not null and not public.profile_is_blank(pref.experience)
    and pref.goal is not null and not public.profile_is_blank(pref.goal)
    and pref.days_min is not null and pref.days_max is not null and pref.session_minutes is not null
    and equip_ok);
  outdated := pref.equipment_json is not null
    and (pref.equipment_catalog_size is null or pref.equipment_catalog_size < catalog_size);

  body := jsonb_build_object('state', 'active', 'name', nullif(r.name, ''));
  if incomplete or outdated then body := body || jsonb_build_object('incompletePreferences', true); end if;
  if incomplete then body := body || jsonb_build_object('profileIncomplete', true); end if;
  if outdated then body := body || jsonb_build_object('equipmentOutdated', true); end if;

  if pref.onboarding_complete = 0 and pref.submitted_at is null and not has_sched then
    return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, ''));
  elsif pref.onboarding_complete = 0 and has_sched then
    return body;
  elsif pref.onboarding_complete = 1 and not has_sched then
    if pref.submitted_at is null then
      hold := 'post_generation';
    elsif pref.submitted_at ~ '^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$'
          and (pref.submitted_at::timestamp at time zone 'utc') > now() - interval '48 hours' then
      hold := 'waiting';
    elsif pref.resubmit_count = 0 then
      hold := 'error';
    else
      hold := 'escalated_timeout';
    end if;
    return jsonb_build_object('state', 'preferences_holding', 'name', nullif(r.name, ''), 'holdingSubState', hold);
  elsif pref.onboarding_complete = 1 and has_sched then
    return body;
  end if;

  -- A data anomaly: treat it as needs_preferences.
  return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, ''));
end
$$;

revoke all on function public.enrollment() from public, anon;
grant execute on function public.enrollment() to authenticated;
