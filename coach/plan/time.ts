import { SETUP_SECONDS, WORK_SECONDS } from '../config.ts';
import type { Slot } from '../types.ts';

const MIN_TRIMMED_SETS = 2;

export function slotMinutes(slot: Pick<Slot, 'role' | 'sets' | 'restSeconds'>): number {
  return (slot.sets * (WORK_SECONDS[slot.role] + slot.restSeconds) + SETUP_SECONDS) / 60;
}

export function estimateMinutes(slots: readonly Slot[]): number {
  return slots.reduce((total, s) => total + slotMinutes(s), 0);
}

function renumber(slots: Slot[]): Slot[] {
  return slots.map((s, i) => ({ ...s, slot: i }));
}

/**
 * Trim a day to `budgetMinutes`, stopping as soon as it fits: one set off isolation
 * slots, then off accessory slots (never below 2 sets), then drop isolation slots,
 * then accessory slots. Lowest priority (last in the day) goes first. main, secondary
 * and core slots are never touched. Pure: returns new slots numbered from 0.
 */
export function trimToBudget(slots: readonly Slot[], budgetMinutes: number): Slot[] {
  let work = slots.map((s) => ({ ...s }));
  const fits = () => estimateMinutes(work) <= budgetMinutes + 1e-9;

  for (const role of ['isolation', 'accessory'] as const) {
    let changed = true;
    while (!fits() && changed) {
      changed = false;
      for (let i = work.length - 1; i >= 0 && !fits(); i--) {
        const s = work[i];
        if (s && s.role === role && s.sets > MIN_TRIMMED_SETS) {
          s.sets -= 1;
          changed = true;
        }
      }
    }
  }
  for (const role of ['isolation', 'accessory'] as const) {
    for (let i = work.length - 1; i >= 0 && !fits(); i--) {
      if (work[i]?.role === role) work = work.filter((_, j) => j !== i);
    }
  }
  return renumber(work);
}
