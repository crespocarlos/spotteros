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

-- One row per reserved address. RLS on, no policy, no grant: only reserve_invite, the hook and the
-- triggers below touch it. The address is stored trimmed and lower case. Retention: the rows of an invite
-- are deleted when it is used or revoked (redeem_invite consumes it; invites_close_reservations), a
-- person's row when their allowed_users row is deleted (delete_my_account, purge), and the rest by the
-- next reserve_invite call once their invite has expired. Until then they stay, expired or not, so the cap
-- of five per invite holds for its whole life. The row goes with its invite (cascade).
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
-- an account. It answers with a value, never an exception:
--   { ok: true }                                  the address is reserved for one hour (a repeat renews it)
--   { ok: false, error: 'invalid_code' }          unknown, used, expired or revoked: one answer, as redeem_invite
--   { ok: false, error: 'too_many_attempts' }     the invite already reserved five other addresses: at most
--                                                 five addresses per code in total while it is open, live or
--                                                 expired (a typo, a second mailbox; not a crowd)
--   { ok: false, error: 'invalid_email' }         the address has no '@' or is longer than 320 characters
-- No attempt is logged and no per-address limit applies: a 128-bit code cannot be guessed, and a limit keyed
-- on an address a stranger can type would let them lock that address out. An anonymous call writes only a
-- reservation for a VALID code, plus the cleanup of reservations that can no longer let anyone in. It never
-- touches invite_attempts or the budget redeem_invite counts.
-- ---------------------------------------------------------------------------
create function public.reserve_invite(code text, email text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  email_n  text := lower(btrim(coalesce(email, '')));
  norm     text;
  hash     text;
  inv_id   bigint;
  stamp    text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  in_hour  text := to_char((now() at time zone 'utc') + interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if position('@' in email_n) < 2 or length(email_n) > 320 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;

  -- 32 hex characters (128 bits), with or without spaces and dashes, any case. Checked, not consumed.
  norm := lower(regexp_replace(coalesce(code, ''), '[\s-]', '', 'g'));
  if norm !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  hash := encode(sha256(convert_to(norm, 'UTF8')), 'hex');
  select i.id into inv_id from public.invites i
   where i.code_hash = hash and i.used_at is null and i.revoked_at is null and i.expires_at > stamp;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  -- Opportunistic cleanup, no cron: reservations whose invite has expired (used and revoked ones are
  -- deleted by invites_close_reservations). Those of an open invite stay, expired or not, so the cap below
  -- holds for the invite's whole life; there are at most five of them.
  delete from public.invite_reservations r using public.invites i
   where i.id = r.invite_id and (i.expires_at <= stamp or i.used_at is not null or i.revoked_at is not null);

  -- At most five addresses per code in total while it is open, live or expired.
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
  -- The message is a contract with the app: it must equal INVITE_REQUIRED_MESSAGE in lib/auth/inviteOnly.ts
  -- (the app maps it to `invite_required`); db/tests/invites.test.ts checks it.
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This app is invite-only: enter your invite code first'));
end
$$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Retention. Triggers instead of replacing redeem_invite and delete_my_account (000): one statement each,
-- and every writer is covered (the functions, the admin functions and the owner's scripts).
--   invites_close_reservations      an invite that is used (redeem_invite) or revoked drops its reservations
--   allowed_users_drop_reservation  a deleted person (delete_my_account, purge) drops the one for their address
-- ---------------------------------------------------------------------------
create function public.invites_close_reservations() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.invite_reservations r where r.invite_id = new.id;
  return null;
end
$$;
revoke all on function public.invites_close_reservations() from public, anon, authenticated;
create trigger invites_close_reservations after update on invites
  for each row when (new.used_at is not null or new.revoked_at is not null)
  execute function public.invites_close_reservations();

create function public.allowed_users_drop_reservation() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.invite_reservations r where r.email = lower(btrim(old.email));
  return null;
end
$$;
revoke all on function public.allowed_users_drop_reservation() from public, anon, authenticated;
create trigger allowed_users_drop_reservation after delete on allowed_users
  for each row execute function public.allowed_users_drop_reservation();

-- supabase_auth_admin exists on Supabase (and in the test stub); a plain Postgres without it skips this.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
  end if;
end
$$;
