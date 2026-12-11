import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { makeDb } from '../test-db.ts';
import { personIdOf } from '../test-seed.ts';
import { dueUsers as dueOf, newUsers } from './due.ts';

const TODAY = '2026-12-01';
/** People with the same end date come in id order, so the expected list is their ids, sorted. */
const idsOf = (...names: string[]) => names.map(personIdOf).sort();
const dueUsers = async (...args: Parameters<typeof dueOf>) => (await dueOf(...args)).map((p) => p.id);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const closers: (() => Promise<void>)[] = [];
after(async () => {
  await Promise.all(closers.map((c) => c()));
});

interface Person {
  name: string;
  bound?: boolean;
  removed?: boolean;
  onboarded?: boolean;
  noPrefs?: boolean;
  /** undefined: no schedule row; null: a row with no end date. */
  toDate?: string | null;
  /** The IANA zone stored for the person (unset: null). */
  timezone?: string;
  /** When the profile was last saved, as `save_profile` writes it (UTC `YYYY-MM-DD HH:MI:SS`); default `SAVED`. */
  updatedAt?: string;
  /** When the person asked for a new block (`request_new_block`, the same format); unset: no open request. */
  requestedAt?: string;
}

const SAVED = '2026-12-01 09:00:00';

async function seed(people: Person[]) {
  const { db, close } = await makeDb();
  closers.push(close);
  let n = 1;
  for (const p of people) {
    const uid = p.bound === false ? null : id(n++);
    await db.query('INSERT INTO allowed_users (id, name, email, user_id, removed_at) VALUES ($1, $2, $3, $4, $5)', [
      personIdOf(p.name),
      p.name,
      `${p.name}@example.com`,
      uid,
      p.removed ? '2026-11-01' : null,
    ]);
    if (uid && !p.noPrefs) {
      await db.query('INSERT INTO preferences (user_id, onboarding_complete, timezone, updated_at, block_request_at) VALUES ($1, $2, $3, $4, $5)', [
        uid,
        p.onboarded === false ? 0 : 1,
        p.timezone ?? null,
        p.updatedAt ?? SAVED,
        p.requestedAt ?? null,
      ]);
    }
    if (uid && p.toDate !== undefined) await db.query("INSERT INTO schedules (user_id, content, to_date) VALUES ($1, '{}', $2)", [uid, p.toDate]);
  }
  return db;
}

test('who is due, one reason per person, longest waiting first', async () => {
  const db = await seed([
    { name: 'expired', toDate: '2026-11-20' },
    { name: 'ended_yesterday', toDate: '2026-11-30' },
    { name: 'ends_today', toDate: '2026-12-01' },
    { name: 'ends_tomorrow', toDate: '2026-12-02' },
    { name: 'ends_later', toDate: '2026-12-03' },
    { name: 'asked_for_new', toDate: '2026-12-20', requestedAt: '2026-11-25 18:00:00' },
    { name: 'ended_then_asked', toDate: '2026-11-18', requestedAt: '2026-11-29 08:00:00' },
    { name: 'no_schedule' },
    { name: 'no_end_date', toDate: null },
    { name: 'removed', removed: true },
    { name: 'removed_asked', removed: true, toDate: '2026-12-20', requestedAt: '2026-11-30 18:00:00' },
    { name: 'unbound', bound: false },
    { name: 'not_onboarded', onboarded: false },
    { name: 'no_prefs', noPrefs: true },
  ]);
  // No end date (or no schedule) first, then the oldest end date: people a run deferred are reached first by the next one.
  // A person who asked for a new block is due whatever their end date, and has waited since the day they asked (or
  // since their block ended, when that is earlier).
  assert.deepEqual(await dueUsers(db, TODAY), [
    ...idsOf('no_end_date', 'no_schedule'),
    ...['ended_then_asked', 'expired', 'asked_for_new', 'ended_yesterday', 'ends_today', 'ends_tomorrow'].map(personIdOf),
  ]);
  const asked = (await dueOf(db, TODAY)).filter((p) => p.requestedAt !== null).map((p) => p.requestedAt);
  assert.deepEqual(asked, ['2026-11-29 08:00:00', '2026-11-25 18:00:00'], 'the request time is kept for the deferral wording');
});

