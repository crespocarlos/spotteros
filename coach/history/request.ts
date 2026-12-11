/**
 * A person's request for a new block (`request_new_block`, db/migrations/022_block_requests.sql): the open one lives
 * on their `preferences` row until the save that fulfils it (`saveBlock`) clears it and records it on the new block.
 */

/** The reasons a person can give; the SQL checks the same list. Never free text: it reaches the model. */
const REQUEST_REASONS = ['too_hard', 'too_easy', 'wrong_equipment', 'other'] as const;
export type RequestReason = (typeof REQUEST_REASONS)[number];

export interface BlockRequest {
  /** When the person asked, UTC `YYYY-MM-DD HH:MI:SS`. */
  at: string;
  reason: RequestReason | null;
}

/** What the model is told, by reason. `other` and no reason say only that the person asked. */
const REASON_WORDS: Record<RequestReason, string> = {
  too_hard: 'the current block felt too hard',
  too_easy: 'the current block felt too easy',
  wrong_equipment: 'the current block asked for equipment they could not use',
  other: 'no reason given',
};

const isReason = (v: unknown): v is RequestReason => typeof v === 'string' && (REQUEST_REASONS as readonly string[]).includes(v);

/** The open request of a `preferences` row, or null when there is none. A reason the list does not know is read as none. */
export function readRequest(row: Record<string, unknown>): BlockRequest | null {
  const at = row.block_request_at;
  if (typeof at !== 'string' || at === '') return null;
  return { at, reason: isReason(row.block_request_reason) ? row.block_request_reason : null };
}

/** The one line the model's facts carry for a requested block. The fallback planner never reads it. */
export function requestLine(request: BlockRequest): string {
  return `The athlete asked to replace their current block before it ended (${REASON_WORDS[request.reason ?? 'other']}).`;
}
