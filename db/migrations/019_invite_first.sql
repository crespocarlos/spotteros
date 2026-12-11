-- Invite first: the invite is checked BEFORE a Supabase account is created.
--
-- Until now sign-up was open: anyone holding the public anon key could create auth users (spending the
-- OTP email quota) and the invite was checked only after the account existed. Now:
--   1. The sign-in screen sends the code and the address to reserve_invite(code, email) (anon may call it).
--      A valid code reserves the lowercased address for one hour. The code is NOT consumed.
--   2. Supabase calls hook_before_user_created(event) before it creates a user (the "Before User Created"
--      auth hook, switched on by the owner in the dashboard). It allows an address that has a live
--      allowed_users row or an unexpired reservation, and rejects any other.
--   3. After sign-in, redeem_invite(code) consumes the code and creates the allowed_users row, as before.
-- Until the owner switches the hook on, sign-up stays open as it was (docs/runbooks/launch.md).

-- One row per address with a live reservation. RLS on, no policy, no grant: only reserve_invite and the
-- hook touch it. The address is stored trimmed and lower case. An expired row is deleted by the next
-- reserve_invite call; the row goes with its invite.
create table invite_reservations (
  id         bigint generated always as identity primary key,
  email      text not null unique check (email = lower(btrim(email)) and length(email) <= 320),
  invite_id  bigint not null references invites (id) on delete cascade,
  expires_at text not null check (expires_at ~ '^\d{4}-\d\d-\d\dT'),
  created_at text not null default to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
create index idx_invite_reservations_invite on invite_reservations (invite_id);
alter table invite_reservations enable row level security;

-- ---------------------------------------------------------------------------
-- reserve_invite(code, email): the one function `anon` may execute, because it runs before the person has
-- an account. It answers with a value, never an exception, so a failed attempt is counted:
--   { ok: true }                                  the address is reserved for one hour (a repeat renews it)
--   { ok: false, error: 'invalid_code' }          unknown, used, expired or revoked: one answer, as redeem_invite
--   { ok: false, error: 'too_many_attempts' }     5 failed attempts in the last hour for this normalised
--                                                 address (the same invite_attempts budget redeem_invite counts),
--                                                 or the invite already holds 5 live reservations
--   { ok: false, error: 'invalid_email' }         the address has no '@' or is longer than 320 characters
-- A failure made without a session is logged with the nil uuid as user_id (invite_attempts.user_id is
-- NOT NULL); the limit counts it by address. The all-people count is alert-only, as in redeem_invite.
-- ---------------------------------------------------------------------------
create function public.reserve_invite(code text, email text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me       uuid := coalesce((select auth.uid()), '00000000-0000-0000-0000-000000000000'::uuid);
  email_n  text := lower(btrim(coalesce(email, '')));
  key      text;
  norm     text;
  hash     text;
  inv_id   bigint;
  stamp    text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  hour_ago text := to_char((now() at time zone 'utc') - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  day_ago  text := to_char((now() at time zone 'utc') - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  in_hour  text := to_char((now() at time zone 'utc') + interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if position('@' in email_n) < 2 or length(email_n) > 320 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;

  -- Opportunistic cleanup: no cron.
  delete from public.invite_reservations r where r.expires_at <= stamp;
  delete from public.invite_attempts x where x.at < day_ago;

  -- Limits first, so a correct code is refused too while the address is locked out.
  key := public.normalise_email(email_n);
  if (select count(*) from public.invite_attempts x where x.email_key = key and x.at > hour_ago) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;

  -- 32 hex characters (128 bits), with or without spaces and dashes, any case. Checked, not consumed.
  norm := lower(regexp_replace(coalesce(code, ''), '[\s-]', '', 'g'));
  hash := encode(sha256(convert_to(norm, 'UTF8')), 'hex');
  select i.id into inv_id from public.invites i
   where i.code_hash = hash and i.used_at is null and i.revoked_at is null and i.expires_at > stamp;
  if not found or norm !~ '^[0-9a-f]{32}$' then
    insert into public.invite_attempts (user_id, email_key) values (me, key);
    if (select count(*) from public.invite_attempts x where x.at > hour_ago) >= 500 then
      raise warning 'invite_attempts: % failed redemptions in the last hour', (select count(*) from public.invite_attempts x where x.at > hour_ago);
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  -- One code opens the door for a few addresses at most (a typo, a second mailbox), not for a crowd.
  if (select count(*) from public.invite_reservations r where r.invite_id = inv_id and r.email <> email_n) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;

  insert into public.invite_reservations (email, invite_id, expires_at) values (email_n, inv_id, in_hour)
  on conflict on constraint invite_reservations_email_key do update set invite_id = excluded.invite_id, expires_at = excluded.expires_at, created_at = stamp;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.reserve_invite(text, text) from public, anon, authenticated;
grant execute on function public.reserve_invite(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- hook_before_user_created(event): the Supabase "Before User Created" auth hook. The event carries the user
-- about to be created (`user.email`); `{}` lets the sign-up go on, `{ error: { http_code, message } }` stops
-- it and the message reaches the app. It runs only for a NEW user: an existing account signs in without it.
-- Allowed: an address with an allowed_users row that is not removed (people enrolled by hand), or with an
-- unexpired reservation whose invite is still open (not used, revoked or expired since). Executable by
-- supabase_auth_admin only.
-- ---------------------------------------------------------------------------
create function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  email_n text := lower(btrim(coalesce(event #>> '{user,email}', '')));
  stamp   text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if email_n <> '' and (
       exists (select 1 from public.allowed_users a where lower(btrim(a.email)) = email_n and a.removed_at is null)
       or exists (select 1 from public.invite_reservations r join public.invites i on i.id = r.invite_id
                   where r.email = email_n and r.expires_at > stamp
                     and i.used_at is null and i.revoked_at is null and i.expires_at > stamp)
     ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This app is invite-only: enter your invite code first'));
end
$$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;

-- supabase_auth_admin exists on Supabase (and in the test stub); a plain Postgres without it skips this.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
  end if;
end
$$;
