-- Error reports from the app: what broke, where and in which build, so the owner can see a crash
-- nobody mentioned. A person can write one row only through report_error(); there is no policy and no
-- grant on the table, so the Data API can neither read nor write it. Expand-only: a new table and a
-- new function.
--
-- What is stored is bounded and carries no free text from the person: the route is the hash route
-- ("#/plan"; anything that is not `#/` followed by lowercase letters and slashes is stored as "#/other",
-- so a fragment with a token or a query can never land here), the message and the short stack come from
-- the code that failed (the app keeps only the error's kind and a blanked 80-character start for the
-- global handlers), the build id is the deploy's commit. The server cannot know that, so it also bounds
-- the lengths (route 200, message 300, stack 1000, build 64 characters, the whole payload 4096 bytes).
--
-- A report with the same message (its `fingerprint`, md5) as one the same person already sent in the
-- last 24 hours does not add a row: it raises `count` and moves `last_seen`, so one error in a loop cannot
-- fill the day. The cap is 20 DISTINCT fingerprints per person in the last 24 hours (by last_seen), the
-- rest are refused with an answer, not an error. The count runs under a per-person advisory lock, so
-- two reports at the same moment cannot both pass at 19.
--
-- Retention: every call deletes the caller's rows whose last_seen is older than 90 days (the privacy
-- notice says so). A person who never reports again keeps their old rows until they delete the account
-- (delete_my_account sweeps the table) or the owner prunes them: acceptable for a small closed group.
--
-- report_error(payload jsonb) returns { ok: true } or { ok: false, error } with error one of
-- not_signed_in, not_enrolled, invalid, rate_limited. It is SECURITY DEFINER (the table has no
-- grants), sets search_path = '', and only `authenticated` may run it. The table has a user_id column,
-- so export_my_data() lists it and delete_my_account() sweeps it (migration 009 reads the catalog).

create table public.client_errors (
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
alter table public.client_errors enable row level security;
create index idx_client_errors_user on public.client_errors (user_id, last_seen desc);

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
