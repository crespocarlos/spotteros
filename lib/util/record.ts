/** A plain object: not null, not an array. The one guard Node code narrows parsed JSON with. */
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
