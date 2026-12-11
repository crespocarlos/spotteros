// The Progress tab's statistics (`StatsBody`, a lazy chunk): the summary, History, Charts, Exercises and the
// sentences `stats/progress.ts` and `stats/blocks.ts` write. Exercise and muscle group names are coach data and
// arrive untranslated. One export per message: consumers `import * as progress`, so the names minify
// (docs/i18n.md). The records and arrays are data, indexed at runtime.
import type { PluralForms } from '../format.ts'
import { formatList, formatNumber, plural } from '../format.ts'

type Status = 'below' | 'within' | 'above'

/** "1 treino", "0 treinos", "3 treinos": pt-BR gives 0 the "one" plural form, so 0 takes the plural word. */
const count = (n: number, one: string, other: string): string =>
  plural(n, { one: `${n} ${n === 0 ? other : one}`, other: `${n} ${other}` })
const workouts = (n: number) => count(n, 'treino', 'treinos')

export const tabHistory = 'Histórico'
export const tabCharts = 'Gráficos'
export const tabExercises = 'Exercícios'
export const sectionsLabel = 'Seções do progresso'

// ---------- the summary tiles ----------
export const summaryLabel = 'Resumo'
export const weekValue = (done: number, target: number) => `${done} de ${target}`
export const weekLabel = 'treinos nesta semana'
export const weekNote = 'os dias do plano'
export const streakLabel = (weeks: number) =>
  plural(weeks, {
    one: weeks === 0 ? 'semanas seguidas' : 'semana seguida',
    other: 'semanas seguidas',
  })
export const streakNote = 'semanas que cumpriram o plano'
export const noneYet = 'Nenhum ainda'
export const lastLabel = 'último treino'
export const recordsLabel = (n: number) =>
  plural(n, {
    one: n === 0 ? 'recordes pessoais' : 'recorde pessoal',
    other: 'recordes pessoais',
  })
export const recordsNote = 'nos últimos 30 dias'

// ---------- shared sentences ----------
export const retry = 'Tentar de novo'
export const setsFailed = 'Não foi possível carregar suas séries.'
export const thisWeekSoFar = 'Esta semana até agora'
export const thisWeek = 'Esta semana'
export const weekOf = (day: string) => `Semana de ${day}`
/** The unlock line's nouns: a chart counts workouts, rated workouts or workouts with sets. */
export const nounWorkout = { one: 'treino', other: 'treinos' } satisfies PluralForms
export const nounRatedWorkout = {
  one: 'treino avaliado',
  other: 'treinos avaliados',
} satisfies PluralForms
export const nounWorkoutWithSets = {
  one: 'treino com séries',
  other: 'treinos com séries',
} satisfies PluralForms
/** `noun` is already in the form `missing` asks for. */
export const logMore = (missing: number, have: number, need: number, noun: string) =>
  `Registre mais ${missing} ${noun} para ver este gráfico (${have} de ${need} até agora).`
/** "2 Nov 2025", when a range crosses a year. */
export const dayWithYear = (day: string, year: string) => `${day} de ${year}`
export const range = (from: string, to: string) => `${from} – ${to}`

// ---------- History ----------
export const historyTitle = 'Seus treinos'
export const historyEmpty =
  'Termine seu primeiro treino e ele aparece aqui, com um calendário dos dias em que você treinou.'
export const previousMonth = 'Mês anterior'
export const nextMonth = 'Próximo mês'
export const previousIcon = '‹'
export const nextIcon = '›'
/** Monday first. */
export const weekdayInitials = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'] as const
export const calendarNote = (summary: string) =>
  `Os dias preenchidos com um ponto são dias em que você treinou. ${summary}`
export const heatmapTitle = 'Últimos 6 meses'
export const heatmapNote = (summary: string) =>
  `${summary} Um quadrado mais claro é um dia com dois treinos.`
