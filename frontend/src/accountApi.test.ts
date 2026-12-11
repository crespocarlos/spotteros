// accountApi: the answers of accept_terms, redeem_invite, export_my_data and delete_my_account as values.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccountApi } from './accountApi.ts'
import type { Result } from './data.ts'

type Rpc = Parameters<typeof createAccountApi>[0]
const answering = (body: unknown, calls: unknown[][] = []): Rpc =>
  (async (name: string, args?: unknown) => {
    calls.push([name, args])
    return { ok: true, data: body } as Result<unknown>
  }) as unknown as Rpc
/** The functions that need a session: the session-free call is never theirs, so it is the same stub. */
const api = (rpc: Rpc) => createAccountApi(rpc, rpc)

test('acceptTerms sends the version and maps the refusals to the screens the app has', async () => {
  const calls: unknown[][] = []
  assert.deepEqual(await api(answering({ ok: true }, calls)).acceptTerms('2026-11'), {
    ok: true,
    data: null,
  })
  assert.deepEqual(calls, [['accept_terms', { version: '2026-11' }]])
  const kind = async (body: unknown) => {
    const r = await api(answering(body)).acceptTerms('v')
    return r.ok ? 'ok' : r.error.kind
  }
  assert.equal(await kind({ ok: false, error: 'removed' }), 'removed')
  assert.equal(await kind({ ok: false, error: 'not_enrolled' }), 'not_enrolled')
  assert.equal(await kind({ ok: false, error: 'invalid_version' }), 'error')
  assert.equal(
    await kind({ ok: false, error: 'older_version' }),
    'ok',
    'a newer version is already stored',
  )
  assert.equal(await kind(null), 'error')
})

test('redeemInvite: joined, every refusal as a reason, and an unknown answer is an error', async () => {
  const calls: unknown[][] = []
  assert.deepEqual(await api(answering({ ok: true, name: 'X' }, calls)).redeemInvite('abc'), {
    ok: true,
    data: { joined: true },
  })
  assert.deepEqual(calls, [['redeem_invite', { code: 'abc' }]])
  for (const reason of [
    'invalid_code',
    'too_many_attempts',
    'already_enrolled',
    'removed',
    'email_not_verified',
  ]) {
    assert.deepEqual(await api(answering({ ok: false, error: reason })).redeemInvite('c'), {
      ok: true,
      data: { joined: false, reason },
    })
  }
  const odd = await api(answering({ ok: false, error: 'something_new' })).redeemInvite('c')
  assert.equal(odd.ok, false)
})

test('reserveInvite goes through the call without a session, and maps every refusal to a reason', async () => {
  const signedIn: unknown[][] = []
  const anon: unknown[][] = []
  const both = createAccountApi(answering({ ok: true }, signedIn), answering({ ok: true }, anon))
  assert.deepEqual(await both.reserveInvite('abc', 'a@b.co'), {
    ok: true,
    data: { reserved: true },
  })
  assert.deepEqual(anon, [['reserve_invite', { code: 'abc', email: 'a@b.co' }]])
  assert.deepEqual(signedIn, [], 'never the signed-in call: there is no session yet')
  for (const reason of ['invalid_code', 'too_many_attempts', 'invalid_email']) {
    const res = await createAccountApi(
      answering(null),
      answering({ ok: false, error: reason }),
    ).reserveInvite('c', 'a@b.co')
    assert.deepEqual(res, { ok: true, data: { reserved: false, reason } })
  }
  const odd = await createAccountApi(
    answering(null),
    answering({ ok: false, error: 'something_new' }),
  ).reserveInvite('c', 'a@b.co')
  assert.equal(odd.ok, false)
})

test('exportMyData returns the document; deleteMyAccount says whether the sign-in account went too', async () => {
  const doc = { account: { id: 'a' }, tables: {} }
  assert.deepEqual(await api(answering(doc)).exportMyData(), { ok: true, data: doc })
  assert.equal((await api(answering(null)).exportMyData()).ok, false)
  assert.deepEqual(await api(answering({ ok: true, auth_deleted: true })).deleteMyAccount(), {
    ok: true,
    data: { authDeleted: true },
  })
  assert.deepEqual(await api(answering({ ok: true, auth_deleted: false })).deleteMyAccount(), {
    ok: true,
    data: { authDeleted: false },
  })
  assert.equal((await api(answering({ ok: false })).deleteMyAccount()).ok, false)
})
