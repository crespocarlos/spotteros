// The coach's words that reach the schedule, in Brazilian Portuguese. The shape and the comments are those of ./en.ts.

/** The movement patterns (scripts/exercises/vocab.ts), for a gap no entry of `gaps` names. */
const PATTERNS: Record<string, string> = {
  'horizontal-push': 'empurrar na horizontal',
  'vertical-push': 'empurrar na vertical',
  'chest-fly': 'crucifixo de peito',
  'horizontal-pull': 'puxar na horizontal',
  'vertical-pull': 'puxar na vertical',
  'rear-delt': 'deltoide posterior',
  'lateral-delt': 'deltoide lateral',
  squat: 'agachamento',
  hinge: 'flexão de quadril',
  'single-leg': 'perna única',
  'knee-extension': 'extensão de joelho',
  'knee-flexion': 'flexão de joelho',
  'calf-raise': 'panturrilha',
  'hip-abduction-adduction': 'abdução e adução de quadril',
  'elbow-flexion': 'bíceps',
  'elbow-extension': 'tríceps',
  'core-flexion': 'abdominal',
  'core-anti-extension': 'core anti-extensão',
  'core-anti-rotation': 'core anti-rotação',
  'core-lateral': 'core lateral',
  carry: 'carregamento',
};

/** "a, b ou c". */
const orList = (words: readonly string[]): string => (words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ou ${words[words.length - 1]}`);
/** "1, 2 e 3". */
const andList = (items: readonly number[]): string => (items.length <= 1 ? String(items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`);

export const dayTitles = {
  'Full Body': 'Corpo Inteiro',
  Upper: 'Superiores',
  Lower: 'Inferiores',
  Push: 'Empurrar',
  Pull: 'Puxar',
  Legs: 'Pernas',
  Bonus: 'Bônus',
};

export const dropBonusDay = 'Você fez menos de 7 em cada 10 treinos planejados no último bloco, então este bloco tem um dia de treino a menos.';
export const earlyDeload = (early: number, last: number) => `Seus dois últimos treinos foram muito pesados, então este bloco tem a semana ${early} mais leve, além da semana ${last}.`;
export const shorterSessions = 'Seus treinos passaram da duração que você definiu, então um exercício acessório foi tirado de cada dia.';
export const extraSets = (n: number) => `Seus treinos pareceram fáceis, então ${n === 1 ? 'há 1 série a mais' : `há ${n} séries a mais`} no total nos seus exercícios acessórios.`;
export const excluded = (names: string) => `Deixados de fora a seu pedido: ${names}.`;
export const skipped = (names: string) => `Você pulou estes com frequência, então foram trocados quando possível: ${names}.`;
export const rotated = (names: string) => `Sua melhor série não melhorou nas últimas semanas de progressão nestes, então foram trocados por variações: ${names}.`;
export const swappedOut = (names: string, more: number) => (names === '' ? (more === 1 ? 'saiu 1 outro' : `saíram ${more} outros`) : `saíram ${names}${more > 0 ? ` e mais ${more}` : ''}`);
export const broughtIn = (names: string, more: number) => (names === '' ? (more === 1 ? 'entrou 1 outro' : `entraram ${more} outros`) : `entraram ${names}${more > 0 ? ` e mais ${more}` : ''}`);
export const ratingsUsed = (parts: readonly string[]) => `Com base nas suas avaliações: ${parts.join('; ')}.`;

export const returningLighter = (tenths: number) =>
  `Você ficou um tempo parado, então a semana 1 é mais leve: as séries listadas são cerca de ${tenths} em 10 de uma semana completa. A partir da semana 2, acrescente uma série onde estiver fácil.`;
export const gaps = {
  pull: { noun: 'exercício de puxar', suggestion: 'inclua uma barra fixa ou uma remada com toalha' },
  rearDelt: { noun: 'exercício de ombro posterior', suggestion: 'inclua um elástico ou um par de halteres leves' },
  biceps: { noun: 'exercício de bíceps', suggestion: 'inclua um elástico ou um par de halteres' },
  hamstring: { noun: 'exercício de posterior de coxa', suggestion: 'inclua um elástico ou um par de halteres' },
  press: { noun: 'exercício de empurrar', suggestion: 'inclua um par de halteres ou um elástico' },
  leg: { noun: 'exercício de pernas', suggestion: 'inclua um par de halteres ou um elástico' },
};
export const patternGap = (pattern: string) => `exercício de ${PATTERNS[pattern] ?? pattern.replace(/-/g, ' ')}`;
export const defaultSuggestion = 'inclua um par de halteres ou um elástico';
export const equipmentGap = (nouns: readonly string[], suggestion: string) => `Seus equipamentos não permitem nenhum ${orList(nouns)}: ${suggestion}.`;
export const shorterSessionsLimit = 'Alguns treinos passam da duração que você definiu; corte séries se estiver sem tempo.';
export const deloadWeek = (weeks: readonly number[], lessWeight: boolean) =>
  `${weeks.length === 1 ? `A semana ${weeks[0]} tem` : `As semanas ${andList(weeks)} têm`} menos séries${lessWeight ? '; use um pouco menos de peso' : ''}.`;

import type { ParityCheck } from '../../frontend/src/i18n/types.ts';
import type * as en from './en.ts';
import type * as self from './pt-BR.ts';

/** Parity with English, checked by tsc (docs/i18n.md). */
export type Parity = ParityCheck<typeof en, typeof self>;
