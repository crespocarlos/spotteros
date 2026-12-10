-- Row-level security for the three tables the app reads and writes directly, the catalog the profile
-- check needs, and the constraints that used to live in the Netlify functions.
--
-- Supabase serves `public` through its Data API and the anon key is public, so access is built up
-- from nothing: every table keeps RLS enabled; `anon` gets no privilege anywhere; `authenticated`
-- gets exactly the grants below, and a policy per statement that keys the row to auth.uid().
-- `(select auth.uid())` is evaluated once per statement, not once per row.
--
-- The functions and scripts connect as the database owner and bypass RLS: nothing there changes.

-- ---------------------------------------------------------------------------
-- The equipment catalog: the keys save_profile accepts. scripts/equipment.json is the source; a test
-- fails when the two differ, and scripts/gen-equipment-migration.js writes the migration that
-- brings the table back in line. RLS on, no policy, no grant: only SECURITY DEFINER code reads it.
-- ---------------------------------------------------------------------------
create table equipment_catalog (key text primary key);
alter table equipment_catalog enable row level security;
revoke all on table equipment_catalog from anon, authenticated;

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
-- allowed_users.user_id points at the Supabase user. NOT VALID: enforced for every new write, but
-- the rows that exist are not scanned, so a row still bound to an id that is not an auth user cannot
-- fail the deploy that runs this migration. previous_user_id has NO foreign key on purpose: it holds
-- the old Netlify Identity id, which is not an auth user. Skipped when there is no auth schema.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('auth.users') is not null then
    alter table allowed_users
      add constraint allowed_users_user_id_fkey foreign key (user_id) references auth.users (id) not valid;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Who may use the app: a person who is on the list and not removed. The policies call this instead
-- of reading allowed_users, which `authenticated` cannot see. SECURITY DEFINER with a fixed search
-- path (nothing a caller controls can be resolved ahead of the schema-qualified names), callable by
-- `authenticated` only.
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

-- ---------------------------------------------------------------------------
-- sessions: constraints, then the server-side defaults.
-- NOT VALID again: the history that exists is not rescanned, every new row is checked.
-- ---------------------------------------------------------------------------
alter table sessions add constraint sessions_workout_not_empty check (btrim(workout) <> '') not valid;
alter table sessions add constraint sessions_day_not_empty check (btrim(day) <> '') not valid;
alter table sessions add constraint sessions_effort_range check (effort is null or effort between 1 and 5) not valid;

-- Same text format log-session.js wrote: an ISO string with a T, milliseconds and a Z.
alter table sessions alter column logged_at
  set default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
alter table sessions alter column user_id set default auth.uid();

-- For a request made through the Data API (role anon or authenticated) the server decides when a
-- session was logged and keeps the duration a whole, non-negative integer. The owner connection
-- (functions, scripts, the copy from Turso) keeps what it writes.
create function public.sessions_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.logged_at := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    new.duration_seconds := least(greatest(coalesce(new.duration_seconds, 0), 0), 2147483647);
  end if;
  return new;
end
$$;
revoke all on function public.sessions_before_insert() from public, anon, authenticated;

create trigger sessions_before_insert before insert on sessions
  for each row execute function public.sessions_before_insert();

-- ---------------------------------------------------------------------------
-- Table privileges and policies. A policy exists only for `authenticated`; there is none for `anon`.
-- The tables below that are not mentioned (allowed_users, schedule_history, blocks, block_exercises,
-- session_notes, equipment_catalog, _migrations) keep RLS on with no policy and no grant.
-- ---------------------------------------------------------------------------
grant select on schedules, preferences to authenticated;
grant select, insert on sessions to authenticated;
grant update (effort) on sessions to authenticated;   -- only the rating; nothing else is editable

create policy schedules_select_own on schedules for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy preferences_select_own on preferences for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy sessions_select_own on sessions for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

create policy sessions_insert_own on sessions for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_enrolled()));

-- Rating: own session, logged within the last 24 hours (logged_at is the ISO text above, so the
-- window compares text in that same format, as log-session.js did).
create policy sessions_update_own_recent on sessions for update to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.is_enrolled())
    and logged_at >= to_char((now() at time zone 'utc') - interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  )
  with check (user_id = (select auth.uid()) and (select public.is_enrolled()));
