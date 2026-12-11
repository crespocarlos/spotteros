import { existsSync, readFileSync } from 'node:fs'
import { type OperatorConfig, parseOperator } from './operator-config.ts'
import { parseTheme, type Theme } from './theme-config.ts'

// The deployment's own name, read at build time from `instance/spotter.config.json` (or the example beside it)
// by vite.config.ts and the e2e config. Pure parsing plus one file read, so a node test can run it.

export interface Brand {
  name: string
  shortName: string
}

/**
 * The languages the app has dictionaries for, one folder each under `src/i18n/` (docs/i18n.md). The one list:
 * the build, doctor and the schema's enum accept exactly these.
 */
export const LANGUAGES = ['en', 'pt-BR'] as const

export type Language = (typeof LANGUAGES)[number]

/** Everything the build reads from the instance config. */
export interface Instance {
  brand: Brand
  theme: Theme
  operator: OperatorConfig
  language: Language
}

const DEFAULT_LANGUAGE: Language = 'en'
const ROOT_KEYS = ['$schema', 'brand', 'theme', 'operator', 'language']
const NAME_MAX = 30
const SHORT_NAME_MAX = 12
// No markup characters and no control characters: the name goes into HTML, the manifest and a mailto subject.
const UNSAFE = /[<>&"]/
const hasControlCharacter = (text: string): boolean => [...text].some((c) => c.charCodeAt(0) < 32)

function field(brand: Record<string, unknown>, key: keyof Brand, max: number): string {
  const value = brand[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`instance config: brand.${key} must be a non-empty string`)
  }
  const text = value.trim()
  if (text.length > max)
    throw new Error(`instance config: brand.${key} is longer than ${max} characters`)
  if (UNSAFE.test(text) || hasControlCharacter(text))
    throw new Error(`instance config: brand.${key} must not contain < > & " or control characters`)
  return text
}

/** Checks a parsed config file and returns its brand; throws a message that names the field. */
export function parseBrand(raw: unknown): Brand {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('instance config: the file must hold a JSON object')
  }
  const root = raw as Record<string, unknown>
  for (const key of Object.keys(root)) {
    if (!ROOT_KEYS.includes(key)) throw new Error(`instance config: unknown key "${key}"`)
  }
  const brand = root.brand
  if (typeof brand !== 'object' || brand === null || Array.isArray(brand)) {
    throw new Error('instance config: "brand" must be an object')
  }
  const fields = brand as Record<string, unknown>
  for (const key of Object.keys(fields)) {
    if (key !== 'name' && key !== 'shortName')
      throw new Error(`instance config: unknown key "brand.${key}"`)
  }
  return {
    name: field(fields, 'name', NAME_MAX),
    shortName: field(fields, 'shortName', SHORT_NAME_MAX),
  }
}

const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.some((language) => language === value)

/** The `language` of a parsed config: one of `LANGUAGES`; absent is English. */
export function parseLanguage(raw: unknown): Language {
  if (raw === undefined) return DEFAULT_LANGUAGE
  if (!isLanguage(raw)) {
    throw new Error(`instance config: language must be one of ${LANGUAGES.join(', ')}`)
  }
  return raw
}

function readConfig(dir: URL): unknown {
  const own = new URL('spotter.config.json', dir)
  const file = existsSync(own) ? own : new URL('spotter.config.example.json', dir)
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`instance config: cannot read ${file.pathname}: ${(error as Error).message}`)
  }
}

/** The brand of `<dir>/spotter.config.json`, else of `<dir>/spotter.config.example.json`. */
export function loadBrand(dir: URL): Brand {
  return parseBrand(readConfig(dir))
}

/**
 * Every check the build runs on `<dir>`'s config (brand, theme with its contrast rules, operator facts, language), in the
 * build's order; throws the first failure's message. vite.config.ts and `npm run doctor` both call it, so doctor
 * passes exactly the configs the build accepts.
 */
export function loadInstance(dir: URL): Instance {
  return checkInstance(readConfig(dir))
}

/**
 * The deployment's language, for the Node side (the coach, the catalogue loader): `loadInstance(dir).language`, so it
 * is read and checked as the build reads it. A folder with neither config file (a test's scratch folder) is English.
 */
export function loadLanguage(dir: URL): Language {
  const any = ['spotter.config.json', 'spotter.config.example.json'].some((name) =>
    existsSync(new URL(name, dir)),
  )
  return any ? loadInstance(dir).language : DEFAULT_LANGUAGE
}

function checkInstance(raw: unknown): Instance {
  const brand = parseBrand(raw)
  const root = raw as Record<string, unknown>
  return {
    brand,
    theme: parseTheme(root.theme),
    operator: parseOperator(root.operator),
    language: parseLanguage(root.language),
  }
}

/** The sections of a saved config that a new brand is written beside. */
export interface SavedSections {
  theme?: unknown
  operator?: unknown
  language?: unknown
}

/**
 * The `theme` and `operator` of a saved config's text (`file` names it in the message). Text that is not a JSON
 * object throws: writing a new config over it would silently drop whatever those sections held.
 */
export function savedSections(text: string, file: string): SavedSections {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error(
      `${file} is not valid JSON (${(error as Error).message}), so its operator and theme cannot be kept: fix or delete the file, then try again`,
    )
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(
      `${file} does not hold a JSON object, so its operator and theme cannot be kept: fix or delete the file, then try again`,
    )
  }
  const { theme, operator, language } = raw as Record<string, unknown>
  return {
    ...(theme !== undefined ? { theme } : {}),
    ...(operator !== undefined ? { operator } : {}),
    ...(language !== undefined ? { language } : {}),
  }
}

/**
 * The config to write for a new brand, for `npm run setup` and `npm run customize`: the saved `operator` and
 * `language` kept as they are, and `theme` when given (an empty one is left out), else the saved theme. Checked as `loadInstance` checks a
 * file, so what is written is what the build accepts; throws the first failure's message.
 */
export function buildInstanceConfig(
  brand: Brand,
  saved: SavedSections,
  theme?: Record<string, unknown>,
): Record<string, unknown> {
  const nextTheme = theme ?? saved.theme
  const config: Record<string, unknown> = {
    $schema: './spotter.config.schema.json',
    brand: { name: brand.name, shortName: brand.shortName },
    ...(nextTheme !== undefined && !isEmptyObject(nextTheme) ? { theme: nextTheme } : {}),
    ...(saved.operator !== undefined ? { operator: saved.operator } : {}),
    ...(saved.language !== undefined ? { language: saved.language } : {}),
  }
  checkInstance(config)
  return config
}

const isEmptyObject = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && Object.keys(value).length === 0

/** The theme of the same file; an empty theme keeps the template's colours. */
export function loadTheme(dir: URL): Theme {
  const raw = readConfig(dir)
  parseBrand(raw) // the file's shape (root keys, brand) is checked in one place
  return parseTheme((raw as Record<string, unknown>).theme)
}

/** The operator facts of the same file; an absent `operator` keeps the template's facts. */
export function loadOperator(dir: URL): OperatorConfig {
  const raw = readConfig(dir)
  parseBrand(raw)
  return parseOperator((raw as Record<string, unknown>).operator)
}
