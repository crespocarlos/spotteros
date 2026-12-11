// The version of the schedule JSON (`schedules.content`), shared by its one writer (`coach/run/schedule.ts`) and
// its reader (`frontend/src/utils/scheduleGuard.ts`). A schedule without `schema_version` is version 0: every
// block saved before versioning, whose optional fields the app still detects one by one. Bump it when a change
// would make an app that knows only the current version draw a block wrongly or not at all; the app refuses a
// version above this one (docs/compatibility.md).

export const SCHEDULE_VERSION = 1;
