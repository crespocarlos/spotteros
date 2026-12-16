// Formatting that depends on the build's language: plurals, numbers and lists. The words themselves live in the
// dictionaries (`i18n/en/*.ts`); a dictionary function calls `plural` with its own forms, so each language
// decides its own word order. docs/i18n.md.

/** One text per plural category of the language; `other` is the one every language has. */
export type PluralForms = { other: string } & Partial<
  Record<Exclude<Intl.LDMLPluralRule, 'other'>, string>
>

/** The build's language (`language` of the instance config); English under node:test and Vitest. */
export const LANGUAGE: string = typeof __LANGUAGE__ === 'undefined' ? 'en' : __LANGUAGE__

/**
 * Each language of `LANGUAGES` (frontend/brand-config.ts) named in itself: "Your program will be written in Português
 * (Brasil)". parity.test.ts asks for one per language.
 */
export const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  en: 'English',
  'pt-BR': 'Português (Brasil)',
}

/** A language's own name; a code this build does not know is shown as it is. */
export const languageName = (language: string): string => LANGUAGE_NAMES[language] ?? language

const PLURAL_RULES = new Intl.PluralRules(LANGUAGE)
const NUMBER_FORMAT = new Intl.NumberFormat(LANGUAGE)

/** The form of `forms` the language uses for `n`: `plural(2, { one: '2 day', other: '2 days' })` is "2 days". */
export const plural = (n: number, forms: PluralForms): string =>
  forms[PLURAL_RULES.select(n)] ?? forms.other

// A plain list, no "and": "8, 8, 7" in English (the `unit` type), each language's own separator.
const LIST_FORMAT = new Intl.ListFormat(LANGUAGE, { type: 'unit' })

/** A number grouped the language's way: 12400 is "12,400" in English. */
export const formatNumber = (n: number): string => NUMBER_FORMAT.format(n)

/** Items one after another the language's way: `['8', '8', '7']` is "8, 8, 7" in English. */
export const formatList = (items: readonly string[]): string => LIST_FORMAT.format(items)
