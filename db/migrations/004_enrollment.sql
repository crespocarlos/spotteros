-- Who is signed in, whether they are on the list, and the first-sign-in bind: the work of
-- netlify/functions/lib/users.js (resolveUser, remap, REMAP_TABLES), lib/auth.js
-- (confirmEmailOwnership) and get-enrollment-state.js, as one function the app calls with
-- supabase.rpc('enrollment').
--
-- The caller is whoever auth.uid() says. The function takes no argument, and every fact it uses
-- (the id, the email address, whether it is confirmed, the provider) is read from auth.uid(),
-- auth.users and auth.identities, never from anything the client sends. It runs as the owner
-- (SECURITY DEFINER) because `authenticated` can read none of allowed_users, auth.users or the
-- tables it moves; `search_path = ''` and schema-qualified names keep it from resolving anything a
-- caller could put in front. EXECUTE is for `authenticated` only.
--
-- Returns jsonb:
--   { state: 'unknown' }                                  not on the list
--   { state: 'removed', name }                            on the list but removed; never bound
--   { state: 'needs_preferences' | 'preferences_holding' | 'active', name, ... }   as get-enrollment-state
--   { error: 'email_not_verified' }                       the row would change and the address is not confirmed
--   { error: 'account_conflict' }                         the row already moved once and is bound to another id
-- and raises 42501 ('not signed in') when there is no subject, or no auth user behind it.
--
-- Nothing is written in any refused case. The bind and the remap are one transaction: an error in
-- any table (a duplicate preferences row for the new id, say) aborts the call and leaves every table
-- as it was.

create function public.enrollment() returns jsonb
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
  remap_tables constant text[] := array['sessions', 'schedules', 'schedule_history', 'preferences', 'blocks', 'session_notes'];
  t            text;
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

  -- ---- the state body (get-enrollment-state) ----
  select * into pref from public.preferences p where p.user_id = me;
  if not found then
    return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, ''));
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

  body := jsonb_build_object('state', 'active', 'name', nullif(r.name, ''));
  if incomplete or outdated then body := body || jsonb_build_object('incompletePreferences', true); end if;
  if incomplete then body := body || jsonb_build_object('profileIncomplete', true); end if;
  if outdated then body := body || jsonb_build_object('equipmentOutdated', true); end if;

  if pref.onboarding_complete = 0 and pref.submitted_at is null and not has_sched then
    return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, ''));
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
    return jsonb_build_object('state', 'preferences_holding', 'name', nullif(r.name, ''), 'holdingSubState', hold);
  elsif pref.onboarding_complete = 1 and has_sched then
    return body;
  end if;

  -- A data anomaly: treat it as needs_preferences.
  return jsonb_build_object('state', 'needs_preferences', 'name', nullif(r.name, ''));
end
$$;

revoke all on function public.enrollment() from public, anon;
grant execute on function public.enrollment() to authenticated;
