-- Baseline Postgres schema (Supabase). The final shape of the eight tables the app used on Turso:
-- the same columns and meanings, with dates and timestamps kept as TEXT ('YYYY-MM-DD',
-- 'YYYY-MM-DD HH:MM:SS') and JSON kept as TEXT, ids as identity columns and every user id as uuid.
--
-- Supabase serves everything in `public` through its Data API and the anon key is public, so every
-- table has row-level security ENABLED WITH NO POLICY and anon / authenticated hold no privileges:
-- the Data API sees nothing, while the functions and scripts (database owner) are unaffected.

create table allowed_users (
  slug             text primary key,
  name             text not null,
  email            text not null unique,
  user_id          uuid unique,
  previous_user_id uuid,
  enrolled_at      text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  removed_at       text,
  reenrolled_at    text
);

create table sessions (
  id               bigint generated always as identity primary key,
  workout          text not null,
  day              text not null,
  duration_seconds integer not null default 0,
  logged_at        text not null,
  exercise_end_at  text check (exercise_end_at is null or exercise_end_at::jsonb is not null),
  effort           integer,
  user_id          uuid
);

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

create table preferences (
  user_id                uuid not null unique,
  slug                   text,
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
  equipment_catalog_size integer
);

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

-- Row-level security on, no policy: nothing is visible through the Data API until a later
-- migration adds policies.
alter table allowed_users enable row level security;
alter table sessions enable row level security;
alter table schedules enable row level security;
alter table schedule_history enable row level security;
alter table preferences enable row level security;
alter table blocks enable row level security;
alter table block_exercises enable row level security;
alter table session_notes enable row level security;

-- anon and authenticated exist on Supabase only (the test database has no such roles).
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
