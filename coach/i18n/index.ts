import type { Language } from '../../frontend/brand-config.ts';
import { catalogLanguage, INSTANCE_ROOT } from '../../lib/catalog/load.ts';
import * as en from './en.ts';
import * as ptBR from './pt-BR.ts';

/** A dictionary's shape with its texts widened to `string`, so every language's file fits it (each checks its Parity). */
type Words<T> = { [K in keyof T]: T[K] extends string ? string : T[K] extends (...args: infer A) => infer R ? (...args: A) => R : Words<T[K]> };

/** The coach's words (`./en.ts`) in one language. */
export type CoachWords = Words<typeof en>;

/** Every language's coach words: a language of `LANGUAGES` (frontend/brand-config.ts) without an entry fails tsc here. */
const WORDS: Record<Language, CoachWords> = { en, 'pt-BR': ptBR };

export const coachWords = (language: Language): CoachWords => WORDS[language];

let deployment: Language | undefined;

/**
 * The deployment's language (`language` of `instance/spotter.config.json`, read once as the build reads it): what the
 * coach writes a new block in, and stamps on it.
 */
export function deploymentLanguage(): Language {
  deployment ??= catalogLanguage(INSTANCE_ROOT);
  return deployment;
}

/** A split's day title ("Upper A") in `words`: the name before the letter is translated, the letter kept. */
export function dayTitle(title: string, words: CoachWords): string {
  const [, name = title, letter] = /^(.+?)(?: ([A-Z]))?$/.exec(title) ?? [];
  const translated = (words.dayTitles as Record<string, string>)[name] ?? name;
  return letter === undefined ? translated : `${translated} ${letter}`;
}
