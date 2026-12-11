import type { Db, Plan, Skeleton } from '../types.ts';
import { RunError } from '../types.ts';
import type { Schedule } from './schedule.ts';

/** What produced the plan, kept on the block row. All null for a run without a model. */
export interface SaveAudit {
  model: string | null;
  promptVersion: string | null;
  inputHash: string | null;
}

/**
 * Save a generated block as the person's live block, in one transaction (the stored schedule gets the new block's id as `block_id`): archive the active
 * block, insert `blocks` and `block_exercises`, upsert `schedules`, add a `schedule_history` row,
 * mark the pending `session_notes` consumed, reset `preferences.resubmit_count` and fulfil an open request for a new
 * block (`preferences.block_request_at`, moved onto the new `blocks` row as `requested_at`). If any
 * statement fails nothing changes. A second save of the same block number fails on
 * `UNIQUE (user_id, number)`. `noteIds` limits which notes are consumed to the ones the run
 * read, so a note written while the plan was being built stays pending; without it every pending
 * note is consumed. Returns the block number.
 */
export async function saveBlock(
  db: Db,
  {
    userId,
    skeleton,
    plan,
    schedule,
    result,
    noteIds,
    requestAt = null,
  }: {
    userId: string;
    skeleton: Skeleton;
    plan: Plan;
    schedule: Schedule;
    result: SaveAudit;
    noteIds?: readonly number[];
    /** `block_request_at` as the run read it before planning (`BuiltBlock.request`); null when there was none. */
    requestAt?: string | null;
  },
): Promise<number> {
  const now = "to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')";
  return db.tx(async (c) => {
    // The request the run read is fulfilled by this block: locked here, recorded on the block row (the budget counts
    // those rows) and cleared with the resubmit count below, so both happen or neither. A request made after the run
    // read the profile (or none read while one is open now) stays open for the next run: this block did not answer it.
    const open = await c.query('SELECT block_request_at, block_request_reason FROM preferences WHERE user_id = $1 FOR UPDATE', [userId]);
    const row = open.rows[0] as { block_request_at: string | null; block_request_reason: string | null } | undefined;
    const request = row?.block_request_at != null && row.block_request_at === requestAt ? row : null;
    await c.query("UPDATE blocks SET status = 'archived' WHERE user_id = $1 AND status = 'active'", [userId]);
    const header = await c.query(
      "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, coach_note, model, prompt_version, input_hash, requested_at, request_reason) VALUES ($1, $2, $3, $4, $5, 'active', 'coach', $6, $7, $8, $9, $10, $11) RETURNING id::int AS id",
      [
        userId,
        skeleton.blockNumber,
        skeleton.phase,
        schedule.from_date,
        schedule.to_date,
        schedule.coach_note ?? null,
        result.model,
        result.promptVersion,
        result.inputHash,
        request?.block_request_at ?? null,
        request?.block_request_reason ?? null,
      ],
    );
    const blockId = Number(header.rows[0]?.id);
    // The app keys a logged session to the block, and the id exists only now.
    const content = JSON.stringify({ ...schedule, block_id: blockId });
    for (const day of skeleton.days) {
      for (const slot of day.slots) {
        const exerciseId = plan.slots.find((p) => p.day === day.index && p.slot === slot.slot)?.exerciseId;
        if (!exerciseId) throw new RunError(`day ${day.index} slot ${slot.slot} has no exercise in the plan`);
        await c.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
          blockId,
          day.index,
          slot.slot,
          exerciseId,
          slot.role,
          slot.pattern,
          slot.sets,
          slot.repMin,
          slot.repMax,
          slot.restSeconds,
        ]);
      }
    }
    await c.query(
      `INSERT INTO schedules (user_id, content, from_date, to_date, updated_at) VALUES ($1, $2, $3, $4, ${now}) ON CONFLICT (user_id) DO UPDATE SET content = EXCLUDED.content, from_date = EXCLUDED.from_date, to_date = EXCLUDED.to_date, updated_at = EXCLUDED.updated_at`,
      [userId, content, schedule.from_date, schedule.to_date],
    );
    await c.query('INSERT INTO schedule_history (user_id, content) VALUES ($1, $2)', [userId, content]);
    if (noteIds) {
      await c.query(`UPDATE session_notes SET consumed_at = ${now} WHERE user_id = $1 AND consumed_at IS NULL AND id = ANY($2::bigint[])`, [userId, [...noteIds]]);
    } else {
      await c.query(`UPDATE session_notes SET consumed_at = ${now} WHERE user_id = $1 AND consumed_at IS NULL`, [userId]);
    }
    // In SET, both CASEs read the row as it was, so the reason is cleared with its own request only.
    await c.query(
      `UPDATE preferences SET resubmit_count = 0,
         block_request_reason = CASE WHEN block_request_at IS NOT DISTINCT FROM $2 THEN NULL ELSE block_request_reason END,
         block_request_at = CASE WHEN block_request_at IS NOT DISTINCT FROM $2 THEN NULL ELSE block_request_at END
       WHERE user_id = $1`,
      [userId, requestAt],
    );
    return skeleton.blockNumber;
  });
}
