import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { embedUrl, searchQuery, searchUrl, watchUrl, youtubeUrl } from './youtube.ts'

test('youtubeUrl accepts only https links to YouTube hosts', () => {
  for (const ok of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com/watch?v=dQw4w9WgXcQ',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'HTTPS://WWW.YOUTUBE.COM/watch?v=dQw4w9WgXcQ',
    '  https://youtu.be/dQw4w9WgXcQ  ',
  ]) {
    assert.equal(typeof youtubeUrl(ok), 'string', ok)
  }
  assert.equal(youtubeUrl('https://youtu.be/dQw4w9WgXcQ'), 'https://youtu.be/dQw4w9WgXcQ')
})

test('youtubeUrl refuses http, other hosts, look-alikes, credentials, odd ports, other schemes and non-strings', () => {
  for (const bad of [
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://vimeo.com/123',
    'https://youtube.com.evil.example/watch?v=x',
    'https://evil.example/youtube.com',
    'https://notyoutube.com/watch?v=x',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://user:pass@www.youtube.com/watch?v=x',
    'https://www.youtube.com:8443/watch?v=x',
    'https://www.youtube.com@evil.example/',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://www.youtube.com/x',
    '//www.youtube.com/watch?v=x',
    'www.youtube.com/watch?v=x',
    '',
    'not a url',
  ]) {
    assert.equal(youtubeUrl(bad), null, bad)
  }
  for (const notString of [null, undefined, 42, {}, ['https://youtu.be/dQw4w9WgXcQ']]) {
    assert.equal(youtubeUrl(notString), null)
  }
})

test('watchUrl and embedUrl take only an 11-character id; the embed is on the no-cookie host', () => {
  assert.equal(watchUrl('dQw4w9WgXcQ'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(watchUrl('dQw4w9WgXcQ', 90), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=90')
  assert.equal(embedUrl('dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0')
  assert.equal(
    embedUrl('dQw4w9WgXcQ', 5),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=5',
  )
  assert.equal(
    embedUrl('dQw4w9WgXcQ', 0),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0',
  )
  for (const bad of ['short', 'dQw4w9WgXcQ/../x', 'dQw4w9WgXc?', '"><script>', '']) {
    assert.equal(watchUrl(bad), null, bad)
    assert.equal(embedUrl(bad), null, bad)
  }
})

test('the search carries the exercise name and its main equipment, encoded, and the floor is not equipment', () => {
  assert.equal(
    searchQuery('Cable Fly', 'Cable Fly Machine / Crossover'),
    'Cable Fly Cable Fly Machine / Crossover',
  )
  assert.equal(
    searchQuery('Dumbbell Fly', 'Dumbbells + Adjustable Bench'),
    'Dumbbell Fly Dumbbells',
  )
  assert.equal(searchQuery('Plank', 'Floor Space / Mat'), 'Plank')
  assert.equal(searchQuery('Push-up'), 'Push-up')
  assert.equal(
    searchUrl('Smith Machine Squat & more'),
    'https://www.youtube.com/results?search_query=Smith%20Machine%20Squat%20%26%20more',
  )
})

test('nothing in the app navigates the installed window away: no window.open with a _self target', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
    )
  const src = join(import.meta.dirname, '..')
  for (const file of walk(src).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))) {
    const text = readFileSync(file, 'utf8')
    assert.ok(!/['"]_self['"]/.test(text), `${file} uses a _self target`)
    assert.ok(
      !/location\.(href|assign|replace)\s*=?[^=\n]*youtube/i.test(text),
      `${file} navigates to YouTube`,
    )
  }
})
