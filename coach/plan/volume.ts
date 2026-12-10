import type { BandGroup } from '../config.ts';
import { BAND_GROUPS, GROUP_MUSCLES } from '../config.ts';
import type { Band, PatternMuscles, PlanDay } from '../types.ts';

/** Hard sets per muscle in a build week: primary 1 per set, secondary 0.5. */
export function weeklyVolume(days: readonly PlanDay[], muscles: Record<string, PatternMuscles>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const day of days) {
    for (const slot of day.slots) {
      const m = muscles[slot.pattern];
      if (!m) continue;
      out[m.primary] = (out[m.primary] ?? 0) + slot.sets;
      for (const s of m.secondary) out[s] = (out[s] ?? 0) + slot.sets * 0.5;
    }
  }
  return out;
}

export { GROUP_MUSCLES } from '../config.ts';

export function groupVolume(volume: Record<string, number>): Record<BandGroup, number> {
  const out = {} as Record<BandGroup, number>;
  for (const group of BAND_GROUPS) {
    out[group] = GROUP_MUSCLES[group].reduce((sum, m) => sum + (volume[m] ?? 0), 0);
  }
  return out;
}

export interface BandMiss {
  group: BandGroup;
  volume: number;
  min: number;
  max: number;
}

export function checkVolume(groups: Record<BandGroup, number>, bands: Record<BandGroup, Band>): BandMiss[] {
  const misses: BandMiss[] = [];
  for (const group of BAND_GROUPS) {
    const volume = groups[group];
    const { min, max } = bands[group];
    if (volume < min || volume > max) misses.push({ group, volume, min, max });
  }
  return misses;
}
