/**
 * The training profile as the coach reads it: the typed `preferences` columns turned
 * into the profile object. Writing and validating a profile is `save_profile()` in Postgres
 * (db/migrations/000_schema_v1.sql), not JavaScript. Valid equipment keys come from the equipment list
 * (data/equipment.json with instance/equipment.json applied, lib/catalog/load.ts).
 */

import { loadEquipment } from '../catalog/load.ts';

const EQUIPMENT_KEYS: string[] = loadEquipment().map((e) => e.key);

/** The profile the coach and the tests read: every field is null when the column is unset. */
interface ProfileRecord {
  experience: string | null;
  goal: string | null;
  days_min: number | null;
  days_max: number | null;
  session_minutes: number | null;
  equipment: string[] | null;
  avoid_equipment: string[] | null;
  injuries: string[] | null;
  injury_note: string | null;
  avoid_note: string | null;
  favourites_note: string | null;
  remarks: string | null;
}

const INJURY_TAGS: string[] = ['shoulder', 'elbow', 'wrist', 'lower-back', 'knee', 'hip', 'neck', 'other'];

const parseList = (json: unknown, allowed: string[] | null): string[] | null => {
  if (json === null || json === undefined) return null;
  try {
    const value = JSON.parse(String(json));
    if (!Array.isArray(value)) return null;
    return value.filter((v) => typeof v === 'string' && (allowed === null || allowed.includes(v)));
  } catch {
    return null;
  }
};

const textOrNull = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const numberOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The profile the frontend reads. Unset columns and empty notes come back as null. */
function rowToProfile(row: Record<string, unknown>): ProfileRecord {
  return {
    experience: textOrNull(row.experience),
    goal: textOrNull(row.goal),
    days_min: numberOrNull(row.days_min),
    days_max: numberOrNull(row.days_max),
    session_minutes: numberOrNull(row.session_minutes),
    equipment: parseList(row.equipment_json, EQUIPMENT_KEYS),
    avoid_equipment: parseList(row.avoid_equipment_json, EQUIPMENT_KEYS),
    injuries: parseList(row.injuries_json, INJURY_TAGS),
    injury_note: textOrNull(row.injury_note),
    avoid_note: textOrNull(row.avoid_note),
    favourites_note: textOrNull(row.favourites_note),
    remarks: textOrNull(row.remarks),
  };
}

export { INJURY_TAGS, rowToProfile };
