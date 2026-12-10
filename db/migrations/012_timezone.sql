-- The person's IANA time zone ("Europe/Lisbon"), so the coach starts a block on THEIR calendar day and
-- decides who is due by their date, not the server's. Expand-only: one nullable column (unset means UTC)
-- and one function. The column lives on `preferences`, which the app already reads in full, so the app
-- learns the stored zone from the profile it loads and `enrollment()` is not touched.
--
-- set_timezone(tz) is SECURITY DEFINER (`authenticated` cannot update `preferences`), acts only on
-- auth.uid(), sets search_path = '' and is executable by `authenticated` only. It answers as values:
--   { ok: true, timezone }                     stored (the same zone again is fine)
--   { ok: false, error: 'not_signed_in' | 'invalid' | 'not_found' }
-- `invalid` is a zone that is not in pg_timezone_names (a typo, an abbreviation Postgres does not know,
-- text over 64 characters) or whose name is neither `UTC` nor of the form Area/City (it contains a `/`):
-- the legacy and POSIX names pg_timezone_names also lists ("EST5EDT", "posix/..." aside) are a name Node's
-- ICU may reject, which would silently count the person's days in UTC. `not_found` is a person with no
-- preferences row yet.

alter table public.preferences add column timezone text;

create function public.set_timezone(tz text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  zone   text;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if tz is null or length(tz) > 64 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if tz <> 'UTC' and position('/' in tz) = 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select n.name into zone from pg_catalog.pg_timezone_names n where n.name = tz;
  if zone is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  update public.preferences set timezone = zone where user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'timezone', zone);
end
$$;
revoke all on function public.set_timezone(text) from public, anon;
grant execute on function public.set_timezone(text) to authenticated;
