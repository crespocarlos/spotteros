-- Server-side bounds for a person using the Data API directly (the app's own writes already respect
-- them): text lengths, the size of the exercise-end map, durations and how many sessions a day.
-- Expand-only: the CHECKs are NOT VALID (the history that exists is not rescanned, every new or
-- updated row is checked) and the trigger acts only on new rows from `anon` and `authenticated`; the
-- owner connection (scripts, backfills) is not limited.
--
--   workout, day        at most 200 characters
--   exercise_end_at     at most 8192 bytes
--   exercises_done     at most 8192 bytes
--   started_at         at most 40 characters
--   duration_seconds    clamped to 24 hours (86400) on insert, not rejected: a workout left running
--                       overnight still saves
--   sessions            at most 20 a day per person (the last 24 hours, by the server clock). A retry
--                       of a session that already exists (the same client_id) is not counted: it must
--                       still answer `created: false`, and a BEFORE trigger runs before ON CONFLICT.
--                       The count runs under a per-person advisory lock (pg_advisory_xact_lock), so two
--                       inserts at the same moment cannot both pass at 19.

alter table sessions add constraint sessions_workout_length check (length(workout) <= 200) not valid;
alter table sessions add constraint sessions_day_length check (length(day) <= 200) not valid;
alter table sessions add constraint sessions_exercise_end_at_size check (exercise_end_at is null or octet_length(exercise_end_at) <= 8192) not valid;
alter table sessions add constraint sessions_exercises_done_size check (exercises_done is null or octet_length(exercises_done) <= 8192) not valid;
alter table sessions add constraint sessions_started_at_length check (started_at is null or length(started_at) <= 40) not valid;

create or replace function public.sessions_before_insert() returns trigger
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
