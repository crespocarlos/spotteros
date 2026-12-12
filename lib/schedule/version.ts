// The `schema_version` the coach writes on every schedule (`coach/run/schedule.ts`) and the newest one the app reads
// (`frontend/src/utils/scheduleGuard.ts`); a schedule without it is version 0. When to bump: docs/compatibility.md.
// Five SQL functions also read `schedules.content`: docs/compatibility.md, "Schedule versions".

export const SCHEDULE_VERSION = 1;