export const monthNone = (label: string) => `${label}: nenhum treino.`
export const monthDays = (label: string, days: readonly number[]) =>
  `${label}: ${count(days.length, 'dia de treino', 'dias de treino')}${
    days.length === 0
      ? ''
      : plural(days.length, {
          one: `, no dia ${formatList(days.map(String))}`,
          other: `, nos dias ${formatList(days.map(String))}`,
        })
  }.`
export const heatmapNone = (months: number) => `Nenhum treino nos últimos ${months} meses.`
export const heatmap = (total: number, months: number, month: string, top: number) =>
  `${workouts(total)} nos últimos ${months} meses, a maioria em ${month} (${top}).`

// ---------- the workout list and the block comparison ----------
export const blocksEarlier = 'Treinos anteriores'
/** A second block with the same name. */
export const blockDuplicate = (label: string, n: number) => `${label} nº ${n}`
export const blockWithRange = (label: string, range: string) => `${label} (${range})`
export const blockDoneOf = (done: number, planned: number) => `${done} de ${planned} treinos`
export const noEffort = 'sem esforço avaliado'
export const blockEffort = (word: string, avg: string) => `esforço ${word} ${avg}`
export const noLength = 'sem duração'
export const blockMinutes = (minutes: number) => `${minutes} min`
export const current = 'Atual'
/** The block button's spoken name: its label, the range when the label has none, then the summary. */
export const blockAriaLabel = (
  label: string,
  range: string | null,
  current: boolean,
  parts: readonly string[],
  estimated: boolean,
) =>
  `${label}${range === null ? '' : `, ${range}`}${current ? ', atual' : ''}, ${parts.join(', ')}${estimated ? ', estimado' : ''}`
export const effortOutOf5 = (word: string, avg: string) => `${word} ${avg}/5`
export const noWorkouts = 'Nenhum treino neste bloco ainda.'
export const rated = (word: string, effort: number) => `${word} · ${effort}/5`
export const rate = 'Avaliar esforço'
export const rateFor = (workout: string) => `Avaliar o esforço de ${workout}`
export const notRated = 'Não avaliado'
export const showMore = (n: number) => `Mostrar mais ${n}`
export const firstInProgress = (done: number) =>
  `Seu primeiro bloco está em andamento: ${workouts(done)} até agora.`
export const compareCaption = 'Comparar blocos'
export const compareBlock = 'Bloco'
export const compareDone = 'Feitos'
export const compareEffort = 'Esforço'
export const compareMinutes = 'Minutos'
export const compareDoneOf = (done: number, planned: number) => `${done} de ${planned}`
export const compareEstimated = ' (plano estimado)'
export const compareEffortValue = (word: string, avg: string) => `${word} ${avg}`
export const compareShowLast = (n: number) => `Mostrar os últimos ${n} blocos`
export const compareAll = (n: number) => `Todos os blocos (${n})`

// ---------- Charts ----------
export const chartsTitle = 'Gráficos'
export const chartsEmpty =
  'Seu primeiro treino libera os gráficos. Cada um responde a uma pergunta sobre seu treino.'
export const chartLoading = (title: string) => `Carregando ${title}`
export const confirmSets = (unlock: string) =>
  `Confirme as séries nos seus treinos para ver este gráfico: toque nos círculos numerados abaixo de um exercício. ${unlock}`
export const logWeight = (unlock: string) =>
  `Registre peso e repetições em um treino para ver como sua semana se compara com a faixa do coach. ${unlock}`
export const tapColumn = 'Toque em uma coluna para ver o valor.'
export const pickColumn = (title: string) => `${title}: escolha uma coluna`
export const pickRow = (title: string) => `${title}: escolha uma linha`
export const tapRow = 'Toque em uma linha para ler. A caixa tracejada é a faixa semanal.'
export const chartColumn = 'Coluna'
export const chartDetail = 'Detalhe'
export const chartPlanned = 'Planejado'
export const chartNone = 'nenhum'

export const weeklyTitle = 'Treinos por semana'
export const weeklyValueHead = 'Treinos'
export const weeklyLegend =
  'Uma barra cheia cumpriu o plano; uma barra só com contorno, não. A linha tracejada é o plano.'
