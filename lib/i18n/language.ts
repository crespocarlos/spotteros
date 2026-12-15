// The deployment's language: the one list of languages and the one parse of the config's `language` key. The build
// (`loadInstance`, frontend/brand-config.ts) and the Node side (the catalogue, the coach) both read it from here, so
// lib/ never depends on frontend/. A language other than English reads its words from frontend/src/i18n/<language>/,
// coach/i18n/<language>.ts and data/i18n/<language>/ (docs/i18n.md).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The languages the template has translated. The build, doctor and the schema's enum accept exactly these. */
export const LANGUAGES = ['en', 'pt-BR'] as const;

export type Language = (typeof LANGUAGES)[number];

const DEFAULT_LANGUAGE: Language = 'en';

const isLanguage = (value: unknown): value is Language => LANGUAGES.some((language) => language === value);

/** The `language` of a parsed config: one of `LANGUAGES`; absent is English. */
export function parseLanguage(raw: unknown): Language {
  if (raw === undefined) return DEFAULT_LANGUAGE;
  if (!isLanguage(raw)) throw new Error(`instance config: language must be one of ${LANGUAGES.join(', ')}`);
  return raw;
}

/** The config file the build reads in `dir`: `spotter.config.json`, else `spotter.config.example.json`, else null. */
function instanceConfigFile(dir: string): string | null {
  for (const name of ['spotter.config.json', 'spotter.config.example.json']) {
    const path = join(dir, name);
    if (existsSync(path)) return path;
  }
  return null;
}

const cache = new Map<string, Language>();

/**
 * The language of the config in `dir`: only its `language` key, so the rest of the config (a theme the build would
 * refuse, say) never stops the coach or the catalogue scripts. English when there is no config. Read once per file
 * and modification time: every `loadBank` asks, and a changed file is read again.
 */
export function readLanguage(dir: string): Language {
  const file = instanceConfigFile(dir);
  const key = file === null ? `none:${dir}` : `${file}:${statSync(file).mtimeMs}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  let language: Language = DEFAULT_LANGUAGE;
  if (file !== null) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`instance config: cannot read ${file}: ${(error as Error).message}`);
    }
    language = parseLanguage(raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>).language : undefined);
  }
  cache.set(key, language);
  return language;
}
