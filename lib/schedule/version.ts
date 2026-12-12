// The `schema_version` the coach writes on every schedule (`coach/run/schedule.ts`) and the newest one the app reads
// (`frontend/src/utils/scheduleGuard.ts`); a schedule without it is version 0. When to bump: docs/compatibility.md.
// The SQL functions `exercise_choice_name`, `rate_exercise`, `swap_exercise` and `unswap_exercise`
// (`db/migrations/000_schema_v1.sql`) also read `schedules.content`, ignoring the version: `block_id`, and in
// `days[].exercises[]` the keys `id`, `name`, `day_index`, `slot_index` and `swapOptions[].id`/`.name`
// (docs/compatibility.md, "Schedule versions", says which function reads which).

export const SCHEDULE_VERSION = 1;