export const weeklyTarget = (n: number) => `Plano: ${n}`
export const weeklyDetail = (lead: string, done: number, target: number) =>
  `${lead}: ${done} de ${count(target, 'treino planejado', 'treinos planejados')}`
export const weeklyTakeaway = (done: number, target: number) =>
  plural(target, {
    one:
      target === 0
        ? `Você treinou ${done} de ${target} dias planejados nesta semana`
        : `Você treinou ${done} de ${target} dia planejado nesta semana`,
    other: `Você treinou ${done} de ${target} dias planejados nesta semana`,
  })
export const weeklySummary = (weeks: number, target: number, met: number) =>
  `Treinos por semana nas últimas ${weeks} semanas, com um plano de ${target}. Você cumpriu o plano em ${met} de ${weeks} semanas.`

export const effortTitle = 'Quão pesados seus treinos pareceram'
export const effortEmpty = (unlock: string) =>
  `Avalie quão pesado cada treino pareceu, logo depois dele ou na aba Histórico. ${unlock}`
export const effortSummary = (total: number, low: number, high: number) =>
  `Esforço de 1 (fácil) a 5 (o máximo que você aguenta), nos seus ${count(total, 'treino avaliado mais recente', 'treinos avaliados mais recentes')}. O coach lê uma média igual ou abaixo de ${low} como fácil e igual ou acima de ${high} como muito pesada.`
export const effortValueHead = 'Esforço'
export const effortEasyBand = 'Fácil: o coach adiciona séries'
export const effortHardBand = 'Muito pesado: o coach alivia'
export const effortLegend = 'As faixas sombreadas mostram onde o coach muda seu próximo bloco.'
export const effortDetail = (day: string, workout: string, value: number) =>
  `${day}: ${workout}, esforço ${value} de 5`
export const effortLead = (total: number, avg: string) =>
  plural(total, {
    one: `Seu último treino avaliado teve esforço ${avg} de 5`,
    other: `Seus últimos ${total} treinos avaliados tiveram média de ${avg} de 5`,
  })
export const effortTwoHard = (lead: string) =>
  `${lead}, e os dois últimos foram muito pesados. O coach pode começar seu próximo bloco mais leve.`
export const effortVeryHard = (lead: string) => `${lead}: muito pesado.`
export const effortEasy = (lead: string) => `${lead}: fácil.`
export const effortMiddle = (lead: string) => `${lead}: um meio-termo sólido.`

export const durationTitle = 'Quanto tempo seus treinos levam'
export const durationEmpty = (unlock: string) =>
  `${unlock} Treinos sem cronômetro ou com mais de 6 horas ficam de fora.`
export const durationSummary = (total: number) =>
  `Minutos por treino nos seus ${count(total, 'treino mais recente', 'treinos mais recentes')}, com os minutos planejados de cada dia como um traço curto.`
export const durationValueHead = 'Minutos'
export const durationReferenceHead = 'Minutos planejados'
export const durationLegend =
  'Os pontos são seus treinos; os traços curtos são os minutos que o coach planejou.'
export const durationDetail = (
  day: string,
  workout: string,
  minutes: number,
  planned: number | null,
) => `${day}: ${workout}, ${minutes} min${planned === null ? '' : ` (planejado: ${planned} min)`}`
export const durationLead = (total: number, median: number) =>
  plural(total, {
    one: `Seu último treino levou ${median} min`,
    other: `Seus últimos ${total} treinos levaram ${median} min`,
  })
export const durationNoPlan = (lead: string, total: number) =>
  plural(total, { one: `${lead}.`, other: `${lead}, em geral.` })
export const durationClose = (lead: string, plan: number) =>
  `${lead}, perto dos ${plan} min planejados.`
export const durationLonger = (lead: string, gap: number, plan: number) =>
  `${lead}, ${gap} min a mais que os ${plan} min planejados.`
export const durationShorter = (lead: string, gap: number, plan: number) =>
  `${lead}, ${gap} min a menos que os ${plan} min planejados.`

