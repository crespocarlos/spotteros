// A smoke test of `npm run demo`: the dev server starts on a free port, serves the page signed in with the
// deployment's brand, and the fake answers with the demo person and the fallback planner's block. About two seconds:
// the Vite dev server starts in process and serves index.html only, no module is compiled.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadInstance } from '../brand-config.ts'
import { startDemo } from './server.ts'

test('the demo serves the app signed in, with a block and a history', async () => {
  const demo = await startDemo({ port: 0 })
  try {
    const page = await fetch(demo.url)
    assert.equal(page.status, 200)
    const html = await page.text()
    const { brand } = loadInstance(new URL('../../instance/', import.meta.url))
    assert.ok(html.includes(`<title>${brand.name}</title>`), 'the page carries the brand')
    assert.match(html, /sb-127-auth-token/)

    const enrollment = await fetch(new URL('rest/v1/rpc/enrollment', demo.url), { method: 'POST' })
    assert.equal(((await enrollment.json()) as { state: string }).state, 'active')

    const schedules = (await (await fetch(new URL('rest/v1/schedules', demo.url))).json()) as {
      content: string
    }[]
    const block = JSON.parse(schedules[0]?.content ?? '{}') as { days?: unknown[] }
    assert.ok((block.days?.length ?? 0) > 0, 'the block has days')

    const sessions = (await (
      await fetch(new URL('rest/v1/sessions', demo.url))
    ).json()) as unknown[]
    assert.ok(sessions.length > 0, 'some workouts are already logged')
  } finally {
    await demo.close()
  }
})
