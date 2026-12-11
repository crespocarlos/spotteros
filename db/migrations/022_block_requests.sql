-- Ask for a new block: a person replaces their current block before it ends, within a budget.
--
-- The app has no server and never runs the coach, so a request is a mark that the next scheduled coach run reads:
-- the daily `coach:run --all-expired`, or the half-hourly `--new-only` when COACH_FIRST_BLOCK_RUN is on. Both count a
-- person with an open request as due (coach/history/due.ts).
--
-- Where it lives:
--   preferences.block_request_at / block_request_reason   the open request (at most one per person: one row).
--     Read by the app through the row's existing select policy; written only by request_new_block() below and
--     cleared by the coach's save (coach/run/persist.ts), in the same transaction as the new block.
--   blocks.requested_at / request_reason   on the block that fulfilled a request: when it was asked and why. The
--     budget counts these rows. Owner-only like the rest of `blocks`.
-- Both tables already follow the person (enrollment() remaps them), are exported (export_my_data) and deleted with
-- the account (delete_my_account), so no function there changes.
--
-- The reason is a short code, never free text: free text would be new personal data sent to the model.

alter table preferences add column block_request_at text;
alter table preferences add column block_request_reason text
  check (block_request_reason is null or block_request_reason in ('too_hard', 'too_easy', 'wrong_equipment', 'other'));

alter table blocks add column requested_at text;
alter table blocks add column request_reason text
  check (request_reason is null or request_reason in ('too_hard', 'too_easy', 'wrong_equipment', 'other'));

-- ---------------------------------------------------------------------------
-- block_request_limit(): how many requests may be fulfilled in 30 days, the one place the number lives. Internal:
-- nobody can execute it; the two functions below call it as its owner. The app words the limit from the status.
-- ---------------------------------------------------------------------------
create function public.block_request_limit() returns integer
language sql immutable
set search_path = ''
as $$ select 2 $$;
revoke all on function public.block_request_limit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- block_request_status(): { ok: true, open, requested_at, reason, left, limit } for the caller, or { ok: false,
-- error: 'not_signed_in' | 'not_enrolled' | 'removed' }. `left` is how many more requests the 30-day budget allows:
-- `limit` (block_request_limit()) less the blocks that fulfilled a request in the last 30 days, less the open one.
-- Read only.
-- ---------------------------------------------------------------------------
create function public.block_request_status() returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me      uuid := (select auth.uid());
  lim     constant integer := public.block_request_limit();
  since   text := to_char((now() - interval '30 days') at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS');
  removed text;
  pref    record;
  used    integer;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  select a.removed_at into removed from public.allowed_users a where a.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if removed is not null then
    return jsonb_build_object('ok', false, 'error', 'removed');
  end if;
  select p.block_request_at, p.block_request_reason into pref from public.preferences p where p.user_id = me;
  select count(*)::int into used from public.blocks b where b.user_id = me and b.requested_at is not null and b.created_at >= since;
  return jsonb_build_object(
    'ok', true,
    'open', pref.block_request_at is not null,
    'requested_at', pref.block_request_at,
    'reason', pref.block_request_reason,
    'left', greatest(lim - used - (case when pref.block_request_at is not null then 1 else 0 end), 0),
    'limit', lim
  );
end
$$;
revoke all on function public.block_request_status() from public, anon;
grant execute on function public.block_request_status() to authenticated;

-- ---------------------------------------------------------------------------
-- request_new_block(reason): record that the caller wants their current block replaced. `reason` is null or one of
-- too_hard, too_easy, wrong_equipment, other. Returns { ok: true, left } (requests left after this one), or
-- { ok: false, error } with:
--   not_signed_in, not_enrolled, removed   who is asking
--   invalid                                a reason outside the list
--   no_block                               no current block yet (the first one is still on its way)
--   already_requested                      a request is open: the next run fulfils it
--   limit_reached                          block_request_limit() requests were fulfilled in the last 30 days
-- Nothing is written on a refusal. The preferences row is locked, so two calls at once cannot both pass.
-- ---------------------------------------------------------------------------
create function public.request_new_block(reason text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me      uuid := (select auth.uid());
  lim     constant integer := public.block_request_limit();
  since   text := to_char((now() - interval '30 days') at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS');
  removed text;
  pref    record;
  used    integer;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  select a.removed_at into removed from public.allowed_users a where a.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if removed is not null then
    return jsonb_build_object('ok', false, 'error', 'removed');
  end if;
  if reason is not null and reason not in ('too_hard', 'too_easy', 'wrong_equipment', 'other') then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select p.block_request_at into pref from public.preferences p where p.user_id = me for update;
  if not found or not exists (select 1 from public.schedules s where s.user_id = me) then
    return jsonb_build_object('ok', false, 'error', 'no_block');
  end if;
  if pref.block_request_at is not null then
    return jsonb_build_object('ok', false, 'error', 'already_requested');
  end if;
  select count(*)::int into used from public.blocks b where b.user_id = me and b.requested_at is not null and b.created_at >= since;
  if used >= lim then
    return jsonb_build_object('ok', false, 'error', 'limit_reached');
  end if;
  update public.preferences
     set block_request_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
         block_request_reason = reason
   where user_id = me;
  return jsonb_build_object('ok', true, 'left', lim - used - 1);
end
$$;
revoke all on function public.request_new_block(text) from public, anon;
grant execute on function public.request_new_block(text) to authenticated;
