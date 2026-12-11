// Formatting that depends on the build's language: plurals and numbers. The words themselves live in the
// dictionaries (`i18n/en/*.ts`); a dictionary function calls `plural` with its own forms, so each language
// decides its own word order. docs/i18n.md.

/** One text per plural category of the language; `other` is the one every language has. */
export type PluralForms = { other: string } & Partial<
  Record<Exclude<Intl.LDMLPluralRule, 'other'>, string>
>

/** The build's language (`language` of the instance config); English under node:test and Vitest. */
const LANGUAGE: string = typeof __LANGUAGE__ === 'undefined' ? 'en' : __LANGUAGE__

const PLURAL_RULES = new Intl.PluralRules(LANGUAGE)
const NUMBER_FORMAT = new Intl.NumberFormat(LANGUAGE)

/** The form of `forms` the language uses for `n`: `plural(2, { one: '2 day', other: '2 days' })` is "2 days". */
export const plural = (n: number, forms: PluralForms): string =>
  forms[PLURAL_RULES.select(n)] ?? forms.other

/** A number grouped the language's way: 12400 is "12,400" in English. */
export const formatNumber = (n: number): string => NUMBER_FORMAT.format(n)
