-- The unit a person reads and types weights in: kilograms (the default) or pounds.
--
-- Storage does not change: every set is still `session_sets.weight_kg`, and the coach and the statistics stay in
-- kilograms. The app converts at display and converts a weight typed in pounds back to kilograms before it saves.
-- The choice belongs to the person, not the device, so it lives on their `preferences` row. It is written only by
-- set_weight_unit() below (not by save_profile, which would restart the holding timer and needs the whole
-- profile) and read with the row's existing select policy. export_my_data() carries it with the rest of the row.

alter table preferences add column weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lb'));

-- ---------------------------------------------------------------------------
-- set_weight_unit(unit): { ok: true, weight_unit } or { ok: false, error: 'not_signed_in' | 'not_enrolled' |
-- 'invalid' | 'not_found' }. `invalid` is anything but 'kg' or 'lb'. `not_found` is a person with no preferences
-- row yet (enrollment() makes it on first sign-in).
-- ---------------------------------------------------------------------------
create function public.set_weight_unit(unit text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if not public.is_enrolled() then
    return jsonb_build_object('ok', false, 'error', 'not_enrolled');
  end if;
  if unit is null or unit not in ('kg', 'lb') then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  update public.preferences set weight_unit = unit where user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'weight_unit', unit);
end
$$;
revoke all on function public.set_weight_unit(text) from public, anon;
grant execute on function public.set_weight_unit(text) to authenticated;
