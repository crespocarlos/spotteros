// The title of the optional bonus day, in every language the coach writes (`dayTitles.Bonus` of coach/i18n/<language>.ts;
// coach/i18n/i18n.test.ts keeps the two equal). The coach's facts (coach/history/facts.ts) and the app (`isBonusDay`,
// frontend/src/stats/recommendedDay.ts) both read a stored day's title through `isBonusTitle`, so a block written in
// any language, or before a language change, counts its bonus day the same way. No import: the app's entry reads it.

/** The bonus day's title by language code. */
export const BONUS_TITLES: Readonly<Record<string, string>> = { en: 'Bonus', 'pt-BR': 'Bônus' };

const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BONUS = new RegExp(`^(?:${Object.values(BONUS_TITLES).map(literal).join('|')})(?:\\s|$)`, 'i');

/** Whether a stored day title names the bonus day ("Bonus", "Bônus", either followed by more words). */
export const isBonusTitle = (title: string): boolean => BONUS.test(title.trim());
