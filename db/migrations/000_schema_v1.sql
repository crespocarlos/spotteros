-- Schema v1: the whole schema in one file, the end state of the migrations 001 to 018 it replaces.
--
-- A database that already applied those 18 files does not run this file: db/migrate.ts records it as applied
-- (REPLACED_BY_BASELINE lists the names) and runs the later migrations only. A database with some of them but not
-- all is refused. A fresh database runs this file, then every later migration. Never edit this file once
-- deployed: add a migration.
--
-- Conventions every table and function here follows:
--   - Dates and timestamps are TEXT ('YYYY-MM-DD', 'YYYY-MM-DD HH:MM:SS' or ISO 8601 UTC with a T, milliseconds
--     and a Z, which compare correctly as text). JSON is TEXT with a ::jsonb check. Ids are identity columns;
--     every user id is a uuid.
--   - Supabase serves `public` through its Data API and the anon key is public, so access is built up from
--     nothing: every table has row-level security ENABLED, `anon` holds no privilege anywhere, and
--     `authenticated` holds exactly the grants and policies below, each keyed to auth.uid() and is_enrolled().
--     `(select auth.uid())` is evaluated once per statement, not once per row.
--   - The owner connection (scripts, the coach, backfills) bypasses RLS and the Data API limits.
--   - Every function sets `search_path = ''` and schema-qualifies every name, so nothing a caller controls can
--     be resolved in its place. EXECUTE is revoked from PUBLIC and anon; a function the app calls is granted to
--     `authenticated` only, a helper to nobody. A function that writes for the caller is SECURITY DEFINER, acts on
--     auth.uid() only, takes no argument that names a person, and answers a refusal as a value
--     ({ ok: false, error }) unless noted; a missing subject raises 42501 ('not signed in') or answers
--     not_signed_in.
--   - Column order follows the history (existing databases and lib/db/types.ts list the columns in this order).

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

-- Who may use the app. `id` is the identity every CLI, log and alert uses; `user_id` is the Supabase user, null
-- before the first sign-in and changed when an account is released; previous_user_id holds the id the data was
-- moved from (the old Netlify Identity id, not an auth user, so it has no foreign key). is_admin is set only by
-- the owner connection (`scripts/admin/admin.ts grant|revoke`): `authenticated` holds no grant here.
-- terms_version is the privacy notice the person accepted: `YYYY-MM`, or `YYYY-MM.<8 hex>` when an operator fact
-- the notice prints differs from the template's (a fingerprint of those facts).
create table allowed_users (
  name             text not null,
  email            text not null unique,
  user_id          uuid unique,
  previous_user_id uuid,
  enrolled_at      text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  removed_at       text,
  reenrolled_at    text,
  terms_version    text,
  terms_at         text,
  terms_first_at   text,
  id               uuid not null default gen_random_uuid(),
  is_admin         boolean not null default false,
  constraint allowed_users_pkey primary key (id),
  constraint allowed_users_terms_version_format check (terms_version is null or terms_version ~ '^\d{4}-(0[1-9]|1[0-2])(\.[0-9a-f]{8})?$')
);

-- The training profile. The typed columns are written by save_profile(); preferences_json is kept for rollback
-- and no longer written or read. timezone is the person's IANA zone (unset means UTC), set by set_timezone().
create table preferences (
  user_id                uuid not null unique,
  preferences_json       text,
  onboarding_complete    integer not null default 0,
  submitted_at           text,
  updated_at             text,
  resubmit_count         integer not null default 0,
  experience             text check (experience is null or experience in ('beginner', 'intermediate', 'advanced')),
  goal                   text,
  days_min               integer,
  days_max               integer,
  session_minutes        integer,
  equipment_json         text check (equipment_json is null or equipment_json::jsonb is not null),
  avoid_equipment_json   text check (avoid_equipment_json is null or avoid_equipment_json::jsonb is not null),
  injuries_json          text check (injuries_json is null or injuries_json::jsonb is not null),
  injury_note            text,
  avoid_note             text,
  favourites_note        text,
  remarks                text,
  equipment_catalog_size integer,
  timezone               text
);

-- The equipment keys save_profile() accepts. data/equipment.json is the source; a test fails when the two
-- differ, and `node db/gen-equipment-migration.ts --next` writes the migration that brings the table back in
-- line. RLS on, no policy, no grant: only SECURITY DEFINER code reads it.
create table equipment_catalog (key text primary key);

-- ---------------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------------

-- The schedule the app reads (one per person, JSON in `content`, shape in frontend/src/types.ts).
create table schedules (
  user_id    uuid primary key references allowed_users (user_id) deferrable initially immediate,
  content    text not null,
  updated_at text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  from_date  text,
  to_date    text
);

create table schedule_history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null,
  content    text not null,
  created_at text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

create index idx_schedule_history_user on schedule_history (user_id, created_at desc);

create table blocks (
  id             bigint generated always as identity primary key,
  user_id        uuid not null,
  number         integer not null,
  phase          text not null check (phase in ('volume', 'intensity', 'variation')),
  from_date      text not null,
  to_date        text not null,
  status         text not null check (status in ('active', 'archived')),
  source         text not null default 'coach' check (source in ('coach', 'legacy')),
  coach_note     text,
  model          text,
  prompt_version text,
  input_hash     text,
  created_at     text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  unique (user_id, number)
);

create index idx_blocks_user on blocks (user_id, number desc);

create table block_exercises (
  id          bigint generated always as identity primary key,
  block_id    bigint not null references blocks (id) on delete cascade deferrable initially immediate,
  day_index   integer not null,
  slot_index  integer not null,
  exercise_id text not null,
  role        text not null,
  pattern     text not null,
  sets        integer not null,
  rep_min     integer,
  rep_max     integer,
  rest_s      integer,
  unique (block_id, day_index, slot_index)
);

create index idx_block_exercises_block on block_exercises (block_id);
create index idx_block_exercises_exercise on block_exercises (exercise_id);

create table session_notes (
  id           bigint generated always as identity primary key,
  user_id      uuid not null,
  block_number integer,
  text         text not null,
  created_at   text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  consumed_at  text
);

