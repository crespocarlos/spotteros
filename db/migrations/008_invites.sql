-- Invites: a friend is let in with a one-use code instead of the owner typing SQL.
--
--   invites          code_hash (sha256 hex of the normalised code, never the code), name, created_at,
--                    expires_at, used_at, used_by, revoked_at. RLS on, no policy, no grant: only the
--                    owner connection (the `invite` CLI) and redeem_invite() touch it.
--   invite_attempts  one row per FAILED redemption (who, the normalised address, when): the limits count
--                    them. RLS on, no policy, no grant. It has a user_id column but it is a rate-limit
--                    log, not the person's data to move: enrollment() does not remap it, and
--                    delete_my_account() removes the person's rows (by id and by address).
--   normalise_email  the key the limit counts by: lower case, trimmed, '+tag' removed from the local
--                    part, and for gmail.com / googlemail.com the dots too. A throwaway account on the
--                    same mailbox ("a.b+1@gmail.com", "ab+2@googlemail.com") shares one budget. Internal
--                    (no grant).
-- (Timestamps are TEXT like everywhere else: ISO 8601 UTC with milliseconds and a Z, which compare
-- correctly as text.)
--
-- redeem_invite(code) is SECURITY DEFINER, `authenticated` only, search_path = ''. It answers with a
-- value, never an exception, for every refusal, so that a failed attempt is counted (a raised error
-- would roll the count back):
--   { ok: true, name, slug }
--   { ok: false, error: 'invalid_code' }          unknown, used, expired or revoked: one answer, so a guess learns nothing
--   { ok: false, error: 'too_many_attempts' }     5 failed attempts in the last hour by this person (id) OR this
--                                                 normalised address; `invite.ts reset-attempts` clears an address
--                                                 The all-people count is ALERT-ONLY: at 500 failures an hour a
--                                                 WARNING is logged, nobody is refused (a global refusal would let
--                                                 a stranger lock every invitee out with throwaway accounts).
--                                                 Account creation itself is bounded in the Supabase dashboard
--                                                 (docs/runbooks/security.md).
--   { ok: false, error: 'already_enrolled' }      the person (or their address) already has a row; nothing changes
--   { ok: false, error: 'removed' }               that row was removed; nothing changes
--   { ok: false, error: 'email_not_verified' }    the address is not confirmed; nothing is consumed
-- and raises 42501 ('not signed in') without a subject, like enrollment().
--
-- The code is consumed with one `update ... where used_at is null and expires_at > now() returning`, so
-- two calls with the same code cannot both succeed. The allowed_users row is made from the person's
-- CONFIRMED address (normalised like enrollment(): trimmed, lower case) and bound to them at once; the
-- empty preferences row is made too, so enrollment() answers `needs_preferences` and the app lands on
-- onboarding. A failure after the code was consumed (a slug race that cannot be retried) raises and the
-- whole call, the consumption included, is rolled back.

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

create table invite_attempts (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  email_key text not null,
  at      text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
create index idx_invite_attempts_user on invite_attempts (user_id, at desc);
create index idx_invite_attempts_email on invite_attempts (email_key, at desc);
create index idx_invite_attempts_at on invite_attempts (at desc);

alter table invites enable row level security;
alter table invite_attempts enable row level security;
-- anon and authenticated receive grants on new tables by default on Supabase: take them away.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.invites, public.invite_attempts from %I', r);
    end if;
  end loop;
end
$$;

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
  base     text;
  candidate text;
  n        int := 1;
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

  -- A unique slug: the name in lower case ASCII, then -2, -3, ... on a collision.
  base := btrim(regexp_replace(lower(inv.name), '[^a-z0-9]+', '-', 'g'), '-');
  base := left(case when base = '' then 'friend' else base end, 30);
  candidate := base;
  while exists (select 1 from public.allowed_users a where a.slug = candidate) loop
    n := n + 1;
    candidate := base || '-' || n;
    if n > 1000 then
      raise exception 'could not find a free slug' using errcode = '23505';
    end if;
  end loop;

  insert into public.allowed_users (slug, name, email, user_id) values (candidate, btrim(inv.name), email_n, me);
  insert into public.preferences (user_id, slug) values (me, candidate) on conflict do nothing;
  return jsonb_build_object('ok', true, 'name', btrim(inv.name), 'slug', candidate);
end
$$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;