export const e1rmExercise = 'Exercício'
export const e1rmOption = (name: string, n: number) => `${name} (${n})`
export const e1rmTitle = (name: string) => `${name}: carga máxima estimada`
export const e1rmSummary = (name: string, unitName: string, total: number, records: number) =>
  `Carga máxima estimada para uma repetição de ${name}, em ${unitName}, calculada a partir da sua melhor série de cada treino, em ${workouts(total)}. ${count(records, 'recorde pessoal', 'recordes pessoais')}.`
export const e1rmValueHead = (unit: string) => `Carga máxima estimada (${unit})`
export const e1rmLegend =
  'Calculado a partir do peso e das repetições (peso × (1 + repetições ÷ 30)), em séries de 1 a 12 repetições. Uma estrela marca um novo melhor resultado.'
export const e1rmDetail = (day: string, name: string, weight: string, pr: boolean) =>
  `${day}: ${name}, cerca de ${weight} para uma repetição${pr ? ', um recorde pessoal' : ''}`
export const e1rmOnce = (name: string, weight: string) =>
  `${name}: cerca de ${weight} para uma repetição. Registre mais uma vez para ver uma tendência.`
export const e1rmUp = (change: number, unit: string) => `${formatNumber(change)} ${unit} a mais`
export const e1rmDown = (change: number, unit: string) => `${formatNumber(change)} ${unit} a menos`
export const e1rmUnchanged = 'sem mudança'
export const e1rmLead = (name: string, weight: string, change: string, since: string) =>
  `${name}: cerca de ${weight} para uma repetição, ${change} desde ${since}`
export const e1rmWithRecords = (lead: string, records: number) =>
  `${lead}, com ${count(records, 'recorde pessoal', 'recordes pessoais')}.`
export const e1rmPlain = (lead: string) => `${lead}.`

export const volumeTitle = 'Peso levantado por semana'
export const volumeSummary = (weeks: number, unitName: string, deload: boolean) =>
  `Peso total vezes repetições em cada uma das últimas ${weeks} semanas, em ${unitName}. ${deload ? 'A semana de descarga aparece sombreada e marcada.' : ''}`
/** By weight unit. */
export const volumeValueHead = { kg: 'Quilogramas levantados', lb: 'Libras levantadas' }
export const volumeLegend =
  'Peso × repetições de cada série registrada. Uma coluna sombreada é a semana de descarga, mais leve.'
export const volumeShade = 'Descarga'
export const volumeDetail = (lead: string, load: string, deload: boolean) =>
  `${lead}: ${load} levantados${deload ? ' (semana de descarga, mais leve de propósito)' : ''}`
export const volumeNone = 'Nenhuma série registrada nesta semana ainda.'
export const volumeLead = (load: string) => `Você levantou ${load} nesta semana`
export const volumeDeload = (lead: string) =>
  `${lead}. Esta é a semana de descarga: mais leve de propósito.`
export const volumePlain = (lead: string) => `${lead}.`
export const volumeAfterDeload = (lead: string) =>
  `${lead}, subindo de novo depois da semana de descarga.`
export const volumeSame = (lead: string) => `${lead}, o mesmo que na semana passada.`
export const volumeMore = (lead: string, pct: number) =>
  `${lead}, ${pct}% a mais que na semana passada.`
export const volumeLess = (lead: string, pct: number) =>
  `${lead}, ${pct}% a menos que na semana passada.`

