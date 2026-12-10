-- Exercise choice: a person's say over the exercises of their plan. Three tables and five functions,
-- plus enrollment() replaced only to move the three tables with a person. Expand-only: new tables, new
-- functions, no change to an existing column.
--
--   exercise_feedback    append-only ratings: thumbs up (1), OK (0) or down (-1), reason codes, a note.
--   exercise_exclusions  "never again": one row per person and exercise id, reason `asked` or `hurts`.
--                        The coach removes these from every candidate pool (coach/history/choices.ts).
--   schedule_swaps       append-only timeline of swaps within the current block: a swap is ended
--                        (`ended_at`), never deleted, and at most one is open per person, block, day and
--                        slot. The coach's saved schedule is never edited: the app applies the open swaps
--                        when it reads the schedule, and the coach reads the timeline to know what was
--                        planned when each session was logged.
--
-- A slot is addressed only by the `day_index` and `slot_index` fields every schedule exercise carries
-- (the same numbers as block_exercises), never by its position in the arrays. `block_id` columns have no
-- foreign key: blocks is not readable by the app and a block may be deleted with the account.
--
-- The app may only READ its own rows (a SELECT policy for an enrolled person, no write grant); every
-- write goes through a SECURITY DEFINER function that acts on auth.uid() only, sets search_path = '' and
-- is executable by `authenticated` only. Each answers as a value, like set_timezone (012):
--   { ok: true, ... } or { ok: false, error } with error one of
--     not_signed_in, not_enrolled                 (every function)
--     unknown_exercise                            the id is not one of the caller's exercises
--     invalid_rating, invalid_reasons, note_too_long   (rate_exercise)
--     no_schedule, no_block, stale_block, no_slot, no_alternatives, not_an_option, excluded,
--     already_on_day                              (swap_exercise; unswap_exercise uses the first four)
--
-- "One of the caller's exercises" (rate_exercise, exclude_exercise): an exercise or a stored
-- `swapOptions` entry of their current schedule, an exercise of any of their blocks (block_exercises),
-- or an exercise they excluded. The stored name comes from the schedule, else the latest schedule
-- history that names it, else the exclusion, else the id itself.
--
-- export_my_data() and delete_my_account() (009) read the catalog, so the three tables (each has a
-- user_id column and no foreign key) are exported and swept without a change there.

-- ---------------------------------------------------------------------------
-- tables
-- ---------------------------------------------------------------------------
create table public.exercise_feedback (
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
create index idx_exercise_feedback_user on public.exercise_feedback (user_id, created_at desc);

create table public.exercise_exclusions (
  id            bigint generated always as identity primary key,
  user_id       uuid not null,
  exercise_id   text not null check (length(exercise_id) between 1 and 100),
  exercise_name text not null check (length(exercise_name) between 1 and 200),
  reason        text not null check (reason in ('asked', 'hurts')),
  created_at    text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  constraint exercise_exclusions_one_per_exercise unique (user_id, exercise_id)
);

create table public.schedule_swaps (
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
create unique index schedule_swaps_one_open on public.schedule_swaps (user_id, block_id, day_index, slot_index) where ended_at is null;
create index idx_schedule_swaps_user_block on public.schedule_swaps (user_id, block_id);

alter table public.exercise_feedback enable row level security;
alter table public.exercise_exclusions enable row level security;
alter table public.schedule_swaps enable row level security;

revoke all on table public.exercise_feedback from anon, authenticated;
revoke all on table public.exercise_exclusions from anon, authenticated;
revoke all on table public.schedule_swaps from anon, authenticated;
grant select on public.exercise_feedback to authenticated;
grant select on public.exercise_exclusions to authenticated;
grant select on public.schedule_swaps to authenticated;

create policy exercise_feedback_select_own on public.exercise_feedback for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));
create policy exercise_exclusions_select_own on public.exercise_exclusions for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));
create policy schedule_swaps_select_own on public.schedule_swaps for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_enrolled()));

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
-- enrollment(): unchanged from 007 except that the three tables above move with a person (remap_tables).
-- ---------------------------------------------------------------------------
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
