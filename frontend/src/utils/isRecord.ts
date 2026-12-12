// The app's one plain-object guard. A leaf with no imports: the guards that Node code also runs
// (`guidanceGuard`, `scheduleGuard`) import it without pulling in the browser modules.

/** A plain object: not null, not an array. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