create index idx_session_notes_user on session_notes (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Workouts
-- ---------------------------------------------------------------------------

-- A logged workout. For a request through the Data API the server decides logged_at (sessions_before_insert)
-- and bounds what a person can send: text lengths, the size of the exercise-end map, at most 20 sessions a day.
-- block_id is blocks.id as written into schedules.content: no foreign key (blocks is not readable by the app).
-- One client id per person: a retry of the same save, or a double Done, finds the session it made; several rows
-- may have no client id (sessions logged before set logging).
create table sessions (
  id               bigint generated always as identity primary key,
  workout          text not null,
  day              text not null,
  duration_seconds integer not null default 0,
  -- The same text format the app compares against: an ISO string with a T, milliseconds and a Z.
  logged_at        text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  exercise_end_at  text check (exercise_end_at is null or exercise_end_at::jsonb is not null),
  effort           integer,
  user_id          uuid default auth.uid(),
  started_at       text check (started_at is null or started_at ~ '^\d{4}-\d\d-\d\dT'),
  block_id         bigint,
  exercises_done   text check (exercises_done is null or jsonb_typeof(exercises_done::jsonb) = 'array'),
  client_id        uuid,
  constraint sessions_client_id_unique unique (user_id, client_id)
);

-- NOT VALID, as on every database that added them to rows it already had: the catalog of a fresh database is the
-- same as theirs, and every new or updated row is checked either way.
alter table sessions add constraint sessions_workout_not_empty check (btrim(workout) <> '') not valid;
alter table sessions add constraint sessions_day_not_empty check (btrim(day) <> '') not valid;
alter table sessions add constraint sessions_effort_range check (effort is null or effort between 1 and 5) not valid;
alter table sessions add constraint sessions_workout_length check (length(workout) <= 200) not valid;
alter table sessions add constraint sessions_day_length check (length(day) <= 200) not valid;
alter table sessions add constraint sessions_exercise_end_at_size check (exercise_end_at is null or octet_length(exercise_end_at) <= 8192) not valid;
alter table sessions add constraint sessions_exercises_done_size check (exercises_done is null or octet_length(exercises_done) <= 8192) not valid;
alter table sessions add constraint sessions_started_at_length check (started_at is null or length(started_at) <= 40) not valid;

-- One row per set. Through the Data API a set may be added only while its session is less than 24 hours old and
-- a session holds at most 400 sets (session_sets_before_insert).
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

-- ---------------------------------------------------------------------------
-- Exercise choice: a person's say over the exercises of their plan
-- ---------------------------------------------------------------------------
--   exercise_feedback    append-only ratings: thumbs up (1), OK (0) or down (-1), reason codes, a note.
--   exercise_exclusions  "never again": one row per person and exercise id, reason `asked` or `hurts`.
--                        The coach removes these from every candidate pool (coach/history/choices.ts).
--   schedule_swaps       append-only timeline of swaps within the current block: a swap is ended
--                        (`ended_at`), never deleted, and at most one is open per person, block, day and
--                        slot. The coach's saved schedule is never edited: the app applies the open swaps
--                        when it reads the schedule, and the coach reads the timeline to know what was
--                        planned when each session was logged.
-- A slot is addressed only by the `day_index` and `slot_index` fields every schedule exercise carries (the same
-- numbers as block_exercises), never by its position in the arrays. `block_id` columns have no foreign key:
-- blocks is not readable by the app and a block may be deleted with the account. The app may only READ its own
-- rows; every write goes through the functions further down.
create table exercise_feedback (
  id            bigint generated always as identity primary key,
  user_id       uuid not null,
  exercise_id   text not null check (length(exercise_id) between 1 and 100),
  exercise_name text not null check (length(exercise_name) between 1 and 200),
  block_id      bigint,   -- blocks.id of the schedule when the rating was given; no foreign key
  rating        smallint not null check (rating in (-1, 0, 1)),
  reasons       text not null default '[]' check (
                  jsonb_typeof(reasons::jsonb) = 'array'
                  and reasons::jsonb <@ '["hurts", "no_equipment", "too_hard", "too_easy", "dont_like", "unclear"]'::jsonb),
  note          text check (note is null or length(note) between 1 and 500),
  created_at    text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
create index idx_exercise_feedback_user on exercise_feedback (user_id, created_at desc);

create table exercise_exclusions (
  id            bigint generated always as identity primary key,
  user_id       uuid not null,
  exercise_id   text not null check (length(exercise_id) between 1 and 100),
  exercise_name text not null check (length(exercise_name) between 1 and 200),
  reason        text not null check (reason in ('asked', 'hurts')),
  created_at    text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  constraint exercise_exclusions_one_per_exercise unique (user_id, exercise_id)
);

create table schedule_swaps (
  id               bigint generated always as identity primary key,
  user_id          uuid not null,
  block_id         bigint not null,   -- blocks.id as written into schedules.content; no foreign key
  day_index        integer not null,
  slot_index       integer not null,
  from_exercise_id text not null check (length(from_exercise_id) between 1 and 100),
  to_exercise_id   text not null check (length(to_exercise_id) between 1 and 100),
  created_at       text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  ended_at         text,
  check (from_exercise_id <> to_exercise_id)
);
create unique index schedule_swaps_one_open on schedule_swaps (user_id, block_id, day_index, slot_index) where ended_at is null;
create index idx_schedule_swaps_user_block on schedule_swaps (user_id, block_id);

-- ---------------------------------------------------------------------------
-- Invites, error reports, admin log
-- ---------------------------------------------------------------------------

-- A friend is let in with a one-use code (redeem_invite). code_hash is the sha256 hex of the normalised code,
-- never the code. RLS on, no policy, no grant: only the owner connection (the `invite` CLI) and the functions
-- touch it.
create table invites (
  id         bigint generated always as identity primary key,
  code_hash  text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  name       text not null check (btrim(name) <> '' and length(name) <= 100),
  created_at text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  expires_at text not null check (expires_at ~ '^\d{4}-\d\d-\d\dT'),
  used_at    text,
  used_by    uuid,
  revoked_at text
);

-- One row per FAILED redemption (who, the normalised address, when): the limits count them. Its user_id is a
-- rate-limit log, not the person's data to move: enrollment() does not remap it, and delete_my_account()
-- removes the person's rows (by id and by address).
create table invite_attempts (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  email_key text not null,
  at      text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
create index idx_invite_attempts_user on invite_attempts (user_id, at desc);
create index idx_invite_attempts_email on invite_attempts (email_key, at desc);
create index idx_invite_attempts_at on invite_attempts (at desc);

-- Error reports from the app, written only through report_error(): no policy, no grant.
create table client_errors (
  id         bigint generated always as identity primary key,
  user_id    uuid not null,
  route      text,
  message    text,
  stack      text,
  build      text,
  created_at text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  -- md5 of the message; null only for a row written outside report_error (the owner's scripts)
  fingerprint text,
  count      int not null default 1,
  last_seen  text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
create index idx_client_errors_user on client_errors (user_id, last_seen desc);

-- What an admin changed: when, who (admin_id, deliberately NOT named user_id, so delete_my_account() does not
-- sweep an admin's footprint away with their account), what, and which target. RLS on, no policy, no grant.
create table admin_actions (
  id       bigint generated always as identity primary key,
  at       text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  admin_id uuid not null,
  action   text not null check (action in ('create_invite', 'revoke_invite', 'remove_person')),
  target   text
);
create index idx_admin_actions_at on admin_actions (at desc);

-- ---------------------------------------------------------------------------
-- Row-level security on every table, and no privilege for anon or authenticated until granted below
-- ---------------------------------------------------------------------------
alter table allowed_users enable row level security;
alter table preferences enable row level security;
alter table equipment_catalog enable row level security;
alter table schedules enable row level security;
alter table schedule_history enable row level security;
alter table blocks enable row level security;
alter table block_exercises enable row level security;
alter table session_notes enable row level security;
alter table sessions enable row level security;
alter table session_sets enable row level security;
alter table exercise_feedback enable row level security;
alter table exercise_exclusions enable row level security;
alter table schedule_swaps enable row level security;
alter table invites enable row level security;
alter table invite_attempts enable row level security;
alter table client_errors enable row level security;
alter table admin_actions enable row level security;

-- anon and authenticated exist on Supabase only, and receive grants on new tables by default there: take
-- them away, here and for the tables a later migration creates.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke all on sequences from %I', r);
    end if;
  end loop;
end
$$;

-- allowed_users.user_id points at the Supabase user. NOT VALID like the checks on sessions: enforced for every
-- new write. Skipped when there is no auth schema (the tests that use ids that are not auth users).
do $$
begin
  if to_regclass('auth.users') is not null then
    alter table allowed_users
      add constraint allowed_users_user_id_fkey foreign key (user_id) references auth.users (id) not valid;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Access checks. The policies call is_enrolled() instead of reading allowed_users, which `authenticated` cannot
-- see: a person who is on the list and not removed. is_admin() answers only about the caller; require_admin()
-- is the gate every admin_* function calls first (42501 'forbidden' before anything is read).
-- ---------------------------------------------------------------------------
create function public.is_enrolled() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_users a
    where a.user_id = (select auth.uid()) and a.removed_at is null
  )
$$;
revoke all on function public.is_enrolled() from public, anon;
grant execute on function public.is_enrolled() to authenticated;
create function public.is_admin() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_users a
     where a.user_id = (select auth.uid()) and a.removed_at is null and a.is_admin
  )
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- The gate every admin function calls first. Returns the admin's id; nobody can execute it directly.
create function public.require_admin() returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not (select public.is_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return me;
end
$$;
revoke all on function public.require_admin() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Server-side rules for writes through the Data API (role anon or authenticated); the owner connection keeps
-- what it writes.
--   sessions          logged_at is the server clock; duration_seconds clamped to 0..86400 (a workout left
--                     running overnight still saves); at most 20 a day per person (the last 24 hours). A retry
--                     of a session that already exists (the same client_id) is not counted: it must still
--                     answer `created: false`, and a BEFORE trigger runs before ON CONFLICT. The count runs
--                     under a per-person advisory lock, so two inserts at the same moment cannot both pass at 19.
--   session_sets      only while the session is less than 24 hours old, at most 400 per session. SECURITY
--                     INVOKER: the reads go through the caller's row-level security.
-- ---------------------------------------------------------------------------
create function public.sessions_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.logged_at := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    new.duration_seconds := least(greatest(coalesce(new.duration_seconds, 0), 0), 86400);
    -- One insert per person at a time past this point: the count below sees the other one's row.
    perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
    if (select count(*) from public.sessions s
         where s.user_id = new.user_id
           and s.logged_at >= to_char((now() at time zone 'utc') - interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) >= 20
       and not exists (select 1 from public.sessions s where s.user_id = new.user_id and new.client_id is not null and s.client_id = new.client_id) then
      raise exception 'at most 20 sessions a day' using errcode = '23514';
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.sessions_before_insert() from public, anon, authenticated;
create trigger sessions_before_insert before insert on sessions
  for each row execute function public.sessions_before_insert();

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

-- ---------------------------------------------------------------------------
-- The training profile
--   validate_profile(jsonb)            the field errors, or the clean profile
--   save_profile(mode, profile jsonb)  validate, then write the typed columns of `preferences`
-- Only save_profile is callable (by `authenticated`); the helpers are internal. The messages are the ones the
-- frontend shows, character for character.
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
-- The caller must be bound to an allowed_users row (enrollment() does that on first sign-in) and not removed.
--   submit    insert or update the row, submitted_at = now (starts the 48-hour holding timer)
--   update    insert or update the row, keep an existing submitted_at
--   resubmit  update an existing row only, bump resubmit_count to 1
-- Returns { ok: true } or { ok: false, error, fields? } where error is invalid_profile (with the field
-- messages), not_enrolled, removed, not_found (resubmit without a row) or invalid_mode.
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

  select a.removed_at into who from public.allowed_users a where a.user_id = me;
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
    user_id, experience, goal, days_min, days_max, session_minutes, equipment_json,
    avoid_equipment_json, injuries_json, injury_note, avoid_note, favourites_note, remarks,
    equipment_catalog_size, onboarding_complete, submitted_at, updated_at)
  values (
    me, p ->> 'experience', p ->> 'goal', (p ->> 'days_min')::int, (p ->> 'days_max')::int,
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

revoke all on function public.jsonb_compact_bytes(jsonb) from public, anon, authenticated;
revoke all on function public.profile_whole(jsonb) from public, anon, authenticated;
revoke all on function public.profile_check_list(jsonb, text[], text) from public, anon, authenticated;
revoke all on function public.profile_is_blank(text) from public, anon, authenticated;
revoke all on function public.validate_profile(jsonb) from public, anon, authenticated;
revoke all on function public.save_profile(text, jsonb) from public, anon;
grant execute on function public.save_profile(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- enrollment(): who is signed in, whether they are on the list, and the first-sign-in bind, as one call.
-- Every fact it uses (the id, the email address, whether it is confirmed, the provider) is read from
-- auth.uid(), auth.users and auth.identities, never from anything the client sends. SECURITY DEFINER because
-- `authenticated` can read none of allowed_users, auth.users or the tables it moves.
-- Returns jsonb:
--   { state: 'unknown' }                                  not on the list
--   { state: 'removed', name }                            on the list but removed; never bound
--   { state: 'needs_preferences' | 'preferences_holding' | 'active', name, termsVersion?, ... }
--   { error: 'email_not_verified' }                       the row would change and the address is not confirmed
--   { error: 'account_conflict' }                         the row already moved once and is bound to another id
-- and raises 42501 ('not signed in') when there is no subject, or no auth user behind it. termsVersion is
-- present once the person accepted a version; the app asks for acceptance when it is absent or older than its
-- own. Nothing is written in any refused case. The bind and the remap are one transaction: an error in any
-- table aborts the call and leaves every table as it was.
-- ---------------------------------------------------------------------------
create function public.enrollment() returns jsonb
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
  remap_tables constant text[] := array['sessions', 'schedules', 'schedule_history', 'preferences', 'blocks', 'session_notes', 'session_sets', 'exercise_feedback', 'exercise_exclusions', 'schedule_swaps'];
  t            text;
  terms        jsonb := '{}'::jsonb;   -- { termsVersion } once the person has accepted a version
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
     order by a.id limit 1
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
      update public.allowed_users set user_id = me where id = r.id and user_id is null;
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
        update public.allowed_users set user_id = me where id = r.id and user_id is null;
      else
        update public.allowed_users set user_id = me, previous_user_id = old_id
         where id = r.id and user_id = old_id and previous_user_id is null;
      end if;
      set constraints all immediate;
    end if;
  end if;

  -- An empty profile row for the person who just bound; a bound person already has (or lacks) theirs.
  if r.user_id is distinct from me then
    insert into public.preferences (user_id) values (me) on conflict do nothing;
  end if;

  if r.terms_version is not null then
    terms := jsonb_build_object('termsVersion', r.terms_version);
  end if;

  -- ---- the state body (get-enrollment-state) ----
  select * into pref from public.preferences p where p.user_id = me;
  if not found then
    return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, '')) || terms;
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

  body := jsonb_build_object('state', 'active', 'name', nullif(r.name, '')) || terms;
  if incomplete or outdated then body := body || jsonb_build_object('incompletePreferences', true); end if;
  if incomplete then body := body || jsonb_build_object('profileIncomplete', true); end if;
  if outdated then body := body || jsonb_build_object('equipmentOutdated', true); end if;

  if pref.onboarding_complete = 0 and pref.submitted_at is null and not has_sched then
    return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, '')) || terms;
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
    return jsonb_build_object('state', 'preferences_holding', 'name', nullif(r.name, ''), 'holdingSubState', hold) || terms;
  elsif pref.onboarding_complete = 1 and has_sched then
    return body;
  end if;

  -- A data anomaly: treat it as needs_preferences.
  return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, '')) || terms;
end
$$;

revoke all on function public.enrollment() from public, anon;
grant execute on function public.enrollment() to authenticated;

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

-- ---------------------------------------------------------------------------
-- accept_terms(version): the privacy notice version the person accepted. `older_version` only when the MONTH
-- of the submitted version is lower than the month of the stored one (a stale build); otherwise the submitted
-- version is stored, also when it differs only by the fingerprint or has none. terms_first_at keeps the first
-- acceptance, terms_at the latest.
-- ---------------------------------------------------------------------------
create function public.accept_terms(version text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  r  record;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if version is null or version !~ '^\d{4}-(0[1-9]|1[0-2])(\.[0-9a-f]{8})?$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_version');
  end if;
  select * into r from public.allowed_users a where a.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if r.removed_at is not null then
    return jsonb_build_object('ok', false, 'error', 'removed');
  end if;
  -- Never go back a month (an old client, a replayed request): the stored one stands. Within a month the
  -- submitted version wins: the digest names facts, it has no order.
  if r.terms_version is not null and left(version, 7) < left(r.terms_version, 7) then
    return jsonb_build_object('ok', false, 'error', 'older_version');
  end if;
  update public.allowed_users a
     set terms_version = version,
         terms_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
         terms_first_at = coalesce(a.terms_first_at, to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'))
   where a.user_id = me;
  return jsonb_build_object('ok', true, 'version', version);
end
$$;
revoke all on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Invites
--   normalise_email  the key the attempt limit counts by: lower case, trimmed, '+tag' removed from the local
--                    part, and for gmail.com / googlemail.com the dots too. A throwaway account on the same
--                    mailbox ("a.b+1@gmail.com", "ab+2@googlemail.com") shares one budget. Internal.
--   redeem_invite(code) answers with a value, never an exception, for every refusal, so that a failed attempt
--   is counted (a raised error would roll the count back):
--     { ok: true, name }
--     { ok: false, error: 'invalid_code' }          unknown, used, expired or revoked: one answer, so a guess learns nothing
--     { ok: false, error: 'too_many_attempts' }     5 failed attempts in the last hour by this person (id) OR this
--                                                   normalised address; `invite.ts reset-attempts` clears an address.
--                                                   The all-people count is ALERT-ONLY: at 500 failures an hour a
--                                                   WARNING is logged, nobody is refused (a global refusal would let
--                                                   a stranger lock every invitee out with throwaway accounts).
--                                                   Account creation itself is bounded in the Supabase dashboard
--                                                   (docs/runbooks/security.md).
--     { ok: false, error: 'already_enrolled' }      the person (or their address) already has a row; nothing changes
--     { ok: false, error: 'removed' }               that row was removed; nothing changes
--     { ok: false, error: 'email_not_verified' }    the address is not confirmed; nothing is consumed
--   and raises 42501 ('not signed in') without a subject. The code is consumed with one
--   `update ... where used_at is null and expires_at > now() returning`, so two calls with the same code cannot
--   both succeed. The allowed_users row is made from the person's CONFIRMED address (trimmed, lower case) and
--   bound at once; the empty preferences row is made too, so enrollment() answers `needs_preferences`.
-- ---------------------------------------------------------------------------
create function public.normalise_email(addr text) returns text
language sql immutable
set search_path = ''
as $$
  select case when at_pos = 0 then lower(btrim(addr))
    else
      (case when domain in ('gmail.com', 'googlemail.com') then replace(split_part(local_part, '+', 1), '.', '') else split_part(local_part, '+', 1) end)
      || '@' || (case when domain = 'googlemail.com' then 'gmail.com' else domain end)
    end
  from (
    select lower(btrim(addr)) as a, position('@' in lower(btrim(addr))) as at_pos,
           split_part(lower(btrim(addr)), '@', 1) as local_part, split_part(lower(btrim(addr)), '@', 2) as domain
  ) x
$$;
revoke all on function public.normalise_email(text) from public, anon, authenticated;

create function public.redeem_invite(code text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me       uuid := (select auth.uid());
  au       record;
  email_n  text;
  key      text;
  norm     text;
  hash     text;
  inv      record;
  stamp    text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  hour_ago text := to_char((now() at time zone 'utc') - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  day_ago  text := to_char((now() at time zone 'utc') - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select u.id, u.email, u.email_confirmed_at, u.raw_app_meta_data ->> 'provider' as provider
    into au from auth.users u where u.id = me;
  if not found or au.email is null or btrim(au.email) = '' then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  email_n := lower(btrim(au.email));

  -- A person (or an address) that already has a row: nothing to redeem, nothing changes.
  select a.removed_at into inv from public.allowed_users a where a.user_id = me or lower(btrim(a.email)) = email_n
   order by (a.user_id = me) desc nulls last limit 1;
  if found then
    return jsonb_build_object('ok', false, 'error', case when inv.removed_at is not null then 'removed' else 'already_enrolled' end);
  end if;

  if au.email_confirmed_at is null
     or not coalesce(au.provider in ('google', 'email'), false)
     or (au.provider = 'google' and not exists (
           select 1 from auth.identities i
            where i.user_id = me and i.provider = 'google' and i.identity_data -> 'email_verified' = 'true'::jsonb)) then
    return jsonb_build_object('ok', false, 'error', 'email_not_verified');
  end if;

  -- Limits first, so a correct code is refused too while the person is locked out.
  delete from public.invite_attempts x where x.at < day_ago;
  key := public.normalise_email(au.email);
  if (select count(*) from public.invite_attempts x where (x.user_id = me or x.email_key = key) and x.at > hour_ago) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;

  -- 32 hex characters (128 bits), with or without spaces and dashes, any case.
  norm := lower(regexp_replace(coalesce(code, ''), '[\s-]', '', 'g'));
  hash := encode(sha256(convert_to(norm, 'UTF8')), 'hex');
  update public.invites i set used_at = stamp, used_by = me
   where i.code_hash = hash and i.used_at is null and i.revoked_at is null and i.expires_at > stamp
  returning i.name into inv;
  if not found or norm !~ '^[0-9a-f]{32}$' then
    -- A malformed code cannot match a stored hash, but say so the same way and count it.
    insert into public.invite_attempts (user_id, email_key) values (me, key);
    -- Alert only: nobody is refused because of what strangers do (see the header).
    if (select count(*) from public.invite_attempts x where x.at > hour_ago) >= 500 then
      raise warning 'invite_attempts: % failed redemptions in the last hour', (select count(*) from public.invite_attempts x where x.at > hour_ago);
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  insert into public.allowed_users (name, email, user_id) values (btrim(inv.name), email_n, me);
  insert into public.preferences (user_id) values (me) on conflict do nothing;
  return jsonb_build_object('ok', true, 'name', btrim(inv.name));
end
$$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Export and delete. The table list is read from the catalog: every table in `public` with a `user_id` column
-- is exported, and anything that is not in the explicit delete order (a "swept" table) is still deleted, FIRST
-- (so a swept table that references a listed one cannot block the listed deletes), so a table added later
-- cannot be forgotten by either function. db/tests/export-delete.test.ts checks that every catalog table is
-- exported and deleted, and that no swept table is a parent of a listed one.
--
-- export_my_data() returns { exported_at, account: { id, name, email, enrolled_at, terms_version, terms_at },
-- tables: { <table>: [row, ...] } }. block_exercises has no user_id, so its rows come from the person's blocks;
-- `invites` holds the invite the person redeemed (its name and when it was used, never the code hash).
--
-- delete_my_account() returns { ok: true, auth_deleted, auth_error?: { sqlstate, message }, deleted: { <table>: n } }.
-- The data is deleted in ONE transaction; the auth.users row is deleted last inside an exception block, so when
-- Supabase does not let the function owner delete it the data stays deleted and the answer says
-- `auth_deleted: false`, which the admin `purge` script finishes (docs/runbooks/security.md). Calling it again is
-- safe. The invite the person redeemed is deleted with them; if that ever breaks a constraint, its name is
-- blanked and it is revoked (used_at kept), so the code stays spent.
-- ---------------------------------------------------------------------------
create function public.export_my_data() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  acct   jsonb;
  tables jsonb := '{}'::jsonb;
  t      text;
  rows_j jsonb;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'enrolled_at', a.enrolled_at,
                            'terms_version', a.terms_version, 'terms_at', a.terms_at)
    into acct from public.allowed_users a where a.user_id = me;

  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'user_id' and c.table_name <> 'allowed_users'
       and c.table_name in (select tt.table_name from information_schema.tables tt where tt.table_schema = 'public' and tt.table_type = 'BASE TABLE')
     order by c.table_name
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.user_id = $1', t) into rows_j using me;
    tables := tables || jsonb_build_object(t, rows_j);
  end loop;
  select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into rows_j
    from public.block_exercises e where e.block_id in (select b.id from public.blocks b where b.user_id = me);
  tables := tables || jsonb_build_object('block_exercises', rows_j);
  select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'used_at', i.used_at)), '[]'::jsonb) into rows_j
    from public.invites i where i.used_by = me;
  tables := tables || jsonb_build_object('invites', rows_j);

  return jsonb_build_object(
    'exported_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'account', coalesce(acct, 'null'::jsonb),
    'tables', tables);
end
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

create function public.delete_my_account() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me           uuid := (select auth.uid());
  -- Children first; allowed_users and the auth user come last. Any other table with a user_id column is
  -- swept BEFORE these (see the header); a test fails when a swept table is a parent of a listed one.
  ordered      constant text[] := array['session_sets', 'sessions', 'session_notes', 'blocks', 'schedule_history', 'schedules', 'preferences', 'invite_attempts'];
  t            text;
  n            bigint;
  counts       jsonb := '{}'::jsonb;
  auth_deleted boolean := true;
  auth_error   jsonb;
  err_state    text;
  err_msg      text;
  my_email     text;
  stamp        constant text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select public.normalise_email(coalesce(u.email, '')) into my_email from auth.users u where u.id = me;

  -- A table added later with a user_id column is not forgotten: swept first.
  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'user_id'
       and c.table_name <> 'allowed_users' and c.table_name <> all (ordered)
       and c.table_name in (select tt.table_name from information_schema.tables tt where tt.table_schema = 'public' and tt.table_type = 'BASE TABLE')
     order by c.table_name
  loop
    execute format('delete from public.%I where user_id = $1', t) using me;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;

  -- block_exercises hangs off blocks (it has no user_id): delete it explicitly, before the blocks.
  delete from public.block_exercises e where e.block_id in (select b.id from public.blocks b where b.user_id = me);
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('block_exercises', n);

  -- session_sets, sessions, session_notes, then the blocks themselves, history, schedule and profile.
  foreach t in array ordered loop
    execute format('delete from public.%I where user_id = $1', t) using me;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;
  -- Failed invite redemptions are also kept by address (a second account on the same mailbox).
  if my_email is not null and my_email <> '' then
    delete from public.invite_attempts x where x.email_key = my_email;
  end if;

  -- The invite the person redeemed holds the name the owner gave it: delete it (the code hash goes with
  -- the row, so the code matches nothing). If that ever breaks a constraint, blank the name, clear who
  -- used it and REVOKE it: used_at stays and revoked_at is set, so the code stays spent.
  begin
    delete from public.invites i where i.used_by = me;
    get diagnostics n = row_count;
  exception when others then
    update public.invites i set name = 'deleted', used_by = null, revoked_at = coalesce(i.revoked_at, stamp) where i.used_by = me;
    get diagnostics n = row_count;
  end;
  counts := counts || jsonb_build_object('invites', n);

  delete from public.allowed_users a where a.user_id = me;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('allowed_users', n);

  -- The sign-in account. If Supabase does not let this function's owner delete it, say why: the data is
  -- already gone and `purge` finishes the job.
  begin
    delete from auth.users u where u.id = me;
  exception when others then
    get stacked diagnostics err_state = returned_sqlstate, err_msg = message_text;
    auth_deleted := false;
    auth_error := jsonb_build_object('sqlstate', err_state, 'message', err_msg);
  end;

  return jsonb_build_object('ok', true, 'auth_deleted', auth_deleted, 'deleted', counts)
    || case when auth_error is null then '{}'::jsonb else jsonb_build_object('auth_error', auth_error) end;
end
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- report_error(payload): one error report from the app. What is stored is bounded and carries no free text from
-- the person: the route is the hash route ("#/plan"; anything that is not `#/` followed by lowercase letters and
-- slashes is stored as "#/other"), the message and short stack come from the code that failed, the build id is
-- the deploy's commit; the lengths are bounded (route 200, message 300, stack 1000, build 64, payload 4096 bytes).
-- The same message (its md5 `fingerprint`) from the same person within 24 hours raises `count` and moves
-- `last_seen` instead of adding a row. At most 20 DISTINCT fingerprints per person in 24 hours (by last_seen),
-- counted under a per-person advisory lock. Every call deletes the caller's rows not seen for 90 days (the
-- privacy notice says so). Returns { ok: true } or { ok: false, error } with error one of not_signed_in,
-- not_enrolled, invalid, rate_limited.
-- ---------------------------------------------------------------------------
create function public.report_error(payload jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  fields text[] := array['route', 'message', 'stack', 'build'];
  f      text;
  stamp  text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  window_start text := to_char((now() at time zone 'utc') - interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  fp     text;
  seen   bigint;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not (select public.is_enrolled()) then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 4096 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  foreach f in array fields loop
    if payload ? f and jsonb_typeof(payload -> f) not in ('string', 'null') then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
  end loop;
  if coalesce(payload ->> 'message', '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('client_errors:' || me::text, 0));
  -- Retention: the caller's rows not seen for 90 days go.
  delete from public.client_errors e
   where e.user_id = me
     and e.last_seen < to_char((now() at time zone 'utc') - interval '90 days', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

  fp := md5(left(payload ->> 'message', 300));
  -- The same message within the window: count it, do not store it again.
  update public.client_errors e
     set count = e.count + 1, last_seen = stamp
   where e.id = (select r.id from public.client_errors r
                  where r.user_id = me and r.fingerprint = fp and r.last_seen >= window_start
                  order by r.last_seen desc limit 1);
  if found then
    return jsonb_build_object('ok', true);
  end if;

  select count(distinct coalesce(e.fingerprint, e.id::text)) into seen
    from public.client_errors e
   where e.user_id = me and e.last_seen >= window_start;
  if seen >= 20 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  insert into public.client_errors (user_id, route, message, stack, build, fingerprint, created_at, last_seen)
  values (
    me,
    case when payload ->> 'route' ~ '^#/[a-z/]*$' then left(payload ->> 'route', 200) else '#/other' end,
    left(payload ->> 'message', 300), left(payload ->> 'stack', 1000), left(payload ->> 'build', 64), fp, stamp, stamp);
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.report_error(jsonb) from public, anon;
grant execute on function public.report_error(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- set_timezone(tz): { ok: true, timezone } or { ok: false, error: 'not_signed_in' | 'invalid' | 'not_found' }.
-- `invalid` is a zone that is not in pg_timezone_names, over 64 characters, or neither `UTC` nor of the form
-- Area/City (the legacy and POSIX names pg_timezone_names also lists are names Node's ICU may reject, which would
-- silently count the person's days in UTC). `not_found` is a person with no preferences row yet.
-- ---------------------------------------------------------------------------
create function public.set_timezone(tz text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  zone   text;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if tz is null or length(tz) > 64 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if tz <> 'UTC' and position('/' in tz) = 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select n.name into zone from pg_catalog.pg_timezone_names n where n.name = tz;
  if zone is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  update public.preferences set timezone = zone where user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'timezone', zone);
end
$$;
revoke all on function public.set_timezone(text) from public, anon;
grant execute on function public.set_timezone(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Exercise choice functions. Each answers { ok: true, ... } or { ok: false, error } with error one of
--   not_signed_in, not_enrolled                 (every function)
--   unknown_exercise                            the id is not one of the caller's exercises
--   invalid_rating, invalid_reasons, note_too_long   (rate_exercise)
--   no_schedule, no_block, stale_block, no_slot, no_alternatives, not_an_option, excluded,
--   already_on_day                              (swap_exercise; unswap_exercise uses the first four)
-- "One of the caller's exercises" (rate_exercise, exclude_exercise): an exercise or a stored `swapOptions` entry
-- of their current schedule, an exercise of any of their blocks (block_exercises), or an exercise they excluded.
-- The stored name comes from the schedule, else the latest schedule history that names it, else the exclusion,
-- else the id itself.
-- ---------------------------------------------------------------------------
-- exercise_choice_name(me, ex): the stored name of one of `me`'s exercises, or null when the id is
-- not one of theirs (see the header). A helper of the functions below: nobody may call it directly.
-- ---------------------------------------------------------------------------
create function public.exercise_choice_name(me uuid, ex text) returns text
language plpgsql stable
set search_path = ''
as $$
declare
  vars jsonb := jsonb_build_object('id', ex);
  c    jsonb;
  n    text;
begin
  if me is null or ex is null or length(ex) not between 1 and 100 then
    return null;
  end if;
  select s.content::jsonb into c from public.schedules s where s.user_id = me;
  if c is not null then
    n := coalesce(
      jsonb_path_query_first(c, '$.days[*].exercises[*] ? (@.id == $id).name', vars),
      jsonb_path_query_first(c, '$.days[*].exercises[*].swapOptions[*] ? (@.id == $id).name', vars)) #>> '{}';
    if n is not null and btrim(n) <> '' then
      return left(n, 200);
    end if;
  end if;
  if exists (select 1 from public.block_exercises e join public.blocks b on b.id = e.block_id
              where b.user_id = me and e.exercise_id = ex) then
    select jsonb_path_query_first(h.content::jsonb, '$.days[*].exercises[*] ? (@.id == $id).name', vars) #>> '{}' into n
      from public.schedule_history h
     where h.user_id = me and jsonb_path_exists(h.content::jsonb, '$.days[*].exercises[*] ? (@.id == $id)', vars)
     order by h.created_at desc, h.id desc limit 1;
    return left(coalesce(nullif(btrim(n), ''), ex), 200);
  end if;
  select x.exercise_name into n from public.exercise_exclusions x where x.user_id = me and x.exercise_id = ex;
  return n;
end
$$;
revoke all on function public.exercise_choice_name(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- rate_exercise(exercise_id, rating, reasons, note): append one rating. Reason `hurts` also excludes
-- the exercise (reason `hurts`; an existing exclusion is kept as it is).
--   { ok: true, excluded }   excluded: the exercise is now excluded
-- ---------------------------------------------------------------------------
create function public.rate_exercise(exercise_id text, rating integer, reasons jsonb, note text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me       uuid := (select auth.uid());
  codes    constant text[] := array['hurts', 'no_equipment', 'too_hard', 'too_easy', 'dont_like', 'unclear'];
  ex_name  text;
  bid      bigint;
  clean    jsonb;
  body     text := nullif(btrim(coalesce(note, '')), '');
  hurts    boolean;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not (select public.is_enrolled()) then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if rating is null or rating not in (-1, 0, 1) then
    return jsonb_build_object('ok', false, 'error', 'invalid_rating');
  end if;
  clean := coalesce(nullif(reasons, 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(clean) <> 'array'
     or exists (select 1 from jsonb_array_elements(clean) r where jsonb_typeof(r) <> 'string' or not ((r #>> '{}') = any (codes))) then
    return jsonb_build_object('ok', false, 'error', 'invalid_reasons');
  end if;
  select coalesce(jsonb_agg(distinct r order by r), '[]'::jsonb) into clean from jsonb_array_elements_text(clean) r;
  if body is not null and length(body) > 500 then
    return jsonb_build_object('ok', false, 'error', 'note_too_long');
  end if;
  ex_name := public.exercise_choice_name(me, exercise_id);
  if ex_name is null then
    return jsonb_build_object('ok', false, 'error', 'unknown_exercise');
  end if;

  select (s.content::jsonb ->> 'block_id')::bigint into bid from public.schedules s where s.user_id = me;
  insert into public.exercise_feedback (user_id, exercise_id, exercise_name, block_id, rating, reasons, note)
  values (me, exercise_id, ex_name, bid, rating, clean::text, body);

  hurts := clean ? 'hurts';
  if hurts then
    insert into public.exercise_exclusions (user_id, exercise_id, exercise_name, reason)
    values (me, exercise_id, ex_name, 'hurts')
    on conflict on constraint exercise_exclusions_one_per_exercise do nothing;
  end if;
  return jsonb_build_object('ok', true, 'excluded',
    exists (select 1 from public.exercise_exclusions x where x.user_id = me and x.exercise_id = rate_exercise.exercise_id));
end
$$;
revoke all on function public.rate_exercise(text, integer, jsonb, text) from public, anon;
grant execute on function public.rate_exercise(text, integer, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- exclude_exercise(exercise_id) / include_exercise(exercise_id): add or remove an exclusion. Both are
-- idempotent; include needs no ownership check (it deletes only the caller's own row).
--   { ok: true }
-- ---------------------------------------------------------------------------
create function public.exclude_exercise(exercise_id text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me      uuid := (select auth.uid());
  ex_name text;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not (select public.is_enrolled()) then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  ex_name := public.exercise_choice_name(me, exercise_id);
  if ex_name is null then
    return jsonb_build_object('ok', false, 'error', 'unknown_exercise');
  end if;
  insert into public.exercise_exclusions (user_id, exercise_id, exercise_name, reason)
  values (me, exercise_id, ex_name, 'asked')
  on conflict on constraint exercise_exclusions_one_per_exercise do nothing;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.exclude_exercise(text) from public, anon;
grant execute on function public.exclude_exercise(text) to authenticated;

create function public.include_exercise(exercise_id text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not (select public.is_enrolled()) then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  delete from public.exercise_exclusions x where x.user_id = me and x.exercise_id = include_exercise.exercise_id;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.include_exercise(text) from public, anon;
grant execute on function public.include_exercise(text) to authenticated;

-- ---------------------------------------------------------------------------
-- swap_exercise(block_id, day_index, slot_index, exercise_id): replace the slot's exercise with one of
-- its stored `swapOptions` for the rest of the block. Succeeds only when block_id is the caller's
-- current schedule's block, the slot exists in that content, the id is one of the slot's options, it
-- is not excluded and it is not already on that day (planned or swapped in). The slot's open swap is
-- ended and the new one inserted in one transaction (the call). Swapping to the exercise already
-- swapped in writes nothing.
--   { ok: true, swap: { block_id, day_index, slot_index, from_exercise_id, to_exercise_id } }
-- unswap_exercise(block_id, day_index, slot_index): end the slot's open swap (none open is fine).
-- Takes the same lock, and refuses with already_on_day when another slot of that day currently holds
-- the slot's saved exercise (the undo would list it twice).
--   { ok: true, ended }
-- ---------------------------------------------------------------------------
create function public.swap_exercise(block_id bigint, day_index integer, slot_index integer, exercise_id text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  c      jsonb;
  bid    bigint;
  slot   jsonb;
  opts   jsonb;
  orig   text;
  open_to text;
  vars   jsonb;
  stamp  text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not (select public.is_enrolled()) then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  select s.content::jsonb into c from public.schedules s where s.user_id = me;
  if c is null then
    return jsonb_build_object('ok', false, 'error', 'no_schedule');
  end if;
  if jsonb_typeof(c -> 'block_id') is distinct from 'number' then
    return jsonb_build_object('ok', false, 'error', 'no_block');
  end if;
  bid := (c ->> 'block_id')::bigint;
  if swap_exercise.block_id is null or swap_exercise.block_id <> bid then
    return jsonb_build_object('ok', false, 'error', 'stale_block');
  end if;
  if swap_exercise.day_index is null or swap_exercise.slot_index is null then
    return jsonb_build_object('ok', false, 'error', 'no_slot');
  end if;
  vars := jsonb_build_object('d', swap_exercise.day_index, 's', swap_exercise.slot_index, 'id', coalesce(swap_exercise.exercise_id, ''));
  slot := jsonb_path_query_first(c, '$.days[*].exercises[*] ? (@.day_index == $d && @.slot_index == $s)', vars);
  if slot is null then
    return jsonb_build_object('ok', false, 'error', 'no_slot');
  end if;
  orig := slot ->> 'id';
  opts := slot -> 'swapOptions';
  if opts is null or jsonb_typeof(opts) <> 'array' or jsonb_array_length(opts) = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_alternatives');
  end if;
  if swap_exercise.exercise_id is null
     or not jsonb_path_exists(opts, '$[*] ? (@.id == $id)', vars)
     or swap_exercise.exercise_id = orig then
    return jsonb_build_object('ok', false, 'error', 'not_an_option');
  end if;
  if exists (select 1 from public.exercise_exclusions x where x.user_id = me and x.exercise_id = swap_exercise.exercise_id) then
    return jsonb_build_object('ok', false, 'error', 'excluded');
  end if;

  -- One swap at a time per person: two calls for the same slot cannot both pass the checks below.
  perform pg_advisory_xact_lock(hashtextextended('schedule_swaps:' || me::text, 0));

  -- Already on that day: another slot of the day plans it, or has it swapped in.
  if exists (
    select 1
      from jsonb_path_query(c, '$.days[*].exercises[*] ? (@.day_index == $d)', vars) e
      left join public.schedule_swaps w
        on w.user_id = me and w.block_id = bid and w.day_index = swap_exercise.day_index
       and w.ended_at is null and to_jsonb(w.slot_index) = e -> 'slot_index'
     where e -> 'slot_index' <> to_jsonb(swap_exercise.slot_index)
       and coalesce(w.to_exercise_id, e ->> 'id') = swap_exercise.exercise_id) then
    return jsonb_build_object('ok', false, 'error', 'already_on_day');
  end if;

  select w.to_exercise_id into open_to from public.schedule_swaps w
   where w.user_id = me and w.block_id = bid and w.day_index = swap_exercise.day_index
     and w.slot_index = swap_exercise.slot_index and w.ended_at is null;
  if open_to is distinct from swap_exercise.exercise_id then
    update public.schedule_swaps w set ended_at = stamp
     where w.user_id = me and w.block_id = bid and w.day_index = swap_exercise.day_index
       and w.slot_index = swap_exercise.slot_index and w.ended_at is null;
    insert into public.schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id, created_at)
    values (me, bid, swap_exercise.day_index, swap_exercise.slot_index, orig, swap_exercise.exercise_id, stamp);
  end if;
  return jsonb_build_object('ok', true, 'swap', jsonb_build_object(
    'block_id', bid, 'day_index', swap_exercise.day_index, 'slot_index', swap_exercise.slot_index,
    'from_exercise_id', orig, 'to_exercise_id', swap_exercise.exercise_id));
end
$$;
revoke all on function public.swap_exercise(bigint, integer, integer, text) from public, anon;
grant execute on function public.swap_exercise(bigint, integer, integer, text) to authenticated;

create function public.unswap_exercise(block_id bigint, day_index integer, slot_index integer) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me   uuid := (select auth.uid());
  c    jsonb;
  bid  bigint;
  vars jsonb;
  orig text;
  n    bigint;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not (select public.is_enrolled()) then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  select s.content::jsonb into c from public.schedules s where s.user_id = me;
  if c is null then
    return jsonb_build_object('ok', false, 'error', 'no_schedule');
  end if;
  if jsonb_typeof(c -> 'block_id') is distinct from 'number' then
    return jsonb_build_object('ok', false, 'error', 'no_block');
  end if;
  bid := (c ->> 'block_id')::bigint;
  if unswap_exercise.block_id is null or unswap_exercise.block_id <> bid then
    return jsonb_build_object('ok', false, 'error', 'stale_block');
  end if;

  -- The same lock as swap_exercise: an undo and a swap of the same day cannot interleave.
  perform pg_advisory_xact_lock(hashtextextended('schedule_swaps:' || me::text, 0));

  -- Undo restores the slot's saved exercise; refuse when another slot of the day holds it now
  -- (planned there and not swapped out, or swapped in), so a day never lists one exercise twice.
  vars := jsonb_build_object('d', unswap_exercise.day_index, 's', unswap_exercise.slot_index);
  orig := jsonb_path_query_first(c, '$.days[*].exercises[*] ? (@.day_index == $d && @.slot_index == $s)', vars) ->> 'id';
  if orig is not null
     and exists (
       select 1 from public.schedule_swaps w
        where w.user_id = me and w.block_id = bid and w.day_index = unswap_exercise.day_index
          and w.slot_index = unswap_exercise.slot_index and w.ended_at is null)
     and exists (
       select 1
         from jsonb_path_query(c, '$.days[*].exercises[*] ? (@.day_index == $d)', vars) e
         left join public.schedule_swaps w
           on w.user_id = me and w.block_id = bid and w.day_index = unswap_exercise.day_index
          and w.ended_at is null and to_jsonb(w.slot_index) = e -> 'slot_index'
        where e -> 'slot_index' <> to_jsonb(unswap_exercise.slot_index)
          and coalesce(w.to_exercise_id, e ->> 'id') = orig) then
    return jsonb_build_object('ok', false, 'error', 'already_on_day');
  end if;

  update public.schedule_swaps w set ended_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   where w.user_id = me and w.block_id = bid and w.day_index = unswap_exercise.day_index
     and w.slot_index = unswap_exercise.slot_index and w.ended_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'ended', n > 0);
end
$$;
revoke all on function public.unswap_exercise(bigint, integer, integer) from public, anon;
grant execute on function public.unswap_exercise(bigint, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin (docs/admin.md). What an admin can do is bounded on purpose: see people (a short id, a name, a state,
-- last session; never an email), see, create and revoke invites (a code is made here and shown once; only its
-- hash is stored; at most 20 created an hour), read the error summary, and remove a person in two steps (a dry
-- run first, the default). Removing sets removed_at: the person is locked out at once and their data stays. An
-- admin cannot remove an admin. Deleting data, releasing an account and raw table access stay with the owner's
-- CLIs. `anon` and PUBLIC cannot execute any admin_* function; `authenticated` can (the check is inside).
-- ---------------------------------------------------------------------------
create function public.admin_people() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(p) order by p.enrolled_at, p.id)
      from (
        select a.id, left(a.id::text, 8) as short_id, a.name, a.is_admin, a.enrolled_at,
               case when a.removed_at is not null then 'removed' when a.user_id is null then 'invited' else 'active' end as state,
               (select max(s.logged_at) from public.sessions s where s.user_id = a.user_id) as last_session_at
          from public.allowed_users a
      ) p
  ), '[]'::jsonb);
end
$$;

create function public.admin_invites() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  stamp text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(i) order by i.id desc)
      from (
        select v.id, v.name, v.created_at, v.expires_at,
               case when v.used_at is not null then 'used' when v.revoked_at is not null then 'revoked' when v.expires_at <= stamp then 'expired' else 'open' end as status
          from public.invites v
         order by v.id desc
         limit 100
      ) i
  ), '[]'::jsonb);
end
$$;

-- The code is made here, shown once in the answer and never stored: only its sha256. 32 hex characters, the
-- shape redeem_invite() accepts (a v4 uuid without dashes: 122 random bits).
create function public.admin_create_invite(invitee text, days integer default 7) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me      uuid := public.require_admin();
  clean   text := btrim(coalesce(invitee, ''));
  code    text;
  expires text;
  new_id  bigint;
  hour_ago text := to_char((now() at time zone 'utc') - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if clean = '' or length(clean) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;
  if days is null or days < 1 or days > 30 then
    return jsonb_build_object('ok', false, 'error', 'invalid_days');
  end if;
  if (select count(*) from public.admin_actions x where x.admin_id = me and x.action = 'create_invite' and x.at > hour_ago) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  code := replace((gen_random_uuid())::text, '-', '');
  expires := to_char((now() at time zone 'utc') + make_interval(days => days), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  insert into public.invites (code_hash, name, expires_at)
  values (encode(sha256(convert_to(code, 'UTF8')), 'hex'), clean, expires)
  returning id into new_id;
  insert into public.admin_actions (admin_id, action, target) values (me, 'create_invite', new_id::text);
  return jsonb_build_object('ok', true, 'id', new_id, 'code', code, 'expires_at', expires);
end
$$;

create function public.admin_revoke_invite(invite_id bigint) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me    uuid := public.require_admin();
  stamp text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  n     int;
begin
  update public.invites i set revoked_at = stamp where i.id = invite_id and i.used_at is null and i.revoked_at is null;
  get diagnostics n = row_count;
  if n = 0 then
    return jsonb_build_object('ok', false, 'error', 'not_open');
  end if;
  insert into public.admin_actions (admin_id, action, target) values (me, 'revoke_invite', invite_id::text);
  return jsonb_build_object('ok', true);
end
$$;

-- The same message from one person counts once a day (see report_error), so `reports` is how many people hit it
-- and `occurrences` how often.
create function public.admin_errors(days integer default 7) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  since text;
begin
  perform public.require_admin();
  if days is null or days < 1 or days > 90 then
    days := 7;
  end if;
  since := to_char((now() at time zone 'utc') - make_interval(days => days), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  return coalesce((
    select jsonb_agg(to_jsonb(g) order by g.last_seen desc)
      from (
        select left(e.message, 200) as message, max(e.route) as route, max(e.build) as build,
               sum(e.count)::int as occurrences, count(distinct e.user_id)::int as people, max(e.last_seen) as last_seen
          from public.client_errors e
         where e.last_seen >= since
         group by left(e.message, 200)
         order by max(e.last_seen) desc
         limit 50
      ) g
  ), '[]'::jsonb);
end
$$;

create function public.admin_activity() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.id desc)
      from (
        select t.id, t.at, left(t.admin_id::text, 8) as admin, t.action, t.target
          from public.admin_actions t order by t.id desc limit 20
      ) x
  ), '[]'::jsonb);
end
$$;

-- Two steps: `dry_run` (the default) says who would be removed and changes nothing.
create function public.admin_remove_person(person uuid, dry_run boolean default true) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me  uuid := public.require_admin();
  r   record;
begin
  select a.id, a.name, a.is_admin, a.removed_at into r from public.allowed_users a where a.id = person for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'unknown_person');
  end if;
  if r.is_admin then
    return jsonb_build_object('ok', false, 'error', 'is_admin');
  end if;
  if r.removed_at is not null then
    return jsonb_build_object('ok', false, 'error', 'already_removed');
  end if;
  if coalesce(dry_run, true) then
    return jsonb_build_object('ok', true, 'dry_run', true, 'name', r.name, 'short_id', left(r.id::text, 8));
  end if;
  update public.allowed_users a set removed_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') where a.id = person;
  insert into public.admin_actions (admin_id, action, target) values (me, 'remove_person', left(person::text, 8));
  return jsonb_build_object('ok', true, 'dry_run', false, 'name', r.name, 'short_id', left(r.id::text, 8));
end
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'admin_people()', 'admin_invites()', 'admin_create_invite(text, integer)', 'admin_revoke_invite(bigint)',
    'admin_errors(integer)', 'admin_activity()', 'admin_remove_person(uuid, boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- What `authenticated` may do directly. A policy exists only for `authenticated`; there is none for `anon`. The
-- tables not mentioned keep RLS on with no policy and no grant.
-- ---------------------------------------------------------------------------
grant select on schedules, preferences to authenticated;
grant select, insert on sessions to authenticated;
grant update (effort) on sessions to authenticated;   -- only the rating; nothing else is editable
grant select, insert on session_sets to authenticated;
grant select on exercise_feedback, exercise_exclusions, schedule_swaps to authenticated;

create policy schedules_select_own on schedules for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy preferences_select_own on preferences for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy sessions_select_own on sessions for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy sessions_insert_own on sessions for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_enrolled()));

-- Rating: own session, logged within the last 24 hours (logged_at is ISO text, so the window compares text in
-- that same format).
create policy sessions_update_own_recent on sessions for update to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.is_enrolled())
    and logged_at >= to_char((now() at time zone 'utc') - interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  )
  with check (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy session_sets_select_own on session_sets for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy session_sets_insert_own on session_sets for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.is_enrolled())
    and exists (select 1 from public.sessions s where s.id = session_id and s.user_id = (select auth.uid()))
  );

create policy exercise_feedback_select_own on exercise_feedback for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));
create policy exercise_exclusions_select_own on exercise_exclusions for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));
create policy schedule_swaps_select_own on schedule_swaps for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

-- ---------------------------------------------------------------------------
-- Seed: the equipment catalog (data/equipment.json)
-- ---------------------------------------------------------------------------
insert into equipment_catalog (key) values
  ('dumbbells'),
  ('barbell'),
  ('ez_bar'),
  ('kettlebells'),
  ('trap_bar'),
  ('squat_rack'),
  ('landmine'),
  ('smith_machine'),
  ('leg_press'),
  ('hack_squat_machine'),
  ('leg_extension'),
  ('leg_curl'),
  ('seated_calf_raise'),
  ('standing_calf_raise'),
  ('adductor_abductor'),
  ('machine_shoulder_press'),
  ('pec_deck'),
  ('pulldown_machine'),
  ('machine_row'),
  ('t_bar_row'),
  ('cable_crossover'),
  ('assisted_pullup_dip'),
  ('glute_kickback'),
  ('chest_press_machine'),
  ('leg_press_45'),
  ('hip_thrust_machine'),
  ('lateral_raise_machine'),
  ('ab_crunch_machine'),
  ('biceps_curl_machine'),
  ('triceps_extension_machine'),
  ('cable_system'),
  ('adjustable_bench'),
  ('preacher_curl'),
  ('back_extension_bench'),
  ('pullup_dip_station'),
  ('floor_mat'),
  ('decline_bench'),
  ('plyo_box'),
  ('ghd'),
  ('captains_chair'),
  ('ab_wheel'),
  ('stability_ball'),
  ('resistance_bands'),
  ('suspension_trainer'),
  ('sled'),
  ('no_equipment'),
  ('treadmill'),
  ('stationary_bike'),
  ('rowing_machine'),
  ('elliptical')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Exercise guidance: the how-to text the app shows for an exercise, one row per exercise, the guidance as JSON
-- text. Read-only for people who are enrolled; nothing writes it but a migration. The header below is read by
-- db/gen-guidance-migration.ts: the next guidance migration compares each row's hash with it.
-- ---------------------------------------------------------------------------
-- content_version: 2d63afa464d8f4f2
-- row 45-degree-leg-press a5ff438288e4980f
-- row assisted-dip b55e66617a2d3597
-- row assisted-pull-up 0946076a474521e6
-- row band-assisted-pull-up 7ffd80223c99dc6b
-- row barbell-back-squat f78202ffa91d0455
-- row barbell-front-squat b96142d01aaaa38d
-- row barbell-hip-thrust e45b693f2b9faae0
-- row barbell-rack-pull 116e4c51157e7efb
-- row barbell-reverse-lunge c7a7737ae159d249
-- row barbell-romanian-deadlift 56943b9206b90e27
-- row bent-over-barbell-row dd4205c6fd895894
-- row bulgarian-split-squat 5a037bc3364710de
-- row chest-supported-dumbbell-row c13694bceebce65d
-- row chin-up 5e83022ff1b3829a
-- row close-grip-barbell-bench-press a0720673c63be49d
-- row close-grip-straight-bar-pulldown 4132710fe9ce99ab
-- row close-pronated-grip-straight-bar-pulldown 2d5a348513c40bdf
-- row decline-barbell-bench-press 0a61a3c367dd0838
-- row dumbbell-hip-thrust da67c706369a8c8f
-- row dumbbell-reverse-lunge 67f25ca9dbf69c07
-- row dumbbell-romanian-deadlift 29ccda0559042e07
-- row dumbbell-sumo-deadlift f141d0f85b66833e
-- row dumbbell-walking-lunge b2fa1faa0e1807fe
-- row flat-barbell-bench-press 0e5c3073fc311d1d
-- row flat-dumbbell-bench-press 7bdc295be820f61c
-- row glute-ham-raise b803099c12239644
-- row goblet-squat 72fb2fcaa11b84b9
-- row hack-squat 904031992f7d370b
-- row horizontal-leg-press 548ad77f70926f01
-- row incline-barbell-bench-press 81d22351da1b2fdd
-- row incline-dumbbell-bench-press 3a4cb947b3ed859c
-- row kettlebell-goblet-squat 03023d470f7c83ca
-- row kettlebell-overhead-press 945c5c6d7fd4d7ce
-- row kettlebell-swing 0f669e1153b58987
-- row landmine-press 022141e10b451661
-- row landmine-row 532ae5d67fdcbae7
-- row machine-chest-press a801a13bd3416659
-- row machine-hip-thrust 64f75fd8195e3cfb
-- row machine-incline-chest-press c8f42303a89c4341
-- row machine-row-neutral-grip a0f868c7e2ba1350
-- row machine-row-pronated-grip 4f9f1f01e257abcc
-- row machine-shoulder-press-neutral 4037d3feab220861
-- row machine-shoulder-press-pronated 18cea34901b545c2
-- row neutral-grip-triangle-pulldown 6c0b20d780d079ee
-- row one-arm-dumbbell-row d3ff773f7a747783
-- row parallel-bar-dip e3e105aee4ca9159
-- row pull-up 9135cff0cf0cccfa
-- row push-up 3e232d2524a9dcdb
-- row seated-cable-row-neutral-grip 844c58cb6832e466
-- row seated-dumbbell-shoulder-press 221ec98ed88f013f
-- row smith-machine-bench-press daf72d5c78450bb6
-- row smith-machine-hip-thrust c43af4f8d2cb24b7
-- row smith-machine-incline-press 47e26cd020f770b6
-- row smith-machine-romanian-deadlift a92c22995151b738
-- row smith-machine-row f6b403435ff8eaea
-- row smith-machine-shoulder-press 87f9a1d30fdfb10c
-- row smith-machine-split-squat 706b9a4aed567ae0
-- row smith-machine-squat 21c6b57011cd99fa
-- row standing-barbell-overhead-press 5f8c0cc5b900c9e8
-- row standing-dumbbell-shoulder-press 62ffcb621da1b0f0
-- row suspension-row 799fe2cb9856ec65
-- row t-bar-row 475a8433e6e786fe
-- row trap-bar-deadlift 3a6a5f94d7684cb4
-- row wide-grip-articulated-pulldown 215e2fe583e5f724
create table exercise_guidance (
  exercise_id     text primary key check (exercise_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  content_version text not null check (content_version ~ '^[0-9a-f]{16}$'),
  content         text not null check (jsonb_typeof(content::jsonb) = 'object')
);

alter table exercise_guidance enable row level security;
revoke all on table exercise_guidance from anon, authenticated;
grant select on exercise_guidance to authenticated;

-- Read-only for people who are enrolled; nothing writes it but a migration.
create policy exercise_guidance_select on exercise_guidance for select to authenticated
  using ((select public.is_enrolled()));

insert into exercise_guidance (exercise_id, content_version, content) values
  ('45-degree-leg-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"horizontal-leg-press","name":"Horizontal Leg Press"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"A large sled machine with a seat tilted back, a foot plate on rails and plates loaded on the sides; safety handles by the seat.","mistakes":["Lowering so far that the hips curl off the pad.","Locking the knees hard at the top."],"needs_review":true,"safety":"When the set is done, lock the safety handles again before you get out. Stop if you feel sharp knee or back pain.","search_terms":["45 degree leg press","sled leg press","leg press machine"],"setup":["Sit back on the pad and place your feet shoulder width apart in the middle of the plate.","Know where the safety handles are before you start. Release them and hold the side grips."],"status":"draft","steps":["Bend your knees to lower the plate until your thighs are at about 90 degrees.","Keep your hips and back flat on the pad.","Push through your whole foot until your legs are almost straight."],"summary":"A leg press on a 45 degree sled that works the quads and glutes with your back supported.","videos":[]}$g$),
  ('assisted-dip', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"parallel-bar-dip","name":"Parallel Bar Dip"},{"id":"machine-chest-press","name":"Machine Chest Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Assisted pull-up and dip machine: a weight stack with a pin, a knee pad or step, and two parallel dip handles above.","mistakes":["Choosing too little help and dropping fast.","Letting the shoulders shrug up toward the ears."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder or chest. Lower only as far as feels comfortable.","search_terms":["assisted dip machine","assisted dips","dip machine"],"setup":["Pick a pin weight: more weight on the stack means more help.","Step onto the platform or pad and hold the dip handles with straight arms."],"status":"draft","steps":["Lean slightly forward and bend your elbows to lower under control.","Stop when your upper arms are about level with the floor.","Press back up until your arms are almost straight.","Keep the same slow speed up and down."],"summary":"A dip on a machine that takes some of your body weight, so you can practise the movement with control.","videos":[]}$g$),
  ('assisted-pull-up', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-assisted-pull-up","name":"Band-Assisted Pull-up"},{"id":"neutral-grip-triangle-pulldown","name":"Neutral Grip Triangle Pulldown"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Assisted pull-up and dip machine: a weight stack with a pin, a knee pad or step, and a pull-up bar above with a wide and a close grip.","mistakes":["Using too much help and swinging.","Shrugging the shoulders instead of pulling down with the arms."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder or elbow. Skip it if you cannot hang with your arms overhead.","search_terms":["assisted pull up machine","assist pull up machine","assisted chin up"],"setup":["Pick a pin weight: more weight on the stack means more help.","Kneel on the pad or stand on the step and grip the bar with straight arms."],"status":"draft","steps":["Pull your chest toward the bar, leading with the elbows.","Lift until your chin is about level with the bar.","Lower slowly until your arms are straight.","Keep the same slow speed up and down."],"summary":"A pull-up on a machine that takes some of your body weight, so you can build up to full pull-ups.","videos":[]}$g$),
  ('band-assisted-pull-up', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"neutral-grip-triangle-pulldown","name":"Neutral Grip Triangle Pulldown"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Pull-up and dip station or a rack bar; thick loop bands hang on a rack or hook near the stretching area.","mistakes":["Bouncing out of the band at the bottom.","Swinging the legs to get up."],"needs_review":true,"safety":"Check the band for cracks and the anchor. Stop if you feel sharp pain in the shoulder or elbow.","search_terms":["band assisted pull up","banded pull up","resistance band pull up"],"setup":["Loop a thick band over the pull-up bar and pull one end through the other to anchor it.","Place one foot or knee in the loop and grip the bar with straight arms."],"status":"draft","steps":["Pull your chest toward the bar, leading with the elbows.","Lift until your chin is about level with the bar.","Lower slowly until your arms are straight.","Use a thicker band if you cannot control the way down."],"summary":"A pull-up with a resistance band looped over the bar that helps most at the bottom.","videos":[]}$g$),
  ('barbell-back-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"smith-machine-squat","name":"Smith Machine Squat"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"A squat rack or power rack with the bar set at upper-chest height and safety arms or pins on both sides.","mistakes":["Letting the knees cave inward.","Rounding the lower back at the bottom."],"safety":"Set the safety arms below your lowest point. Stop if you feel sharp pain in the knee or back.","search_terms":["back squat","barbell squat","squat rack"],"setup":["Set the bar in the rack at about upper-chest height and step under it.","Place the bar on your upper back, grip it just outside your shoulders and unrack it.","Step back and set your feet about shoulder width apart."],"status":"draft","steps":["Brace your trunk and bend your knees and hips to lower down.","Keep your knees in line with your toes.","Lower until your thighs are at least parallel to the floor, or as deep as is comfortable with your back flat.","Push through your whole foot to stand up."],"summary":"A barbell squat with the bar on your upper back that builds the quads, glutes and trunk.","videos":[]}$g$),
  ('barbell-front-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"hack-squat","name":"Hack Squat"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"A squat rack or power rack with the bar at upper-chest height and safety arms or pins set on both sides.","mistakes":["Letting the elbows drop so the bar rolls forward.","Rounding the upper back."],"safety":"Set the safety arms below your lowest point. Stop if you feel sharp pain in the wrist, knee or back.","search_terms":["front squat","barbell front squat","front rack squat"],"setup":["Set the bar in the rack at upper-chest height and rest it on the front of your shoulders.","Lift your elbows so your upper arms are about parallel to the floor, then unrack and step back."],"status":"draft","steps":["Brace your trunk and bend your knees and hips to lower down.","Keep your elbows high and your chest up.","Lower until your thighs are at least parallel to the floor, or as deep as is comfortable with your back flat.","Push through your whole foot to stand up."],"summary":"A barbell squat with the bar on the front of your shoulders that keeps you upright and works the quads and trunk.","videos":[]}$g$),
  ('barbell-hip-thrust', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"machine-hip-thrust","name":"Machine Hip Thrust"},{"id":"dumbbell-hip-thrust","name":"Dumbbell Hip Thrust"}],"breathing":"Breathe in at the bottom and out as you thrust.","find_it":"A flat bench against a wall or a stable block, plus a barbell and bar pad from the rack; some gyms have a thrust bench.","mistakes":["Arching the lower back at the top.","Pushing up with the toes so the heels lift."],"safety":"Use a pad on the bar. Stop if you feel sharp pain in the lower back or hips.","search_terms":["barbell hip thrust","hip thrust","glute thrust"],"setup":["Sit on the floor with your upper back against a bench and roll the bar over your hips, using a pad.","Plant your feet hip width apart with your knees bent about 90 degrees at the top."],"status":"draft","steps":["Push through your feet and lift your hips until your body is a straight line from knees to shoulders.","Squeeze your glutes for a moment at the top.","Lower your hips slowly without touching the floor.","Keep your chin slightly tucked and your ribs down."],"summary":"A barbell hip thrust with your upper back on a bench that is a direct glute exercise.","videos":[]}$g$),
  ('barbell-rack-pull', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"trap-bar-deadlift","name":"Trap Bar Deadlift"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"}],"breathing":"Breathe in and brace before you lift, out at the top.","find_it":"A power rack with the bar on the pins at about knee height; the pins or safety arms are changed with a pin through the holes.","mistakes":["Rounding the lower back.","Jerking the bar off the pins."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and use a weight you can control.","search_terms":["rack pull","barbell rack pull","block pull"],"setup":["Set the bar on the rack pins at about knee height and stand with the bar over your midfoot.","Hinge your hips back, grip the bar just outside your legs and set your back flat.","Wrap your thumbs around the bar."],"status":"draft","steps":["Push your feet into the floor and lift the bar by standing up.","Keep the bar close to your legs.","Stand tall and squeeze your glutes at the top.","Lower the bar back to the pins with a flat back."],"summary":"A deadlift from a raised start in the rack that works the glutes, hamstrings and upper back.","videos":[]}$g$),
  ('barbell-reverse-lunge', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-reverse-lunge","name":"Bodyweight Reverse Lunge"},{"id":"dumbbell-reverse-lunge","name":"Dumbbell Reverse Lunge"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"box-step-up","name":"Box Step-up"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"A squat or power rack with the bar at upper-chest height; leave a clear lane behind you.","mistakes":["Taking too short a step so the front knee goes far forward.","Leaning the torso forward."],"needs_review":true,"safety":"Use a light bar until your balance is steady. Stop if you feel sharp pain in the knee or back.","search_terms":["barbell reverse lunge","reverse lunge barbell","back lunge"],"setup":["Set the bar in the rack at upper-chest height and place it on your upper back.","Unrack, walk back two steps, feet hip width apart."],"status":"draft","steps":["Step one foot back and lower until the back knee nearly touches the floor.","Keep your front heel down and your torso upright.","Push through your front foot to return to standing.","Alternate legs or finish all reps on one side."],"summary":"A barbell lunge stepping backwards that works the quads and glutes one leg at a time.","videos":[]}$g$),
  ('barbell-romanian-deadlift', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"},{"id":"smith-machine-romanian-deadlift","name":"Smith Machine Romanian Deadlift"}],"breathing":"Breathe in as you hinge back and out as you stand tall.","find_it":"A barbell in a rack at about hip height, or on the floor in the free-weight area; clip the plates on both sides evenly.","mistakes":["Rounding the lower back to reach lower.","Bending the knees so much it becomes a squat."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and go only as low as your hamstrings allow.","search_terms":["romanian deadlift","rdl","barbell rdl"],"setup":["Take the bar from the rack and stand with your feet hip width apart.","Hold the bar at your thighs with an overhand grip and your knees slightly bent.","Wrap your thumbs around the bar."],"status":"draft","steps":["Push your hips back and slide the bar down your thighs.","Lower the bar to just below your knees with a flat back.","Feel the stretch in your hamstrings, then drive your hips forward to stand tall.","Keep the bar close to your legs the whole time."],"summary":"A barbell hip hinge that works the hamstrings and glutes with the legs almost straight.","videos":[]}$g$),
  ('bent-over-barbell-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"chest-supported-dumbbell-row","name":"Chest-Supported Dumbbell Row"},{"id":"machine-row-neutral-grip","name":"Machine Row (Neutral Grip)"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"A barbell on the floor or in a rack in the free-weight area; clip the plates on both sides evenly.","mistakes":["Standing up and jerking the bar with the hips.","Rounding the lower back."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and use a weight you can hold still.","search_terms":["barbell row","bent over row","bb row"],"setup":["Stand with the bar over your midfoot, hinge your hips back and grip the bar just outside your knees.","Wrap your thumbs around the bar.","Lift the bar with a flat back and hold your torso at about 45 degrees."],"status":"draft","steps":["Pull the bar toward your lower ribs, leading with your elbows.","Squeeze your shoulder blades together at the top.","Lower the bar slowly until your arms are straight.","Keep your hips and torso still."],"summary":"A barbell row from a hinged position that builds the lats, upper back and arms.","videos":[]}$g$),
  ('bulgarian-split-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-reverse-lunge","name":"Bodyweight Reverse Lunge"},{"id":"dumbbell-reverse-lunge","name":"Dumbbell Reverse Lunge"},{"id":"suspension-split-squat","name":"Suspension Split Squat"},{"id":"box-step-up","name":"Box Step-up"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"A flat bench near the dumbbell rack. Place it where you have room to step forward and clear space in front.","mistakes":["Standing too close to the bench so the knee goes far forward.","Letting the front knee cave inward."],"safety":"Stop if you feel sharp pain in the knee or back. Go only as deep as is comfortable, with your back flat.","search_terms":["bulgarian split squat","rear foot elevated split squat","bss"],"setup":["Stand about two steps in front of a bench and place the top of one foot on it behind you.","Hold a dumbbell in each hand at your sides."],"status":"draft","steps":["Bend your front knee and lower straight down.","Keep your torso upright and your front heel down.","Lower until your front thigh is about parallel to the floor.","Push through your front foot to stand and finish all reps on one side."],"summary":"A single-leg squat with your back foot raised on a bench that works the quads and glutes.","videos":[]}$g$),
  ('chest-supported-dumbbell-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"one-arm-dumbbell-row","name":"One-Arm Dumbbell Row"},{"id":"machine-row-neutral-grip","name":"Machine Row (Neutral Grip)"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Adjustable bench near the dumbbell rack, set to a low incline. Lie face down with your chest on the pad.","mistakes":["Lifting the chest off the pad to swing the weights.","Shrugging the shoulders instead of pulling the elbows back."],"safety":"Stop if you feel sharp pain. Keep your head in line with your spine and choose a weight you can control.","search_terms":["chest supported dumbbell row","incline bench row","seal row dumbbell"],"setup":["Set the bench to a low incline and lie chest-down with your feet on the floor.","Hold a dumbbell in each hand with your arms hanging straight."],"status":"draft","steps":["Pull both dumbbells toward your hips, leading with the elbows.","Squeeze your shoulder blades together for a moment.","Lower the weights slowly until your arms are straight.","Keep your chest on the pad the whole time."],"summary":"A dumbbell row lying chest-down on a raised bench, which takes the strain off the lower back.","videos":[]}$g$),
  ('chin-up', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"neutral-grip-triangle-pulldown","name":"Neutral Grip Triangle Pulldown"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Pull-up and dip station or a pull-up bar on the rack; use a step or box if the bar is too high to reach.","mistakes":["Kicking or swinging to get up.","Cutting the way down short."],"safety":"Stop if you feel sharp pain in the shoulder or elbow. Skip it if you cannot hang with your arms overhead.","search_terms":["chin up","chin ups","underhand pull up"],"setup":["Grip the bar with palms facing you, about shoulder width apart.","Hang with straight arms and cross your ankles behind you."],"status":"draft","steps":["Pull your chest toward the bar, leading with the elbows.","Lift until your chin clears the bar.","Lower slowly until your arms are straight.","Keep your body still without kicking."],"summary":"A bodyweight pull with palms facing you that works the lats and biceps hard.","videos":[]}$g$),
  ('close-grip-barbell-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"flat-barbell-bench-press","name":"Flat Barbell Bench Press"},{"id":"flat-dumbbell-bench-press","name":"Flat Dumbbell Bench Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Bench station or power rack with a flat bench; the bar rests on hooks above your chest. Set the bench flat.","mistakes":["Going so narrow that the wrists bend back.","Lifting the hips off the bench to push more weight."],"safety":"Only press when a spotter or safety arms are set. Stop if you feel sharp pain in the shoulder, elbow or wrist.","search_terms":["close grip bench press","cgbp","narrow grip bench"],"setup":["Lie flat on the bench with your eyes under the bar and your feet flat on the floor.","Grip the bar just inside shoulder width.","Wrap your thumbs around the bar.","Unrack it with straight arms."],"status":"draft","steps":["Lower the bar to your lower chest with the elbows close to your sides.","Pause briefly without bouncing the bar.","Press the bar up until your arms are straight.","Keep your wrists straight above your elbows."],"summary":"A bench press with a narrower grip that puts more of the work on your triceps, with the chest helping.","videos":[]}$g$),
  ('close-grip-straight-bar-pulldown', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"band-seated-row","name":"Band Seated Row"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Lat pulldown station with a seat, a thigh pad and a high pulley; use the short straight bar (not the long wide bar).","mistakes":["Leaning far back to swing the weight.","Pulling the bar behind the head."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["close grip pulldown","underhand lat pulldown","straight bar pulldown"],"setup":["Set the thigh pad snug and sit with your arms reaching up to the bar.","Grip the bar with palms facing you, hands about shoulder width apart."],"status":"draft","steps":["Pull the bar down toward your upper chest, leading with the elbows.","Lean back only a little and keep your chest up.","Return the bar slowly until your arms are straight.","Do not let the weight stack slam."],"summary":"A lat pulldown with a short straight bar and an underhand close grip that works the lats and biceps.","videos":[]}$g$),
  ('close-pronated-grip-straight-bar-pulldown', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"band-seated-row","name":"Band Seated Row"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Lat pulldown station with a seat, a thigh pad and a high pulley; use the short straight bar.","mistakes":["Leaning far back to swing the weight.","Pulling the bar behind the head."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["close grip lat pulldown","narrow pulldown","straight bar lat pulldown"],"setup":["Set the thigh pad snug and sit with your arms reaching up to the bar.","Grip the bar with palms facing forward, hands a little narrower than your shoulders."],"status":"draft","steps":["Pull the bar down toward your upper chest, leading with the elbows.","Lean back only a little and keep your chest up.","Return the bar slowly until your arms are straight.","Do not let the weight stack slam."],"summary":"A lat pulldown with a short straight bar and an overhand close grip that works the lats and upper back.","videos":[]}$g$),
  ('decline-barbell-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"decline-dumbbell-press","name":"Decline Dumbbell Press"},{"id":"flat-barbell-bench-press","name":"Flat Barbell Bench Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"A decline bench with leg pads, usually with a bar on hooks over the chest. Not all gyms have one; ask staff.","mistakes":["Not securing the legs before lying back.","Letting the bar drift toward the face."],"needs_review":true,"safety":"Only press when a spotter or safety arms are set. Stop if you feel sharp shoulder pain or feel light-headed.","search_terms":["decline bench press","decline barbell press","decline bench"],"setup":["Sit on the decline bench and hook your legs under the pads before you lie back.","Grip the bar slightly wider than your shoulders.","Wrap your thumbs around the bar.","Unrack it with straight arms."],"status":"draft","steps":["Lower the bar to the lower chest with your elbows about 45 degrees from your sides.","Touch lightly without bouncing.","Press the bar up in a steady line to straight arms.","Re-rack the bar before you unhook your legs."],"summary":"A barbell press on a downward-sloping bench that shifts more work to the lower chest.","videos":[]}$g$),
  ('dumbbell-hip-thrust', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"machine-hip-thrust","name":"Machine Hip Thrust"},{"id":"banded-glute-bridge","name":"Banded Glute Bridge"}],"breathing":"Breathe in at the bottom and out as you thrust.","find_it":"A flat bench against a wall or a stable block, and a dumbbell from the rack; use a towel or a pad under the dumbbell.","mistakes":["Arching the lower back at the top.","Pushing up with the toes so the heels lift."],"safety":"Stop if you feel sharp pain in the lower back or hips. Hold the dumbbell with both hands.","search_terms":["dumbbell hip thrust","db hip thrust","glute thrust dumbbell"],"setup":["Sit on the floor with your upper back against a bench and a dumbbell on your hips.","Plant your feet hip width apart with your knees bent about 90 degrees at the top."],"status":"draft","steps":["Push through your feet and lift your hips until your body is a straight line from knees to shoulders.","Squeeze your glutes for a moment at the top.","Lower your hips slowly.","Keep your chin slightly tucked and your ribs down."],"summary":"A hip thrust with a dumbbell on your hips that works the glutes and hamstrings.","videos":[]}$g$),
  ('dumbbell-reverse-lunge', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-reverse-lunge","name":"Bodyweight Reverse Lunge"},{"id":"bulgarian-split-squat","name":"Bulgarian Split Squat"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"box-step-up","name":"Box Step-up"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"The dumbbell rack in the free-weight area; you need a clear lane of floor about three steps long.","mistakes":["Taking too short a step so the front knee goes far forward.","Leaning the torso forward."],"safety":"Stop if you feel sharp pain in the knee or back. Go only as deep as is comfortable, with your back flat.","search_terms":["dumbbell reverse lunge","db reverse lunge","step back lunge"],"setup":["Hold a dumbbell in each hand at your sides and stand tall with your feet hip width apart.","Make sure there is clear floor behind you."],"status":"draft","steps":["Step one foot back and lower until the back knee nearly touches the floor.","Keep your front heel down and your torso upright.","Push through your front foot to return to standing.","Alternate legs or finish all reps on one side."],"summary":"A lunge stepping backwards with dumbbells that works the quads and glutes one leg at a time.","videos":[]}$g$),
  ('dumbbell-romanian-deadlift', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"barbell-romanian-deadlift","name":"Barbell Romanian Deadlift"},{"id":"smith-machine-romanian-deadlift","name":"Smith Machine Romanian Deadlift"}],"breathing":"Breathe in as you hinge back and out as you stand tall.","find_it":"The dumbbell rack in the free-weight area; you need a clear spot of floor with a bit of room in front of you.","mistakes":["Rounding the lower back to reach lower.","Bending the knees so much it becomes a squat."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and go only as low as your hamstrings allow.","search_terms":["dumbbell romanian deadlift","dumbbell rdl","db rdl"],"setup":["Stand with your feet hip width apart and a dumbbell in each hand at your thighs.","Soften your knees slightly."],"status":"draft","steps":["Push your hips back and slide the dumbbells down your thighs.","Lower to just below your knees with a flat back.","Feel the stretch in your hamstrings, then drive your hips forward to stand tall.","Keep the dumbbells close to your legs."],"summary":"A dumbbell hip hinge that works the hamstrings and glutes with the legs almost straight.","videos":[]}$g$),
  ('dumbbell-sumo-deadlift', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"}],"breathing":"Breathe in as you hinge back and out as you stand tall.","find_it":"The dumbbell rack in the free-weight area; choose one heavy dumbbell and find a clear spot of floor.","mistakes":["Letting the knees cave inward.","Rounding the lower back."],"safety":"Stop if you feel sharp pain in the lower back or hips. Keep the back flat and lighten the weight if it rounds.","search_terms":["dumbbell sumo deadlift","sumo deadlift dumbbell","db sumo deadlift"],"setup":["Stand with your feet wide and toes turned out, holding one end of a dumbbell with both hands.","Let the dumbbell hang between your legs."],"status":"draft","steps":["Bend your hips and knees to lower the dumbbell with a flat back.","Keep your knees in line with your toes.","Push through your feet to stand tall.","Squeeze your glutes at the top."],"summary":"A deadlift with a wide stance and one dumbbell that works the glutes, thighs and hamstrings.","videos":[]}$g$),
  ('dumbbell-walking-lunge', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-reverse-lunge","name":"Bodyweight Reverse Lunge"},{"id":"dumbbell-reverse-lunge","name":"Dumbbell Reverse Lunge"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"box-step-up","name":"Box Step-up"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"The dumbbell rack in the free-weight area and a long lane of clear floor, often marked as a turf strip.","mistakes":["Taking steps so short that the front knee goes far forward.","Letting the front knee cave inward."],"safety":"Stop if you feel sharp pain in the knee or back. Go only as deep as is comfortable, with your back flat.","search_terms":["walking lunge","dumbbell walking lunges","db walking lunge"],"setup":["Hold a dumbbell in each hand at your sides and stand tall.","Clear a lane of floor at least five or six steps long."],"status":"draft","steps":["Step forward and lower until the back knee nearly touches the floor.","Keep your torso upright and your front heel down.","Push through your front foot and bring the back foot forward to the next step.","Keep walking and turn around at the end of the lane."],"summary":"A lunge that steps forward on each rep with dumbbells, working the quads and glutes while you move.","videos":[]}$g$),
  ('flat-barbell-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"flat-dumbbell-bench-press","name":"Flat Dumbbell Bench Press"},{"id":"machine-chest-press","name":"Machine Chest Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Power rack or bench station, bar on hooks above your chest. Set safety arms just above your chest when lying down, so the bar clears you.","mistakes":["Bouncing the bar off the chest.","Lifting the hips or feet to push the weight up."],"needs_review":true,"safety":"Only press when a spotter or safety arms are set. Stop if you feel sharp pain in the shoulder or chest.","search_terms":["bench press","barbell bench press","flat bench"],"setup":["Lie on the bench with your eyes under the bar and your feet flat on the floor.","Grip the bar a little wider than your shoulders and pull your shoulder blades back and down.","Wrap your thumbs around the bar.","Unrack the bar with straight arms over your shoulders."],"status":"draft","steps":["Lower the bar to the middle of your chest with the elbows about 45 degrees from your sides.","Touch lightly without bouncing.","Press the bar up in a steady line until your arms are straight.","Re-rack the bar with straight arms before you let go."],"summary":"The classic bench press: a barbell press lying flat that builds the chest, front shoulders and triceps.","videos":[]}$g$),
  ('flat-dumbbell-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"machine-chest-press","name":"Machine Chest Press"},{"id":"dumbbell-floor-press","name":"Dumbbell Floor Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"A flat bench (back pad set flat) near the dumbbell rack. Take the pair from the rack and bring them to the bench.","mistakes":["Letting the dumbbells drift wide or crash together.","Choosing a weight you cannot lift into position safely."],"safety":"Stop if you feel sharp pain. If a set fails, lower the weights to your sides, not onto your face.","search_terms":["dumbbell bench press","flat dumbbell press","db bench"],"setup":["Sit on the bench with the dumbbells on your thighs, then lie back and lift them to your chest.","Plant your feet and bring your shoulder blades together."],"status":"draft","steps":["Press the dumbbells up until your arms are straight over your chest.","Lower them slowly until your upper arms are about level with the bench.","Keep your forearms upright and your elbows about 45 degrees from your body.","Pause, then press again without letting the dumbbells drift apart."],"summary":"A dumbbell press lying flat that works the chest, front shoulders and triceps, one arm at a time.","videos":[]}$g$),
  ('glute-ham-raise', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"stability-ball-hamstring-curl","name":"Stability Ball Hamstring Curl"},{"id":"leg-curl","name":"Leg Curl"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"}],"breathing":"Breathe in as you lower and out as you curl up.","find_it":"Glute-ham developer (GHD): a bench-like frame with a foot plate and a thigh pad, sometimes a back extension station that can switch.","mistakes":["Bending at the waist instead of keeping the body straight.","Dropping fast with no control."],"needs_review":true,"safety":"Stop if you feel sharp pain behind the knee or thigh. Start with partial reps and use your hands to help.","search_terms":["glute ham raise","ghd hamstring curl","ghr"],"setup":["Adjust the foot plate and pad so your knees sit just behind the pad.","Lock your feet in and start upright with your arms across your chest."],"status":"draft","steps":["Lower your torso forward slowly, keeping your body in a straight line.","Lower as far as you can control.","Bend your knees and pull yourself back up with your hamstrings and glutes.","Use your hands on the pad to push if you need help."],"summary":"A hamstring exercise on a glute-ham developer where you lower your body forward and curl back up.","videos":[]}$g$),
  ('goblet-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"kettlebell-goblet-squat","name":"Kettlebell Goblet Squat"},{"id":"horizontal-leg-press","name":"Horizontal Leg Press"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"The dumbbell rack in the free-weight area; pick one dumbbell and find a clear spot of floor.","mistakes":["Letting the heels lift off the floor.","Letting the knees cave inward."],"safety":"Stop if you feel sharp pain in the knee or back. Go only as deep as is comfortable, with your back flat.","search_terms":["goblet squat","dumbbell goblet squat","db goblet squat"],"setup":["Hold one end of a dumbbell vertically against your chest with both hands.","Stand with your feet a little wider than shoulder width and your toes slightly out."],"status":"draft","steps":["Bend your knees and hips to lower between your legs.","Keep the dumbbell close and your chest up.","Lower as deep as is comfortable with your heels down and your back flat.","Push through your whole foot to stand up."],"summary":"A squat holding one dumbbell at your chest that works the quads and glutes and keeps your torso upright.","videos":[]}$g$),
  ('hack-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"45-degree-leg-press","name":"45-Degree Leg Press"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"A plate-loaded or stack machine with a sloped back pad, shoulder pads and an angled foot plate; safety handles by the shoulders.","mistakes":["Lowering so far that the hips curl off the pad.","Placing the feet too low so the knees go far forward."],"needs_review":true,"safety":"When the set is done, lock the safety handles again before you get out. Stop if you feel sharp knee or back pain.","search_terms":["hack squat machine","hack squat","machine hack squat"],"setup":["Step onto the foot plate with your feet about shoulder width apart.","Put your shoulders under the pads and your back against the pad.","Know where the safety handles are before you start. Release them."],"status":"draft","steps":["Bend your knees to lower the pads until your thighs are about parallel to the plate.","Keep your back and hips against the pad.","Push through your whole foot until your legs are almost straight.","Do not lock your knees hard at the top."],"summary":"A machine squat on a slope with your back and shoulders supported that works the quads and glutes.","videos":[]}$g$),
  ('horizontal-leg-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"45-degree-leg-press","name":"45-Degree Leg Press"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"Seated leg press machine with a foot plate that moves horizontally, a weight stack or loaded plates and a seat-position adjuster.","mistakes":["Letting the hips curl off the pad at the bottom.","Locking the knees hard at the top."],"needs_review":true,"safety":"When the set is done, lock the safety handles again before you get out. Stop if you feel sharp knee or back pain.","search_terms":["leg press","seated leg press","horizontal leg press"],"setup":["Adjust the seat so your knees are bent about 90 degrees with your feet on the plate.","Place your feet shoulder width apart in the middle of the plate and hold the side grips.","Know where the safety handles are before you start."],"status":"draft","steps":["Push through your whole foot until your legs are almost straight.","Return slowly until your knees are bent about 90 degrees.","Keep your hips and back flat on the pad."],"summary":"A seated leg press that pushes the plate away from you horizontally, working the quads and glutes.","videos":[]}$g$),
  ('incline-barbell-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"incline-dumbbell-bench-press","name":"Incline Dumbbell Bench Press"},{"id":"machine-incline-chest-press","name":"Machine Incline Chest Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Adjustable bench set to a low incline under a bar on hooks, or a fixed incline bench station in the rack area.","mistakes":["Setting the bench so steep that it turns into a shoulder press.","Bouncing the bar off the chest."],"safety":"Only press when a spotter or safety arms are set. Stop if you feel sharp pain in the shoulder or chest.","search_terms":["incline bench press","incline barbell press","incline bench"],"setup":["Set the bench to a low incline, about 30 degrees, and lie back with your eyes under the bar.","Grip the bar a little wider than your shoulders.","Wrap your thumbs around the bar.","Unrack it with straight arms."],"status":"draft","steps":["Lower the bar to your upper chest, below the collarbone.","Keep your elbows about 45 degrees from your sides.","Press the bar up and slightly back to straight arms.","Re-rack the bar with straight arms before you let go."],"summary":"A barbell press on a raised bench that puts more work on the upper chest and the front of the shoulders.","videos":[]}$g$),
  ('incline-dumbbell-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"machine-incline-chest-press","name":"Machine Incline Chest Press"},{"id":"incline-barbell-bench-press","name":"Incline Barbell Bench Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Adjustable bench near the dumbbell rack. Pull the pin or lever and set the back pad to a low incline.","mistakes":["Setting the bench too steep.","Flaring the elbows straight out to the sides."],"safety":"Stop if you feel sharp pain. If a set fails, lower the weights to your sides, not onto your face.","search_terms":["incline dumbbell press","incline db press","incline press"],"setup":["Set the bench to a low incline, about 30 degrees.","Sit with the dumbbells on your thighs, lie back and bring them to your chest."],"status":"draft","steps":["Press the dumbbells up until your arms are straight over your upper chest.","Lower them slowly until your elbows are just below the bench.","Keep your wrists stacked over your elbows.","Press up again without letting the dumbbells knock together."],"summary":"A dumbbell press on a raised bench that works the upper chest, front shoulders and triceps.","videos":[]}$g$),
  ('kettlebell-goblet-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"horizontal-leg-press","name":"Horizontal Leg Press"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"The kettlebell rack or shelf in the free-weight or functional area; choose a weight you can hold at your chest.","mistakes":["Letting the heels lift off the floor.","Letting the knees cave inward."],"safety":"Stop if you feel sharp pain in the knee or back. Go only as deep as is comfortable, with your back flat.","search_terms":["kettlebell goblet squat","kb goblet squat","goblet squat kettlebell"],"setup":["Hold the kettlebell by the horns against your chest with both hands.","Stand with your feet a little wider than shoulder width and your toes slightly out."],"status":"draft","steps":["Bend your knees and hips to lower between your legs.","Keep the kettlebell close and your chest up.","Lower as deep as is comfortable with your heels down and your back flat.","Push through your whole foot to stand up."],"summary":"A squat holding a kettlebell at your chest that works the quads and glutes and keeps your torso upright.","videos":[]}$g$),
  ('kettlebell-overhead-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"standing-dumbbell-shoulder-press","name":"Standing Dumbbell Shoulder Press"},{"id":"machine-shoulder-press-neutral","name":"Machine Shoulder Press (Neutral Grip)"}],"breathing":"Breathe in at the shoulder and out as you press.","find_it":"Kettlebell rack or shelf in the free-weight or functional area; the weights are usually in rows by weight in kilograms.","mistakes":["Leaning back to push the weight up.","Letting the wrist bend so the bell flops back."],"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["kettlebell overhead press","kettlebell shoulder press","kb press"],"setup":["Clean the kettlebell to your shoulder with the handle in your fist and your elbow tucked in.","Stand with your feet hip width apart and squeeze your glutes."],"status":"draft","steps":["Press the kettlebell straight up past your face until your arm is straight overhead.","Keep your ribs down and your wrist straight.","Lower the kettlebell back to your shoulder under control.","Finish all reps on one side, then switch."],"summary":"A one-arm press with a kettlebell that works the shoulders and triceps while the trunk stays braced.","videos":[]}$g$),
  ('kettlebell-swing', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"},{"id":"banded-glute-bridge","name":"Banded Glute Bridge"}],"breathing":"Breathe in as the bell swings back and out as you snap your hips forward.","find_it":"The kettlebell rack or shelf in the functional or free-weight area, and a clear open space with room in front of you.","mistakes":["Pulling the bell up with the arms.","Squatting down instead of hinging back."],"safety":"Stop if you feel sharp pain in the lower back. Start light and keep your back flat.","search_terms":["kettlebell swing","kb swing","russian kettlebell swing"],"setup":["Stand a little wider than your shoulders with the kettlebell on the floor in front of you.","Hinge your hips back and grip the handle with both hands."],"status":"draft","steps":["Hike the kettlebell back between your legs like a football.","Snap your hips forward and stand tall to swing the bell up to chest height.","Let the bell fall and hinge your hips back as it returns.","Keep your arms relaxed and let the hips do the work."],"summary":"An explosive hip hinge that swings a kettlebell to chest height and works the glutes and hamstrings.","videos":[]}$g$),
  ('landmine-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"kettlebell-overhead-press","name":"Kettlebell Overhead Press"},{"id":"standing-dumbbell-shoulder-press","name":"Standing Dumbbell Shoulder Press"}],"breathing":"Breathe in at the shoulder and out as you press.","find_it":"A landmine post or a corner of the rack area where a barbell end sits in a sleeve; plates go on the free end.","mistakes":["Twisting the torso to push the bar.","Standing too far back so the lift feels like a reach."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Start light and keep the bar sleeve locked in the post.","search_terms":["landmine press","landmine shoulder press","angled barbell press"],"setup":["Wedge the end of the bar into the landmine post or a corner and load the other end.","Stand close to the loaded end and hold it at your shoulder with one hand."],"status":"draft","steps":["Press the end of the bar up and forward until your arm is nearly straight.","Keep your ribs down and your hips square.","Lower the bar back to your shoulder under control.","Finish all reps on one side, then switch."],"summary":"A one-arm angled press with a barbell fixed at one end, friendly to the shoulders and strong for the upper chest.","videos":[]}$g$),
  ('landmine-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"t-bar-row","name":"T-Bar Row"},{"id":"bent-over-barbell-row","name":"Bent-Over Barbell Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"A landmine post or a corner where a barbell end sits in a sleeve; ask for a V-handle or hold the bar end.","mistakes":["Rounding the lower back.","Standing up to jerk the weight."],"needs_review":true,"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and start with a light load.","search_terms":["landmine row","t bar row landmine","landmine barbell row"],"setup":["Wedge the end of the bar into the landmine post and load the other end.","Stand over the bar, hinge your hips back and hold the bar end or a handle with both hands."],"status":"draft","steps":["Pull the loaded end toward your lower chest, leading with the elbows.","Squeeze your shoulder blades together.","Lower the bar slowly until your arms are straight.","Keep your back flat and your hips still."],"summary":"A row with a barbell fixed at one end that works the lats and upper back with a neutral grip.","videos":[]}$g$),
  ('machine-chest-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"flat-dumbbell-bench-press","name":"Flat Dumbbell Bench Press"},{"id":"machine-incline-chest-press","name":"Machine Incline Chest Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Seated machine with two handles at chest height, a weight stack with a pin and a seat-height lever or knob.","mistakes":["Setting the seat so low that the shoulders roll forward.","Letting the weight stack slam at the bottom."],"safety":"Stop if you feel sharp pain. Do not let the handles pull your shoulders far behind your body.","search_terms":["chest press machine","machine chest press","seated chest press"],"setup":["Adjust the seat so the handles are level with the middle of your chest.","Sit back with your shoulder blades against the pad and your feet flat."],"status":"draft","steps":["Press the handles forward until your arms are almost straight.","Pause briefly without locking your elbows hard.","Let the handles come back slowly until you feel a light stretch across the chest.","Keep your back against the pad the whole time."],"summary":"A seated machine press that works the chest, front shoulders and triceps along a guided path.","videos":[]}$g$),
  ('machine-hip-thrust', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"barbell-hip-thrust","name":"Barbell Hip Thrust"},{"id":"dumbbell-hip-thrust","name":"Dumbbell Hip Thrust"}],"breathing":"Breathe in at the bottom and out as you thrust.","find_it":"A hip thrust machine: a bench-like seat with a belt or arm that goes across your hips and a foot platform; usually near the leg machines.","mistakes":["Arching the lower back at the top.","Pushing up with the toes so the heels lift."],"needs_review":true,"safety":"Stop if you feel sharp pain in the lower back or hips. Start with a light load until the pad sits well.","search_terms":["hip thrust machine","glute drive machine","machine hip thrust"],"setup":["Sit on the machine with your upper back against the pad and the belt or pad across your hips.","Place your feet on the platform about hip width apart."],"status":"draft","steps":["Push through your feet and lift your hips until your body is a straight line from knees to shoulders.","Squeeze your glutes for a moment at the top.","Lower your hips slowly.","Keep your chin slightly tucked and your ribs down."],"summary":"A machine hip thrust that lets you load the glutes with a pad or belt across your hips.","videos":[]}$g$),
  ('machine-incline-chest-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"incline-dumbbell-bench-press","name":"Incline Dumbbell Bench Press"},{"id":"machine-chest-press","name":"Machine Chest Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Seated press machine whose handles point upward at an angle, or whose seat sets an incline path; check the picture on the frame.","mistakes":["Setting the seat so high that the shoulders shrug.","Letting the weight stack slam at the bottom."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Do not let the handles pull your shoulders far behind your body.","search_terms":["incline chest press machine","machine incline press","incline machine press"],"setup":["Adjust the seat so the handles start near the top of your chest.","Sit back with your shoulder blades against the pad and your feet flat."],"status":"draft","steps":["Press the handles up and forward until your arms are almost straight.","Pause briefly without locking your elbows hard.","Return slowly until you feel a light stretch across the upper chest.","Keep your head and back against the pad."],"summary":"A seated machine press at an upward angle that works the upper chest, front shoulders and triceps.","videos":[]}$g$),
  ('machine-row-neutral-grip', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"seated-cable-row-neutral-grip","name":"Seated Cable Row (Neutral Grip)"},{"id":"chest-supported-dumbbell-row","name":"Chest-Supported Dumbbell Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Seated row machine with a chest pad and handles that face each other, a weight stack with a pin and a seat-height adjuster.","mistakes":["Leaning back to pull the weight.","Shrugging the shoulders up."],"needs_review":true,"safety":"Stop if you feel sharp pain. Do not let the stack pull your shoulders far forward at the end.","search_terms":["machine row","seated row machine","neutral grip row machine"],"setup":["Adjust the seat so the handles are level with your chest.","Sit with your chest against the pad and take the handles with straight arms."],"status":"draft","steps":["Pull the handles toward your body, leading with the elbows.","Squeeze your shoulder blades together.","Let the handles return slowly until your arms are straight.","Keep your chest against the pad."],"summary":"A seated machine row with palms facing each other that works the lats, upper back and biceps.","videos":[]}$g$),
  ('machine-row-pronated-grip', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"machine-row-neutral-grip","name":"Machine Row (Neutral Grip)"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Seated row machine with a chest pad and handles you grip palms down; a weight stack with a pin and a seat adjuster.","mistakes":["Leaning back to pull the weight.","Shrugging the shoulders up."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Do not let the stack pull your shoulders far forward.","search_terms":["machine row wide grip","pronated row machine","high row machine"],"setup":["Adjust the seat so the handles are about level with your upper chest.","Sit with your chest against the pad and grip the handles palms down."],"status":"draft","steps":["Pull the handles toward your body with your elbows out to the side.","Squeeze your shoulder blades together.","Let the handles return slowly until your arms are straight.","Keep your chest against the pad."],"summary":"A seated machine row with palms down that works the upper back, rear shoulders and lats.","videos":[]}$g$),
  ('machine-shoulder-press-neutral', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"seated-dumbbell-shoulder-press","name":"Seated Dumbbell Shoulder Press"},{"id":"landmine-press","name":"Landmine Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Seated shoulder press machine with handles that face each other; a weight stack with a pin and a seat-height adjuster.","mistakes":["Setting the seat too low so the handles start below the shoulders.","Arching the lower back to press."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["machine shoulder press","neutral grip shoulder press machine","shoulder press machine"],"setup":["Set the seat so the handles start about level with your shoulders.","Sit back with your back against the pad and your feet flat."],"status":"draft","steps":["Press the handles up until your arms are almost straight.","Keep your ribs down and your neck relaxed.","Lower the handles slowly back to shoulder level.","Do not let the weight stack rest between reps."],"summary":"A seated machine press with palms facing each other that works the shoulders and triceps on a guided path.","videos":[]}$g$),
  ('machine-shoulder-press-pronated', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"seated-dumbbell-shoulder-press","name":"Seated Dumbbell Shoulder Press"},{"id":"smith-machine-shoulder-press","name":"Smith Machine Shoulder Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Seated shoulder press machine with straight handles you grip palms forward; a weight stack with a pin and a seat adjuster.","mistakes":["Setting the seat too low so the handles start below the shoulders.","Arching the lower back to press."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["machine shoulder press","shoulder press machine","overhead press machine"],"setup":["Set the seat so the handles start about level with your shoulders.","Sit back with your back against the pad and your feet flat."],"status":"draft","steps":["Grip the handles with palms facing forward and press up until your arms are almost straight.","Keep your ribs down and your neck relaxed.","Lower the handles slowly back to shoulder level.","Do not let the weight stack rest between reps."],"summary":"A seated machine press with palms facing forward that works the shoulders and triceps on a guided path.","videos":[]}$g$),
  ('neutral-grip-triangle-pulldown', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"band-seated-row","name":"Band Seated Row"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Lat pulldown station with a seat, a thigh pad and a high pulley; clip a triangle (V) handle from the nearby rack to the pulley.","mistakes":["Leaning far back to swing the weight.","Shrugging the shoulders as you pull."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["close grip pulldown","v bar pulldown","triangle pulldown"],"setup":["Set the thigh pad snug, attach the triangle handle to the high pulley and sit tall.","Grip the handle with both hands, palms facing each other."],"status":"draft","steps":["Pull the handle down toward your upper chest, leading with the elbows.","Lean back only a little and keep your chest up.","Return the handle slowly until your arms are straight.","Do not let the weight stack slam."],"summary":"A lat pulldown with a triangle handle and palms facing each other that works the lats and biceps.","videos":[]}$g$),
  ('one-arm-dumbbell-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"chest-supported-dumbbell-row","name":"Chest-Supported Dumbbell Row"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Flat bench near the dumbbell rack. Take a dumbbell, put one hand and knee on the bench.","mistakes":["Twisting the torso to swing the weight.","Pulling with the hand instead of the elbow."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and avoid twisting.","search_terms":["one arm dumbbell row","single arm db row","dumbbell row"],"setup":["Place one hand and the same-side knee on a flat bench with your back flat.","Hold a dumbbell in the other hand with your arm hanging straight."],"status":"draft","steps":["Pull the dumbbell toward your hip, leading with the elbow.","Squeeze your shoulder blade toward your spine.","Lower the dumbbell slowly until your arm is straight.","Finish all reps on one side, then switch."],"summary":"A one-arm row with one hand and knee on a bench, which builds the lats and upper back one side at a time.","videos":[]}$g$),
  ('parallel-bar-dip', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"assisted-dip","name":"Assisted Dip"},{"id":"machine-chest-press","name":"Machine Chest Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Pull-up and dip station: two parallel handles you grip with straight arms, often on a tower with a pull-up bar above.","mistakes":["Dropping so low that the shoulders feel strained.","Swinging the legs to get up."],"safety":"Stop if you feel sharp pain in the shoulder or chest. Use the assisted machine or a band until you can control it.","search_terms":["parallel bar dips","dip station","chest dips"],"setup":["Grip the two parallel bars and lift yourself up until your arms are straight.","Cross your ankles behind you and lean slightly forward."],"status":"draft","steps":["Bend your elbows and lower your body slowly.","Stop when your upper arms are about level with the floor.","Press back up until your arms are almost straight.","Keep your shoulders down away from your ears."],"summary":"A bodyweight dip between two parallel bars that builds the triceps, chest and front shoulders.","videos":[]}$g$),
  ('pull-up', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"neutral-grip-triangle-pulldown","name":"Neutral Grip Triangle Pulldown"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Pull-up and dip station or a pull-up bar on the rack; use a step or box if the bar is too high to reach.","mistakes":["Kicking or swinging to get up.","Cutting the way down short."],"safety":"Stop if you feel sharp pain in the shoulder or elbow. Skip it if you cannot hang with your arms overhead.","search_terms":["pull up","pull ups","overhand pull up"],"setup":["Grip the bar with palms facing forward, a little wider than your shoulders.","Hang with straight arms and cross your ankles behind you."],"status":"draft","steps":["Pull your chest toward the bar, leading with the elbows.","Lift until your chin clears the bar.","Lower slowly until your arms are straight.","Keep your body still without kicking."],"summary":"A bodyweight pull from a hanging position that works the lats, upper back and biceps hard.","videos":[]}$g$),
  ('push-up', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"suspension-push-up","name":"Suspension Push-up"},{"id":"flat-dumbbell-bench-press","name":"Flat Dumbbell Bench Press"},{"id":"machine-chest-press","name":"Machine Chest Press"},{"id":"tempo-push-up","name":"Tempo Push-up"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"No equipment: any clear patch of floor or a mat. A bench or a sturdy raised surface makes it easier.","mistakes":["Letting the hips sag toward the floor.","Flaring the elbows straight out to the sides."],"safety":"Stop if you feel sharp pain in the wrists or shoulders. Do them from a bench or on your knees if needed.","search_terms":["push up","push ups","press up"],"setup":["Place your hands on the floor just wider than your shoulders, under your shoulders.","Step your feet back until your body is one straight line from head to heels."],"status":"draft","steps":["Bend your elbows and lower your chest toward the floor.","Keep your elbows about 45 degrees from your sides.","Press the floor away until your arms are straight.","Keep your hips in line, not sagging or piking."],"summary":"A bodyweight press from the floor that works the chest, front shoulders and triceps, with the trunk braced.","videos":[]}$g$),
  ('seated-cable-row-neutral-grip', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"machine-row-neutral-grip","name":"Machine Row (Neutral Grip)"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Seated cable row station: a low pulley near the floor, foot plates and a seat; attach the V-handle (close neutral grip).","mistakes":["Leaning back and forth to move the weight.","Rounding the back as the handle returns."],"needs_review":true,"safety":"Stop if you feel sharp pain in the lower back. Keep your back tall and avoid swinging.","search_terms":["seated cable row","cable row","low row"],"setup":["Attach a V-handle to the low pulley, sit with your feet on the plates and your knees slightly bent.","Take the handle with straight arms and sit tall."],"status":"draft","steps":["Pull the handle toward your belly button, leading with the elbows.","Squeeze your shoulder blades together.","Return slowly until your arms are straight.","Keep your back tall without swaying."],"summary":"A seated row on the low cable with a V-handle that works the lats, upper back and biceps.","videos":[]}$g$),
  ('seated-dumbbell-shoulder-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"machine-shoulder-press-neutral","name":"Machine Shoulder Press (Neutral Grip)"},{"id":"kettlebell-overhead-press","name":"Kettlebell Overhead Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Adjustable bench near the dumbbell rack; pull the pin or lever to set the back pad almost upright.","mistakes":["Arching the back to push the weights up.","Letting the dumbbells drift in front of the face."],"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["seated dumbbell shoulder press","dumbbell shoulder press","seated db press"],"setup":["Set the bench back pad nearly upright and sit with your back against it.","Lift the dumbbells to shoulder height with your palms forward and your feet flat."],"status":"draft","steps":["Press the dumbbells up until your arms are almost straight.","Keep your wrists above your elbows.","Lower the dumbbells slowly to shoulder level.","Keep your ribs down and your lower back against the pad."],"summary":"A seated dumbbell press that works the shoulders and triceps, with the back supported by the bench.","videos":[]}$g$),
  ('smith-machine-bench-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"machine-chest-press","name":"Machine Chest Press"},{"id":"flat-dumbbell-bench-press","name":"Flat Dumbbell Bench Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Smith machine: a barbell fixed on vertical rails inside a frame, with hooks you twist to rack. Use an adjustable bench set flat.","mistakes":["Placing the bench so the bar lands at the neck or belly.","Forgetting to twist the hooks to rack the bar."],"safety":"Set the safety stops just above your chest. Stop if you feel sharp pain in the shoulder or chest.","search_terms":["smith machine bench press","smith bench","smith press"],"setup":["Slide a flat bench under the bar so the bar is over your lower chest when you lie back.","Plant your feet and grip the bar a little wider than your shoulders.","Wrap your thumbs around the bar.","Twist the bar to unhook it."],"status":"draft","steps":["Lower the bar to your mid chest with your elbows about 45 degrees from your sides.","Touch lightly without bouncing.","Press the bar up to straight arms.","Twist the hooks back over the catches to rack it."],"summary":"A bench press on the Smith machine, where the bar slides on fixed rails, working chest, shoulders and triceps.","videos":[]}$g$),
  ('smith-machine-hip-thrust', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"machine-hip-thrust","name":"Machine Hip Thrust"},{"id":"dumbbell-hip-thrust","name":"Dumbbell Hip Thrust"}],"breathing":"Breathe in at the bottom and out as you thrust.","find_it":"Smith machine: a barbell fixed on vertical rails in a frame with twist hooks, and a flat bench to slide in under the bar.","mistakes":["Arching the lower back at the top.","Setting the bench so the bar sits on the belly, not the hips."],"safety":"Use a pad on the bar and set the safety stops low. Stop if you feel sharp pain in the lower back or hips.","search_terms":["smith machine hip thrust","smith hip thrust","smith glute thrust"],"setup":["Sit with your upper back against a bench under the bar and roll the bar over your hips, using a pad.","Plant your feet hip width apart and twist the hooks to unlock the bar."],"status":"draft","steps":["Push through your feet and lift your hips until your body is a straight line from knees to shoulders.","Squeeze your glutes for a moment at the top.","Lower your hips slowly.","Twist the hooks to rack the bar when you finish."],"summary":"A hip thrust with the Smith machine bar across your hips that works the glutes and hamstrings.","videos":[]}$g$),
  ('smith-machine-incline-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"machine-incline-chest-press","name":"Machine Incline Chest Press"},{"id":"incline-dumbbell-bench-press","name":"Incline Dumbbell Bench Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Smith machine with an adjustable bench set to a low incline under the bar; the bar slides on fixed rails and hooks twist to rack.","mistakes":["Placing the bench so the bar comes down on the neck.","Setting the bench too steep."],"safety":"Set the safety stops just above your chest. Stop if you feel sharp pain in the shoulder or chest.","search_terms":["smith machine incline press","smith incline bench","incline smith press"],"setup":["Set the bench to a low incline and slide it so the bar is over your upper chest.","Plant your feet and grip a little wider than your shoulders.","Wrap your thumbs around the bar.","Twist the bar to unhook it."],"status":"draft","steps":["Lower the bar to your upper chest, below the collarbone.","Touch lightly without bouncing.","Press the bar up to straight arms.","Twist the hooks back over the catches to rack it."],"summary":"An incline press on the Smith machine, which guides the bar and works the upper chest, shoulders and triceps.","videos":[]}$g$),
  ('smith-machine-romanian-deadlift', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"},{"id":"barbell-romanian-deadlift","name":"Barbell Romanian Deadlift"}],"breathing":"Breathe in as you hinge back and out as you stand tall.","find_it":"Smith machine: a barbell fixed on vertical rails in a frame with twist hooks and adjustable safety stops.","mistakes":["Rounding the lower back to reach lower.","Standing too far from the bar."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and go only as low as your hamstrings allow.","search_terms":["smith machine romanian deadlift","smith rdl","smith deadlift"],"setup":["Set the bar at about hip height and stand close to it with your feet hip width apart.","Grip the bar overhand.","Wrap your thumbs around the bar.","Twist it off the hooks and soften your knees slightly."],"status":"draft","steps":["Push your hips back and slide the bar down your thighs.","Lower the bar to just below your knees with a flat back.","Feel the stretch in your hamstrings, then drive your hips forward to stand tall.","Twist the hooks to rack the bar when you finish."],"summary":"A hip hinge with the Smith machine bar that works the hamstrings and glutes on a fixed path.","videos":[]}$g$),
  ('smith-machine-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"bent-over-barbell-row","name":"Bent-Over Barbell Row"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Smith machine: a barbell fixed on vertical rails in a frame; set the bar low and twist the hooks to rack it.","mistakes":["Rounding the lower back.","Standing up to jerk the bar."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and use a weight you can hold still.","search_terms":["smith machine row","smith bent over row","smith barbell row"],"setup":["Set the bar at about knee height and stand close to it.","Hinge your hips back and grip the bar just outside your knees.","Wrap your thumbs around the bar.","Twist the bar off the hooks."],"status":"draft","steps":["Pull the bar toward your lower ribs, leading with the elbows.","Squeeze your shoulder blades together.","Lower the bar slowly until your arms are straight.","Twist the hooks back over the catches to rack it."],"summary":"A barbell row on the Smith machine that works the lats and upper back with the bar guided on rails.","videos":[]}$g$),
  ('smith-machine-shoulder-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"machine-shoulder-press-pronated","name":"Machine Shoulder Press (Pronated Grip)"},{"id":"seated-dumbbell-shoulder-press","name":"Seated Dumbbell Shoulder Press"}],"breathing":"Breathe in as you lower and out as you press.","find_it":"Smith machine: a barbell fixed on vertical rails in a frame, hooks twist to rack. Use an adjustable bench set nearly upright.","mistakes":["Placing the bench so the bar passes in front of the face at a bad angle.","Forgetting to rack the bar after the last rep."],"safety":"Set the safety stops below the bar. Stop if you feel sharp pain in the shoulder.","search_terms":["smith machine shoulder press","smith overhead press","smith press"],"setup":["Place a bench set nearly upright inside the frame so the bar is level with your face.","Grip the bar just wider than your shoulders.","Wrap your thumbs around the bar.","Twist it to unhook it."],"status":"draft","steps":["Press the bar straight up until your arms are almost straight.","Lower the bar slowly to about chin height.","Keep your ribs down and your back against the pad.","Twist the hooks back over the catches to rack it."],"summary":"A shoulder press on the Smith machine, where the bar runs on fixed rails, working shoulders and triceps.","videos":[]}$g$),
  ('smith-machine-split-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-reverse-lunge","name":"Bodyweight Reverse Lunge"},{"id":"bulgarian-split-squat","name":"Bulgarian Split Squat"},{"id":"dumbbell-reverse-lunge","name":"Dumbbell Reverse Lunge"},{"id":"box-step-up","name":"Box Step-up"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"Smith machine: a barbell fixed on vertical rails in a frame, with twist hooks and adjustable safety stops.","mistakes":["Placing the front foot too close so the knee goes far forward.","Leaning the torso forward."],"safety":"Use a light load until your balance is steady. Stop if you feel sharp pain in the knee or back.","search_terms":["smith machine split squat","smith split squat","smith lunge"],"setup":["Set the bar at about upper-chest height and step under it with the bar on your upper back.","Step one foot forward and one back and twist the bar to unhook it."],"status":"draft","steps":["Bend both knees and lower straight down until the back knee nearly touches the floor.","Keep your torso upright and your front heel down.","Push through your front foot to stand.","Twist the hooks to rack the bar when you finish all reps on one side."],"summary":"A split squat on the Smith machine, with the bar guided on rails, working the quads and glutes one leg at a time.","videos":[]}$g$),
  ('smith-machine-squat', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"bodyweight-squat","name":"Bodyweight Squat"},{"id":"goblet-squat","name":"Goblet Squat"},{"id":"hack-squat","name":"Hack Squat"},{"id":"goblet-box-squat","name":"Goblet Box Squat"}],"breathing":"Breathe in as you lower, then out as you stand.","find_it":"Smith machine: a barbell fixed on vertical rails in a frame with twist hooks and adjustable safety stops.","mistakes":["Placing the feet right under the bar so the knees jam forward.","Rounding the lower back at the bottom."],"safety":"Set the safety stops below your lowest point. Stop if you feel sharp pain in the knee or back.","search_terms":["smith machine squat","smith squat","machine squat"],"setup":["Set the bar at about upper-chest height and step under it with the bar on your upper back.","Place your feet a little in front of the bar line and twist the bar to unhook it."],"status":"draft","steps":["Bend your knees and hips to lower down with your back flat.","Keep your heels down and your chest up.","Lower until your thighs are about parallel to the floor, or as deep as is comfortable.","Push through your whole foot to stand up and twist the hooks to rack the bar."],"summary":"A squat on the Smith machine, where the bar runs on fixed rails, working the quads and glutes.","videos":[]}$g$),
  ('standing-barbell-overhead-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"seated-dumbbell-shoulder-press","name":"Seated Dumbbell Shoulder Press"},{"id":"machine-shoulder-press-pronated","name":"Machine Shoulder Press (Pronated Grip)"}],"breathing":"Breathe in and brace at the shoulders, then out as you press.","find_it":"A squat or power rack with the bar set at upper-chest height; use any barbell and clip the plates on both sides evenly.","mistakes":["Leaning back and arching the lower back.","Pressing the bar forward instead of straight up."],"safety":"Stop if you feel sharp pain in the shoulder or lower back. Keep the load light enough to keep your ribs down.","search_terms":["overhead press","barbell shoulder press","military press"],"setup":["Set the bar at upper-chest height in a rack and grip it just wider than your shoulders.","Wrap your thumbs around the bar.","Unrack it, step back and stand with your feet hip width apart and your glutes tight."],"status":"draft","steps":["Press the bar straight up, moving your head back a little so the bar passes your face.","Move your head forward under the bar once it is overhead.","Lower the bar slowly to your upper chest.","Keep your ribs down and your legs straight but not locked."],"summary":"A standing barbell press from the shoulders to overhead that works the shoulders, triceps and trunk.","videos":[]}$g$),
  ('standing-dumbbell-shoulder-press', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"push-up","name":"Push-up"},{"id":"seated-dumbbell-shoulder-press","name":"Seated Dumbbell Shoulder Press"},{"id":"kettlebell-overhead-press","name":"Kettlebell Overhead Press"}],"breathing":"Breathe in at the shoulders and out as you press.","find_it":"The dumbbell rack in the free-weight area; you need a clear spot of floor with room overhead.","mistakes":["Leaning back to get the weights up.","Starting with the elbows far in front of the body."],"safety":"Stop if you feel sharp pain in the shoulder or back. Skip overhead work if you cannot raise your arms easily.","search_terms":["standing dumbbell shoulder press","standing db press","dumbbell overhead press"],"setup":["Lift the dumbbells to shoulder height with your palms forward and your elbows below your wrists.","Stand with your feet hip width apart and squeeze your glutes."],"status":"draft","steps":["Press the dumbbells up until your arms are almost straight.","Keep your ribs down and your wrists above your elbows.","Lower the dumbbells slowly back to shoulder height.","Stay tall without leaning back."],"summary":"A standing dumbbell press that works the shoulders and triceps while the trunk keeps you steady.","videos":[]}$g$),
  ('suspension-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"one-arm-dumbbell-row","name":"One-Arm Dumbbell Row"},{"id":"machine-row-neutral-grip","name":"Machine Row (Neutral Grip)"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Suspension trainer straps hung from a rig or a high anchor in the functional area; adjust the length to your height.","mistakes":["Letting the hips sag.","Shrugging the shoulders toward the ears."],"needs_review":true,"safety":"Check the anchor and straps first. Stop if you feel sharp pain, and walk your feet back to make it easier.","search_terms":["suspension row","suspension trainer row","inverted row straps"],"setup":["Hold the handles with your arms straight and lean back with your body in one straight line.","Walk your feet forward to make it harder, or back to make it easier."],"status":"draft","steps":["Pull your chest toward the handles, leading with the elbows.","Squeeze your shoulder blades together.","Lower yourself slowly until your arms are straight.","Keep your body in a straight line."],"summary":"A bodyweight row with straps where you lean back and pull your chest to the handles, working the lats and upper back.","videos":[]}$g$),
  ('t-bar-row', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"band-seated-row","name":"Band Seated Row"},{"id":"landmine-row","name":"Landmine Row"},{"id":"machine-row-neutral-grip","name":"Machine Row (Neutral Grip)"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"T-bar row station in the plate-loaded area: a pivoting bar with a handle on one end and plates on the other, sometimes with a chest pad.","mistakes":["Rounding the lower back.","Standing up to jerk the weight."],"needs_review":true,"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and start with a light load.","search_terms":["t bar row","plate loaded t bar row"],"setup":["Stand over the bar with your feet shoulder width apart and hinge your hips back.","Hold the handle with a firm grip and lift the bar with a flat back."],"status":"draft","steps":["Pull the handle toward your chest, leading with the elbows.","Squeeze your shoulder blades together.","Lower the weight slowly until your arms are straight.","Keep your hips and torso still."],"summary":"A row with a bar anchored at one end and plates on the other that builds the lats and middle back.","videos":[]}$g$),
  ('trap-bar-deadlift', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"glute-bridge","name":"Glute Bridge"},{"id":"dumbbell-romanian-deadlift","name":"Dumbbell Romanian Deadlift"},{"id":"barbell-rack-pull","name":"Barbell Rack Pull"}],"breathing":"Breathe in and brace before you lift, out at the top.","find_it":"A trap bar (also called a hex bar), a hexagonal bar you stand inside, kept near the barbells or deadlift platform; load the plates evenly.","mistakes":["Rounding the lower back.","Jerking the bar off the floor."],"safety":"Stop if you feel sharp pain in the lower back. Keep the back flat and use a weight you can control.","search_terms":["trap bar deadlift","hex bar deadlift","trap bar"],"setup":["Stand in the middle of the trap bar with your feet hip width apart.","Hinge down, grip the handles and set your back flat with your chest up."],"status":"draft","steps":["Push your feet into the floor and stand up with the bar.","Keep the bar close to your body and your back flat.","Stand tall and squeeze your glutes at the top.","Lower the bar back down with a flat back."],"summary":"A deadlift inside a hexagonal bar that works the glutes, thighs, hamstrings and back with an upright torso.","videos":[]}$g$),
  ('wide-grip-articulated-pulldown', '2d63afa464d8f4f2', $g${"alternatives":[{"id":"assisted-pull-up","name":"Assisted Pull-up"},{"id":"band-seated-row","name":"Band Seated Row"},{"id":"suspension-row","name":"Suspension Row"}],"breathing":"Breathe out as you pull and in as you return.","find_it":"Pulldown machine with two separate arms on a pivot, a seat and a thigh pad; it may be plate-loaded or use a stack.","mistakes":["Leaning far back to move the weight.","Shrugging the shoulders as you pull."],"needs_review":true,"safety":"Stop if you feel sharp pain in the shoulder. Skip overhead work if you cannot raise your arms comfortably.","search_terms":["lat pulldown machine","articulated pulldown","wide grip pulldown"],"setup":["Adjust the thigh pad so your legs are held firmly while you sit.","Reach up and take the wide handles with straight arms."],"status":"draft","steps":["Pull the handles down to the sides of your upper chest, leading with the elbows.","Keep your chest up and lean back only a little.","Return the handles slowly until your arms are straight.","Let the arms move on their own path without forcing it."],"summary":"A machine pulldown with two moving arms and a wide grip that works the lats and upper back.","videos":[]}$g$);
