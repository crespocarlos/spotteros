-- Export and delete: what a person may take and what they may erase, as two functions the app calls.
-- Nothing in the schema changes. `delete_my_account` deletes DATA rows (the person's own), it drops
-- no table or column, so this migration is expand-only.
--
-- Both are SECURITY DEFINER (`authenticated` can delete nothing, and cannot read allowed_users,
-- blocks or session_notes), act only on auth.uid(), take no argument that names a person, set
-- search_path = '' and are executable by `authenticated` only.
--
-- The table list is read from the catalog: every table in `public` with a `user_id` column is
-- exported, and anything that is not in the explicit delete order below (a "swept" table) is still
-- deleted, FIRST (so a swept table that references a listed one cannot block the listed deletes), so a
-- table added later cannot be forgotten by either function. The explicit order is for the tables whose
-- order matters (children first); db/tests/export-delete.test.ts checks that every catalog table is
-- exported and deleted, and that no swept table is a parent of a listed one (such a table must be
-- added to the list, in order).
--
-- export_my_data() returns one jsonb document:
--   { exported_at, account: { slug, name, email, enrolled_at, terms_version, terms_at },
--     tables: { <table>: [row, ...], ... } }
-- block_exercises has no user_id (it hangs off blocks), so its rows are added from the person's blocks.
-- `invites` holds the invite the person redeemed (the name the owner gave it and when it was used, never
-- the code hash), so "everything stored about you" is true.
--
-- delete_my_account() returns { ok: true, auth_deleted, auth_error?: { sqlstate, message }, deleted: { <table>: n } }. The data is deleted
-- in ONE transaction (the function call); the auth.users row is deleted last inside an exception block,
-- so when Supabase does not let the function owner delete it the data stays deleted and the answer says
-- `auth_deleted: false`, which the admin `purge` script finishes (docs/runbooks/security.md). Calling it
-- again is safe: it finds nothing to delete and tries the auth row again. `auth_error` carries the real
-- cause when the auth delete was refused. Invites the person redeemed are deleted with them (the row holds
-- the name the owner gave), or, if that ever breaks a constraint, their name is blanked to 'deleted'.

create function public.export_my_data() returns jsonb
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
  select jsonb_build_object('slug', a.slug, 'name', a.name, 'email', a.email, 'enrolled_at', a.enrolled_at,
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
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

create function public.delete_my_account() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me           uuid := (select auth.uid());
  -- Children first; allowed_users and the auth user come last. Any other table with a user_id column is
  -- swept BEFORE these (see the header); a test fails when a swept table is a parent of a listed one.
  ordered      constant text[] := array['session_sets', 'sessions', 'session_notes', 'blocks', 'schedule_history', 'schedules', 'preferences', 'invite_attempts'];
  t            text;
  n            bigint;
  counts       jsonb := '{}'::jsonb;
  auth_deleted boolean := true;
  auth_error   jsonb;
  err_state    text;
  err_msg      text;
  my_email     text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select public.normalise_email(coalesce(u.email, '')) into my_email from auth.users u where u.id = me;

  -- A table added later with a user_id column is not forgotten: swept first.
  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'user_id'
       and c.table_name <> 'allowed_users' and c.table_name <> all (ordered)
       and c.table_name in (select tt.table_name from information_schema.tables tt where tt.table_schema = 'public' and tt.table_type = 'BASE TABLE')
     order by c.table_name
  loop
    execute format('delete from public.%I where user_id = $1', t) using me;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;

  -- block_exercises hangs off blocks (it has no user_id): delete it explicitly, before the blocks.
  delete from public.block_exercises e where e.block_id in (select b.id from public.blocks b where b.user_id = me);
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('block_exercises', n);

  -- session_sets, sessions, session_notes, then the blocks themselves, history, schedule and profile.
  foreach t in array ordered loop
    execute format('delete from public.%I where user_id = $1', t) using me;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;
  -- Failed invite redemptions are also kept by address (a second account on the same mailbox).
  if my_email is not null and my_email <> '' then
    delete from public.invite_attempts x where x.email_key = my_email;
  end if;

  -- The invite the person redeemed holds the name the owner gave it: delete it; if that ever breaks a
  -- constraint, blank the name instead and clear the use.
  begin
    delete from public.invites i where i.used_by = me;
    get diagnostics n = row_count;
  exception when others then
    update public.invites i set name = 'deleted', used_by = null, used_at = null where i.used_by = me;
    get diagnostics n = row_count;
  end;
  counts := counts || jsonb_build_object('invites', n);

  delete from public.allowed_users a where a.user_id = me;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('allowed_users', n);

  -- The sign-in account. If Supabase does not let this function's owner delete it, say why: the data is
  -- already gone and `purge` finishes the job.
  begin
    delete from auth.users u where u.id = me;
  exception when others then
    get stacked diagnostics err_state = returned_sqlstate, err_msg = message_text;
    auth_deleted := false;
    auth_error := jsonb_build_object('sqlstate', err_state, 'message', err_msg);
  end;

  return jsonb_build_object('ok', true, 'auth_deleted', auth_deleted, 'deleted', counts)
    || case when auth_error is null then '{}'::jsonb else jsonb_build_object('auth_error', auth_error) end;
end
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