export const hardSetsTitle = 'Séries efetivas por grupo muscular'
export const hardSetsEarlier = 'Semana anterior'
export const hardSetsEarlierButton = '‹ Anterior'
export const hardSetsLater = 'Semana seguinte'
export const hardSetsLaterButton = 'Seguinte ›'
/** By status. */
export const hardSetsStatusWord: Record<Status, string> = {
  below: 'baixo',
  within: 'na faixa',
  above: 'alto',
}
/** By status. */
export const hardSetsStatus: Record<Status, string> = {
  below: 'abaixo da faixa',
  above: 'acima da faixa',
  within: 'dentro da faixa',
}
export const hardSetsDetail = (
  group: string,
  n: number,
  min: number,
  max: number,
  status: string,
) => `${group}: ${count(n, 'série efetiva', 'séries efetivas')} para ${min} a ${max}, ${status}`
export const hardSetsWhenCurrent = 'até agora nesta semana'
export const hardSetsWhenPast = 'naquela semana'
export const hardSetsUnknownOnly = 'Seus grupos musculares aparecem a partir do seu próximo bloco.'
export const hardSetsNone = (when: string) => `Nenhuma série registrada ${when}.`
export const hardSetsAllMet = (when: string) =>
  `Todos os grupos musculares estão dentro ou acima da faixa semanal ${when}.`
/** `names`: up to three groups; `count`: how many are below in all. */
export const hardSetsBelow = (names: readonly string[], total: number, when: string) => {
  const list =
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
  const verb = total > 3 ? 'e outros estão' : total === 1 ? 'está' : 'estão'
  return `${list} ${verb} abaixo da faixa semanal ${when}.`
}
/** Sets of exercises outside the block. */
export const hardSetsUncounted = (n: number) =>
  `${count(n, 'série', 'séries')} de exercícios fora deste bloco ${plural(n, {
    one: n === 0 ? 'não contam' : 'não conta',
    other: 'não contam',
  })}.`
/** `uncounted`: sets of exercises outside the block, 0 when the sentence is left out. */
export const hardSetsSummary = (when: string, details: readonly string[], uncounted: number) =>
  `Séries efetivas por grupo muscular ${when}, comparadas com a faixa semanal do coach. ${details.join('. ')}.${uncounted > 0 ? ` ${hardSetsUncounted(uncounted)}` : ''}`
export const hardSetsTableGroup = 'Grupo muscular'
export const hardSetsTableSets = 'Séries efetivas'
export const hardSetsTableRange = 'Faixa'
export const hardSetsTableStatus = 'Situação'
export const hardSetsTableRangeValue = (min: number, max: number) => `${min} a ${max}`

// ---------- Exercises ----------
export const exercisesTitle = 'Seus levantamentos'
export const exercisesLoading = 'Carregando seus levantamentos'
export const exercisesEmpty =
  'Confirme as séries em um treino (toque nos círculos numerados abaixo de um exercício) e sua carga máxima estimada em cada exercício com peso aparece aqui, junto com suas melhores repetições e isometrias nos outros. Um treino libera a lista; dois liberam uma tendência.'
export const strength = 'Força'
export const strengthEmpty = 'Adicione peso nos exercícios com carga para ver a evolução da força.'
export const bests = 'Melhores marcas'
export const bestsNote = 'Sua maior carga máxima estimada em cada exercício.'
export const exerciseRecords = (n: number) => ` · ${count(n, 'recorde', 'recordes')}`
export const showFewer = 'Mostrar menos'
export const showAll = (n: number) => `Mostrar todos os ${n}`
export const repsTitle = 'Repetições com o peso do corpo'
export const repsNote = 'O máximo de repetições em uma série em cada exercício.'
export const repsUnit = 'reps'
export const holdsTitle = 'Isometrias'
export const holdsNote = 'Sua isometria mais longa em cada exercício.'
export const holdsUnit = 's'
export const best = (value: number, unit: string) => `${value} ${unit}`

// ---------- calendar words only Progress uses ----------
/** Sunday first, as `Date.getUTCDay()` counts. */
export const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const
/** "9 Nov". */
export const dayMonth = (day: number, month: string) => `${day} de ${month}`
/** "Thu 26 Nov": `date` is a `dayMonth`. */
export const weekdayDate = (weekday: string, date: string) => `${weekday}, ${date}`

import type * as en from '../en/progress.ts'
import type { ParityCheck } from '../types.ts'
import type * as self from './progress.ts'

/** Parity with English, checked by tsc (docs/i18n.md). */
export type Parity = ParityCheck<typeof en, typeof self>
