// The PWA manifest lists icons the OS reads at install time; they are not precached, so a missing file would
// only show on a phone. Every icon the config names must exist in public/, and the two big home-screen PNGs
// stay out of the precache (the 400 KiB budget).
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = join(import.meta.dirname, '..')
const config = readFileSync(join(root, 'vite.config.ts'), 'utf8')

test('every icon in the manifest exists in public/', () => {
  const icons = [...config.matchAll(/src:\s*'(\/[^']+\.png)'/g)].map((m) => String(m[1]))
  assert.ok(icons.length >= 6, `found ${icons.length} manifest icons`)
  for (const src of icons)
    assert.ok(existsSync(join(root, 'public', src)), `${src} is missing from public/`)
  assert.ok(
    icons.includes('/icon-192x192.png') && icons.some((s) => s.includes('maskable-icon-512')),
    'the installable sizes are listed',
  )
})
