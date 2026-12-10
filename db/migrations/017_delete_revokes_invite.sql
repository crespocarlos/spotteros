-- delete_my_account(): the fallback for an invite row that cannot be deleted no longer reopens the code.
--
-- 009 deletes the invite the person redeemed and, when the delete breaks a constraint, blanked the row
-- with `used_by = null, used_at = null`. redeem_invite() accepts a code whose used_at and revoked_at are
-- null and whose expires_at is in the future, so an unexpired code became redeemable again by anyone who
-- held it. The fallback now keeps used_at and sets revoked_at (the same TEXT stamp format as every other
-- timestamp; an earlier revoked_at is kept), and still blanks the name and clears used_by. The normal
-- path is unchanged: the row is deleted, its code hash with it, so the code matches nothing.
--
-- Nothing else in the function changes (body of 009). No schema change: expand-only. SECURITY DEFINER,
-- search_path = '', executable by `authenticated` only, as before.

create or replace function public.delete_my_account() returns jsonb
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
  stamp        constant text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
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

  -- The invite the person redeemed holds the name the owner gave it: delete it (the code hash goes with
  -- the row, so the code matches nothing). If that ever breaks a constraint, blank the name, clear who
  -- used it and REVOKE it: used_at stays and revoked_at is set, so the code stays spent.
  begin
    delete from public.invites i where i.used_by = me;
    get diagnostics n = row_count;
  exception when others then
    update public.invites i set name = 'deleted', used_by = null, revoked_at = coalesce(i.revoked_at, stamp) where i.used_by = me;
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
