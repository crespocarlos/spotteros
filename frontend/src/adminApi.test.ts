// adminApi: what the admin_* functions answer, read as values; the database does the checking.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminApi } from './adminApi.ts'
import type { Result } from './data.ts'

type Rpc = Parameters<typeof createAdminApi>[0]
const answering = (body: unknown, calls: unknown[][] = []): Rpc =>
  (async (name: string, args?: unknown) => {
    calls.push([name, args])
    return { ok: true, data: body } as Result<unknown>
  }) as unknown as Rpc

test('isAdmin is true only for a plain true, and a failure passes through', async () => {
  assert.deepEqual(await createAdminApi(answering(true)).isAdmin(), { ok: true, data: true })
  for (const odd of [false, null, 'true', 1, {}])
    assert.deepEqual(await createAdminApi(answering(odd)).isAdmin(), { ok: true, data: false })
  const failing = (async () => ({ ok: false, error: { kind: 'offline' } })) as unknown as Rpc
  assert.deepEqual(await createAdminApi(failing).isAdmin(), {
    ok: false,
    error: { kind: 'offline' },
  })
})

test('people and invites are read defensively: odd rows become safe values, a non-list is an error', async () => {
  const people = await createAdminApi(
    answering([
      {
        id: 'a-1',
        short_id: 'a1b2c3d4',
        name: 'Ana',
        state: 'active',
        is_admin: true,
        last_session_at: '2026-03-01T10:00:00.000Z',
      },
      {
        id: 'a-2',
        short_id: 'e5f6a7b8',
        name: 'Rui',
        state: 'weird',
        is_admin: 'yes',
        last_session_at: null,
      },
      'junk',
    ]),
  ).people()
  assert.deepEqual(
    people.ok && people.data.map((p) => [p.shortId, p.state, p.isAdmin, p.lastSessionAt]),
    [
      ['a1b2c3d4', 'active', true, '2026-03-01T10:00:00.000Z'],
      ['e5f6a7b8', 'active', false, null],
    ],
  )
  const invites = await createAdminApi(
    answering([{ id: 3, name: 'Mia', status: 'nonsense', expires_at: '2026-04-01T00:00:00.000Z' }]),
  ).invites()
  assert.deepEqual(
    invites.ok && invites.data.map((i) => i.status),
    ['expired'],
    'an unknown status never looks open',
  )
  const bad = await createAdminApi(answering({ not: 'a list' })).people()
  assert.equal(bad.ok, false)
})

test('createInvite sends the name and days, returns the code once, and words every refusal', async () => {
  const calls: unknown[][] = []
  const made = await createAdminApi(
    answering(
      { ok: true, id: 7, code: 'ab'.repeat(16), expires_at: '2026-04-01T00:00:00.000Z' },
      calls,
    ),
  ).createInvite('Mia', 7)
  assert.deepEqual(calls, [['admin_create_invite', { invitee: 'Mia', days: 7 }]])
  assert.deepEqual(made, {
    ok: true,
    data: { id: 7, code: 'ab'.repeat(16), expiresAt: '2026-04-01T00:00:00.000Z' },
  })
  const refused = await createAdminApi(
    answering({ ok: false, error: 'rate_limited' }),
  ).createInvite('Mia', 7)
  assert.ok(!refused.ok && /Too many invites/.test(refused.error.message ?? ''))
  const noCode = await createAdminApi(answering({ ok: true, id: 1 })).createInvite('Mia', 7)
  assert.equal(noCode.ok, false)
})

test('removePerson is a dry run unless told otherwise, and says why it refused', async () => {
  const calls: unknown[][] = []
  const dry = await createAdminApi(
    answering({ ok: true, dry_run: true, name: 'Rui', short_id: 'e5f6a7b8' }, calls),
  ).removePerson('uuid-1')
  assert.deepEqual(calls, [['admin_remove_person', { person: 'uuid-1', dry_run: true }]])
  assert.deepEqual(dry, { ok: true, data: { name: 'Rui', shortId: 'e5f6a7b8', dryRun: true } })
  const refused = await createAdminApi(answering({ ok: false, error: 'is_admin' })).removePerson(
    'uuid-1',
    false,
  )
  assert.ok(!refused.ok && /admin cannot be removed/i.test(refused.error.message ?? ''))
})
