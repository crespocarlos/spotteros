-- A thin in-app admin for the person who runs the deployment (docs/admin.md). Expand-only: one new column
-- with a default, one new table, new functions.
--
--   allowed_users.is_admin   false for everybody. Only the owner connection sets it (`scripts/admin/admin.ts
--                            grant|revoke`): `authenticated` holds no grant on allowed_users, so nothing the
--                            Data API can do reaches it, and no function here changes it.
--   admin_actions            what an admin changed: when, who (admin_id, deliberately NOT named user_id, so
--                            delete_my_account() does not sweep an admin's footprint away with their account),
--                            what, and which target. RLS on, no policy, no grant.
--
-- Every admin_* function is SECURITY DEFINER with search_path = '' and starts with require_admin(): a caller
-- who is not an enrolled, not removed admin gets 42501 'forbidden' before anything is read. `anon` and
-- `public` cannot execute any of them; `authenticated` can (the check is inside). is_admin() lets the app
-- decide whether to show the admin entry; it only ever answers about the caller.
--
-- What an admin can do is bounded on purpose: see people (a short id, a name, a state, last session; never
-- an email), see and create and revoke invites (a code is made here and shown once; only its hash is
-- stored; at most 20 created an hour), read the error summary, and remove a person in two steps (a dry run
-- first, which is the default). Removing sets removed_at, exactly like `enroll_user.py remove`: the person
-- is locked out at once and their data stays. An admin cannot remove an admin. Deleting data (`purge`),
-- releasing an account and raw table access stay with the owner's CLIs and Supabase Studio.

alter table public.allowed_users add column is_admin boolean not null default false;

create table public.admin_actions (
  id       bigint generated always as identity primary key,
  at       text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  admin_id uuid not null,
  action   text not null check (action in ('create_invite', 'revoke_invite', 'remove_person')),
  target   text
);
create index idx_admin_actions_at on public.admin_actions (at desc);
alter table public.admin_actions enable row level security;
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.admin_actions from %I', r);
    end if;
  end loop;
end
$$;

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
