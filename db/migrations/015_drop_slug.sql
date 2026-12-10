-- Drop the name-derived slug; `allowed_users.id` is the key (contract half of 014).
-- approved-destructive: slug was a text primary key built from a person's name. 014 added the uuid id and
-- every reader (CLIs, coach, alerts, scripts) moved to it and ran in production for the soak period; the
-- slug columns of allowed_users and preferences are now read by nothing. The rollback is the 014 shape
-- plus a restore of the dropped columns from a backup (they held only name-derived text).
--
-- Rollback recipe (the columns held name-derived text only): re-add `slug text` to both tables, fill it
-- from a copy taken before this ran (a one-off select of allowed_users(id, slug) and preferences(user_id,
-- slug), or a restore of the weekly backup), and re-create the 013/003/008/009 function bodies.
--
-- The four functions that touched slug are recreated without it (create or replace keeps their grants):
-- enrollment() (013 body), save_profile() (003), redeem_invite() (008: no slug candidate loop, the reply
-- no longer carries one) and export_my_data() (009: the account block carries id instead of slug).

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
  remap_tables constant text[] := array['sessions', 'schedules', 'schedule_history', 'preferences', 'blocks', 'session_notes', 'session_sets', 'exercise_feedback', 'exercise_exclusions', 'schedule_swaps'];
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
     order by a.id limit 1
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
      update public.allowed_users set user_id = me where id = r.id and user_id is null;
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
        update public.allowed_users set user_id = me where id = r.id and user_id is null;
      else
        update public.allowed_users set user_id = me, previous_user_id = old_id
         where id = r.id and user_id = old_id and previous_user_id is null;
      end if;
      set constraints all immediate;
    end if;
  end if;

  -- An empty profile row for the person who just bound; a bound person already has (or lacks) theirs.
  if r.user_id is distinct from me then
    insert into public.preferences (user_id) values (me) on conflict do nothing;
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

create or replace function public.save_profile(mode text, profile jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me         uuid := (select auth.uid());
  who        record;
  checked    jsonb;
  p          jsonb;
  stamp      text := to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS');
  eq_json    text;
  avoid_json text;
  inj_json   text;
  catalog_size int;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select a.removed_at into who from public.allowed_users a where a.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if who.removed_at is not null then
    return jsonb_build_object('ok', false, 'error', 'removed');
  end if;

  if mode is null or mode not in ('submit', 'update', 'resubmit') then
    return jsonb_build_object('ok', false, 'error', 'invalid_mode');
  end if;

  checked := public.validate_profile(profile);
  if not (checked ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'error', 'invalid_profile', 'fields', checked -> 'errors');
  end if;
  p := checked -> 'profile';

  -- JSON.stringify(list): no spaces, so the stored text is the same bytes the functions wrote.
  select '[' || coalesce(string_agg(to_jsonb(x.item)::text, ',' order by x.n), '') || ']'
    into eq_json from jsonb_array_elements_text(p -> 'equipment') with ordinality as x(item, n);
  select '[' || coalesce(string_agg(to_jsonb(x.item)::text, ',' order by x.n), '') || ']'
    into avoid_json from jsonb_array_elements_text(p -> 'avoid_equipment') with ordinality as x(item, n);
  select '[' || coalesce(string_agg(to_jsonb(x.item)::text, ',' order by x.n), '') || ']'
    into inj_json from jsonb_array_elements_text(p -> 'injuries') with ordinality as x(item, n);
  select count(*)::int into catalog_size from public.equipment_catalog;

  if mode = 'resubmit' then
    update public.preferences set
      experience = p ->> 'experience',
      goal = p ->> 'goal',
      days_min = (p ->> 'days_min')::int,
      days_max = (p ->> 'days_max')::int,
      session_minutes = (p ->> 'session_minutes')::int,
      equipment_json = eq_json,
      avoid_equipment_json = avoid_json,
      injuries_json = inj_json,
      injury_note = p ->> 'injury_note',
      avoid_note = p ->> 'avoid_note',
      favourites_note = p ->> 'favourites_note',
      remarks = p ->> 'remarks',
      equipment_catalog_size = catalog_size,
      onboarding_complete = 1,
      submitted_at = stamp,
      resubmit_count = least(resubmit_count + 1, 1),
      updated_at = stamp
    where user_id = me;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
    return jsonb_build_object('ok', true);
  end if;

  insert into public.preferences as pr (
    user_id, experience, goal, days_min, days_max, session_minutes, equipment_json,
    avoid_equipment_json, injuries_json, injury_note, avoid_note, favourites_note, remarks,
    equipment_catalog_size, onboarding_complete, submitted_at, updated_at)
  values (
    me, p ->> 'experience', p ->> 'goal', (p ->> 'days_min')::int, (p ->> 'days_max')::int,
    (p ->> 'session_minutes')::int, eq_json, avoid_json, inj_json, p ->> 'injury_note',
    p ->> 'avoid_note', p ->> 'favourites_note', p ->> 'remarks', catalog_size, 1, stamp, stamp)
  on conflict (user_id) do update set
    experience = excluded.experience,
    goal = excluded.goal,
    days_min = excluded.days_min,
    days_max = excluded.days_max,
    session_minutes = excluded.session_minutes,
    equipment_json = excluded.equipment_json,
    avoid_equipment_json = excluded.avoid_equipment_json,
    injuries_json = excluded.injuries_json,
    injury_note = excluded.injury_note,
    avoid_note = excluded.avoid_note,
    favourites_note = excluded.favourites_note,
    remarks = excluded.remarks,
    equipment_catalog_size = excluded.equipment_catalog_size,
    onboarding_complete = 1,
    submitted_at = case when mode = 'update' then coalesce(pr.submitted_at, stamp) else stamp end,
    updated_at = stamp;

  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.redeem_invite(code text) returns jsonb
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

  insert into public.allowed_users (name, email, user_id) values (btrim(inv.name), email_n, me);
  insert into public.preferences (user_id) values (me) on conflict do nothing;
  return jsonb_build_object('ok', true, 'name', btrim(inv.name));
end
$$;

create or replace function public.export_my_data() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  acct   jsonb;
  tables jsonb := '{}'::jsonb;
  t      text;
  rows_j jsonb;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'enrolled_at', a.enrolled_at,
                            'terms_version', a.terms_version, 'terms_at', a.terms_at)
    into acct from public.allowed_users a where a.user_id = me;

  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'user_id' and c.table_name <> 'allowed_users'
       and c.table_name in (select tt.table_name from information_schema.tables tt where tt.table_schema = 'public' and tt.table_type = 'BASE TABLE')
     order by c.table_name
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.user_id = $1', t) into rows_j using me;
    tables := tables || jsonb_build_object(t, rows_j);
  end loop;
  select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into rows_j
    from public.block_exercises e where e.block_id in (select b.id from public.blocks b where b.user_id = me);
  tables := tables || jsonb_build_object('block_exercises', rows_j);
  select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'used_at', i.used_at)), '[]'::jsonb) into rows_j
    from public.invites i where i.used_by = me;
  tables := tables || jsonb_build_object('invites', rows_j);

  return jsonb_build_object(
    'exported_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'account', coalesce(acct, 'null'::jsonb),
    'tables', tables);
end
$$;

-- The uuid becomes the key. The unique index 014 built is promoted, so nothing is rebuilt or locked longer.
alter table public.allowed_users drop constraint allowed_users_pkey;
alter table public.allowed_users add constraint allowed_users_pkey primary key using index allowed_users_id_key;
alter table public.allowed_users drop column slug;
alter table public.preferences drop column slug;
