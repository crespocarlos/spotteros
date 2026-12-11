// inviteFirst: the email of a Google ID token, and "reserve, then sign in" with a stub reservation.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ReserveOutcome } from './accountApi.ts'
import type { Result } from './data.ts'
import { emailFromCredential, reserveThenSignIn } from './inviteFirst.ts'

const base64url = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt = (claims: unknown): string => `${base64url({ alg: 'RS256' })}.${base64url(claims)}.sig`

test('emailFromCredential reads the email claim of the token payload, base64url and UTF-8', () => {
  assert.equal(emailFromCredential(jwt({ email: 'mia@example.com', sub: '1' })), 'mia@example.com')
  // characters that base64url writes as - and _, and a payload whose length needs padding
  assert.equal(
    emailFromCredential(jwt({ email: 'zoë@example.com', name: '>>>???' })),
    'zoë@example.com',
  )
  for (const bad of [
    '',
    'one-part',
    'a.%%%.c',
    jwt({ sub: '1' }),
    jwt({ email: 'no-at' }),
    jwt([]),
  ]) {
    assert.equal(emailFromCredential(bad), null, bad)
  }
})

const recorder = (answer: Result<ReserveOutcome>) => {
  const calls: string[] = []
  return {
    calls,
    reserve: async (code: string, email: string) => {
      calls.push(`reserve ${code} ${email}`)
      return answer
    },
    remember: (code: string) => {
      calls.push(`remember ${code}`)
    },
    signIn: async () => {
      calls.push('signIn')
      return 'session'
    },
  }
}

test('with a code: reserve first, keep the code, then sign in', async () => {
  const r = recorder({ ok: true, data: { reserved: true } })
  const res = await reserveThenSignIn({ code: 'abcd-ef', email: 'mia@example.com', ...r })
  assert.deepEqual(res, { ok: true, value: 'session' })
  assert.deepEqual(r.calls, ['reserve abcd-ef mia@example.com', 'remember abcd-ef', 'signIn'])
})

test('a refused or failed reservation never signs in and answers a message for the invite field', async () => {
  const answers: [Result<ReserveOutcome>, RegExp][] = [
    [
      { ok: true, data: { reserved: false, reason: 'invalid_code' } },
      /wrong, already used or expired/,
    ],
    [{ ok: true, data: { reserved: false, reason: 'too_many_attempts' } }, /Too many tries/],
    [{ ok: true, data: { reserved: false, reason: 'invalid_email' } }, /valid email/],
    [{ ok: false, error: { kind: 'offline' } }, /Can't reach the server/],
    [{ ok: false, error: { kind: 'error', message: 'boom' } }, /Could not check the invite code/],
  ]
  for (const [answer, message] of answers) {
    const r = recorder(answer)
    const res = await reserveThenSignIn({ code: 'abcd', email: 'mia@example.com', ...r })
    assert.equal(res.ok, false)
    if (!res.ok) assert.match(res.message, message)
    assert.ok(!r.calls.includes('signIn'), JSON.stringify(answer))
    assert.ok(!r.calls.some((c) => c.startsWith('remember')))
  }
})

test('with a code but no readable address: nothing is reserved and nobody signs in', async () => {
  const r = recorder({ ok: true, data: { reserved: true } })
  const res = await reserveThenSignIn({ code: 'abcd', email: null, ...r })
  assert.equal(res.ok, false)
  assert.deepEqual(r.calls, [])
})

test('without a code (blank, spaces or dashes): sign in only, as a listed person does', async () => {
  for (const code of ['', '  ', '- -']) {
    const r = recorder({ ok: true, data: { reserved: true } })
    assert.deepEqual(await reserveThenSignIn({ code, email: 'mia@example.com', ...r }), {
      ok: true,
      value: 'session',
    })
    assert.deepEqual(r.calls, ['signIn'])
  }
})

test('an error from the sign-in itself is thrown as it is, after the reservation', async () => {
  const r = recorder({ ok: true, data: { reserved: true } })
  const failing = async (): Promise<string> => {
    throw new Error('This app is invite-only: enter your invite code first')
  }
  await assert.rejects(
    reserveThenSignIn({ code: 'abcd', email: 'mia@example.com', ...r, signIn: failing }),
    /invite-only/,
  )
  assert.deepEqual(r.calls, ['reserve abcd mia@example.com', 'remember abcd'])
})
