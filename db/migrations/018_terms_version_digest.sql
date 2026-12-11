-- Terms version with an optional fingerprint of the operator facts: `YYYY-MM` or `YYYY-MM.<8 hex>`.
--
-- The privacy notice states facts about the deployment (the model company, the host, the backups) that come
-- from the instance config. A build whose facts differ from the template's asks people to accept
-- `<template month>.<digest of the differing facts>`, so changing a fact re-asks everyone without anyone
-- choosing a version. The month alone is still what a build with the template's facts sends.
--
-- approved-destructive: the CHECK on allowed_users.terms_version is replaced by a wider one (a CHECK cannot be altered, only dropped and added); every value the old check accepted is accepted by the new one, so no row and no earlier build is refused.
--
-- accept_terms(version), same signature and grants as 007 (its only earlier definition):
--   - the version must match the new format (`invalid_version` otherwise);
--   - `older_version` only when the MONTH of the submitted version is lower than the month of the stored one
--     (a stale build from before a template bump);
--   - otherwise the submitted version is stored, also when it differs only by the digest or has none.
-- Two consequences, both accepted:
--   - A phone still holding the previous build (which knows months only) and asked there, or a rollback to
--     it, submits the bare month. That overwrites a stored `month.digest`, and the current build then asks
--     that person once more. The previous build itself never asks someone whose stored value is
--     `month.digest` of its own month: it compares as text and `'2026-12.abcdef12' < '2026-12'` is false.
--   - Going back to earlier facts gives the earlier digest again; people who accepted in between are asked
--     once, because the stored value is what they last accepted, not a history.
-- enrollment() and export_my_data() return the stored text as it is and need no change.

alter table allowed_users
  add constraint allowed_users_terms_version_format
  check (terms_version is null or terms_version ~ '^\d{4}-(0[1-9]|1[0-2])(\.[0-9a-f]{8})?$');
alter table allowed_users drop constraint allowed_users_terms_version_check;

create or replace function public.accept_terms(version text) returns jsonb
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
