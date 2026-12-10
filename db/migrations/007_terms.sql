-- Terms acceptance: which version of the privacy notice a person accepted, and when.
-- Expand-only: three nullable columns on allowed_users, one new function, and enrollment() replaced
-- (its answer carries `termsVersion` once the person accepted a version; it is absent before, so
-- every earlier answer is unchanged and the app asks for acceptance when it is absent or older than
-- the app's TERMS_VERSION).
--
-- A version is a month, `YYYY-MM` (enforced here), so versions compare as text. accept_terms never lowers
-- the stored version (`older_version`), and keeps both the first time the person accepted anything
-- (`terms_first_at`) and the latest (`terms_at`).
--
-- accept_terms(version) is SECURITY DEFINER because `authenticated` can read and write none of
-- allowed_users; it touches only the caller's own row (auth.uid()), never anything the client names.
-- Errors are returned as values, a missing subject raises 42501 like every other function.

alter table allowed_users
  add column terms_version  text check (terms_version is null or terms_version ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  add column terms_at       text,
  add column terms_first_at text;

create function public.accept_terms(version text) returns jsonb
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
  if version is null or version !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_version');
  end if;
  select * into r from public.allowed_users a where a.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if r.removed_at is not null then
    return jsonb_build_object('ok', false, 'error', 'removed');
  end if;
  -- Never lower the version (an old client, a replayed request): the stored one stands.
  if r.terms_version is not null and version < r.terms_version then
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

-- enrollment(): unchanged from 005 except for `termsVersion` in the three states that carry the body.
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
  remap_tables constant text[] := array['sessions', 'schedules', 'schedule_history', 'preferences', 'blocks', 'session_notes', 'session_sets'];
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