test('the cutoff moves with today, across a month end', async () => {
  const db = await seed([{ name: 'p', toDate: '2027-01-01' }]);
  assert.deepEqual(await dueUsers(db, '2026-12-30'), []);
  assert.deepEqual(await dueUsers(db, '2026-12-31'), idsOf('p'));
});

test('nobody due gives an empty list', async () => {
  assert.deepEqual(await dueUsers(await seed([]), TODAY), []);
});

test('due-ness is decided on the calendar day of each person: the same instant, a different answer by zone', async () => {
  // The block ends on 1 December. A person is due once their own tomorrow reaches that date, that is
  // once their today is 30 November or later.
  const db = await seed([
    { name: 'utc', toDate: '2026-12-01' },
    { name: 'lisbon', toDate: '2026-12-01', timezone: 'Europe/Lisbon' },
    { name: 'auckland', toDate: '2026-12-01', timezone: 'Pacific/Auckland' },
    { name: 'newyork', toDate: '2026-12-01', timezone: 'America/New_York' },
    { name: 'badzone', toDate: '2026-12-01', timezone: 'Mars/Olympus' },
  ]);
  // 2026-11-29 12:00 UTC: Auckland is already 30 November 01:00; everyone else is still 29 November
  assert.deepEqual(await dueUsers(db, new Date('2026-11-29T12:00:00Z')), idsOf('auckland'));
  // 2026-11-30 03:00 UTC: UTC and Lisbon are on 30 November; New York is still on 29 November (22:00)
  assert.deepEqual(await dueUsers(db, new Date('2026-11-30T03:00:00Z')), idsOf('auckland', 'badzone', 'lisbon', 'utc'));
  // 2026-11-30 05:00 UTC: New York is on 30 November (00:00)
  assert.deepEqual(await dueUsers(db, new Date('2026-11-30T05:00:00Z')), idsOf('auckland', 'badzone', 'lisbon', 'newyork', 'utc'));
});

test('the new-only run selects people waiting for a first block whose profile was saved, or who asked for a new block, within the window, oldest first', async () => {
  const db = await seed([
    { name: 'new' },
    { name: 'new_earlier', updatedAt: '2026-12-01 08:00:00' },
    { name: 'at_window_start', updatedAt: '2026-12-01 07:00:00' },
    { name: 'saved_too_long_ago', updatedAt: '2026-12-01 06:59:59' },
    { name: 'asked', toDate: '2026-12-20', updatedAt: '2026-01-01 00:00:00', requestedAt: '2026-12-01 07:30:00' },
    { name: 'asked_too_long_ago', toDate: '2026-12-20', requestedAt: '2026-12-01 06:59:59' },
    { name: 'has_block', toDate: '2026-12-20' },
    { name: 'has_block_no_end', toDate: null },
    { name: 'removed', removed: true },
    { name: 'unbound', bound: false },
    { name: 'not_onboarded', onboarded: false },
    { name: 'no_prefs', noPrefs: true },
  ]);
  // NEW_PROFILE_WINDOW_HOURS (3) before 10:00 UTC is 07:00.
  const people = await newUsers(db, new Date('2026-12-01T10:00:00Z'));
  assert.deepEqual(
    people.map((p) => p.id),
    ['at_window_start', 'asked', 'new_earlier', 'new'].map(personIdOf),
  );
  assert.deepEqual(
    people.map((p) => [p.toDate, p.today]),
    [null, '2026-12-20', null, null].map((toDate) => [toDate, '2026-12-01']),
  );
});

test('a date text is one day for everyone, whatever the zone', async () => {
  const db = await seed([{ name: 'auckland', toDate: '2026-12-01', timezone: 'Pacific/Auckland' }]);
  assert.deepEqual(await dueUsers(db, '2026-11-29'), []);
  assert.deepEqual(await dueUsers(db, '2026-11-30'), idsOf('auckland'));
});
