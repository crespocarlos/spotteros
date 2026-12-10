// The backup sentence is one constant: the notice and the delete sheet import it (disclaimer.test.tsx),
// and the owner's checklist quotes it word for word so the three cannot drift apart.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { DELETION_RETENTION } from './constants/copy.ts'

test('docs/privacy-review.md quotes DELETION_RETENTION exactly', () => {
  const checklist = readFileSync(
    join(import.meta.dirname, '..', '..', 'docs', 'privacy-review.md'),
    'utf8',
  )
  assert.ok(
    checklist.includes(DELETION_RETENTION),
    'update the checklist line when the constant changes',
  )
  assert.ok(
    /encrypted weekly backup for 30 days/.test(DELETION_RETENTION),
    'the owner backup (backup.yml, kept 30 days) is named in the sentence',
  )
})
