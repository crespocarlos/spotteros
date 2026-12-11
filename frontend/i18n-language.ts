// The build's language (docs/i18n.md): the app imports `src/i18n/en/<area>`, and a build in another language serves
// `src/i18n/<language>/<area>` in its place, so each lazy chunk still carries only its own area's words. English
// builds change nothing. Used by vite.config.ts; tested in src/i18nLanguage.test.ts.
import { existsSync, realpathSync } from 'node:fs'
import { normalizePath, type Plugin } from 'vite'

/**
 * The file a `language` build serves for an import that resolved to `id`, or null to keep `id` (an English build,
 * or a file outside `<i18nDir>en/`). Throws when the language has no such file (a language ships every area), and
 * when a file of `<i18nDir><language>/` imports an English one: a translation reads its own language's files.
 * Paths are normalized (forward slashes), `i18nDir` ends with `/`.
 */
export function languageTarget(
  id: string,
  importer: string,
  i18nDir: string,
  language: string,
  exists: (path: string) => boolean = existsSync,
): string | null {
  const english = `${i18nDir}en/`
  if (language === 'en' || !id.startsWith(english)) return null
  const own = `${i18nDir}${language}/`
  const file = id.slice(english.length)
  if (importer.startsWith(own)) {
    throw new Error(
      `i18n: ${language}/${importer.slice(own.length)} imports en/${file}: import ./${file} from its own folder`,
    )
  }
  const target = `${own}${file}`
  if (!exists(target)) throw new Error(`i18n: ${language} has no ${language}/${file}`)
  return target
}

/**
 * The modules of `ids` under `<i18nDir>en/` in a build of another language: English that slipped past the redirect
 * (a path spelled another way, a glob or a variable import). Empty for an English build.
 */
export function englishLeftovers(
  ids: Iterable<string>,
  i18nDir: string,
  language: string,
): string[] {
  if (language === 'en') return []
  const english = `${i18nDir}en/`
  return [...ids]
    .map((id) => normalizePath(id.split('?')[0] ?? ''))
    .filter((id) => id.startsWith(english))
}

/**
 * The Vite plugin: `languageTarget` on every import that names `i18n/` or comes from a file under `i18nDir`, and a
 * build of another language that still holds an English area fails (`englishLeftovers`). `i18nDir` is compared in
 * its real path, as Vite resolves ids (macOS `/var` is `/private/var`; a checkout may sit behind a symlink).
 */
export const i18nLanguage = (dir: string, language: string): Plugin => {
  const i18nDir = `${normalizePath(realpathSync(dir))}/`
  return {
    name: 'i18n-language',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (language === 'en' || !importer) return null
      const from = normalizePath(importer)
      if (!source.includes('i18n/') && !from.startsWith(i18nDir)) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved ? languageTarget(normalizePath(resolved.id), from, i18nDir, language) : null
    },
    generateBundle() {
      const left = englishLeftovers(this.getModuleIds(), i18nDir, language)
      if (left.length > 0) {
        const files = left.map((id) => id.slice(i18nDir.length)).join(', ')
        this.error(`i18n: a ${language} build still holds English: ${files}`)
      }
    },
  }
}
