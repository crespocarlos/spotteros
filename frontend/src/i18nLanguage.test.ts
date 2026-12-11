import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { normalizePath } from 'vite'
import { englishLeftovers, i18nLanguage, languageTarget } from '../i18n-language.ts'

/**
 * A fake `src/` whose `i18n/` has `en/common.ts`, `en/plan.ts` and, for the fake language `xx`, only `xx/common.ts`.
 * `src` and `dir` (its `i18n/`) are real paths, as Vite resolves ids; `linked` is the same `i18n/` reached through a
 * symlink, as a config may spell it (macOS `/var` for `/private/var`, a symlinked checkout). All end with `/`.
 */
function fixture(): { src: string; dir: string; linked: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'i18n-')))
  const src = `${normalizePath(join(base, 'src'))}/`
  for (const file of ['en/common.ts', 'en/plan.ts', 'xx/common.ts']) {
    mkdirSync(join(src, 'i18n', file, '..'), { recursive: true })
    writeFileSync(join(src, 'i18n', file), "export const x = 'x'\n")
  }
  symlinkSync(join(base, 'src'), join(base, 'link'))
  return { src, dir: `${src}i18n/`, linked: `${normalizePath(join(base, 'link', 'i18n'))}/` }
}

test('a build in another language serves its own file for each English area, and English builds keep theirs', () => {
  const { src, dir } = fixture()
  const app = `${src}components/Today.tsx`
  assert.equal(languageTarget(`${dir}en/common.ts`, app, dir, 'xx'), `${dir}xx/common.ts`)
  assert.equal(languageTarget(`${dir}en/common.ts`, app, dir, 'en'), null, 'English: unchanged')
  assert.equal(languageTarget(`${dir}format.ts`, app, dir, 'xx'), null, 'not an area file')
  assert.equal(languageTarget(`${src}brand.ts`, app, dir, 'xx'), null)
})

test('a missing area stops the build, naming the file', () => {
  const { src, dir } = fixture()
  assert.throws(
    () => languageTarget(`${dir}en/plan.ts`, `${src}components/Plan.tsx`, dir, 'xx'),
    /i18n: xx has no xx\/plan\.ts/,
  )
})

test('inside the language folder: its own files and the rest of the app resolve as written, an English file is refused', () => {
  const { src, dir } = fixture()
  const own = `${dir}xx/common.ts`
  assert.equal(languageTarget(`${dir}xx/plan.ts`, own, dir, 'xx'), null, 'a sibling of its own')
  assert.equal(languageTarget(`${src}brand.ts`, own, dir, 'xx'), null)
  assert.throws(
    () => languageTarget(`${dir}en/common.ts`, own, dir, 'xx'),
    /i18n: xx\/common\.ts imports en\/common\.ts/,
  )
})

test('the plugin resolves through Vite, then maps, for imports that name i18n/ or come from inside it', async () => {
  // The plugin gets the symlinked spelling; Vite's ids are real paths, so this also checks the realpath.
  const { src, dir, linked } = fixture()
  const asked: string[] = []
  // Vite's own resolver, as the plugin sees it: the source joined to the importer's folder.
  const context = {
    resolve: async (source: string, importer: string) => {
      asked.push(source)
      return { id: normalizePath(join(importer, '..', source)) }
    },
  }
  type ResolveId = (
    this: typeof context,
    source: string,
    importer: string | undefined,
    options: object,
  ) => Promise<string | null>
  const call = (source: string, importer: string | undefined, language = 'xx') =>
    (i18nLanguage(linked, language).resolveId as unknown as ResolveId).call(
      context,
      source,
      importer,
      {},
    )

  assert.equal(
    await call('../i18n/en/common.ts', `${src}components/Today.tsx`),
    `${dir}xx/common.ts`,
  )
  assert.equal(await call('./en/common.ts', `${dir}format.ts`), `${dir}xx/common.ts`)
  await assert.rejects(call('../en/common.ts', `${dir}xx/common.ts`), /imports en\/common\.ts/)
  await assert.rejects(call('./i18n/en/plan.ts', `${src}Plan.tsx`), /xx has no xx\/plan\.ts/)
  assert.equal(await call('./Card.tsx', `${src}ui/Button.tsx`), null, 'not looked at')
  assert.equal(await call('../i18n/en/common.ts', undefined), null, 'an entry')
  assert.deepEqual(asked, [
    '../i18n/en/common.ts',
    './en/common.ts',
    '../en/common.ts',
    './i18n/en/plan.ts',
  ])
  assert.equal(await call('../i18n/en/common.ts', `${src}x.tsx`, 'en'), null, 'English')
  assert.equal(asked.length, 4, 'an English build does not resolve')
})

test('a build of another language that still holds an English area fails when it writes the bundle', () => {
  const { src, dir, linked } = fixture()
  const ids = [`${src}main.tsx`, `${dir}xx/common.ts`, `${dir}en/plan.ts?used`, `${dir}format.ts`]
  assert.deepEqual(englishLeftovers(ids, dir, 'xx'), [`${dir}en/plan.ts`])
  assert.deepEqual(englishLeftovers(ids, dir, 'en'), [], 'English builds are English')

  const generate = (language: string, moduleIds: string[]) => {
    const errors: string[] = []
    const context = {
      getModuleIds: () => moduleIds.values(),
      error: (message: string) => {
        errors.push(message)
      },
    }
    ;(
      i18nLanguage(linked, language).generateBundle as unknown as (this: typeof context) => void
    ).call(context)
    return errors
  }
  assert.deepEqual(generate('xx', ids), ['i18n: a xx build still holds English: en/plan.ts'])
  assert.deepEqual(generate('xx', [`${src}main.tsx`, `${dir}xx/common.ts`]), [])
  assert.deepEqual(generate('en', ids), [])
})
