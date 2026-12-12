#!/usr/bin/env node
/**
 * Whether the template catalogue's translations (`data/i18n/<language>/`) still translate today's English. Each entry
 * stores `source`, a hash of the English it was translated from (`translationSource`, lib/catalog/load.ts).
 *
 *   node scripts/i18n-sources.ts                       list the entries whose English changed since; exit 1 when any did
 *   node scripts/i18n-sources.ts --write <id>...       after translating those entries again: store their new hashes
 *
 * `--write` with no id refreshes nothing: name the ids you translated, so an entry still to translate stays listed.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { translationSource } from '../lib/catalog/load.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const LISTS = [
  { name: 'exercises.json', idField: 'id' },
  { name: 'equipment.json', idField: 'key' },
] as const;

type Translation = Record<string, Record<string, unknown>>;

/** Per language and list, the ids whose stored `source` is missing or no longer the hash of the template's English. */
export function staleTranslations(): { language: string; name: string; ids: string[] }[] {
  const out: { language: string; name: string; ids: string[] }[] = [];
  for (const language of readdirSync(join(DATA, 'i18n'))) {
    for (const { name, idField } of LISTS) {
      const template = JSON.parse(readFileSync(join(DATA, name), 'utf8')) as Record<string, unknown>[];
      const translation = JSON.parse(readFileSync(join(DATA, 'i18n', language, name), 'utf8')) as Translation;
      const ids = template.filter((e) => translation[String(e[idField])]?.source !== translationSource(name, e)).map((e) => String(e[idField]));
      out.push({ language, name, ids });
    }
  }
  return out;
}

function write(ids: readonly string[]): void {
  const wanted = new Set(ids);
  for (const language of readdirSync(join(DATA, 'i18n'))) {
    for (const { name, idField } of LISTS) {
      const path = join(DATA, 'i18n', language, name);
      const translation = JSON.parse(readFileSync(path, 'utf8')) as Translation;
      const template = JSON.parse(readFileSync(join(DATA, name), 'utf8')) as Record<string, unknown>[];
      let changed = 0;
      for (const entry of template) {
        const id = String(entry[idField]);
        const own = translation[id];
        if (own === undefined || !wanted.has(id)) continue;
        // `source` first, so a diff of the file shows it beside the id.
        translation[id] = { source: translationSource(name, entry), ...Object.fromEntries(Object.entries(own).filter(([k]) => k !== 'source')) };
        changed += 1;
      }
      if (changed > 0) {
        writeFileSync(path, `${JSON.stringify(translation, null, 2)}\n`);
        console.log(`${language}/${name}: ${changed} source hash${changed === 1 ? '' : 'es'} stored`);
      }
    }
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === '--write') write(args.slice(1));
  else if (args.length > 0) {
    console.error('usage: i18n-sources.ts [--write <id>...]');
    process.exit(1);
  } else {
    const stale = staleTranslations().filter((s) => s.ids.length > 0);
    for (const s of stale) console.log(`${s.language}/${s.name}: the English changed, translate again: ${s.ids.join(', ')}`);
    if (stale.length > 0) process.exit(1);
    console.log('every translation translates the current English');
  }
}
