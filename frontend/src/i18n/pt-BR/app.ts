// The words the entry itself draws: the shell and status screens, the calendar and unit words the formatters use,
// Today and the workout, and the Plan tab. A message only lazy screens show lives in their group's file instead.
// One export per message, read as `import * as app from '../i18n/en/app'`: the bundler turns `app.reload` into a
// plain local, so no key name reaches the bundle (docs/i18n.md).
import type { WeekAdjustment } from '../../utils/weekAdjust.ts'
import { plural } from '../format.ts'

/** "1 série", "0 séries", "3 séries": pt-BR gives 0 the "one" plural form, so 0 takes the plural word. */
const count = (n: number, one: string, other: string): string =>
  plural(n, { one: `${n} ${n === 0 ? other : one}`, other: `${n} ${other}` })

// ---------- the shell: the tabs, page and sheet chrome, the shared controls of `ui/`, the status screens ----------

// The actions and states every screen shares: one message each, wherever it shows.
export const loading = 'Carregando…'
export const retry = 'Tentar de novo'
export const reload = 'Recarregar'
export const tryAgain = 'Tentar de novo'
export const checkAgain = 'Verificar de novo'
export const close = 'Fechar'
export const back = 'Voltar'
/** The Back button's accessible name; `place` is one of the `place*` words. */
export const backTo = (place: string) => `Voltar para ${place}`
/** Where Back goes, in the words of `backTo`. */
export const placeWorkouts = 'os treinos'
export const placeWaitingScreen = 'a tela de espera'
export const placeSignIn = 'o login'
/** A lazy part of the screen that could not be fetched (`lazyComponent`). */
export const partNotLoaded = 'Não foi possível carregar esta parte.'
/** When even the crash screen could not be loaded. */
export const crashFallback = 'Algo deu errado. Recarregue o app para continuar.'
/** The tab names, by route. */
export const tabNames = { today: 'Hoje', plan: 'Plano', progress: 'Progresso' }
/** The tab bar's accessible name. */
export const tabsLabel = 'Principal'
export const settings = 'Configurações'
/** The privacy page's title, and the link to it from Settings and the sign-in screen. */
export const privacy = 'Privacidade'
export const swapsFailed = 'Não foi possível carregar suas trocas'
/** The link at the foot of a status screen. */
export const emailSupport = 'Escrever para o suporte'
export const otherAccount = 'Usar outra conta'
export const signedInAs = (email: string) => `Conectado como ${email}`

// Retry screens. A `*Subject` is the support email's subject (after the app's name).
export const authUnavailableTitle = 'O login está indisponível.'
export const authUnavailableBody =
  'O login está com problemas agora. Você continua conectado: tente de novo daqui a pouco.'
export const authUnavailableSubject = 'Problema no login'
export const connectionErrorTitle = 'Não foi possível acessar o servidor.'
export const connectionErrorBody =
  'Não foi possível conectar. Verifique sua conexão e tente de novo.'
export const connectionErrorSubject = 'Problema de conexão'
export const preferencesErrorTitle = 'Suas preferências não carregaram.'
export const preferencesErrorBody = 'Não foi possível carregar suas preferências.'
export const preferencesErrorSubject = 'Preferências não carregaram'

// The person is signed in but may not use the app.
export const conflictMessage = 'Este e-mail já está vinculado a outra forma de login.'
export const conflictNextWithGoogle =
  'Saia e entre do mesmo jeito que da primeira vez: com o Google ou com um código por e-mail.'
export const conflictNext = 'Saia e entre com um código por e-mail.'
export const conflictSubject = 'Conflito de login'
export const notVerifiedMessage = 'Seu endereço de e-mail ainda não foi confirmado.'
export const notVerifiedNext =
  'Abra o e-mail de confirmação que enviamos e siga o link, ou saia e entre com um código por e-mail.'
export const notVerifiedSubject = 'E-mail não confirmado'
export const removedMessage = 'Esta conta foi desativada.'
export const removedNext = 'Se quiser voltar, escreva para nós e vamos analisar.'
export const removedSubject = 'Conta desativada'

// The block could not be shown.
export const scheduleErrorSubject = 'Problema no bloco'
export const loadFailedMessage = 'Não foi possível carregar seu bloco.'
export const loadFailedNext = 'Verifique sua conexão e toque em Tentar de novo.'
export const notReadyMessage = 'Seu bloco ainda não está pronto. Volte daqui a alguns minutos.'
export const notReadyNext =
  'Os blocos novos são montados uma vez por dia, de manhã (UTC). Toque em Verificar de novo mais tarde.'
export const emptyBlockMessage = 'Seu bloco atual não tem treinos.'
export const emptyBlockNext = 'Toque em Recarregar. Se continuar vazio, escreva para nós.'
export const tooNewMessage = 'Esta versão do app não consegue mostrar seu bloco.'
export const tooNewNext =
  'Seu bloco foi feito para uma versão mais nova. Toque em Recarregar para atualizar o app. Se esta tela voltar, escreva para nós.'

// ---------- words used on more than one screen, and the calendar and unit words the formatters use ----------

/** Beside every note the coach wrote. */
export const coachDisclaimer = 'Orientação geral de treino, não conselho médico.'
/** Under the week line on Today and Plan, when this week's sets were adjusted from last week (`utils/weekAdjust.ts`). */
export const weekAdjust: Record<Exclude<WeekAdjustment, 'none'>, string> = {
  fewer:
    'Nesta semana: uma série a menos nos exercícios com 3 ou mais séries. A semana passada foi pesada.',
  unfinished:
    'Nesta semana: uma série a menos nos exercícios com 3 ou mais séries. Na semana passada, alguns exercícios ficaram por fazer.',
  more: 'Nesta semana: uma série a mais no primeiro exercício de cada treino. A semana passada foi leve.',
}

/** January first. */
export const months = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const
export const monthsLong = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const
/** "Jun 1". */
export const monthDay = (month: string, day: number) => `${day} de ${month}`
/** "June 2026". */
export const monthYear = (month: string, year: number) => `${month} de ${year}`

// How long ago a day was (`relativeDay`, utils/dates.ts).
export const never = 'nunca'
export const today = 'hoje'
export const yesterday = 'ontem'
/** 2 to 13 days. */
export const daysAgo = (days: number) => `há ${days} dias`
/** 2 to 9 weeks. */
export const weeksAgo = (weeks: number) => `há ${weeks} semanas`
/** 2 months or more. */
export const monthsAgo = (months: number) => `há ${months} meses`

/** A weight unit in words, for a screen reader and a chart summary. The symbols (kg, lb) are not translated. */
export const unitNames = { kg: 'quilogramas', lb: 'libras' }

// ---------- Today and the workout in progress ----------
// The day cards, the exercise rows, the set circles, the rest and timer bars, the end-of-workout sheets and the
// save messages. In the entry: a workout runs offline.

/** The banner shown once, the first time a new block is open. */
export const newBlockTitle = 'Seu bloco novo está pronto'
export const newBlockBody = (block: string) =>
  `O ${block} tem treinos novos. Dê uma olhada no plano antes de começar.`
export const newBlockSeePlan = 'Ver o plano'
/** The actions several controls share: the new-block banner, the rest bar and the toast dismiss; the toasts of
 * Today and a swap undo; the rest bar and the effort sheet skip. */
export const dismiss = 'Dispensar'
export const undo = 'Desfazer'
export const skip = 'Pular'
/** Why Start waits. */
export const updatingBlock = 'Atualizando seu bloco…'
export const loadingHistory = 'Carregando seu histórico…'
/** The date range of the block in the header: "Jun 1 → Jun 28". */
export const dateRange = (from: string, to: string) => `${from} → ${to}`

export const dayStart = 'Começar'
export const dayExercises = (n: number) => count(n, 'exercício', 'exercícios')
/** A compact row's line: "5 exercises · 3 days ago". */
export const dayRowLine = (exerciseCount: string, last: string) => `${exerciseCount} · ${last}`
/** The same when the history could not be read. */
export const dayRowLineUnknown = (exerciseCount: string) => `${exerciseCount} · —`
export const dayNotDoneYet = 'ainda não feito'
export const dayInProgress = 'Treino em andamento'
export const dayNextUp = 'Próximo'
/** "5 exercises · about 45 min". */
export const dayFacts = (exerciseCount: string, minutes: number) =>
  `${exerciseCount} · cerca de ${minutes} min`
export const dayProgress = 'Progresso'
export const daySetsReps =
  'Cada exercício mostra séries × repetições: 4 × 8 são 4 séries de 8 repetições.'
export const daySwipeHint =
  'Deslize uma linha para a esquerda para concluir, ou toque em cada série'
export const dayShowExercises = 'Mostrar exercícios'
export const dayHideExercises = 'Ocultar exercícios'
export const dayFinishEarly = (left: number) =>
  plural(left, {
    one:
      left === 0
        ? 'Não falta nenhum exercício. Terminar?'
        : `Falta ${left} exercício. Terminar antes?`,
    other: `Faltam ${left} exercícios. Terminar antes?`,
  })
export const daySaving = 'Salvando…'
export const dayDone = 'Concluir'
export const dayCancel = 'Cancelar'
/** The toast after an undo took back more than one set. */
export const daySetsCleared = (n: number) =>
  plural(n, {
    one: n === 0 ? `${n} séries desfeitas` : `${n} série desfeita`,
    other: `${n} séries desfeitas`,
  })
/** The toast after a swipe confirmed sets. */
export const daySetsConfirmed = (n: number) =>
  plural(n, {
    one: n === 0 ? `${n} séries confirmadas` : `${n} série confirmada`,
    other: `${n} séries confirmadas`,
  })
export const daySwapLocked = 'Você já começou este exercício. Desfaça as séries dele para trocar.'

/** The status line of a day (`dayStatusLine`). */
export const statusNotDoneYet = 'Ainda não feito neste bloco'
export const statusLastDone = (when: string) => `Feito pela última vez ${when}`
/** Follows `lastDone`, with its separator. */
export const statusTimesThisBlock = (n: number) => ` · ${count(n, 'vez', 'vezes')} neste bloco`

export const exerciseFeedback = 'Feedback'
export const exerciseFeedbackFor = (name: string) => `Feedback: ${name}`
export const exerciseHowTo = 'Como fazer'
export const exerciseHowToFor = (name: string) => `Como fazer: ${name}`
/** "2 of 4 sets done", for a screen reader. */
export const exerciseProgress = (done: number, total: number) => `${done} de ${total} séries feitas`
/** For a screen reader, after the prescription of a done row. */
export const exerciseDone = (sets: number) => `Feito, ${count(sets, 'série', 'séries')}`
export const exerciseRest = (rest: string) => `${rest} de descanso`
/** The same, read after the prescription. */
export const exerciseRestSpoken = (rest: string) => `, ${rest} de descanso`
export const exerciseSwappedFrom = (name: string) => `Trocado de ${name}`
export const exerciseUndoSwap = (name: string) => `Desfazer troca: voltar para ${name}`
export const exerciseWeightAndReps = (name: string, value: string) =>
  `Peso e repetições de ${name}: ${value}`

/** The set circles' names, for a screen reader. */
export const circlesUndo = (set: number, name: string) => `Desfazer a série ${set} de ${name}`
export const circlesUndoWithLater = (set: number, name: string) =>
  `Desfazer a série ${set} de ${name} e as séries seguintes`
export const circlesConfirm = (set: number, total: number, name: string, value: string) =>
  `Confirmar a série ${set} de ${total} de ${name}: ${value}`
export const circlesLater = (set: number, total: number, name: string, next: number) =>
  `Série ${set} de ${total} de ${name}, confirme a série ${next} antes`

/** The prescription (`utils/prescription.ts`). */
export const prescriptionSeconds = ' s'
export const prescriptionMinutes = ' min'
/** "4 sets", when there are no reps to show. */
export const prescriptionSets = (n: number) => `${n} séries`
/** "4 sets", "1 set", in words. */
export const prescriptionSetsSpoken = (n: number) => count(n, 'série', 'séries')
/** The unit of a spoken count: `n` picks the form. */
export const prescriptionSecondWord = (n: number) =>
  plural(n, { one: n === 0 ? 'segundos' : 'segundo', other: 'segundos' })
export const prescriptionMinuteWord = (n: number) =>
  plural(n, { one: n === 0 ? 'minutos' : 'minuto', other: 'minutos' })
export const prescriptionRepWord = (n: number) =>
  plural(n, { one: n === 0 ? 'repetições' : 'repetição', other: 'repetições' })
/** "4 sets of 8 reps". */
export const prescriptionSpoken = (sets: string, reps: number, noun: string) =>
  `${sets} de ${reps} ${noun}`
/** "4 sets of 6 to 8 reps". */
export const prescriptionSpokenRange = (
  sets: string,
  min: number,
  max: number | undefined,
  noun: string,
) => `${sets} de ${min} a ${max} ${noun}`
/** Seconds, short: a rest under two minutes ("90 s"), a hold's value pill and its last time ("45 s"). */
export const seconds = (s: number) => `${s} s`
/** The rest from two minutes: "2 min", "2 min 30 s". */
export const prescriptionRestMinutes = (min: number) => `${min} min`
export const prescriptionRestMinutesSeconds = (min: number, s: number) => `${min} min ${s} s`

/** The value pill and its spoken form (`utils/setEntries.ts`); a hold's pill is `seconds`. */
export const controlReps = (n: number) => `${n} reps`
/** No weight yet on a weight-and-reps exercise: "Add kg · 8 reps". */
export const controlAddWeight = (unit: string, reps: number) => `Adicionar ${unit} · ${reps} reps`
export const controlSecondsSpoken = (s: number) =>
  plural(s, { one: s === 0 ? `${s} segundos` : `${s} segundo`, other: `${s} segundos` })
export const controlBodyweight = 'peso do corpo'
/** "60 kilograms, 8 reps". */
export const controlWeightSpoken = (weight: string, reps: number) =>
  `${weight}, ${plural(reps, {
    one: reps === 0 ? `${reps} repetições` : `${reps} repetição`,
    other: `${reps} repetições`,
  })}`
/** Last time: "12, 10, 9 reps". */
export const controlLastReps = (reps: string) => `${reps} reps`
export const controlLastBodyweight = 'Peso do corpo'
/** A weight and its reps: the value pill "60 kg × 8", a group of last time "60 kg × 8, 8, 7". */
export const weightTimesReps = (weight: string, reps: string) => `${weight} × ${reps}`
/** Between the groups of last time: "60 kg × 8, 8, 7; 55 kg × 6". */
export const controlLastGroupSeparator = '; '
/** The unit after a target: "6–8 reps", "20 s". */
export const controlTargetSeconds = 's'
export const controlTargetMinutes = 'min'
export const controlTargetReps = 'reps'

/** Why the pill starts at the suggested weight (`utils/progression.ts`). */
export const suggestionDeload = (percent: number) => `Descarga: ${percent}%`
export const suggestionDeloadSame = 'Descarga: mesmo peso'
export const suggestionBackTo = (weight: string) => `De volta a ${weight} depois da descarga`
export const suggestionUp = (added: number, unit: string, max: number, min: number) =>
  `+${added} ${unit}: você fez ${max} repetições em todas as séries, agora mire em ${min}`
export const suggestionSame = (aim: number) => `Mesmo peso: mire em ${aim} repetições`

export const restOver = 'Descanso encerrado'
export const restNext = 'Comece a próxima série'
export const restLabel = 'Descanso'
export const restAdd = (seconds: number) => `+${seconds} s`

/** The compact timer: "⏱ 12:34". */
export const timer = (elapsed: string) => `⏱ ${elapsed}`

/** Back during a workout. */
export const endTitle = 'Encerrar o treino?'
export const endBody = 'Salvar registra o que você terminou. Descartar joga este treino fora.'
export const endResume = 'Continuar'
export const endSave = 'Salvar o que fiz'
export const endDiscard = 'Descartar'
/** A stored workout whose timer started more than 8 hours ago. */
export const staleTitle = 'Continuar ou descartar este treino?'
export const staleBody = (day: string, started: string) =>
  `${day}, começado ${started}. Continuar reinicia o cronômetro a partir de agora, então o tempo registrado vai ficar curto.`
export const staleToday = (time: string) => `hoje às ${time}`
export const staleYesterday = (time: string) => `ontem às ${time}`
/** The device's own date words, then the time. */
export const staleOther = (date: string, time: string) => `em ${date} às ${time}`

/** The save of a finished workout (`useActiveWorkout`); its retry is `app.retry`. */
export const saveWithoutSets = 'Salvar sem as séries'
export const saveFailed = 'Não foi possível salvar o treino. Ele continua aqui'
export const saveConflict = 'Não foi possível salvar este treino como está. Salvar sem as séries?'
export const saveNotYet = 'Ainda não foi possível salvar. Seu treino continua aqui'
export const saveOffline = 'Sem conexão. O treino não foi salvo e continua aqui'
export const saveEarlierKept = 'Seu registro anterior foi mantido'
export const saveSetsLeftOut = 'Treino salvo. Algumas séries não puderam ser salvas sem conexão.'

/** Undo of a swap (`planActions.ts`): the toast's action is `undo`. Another slot of the day holds the exercise the undo would bring back. */
export const swapUndoRefused = (name: string) =>
  `Não foi possível desfazer a troca: ${name} já está neste treino.`
export const swapUndoFailed = 'Não foi possível desfazer a troca. Nada mudou.'

/** The "How to" slot while its chunk loads or cannot load. */
export const howToOffline = 'O "Como fazer" precisa de conexão na primeira vez que você abre.'

// ---------- the Plan tab, the shell around the tabs (`PlanView`) and the Progress tab's frame ----------

/** "Semana" is feminine: uma, duas. */
const WEEK_WORDS = ['', 'uma', 'duas', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito']

/** A block's name on screen: the stored `Workout 7` is "Block 7" (utils/blockLabel.ts). */
export const blockLabel = (n: string | number) => `Bloco ${n}`

// ---------- the week line (Today and Plan) ----------
export const weekOf = (week: number, weeks: number) => `Semana ${week} de ${weeks}`
/** The one sentence a deload week carries, on Today and Plan. */
export const deloadLine =
  'Semana de descarga: mais leve de propósito, para você se recuperar antes do próximo bloco.'

// ---------- the Plan tab ----------
export const headlineUpcoming = 'Começa em breve'
export const headlineDays = (n: number) => `${n} dias`
export const headlineEnded = 'Este bloco terminou'
export const headlineLate = 'O próximo está atrasado: veja em Hoje'
export const headlineOnItsWay = 'Um novo está a caminho'
export const headlineDay = (day: number, total: number) => `Dia ${day} de ${total}`
export const headlineDaysLeft = (n: number) =>
  plural(n, {
    one: n === 0 ? `faltam ${n} dias` : `falta ${n} dia`,
    other: `faltam ${n} dias`,
  })
/** "Jun 1 → Jun 28 · 4 workouts" (the count is not pluralised). */
export const dates = (from: string, to: string, workouts: number) =>
  `${from} → ${to} · ${workouts} treinos`
/** A block written before the deployment's language changed; `language` is named in itself. */
export const blockLanguage = (language: string) =>
  `Este bloco foi escrito em ${language}. O próximo segue o idioma do app.`
export const weeksTitle = (weeks: number) =>
  weeks === 1 ? 'A semana' : `As ${WEEK_WORDS[weeks] ?? weeks} semanas`
export const week = (n: number) => `Semana ${n}`
export const build = 'Progressão'
export const deload = 'Descarga'
/** Which weeks build up and which are lighter. `lighter` is never empty here. */
export const weeksBuild = (first: number) =>
  first <= 1
    ? ''
    : first === 2
      ? 'A semana 1 vai aumentando a carga.'
      : `As semanas 1 a ${first - 1} vão aumentando a carga.`
export const weeksLighter = (build: string, lighter: readonly number[]) => {
  const which =
    lighter.length === 1
      ? `A semana ${lighter[0]} é mais leve`
      : `As semanas ${lighter.slice(0, -1).join(', ')} e ${lighter[lighter.length - 1]} são mais leves`
  return `${build} ${which} para você se recuperar antes do próximo bloco.`.trim()
}
export const workoutsTitle = 'Treinos deste bloco'
export const startInstead = 'Começar este dia no lugar'
export const coachInputs = 'O que o coach usou para este bloco'
export const newBlock = 'Pedir um bloco novo'

// ---------- the coach's words ----------
/** Also the day card's link to it. */
export const coachBrief = 'Resumo do coach'
export const whatChangedTitle = 'O que mudou e por quê'
export const whatChangedIntro = (block: string) =>
  `Como o ${block} difere do seu último bloco, com base em como foram seus treinos.`
export const whatChangedGotIt = 'Entendi'

// ---------- the shell (PlanView) ----------
export const refreshFailed =
  'Não foi possível atualizar seus dados. O que você vê pode estar desatualizado.'
export const preferencesBoth =
  'Seu perfil precisa de mais algumas respostas, e adicionamos novas opções de equipamento.'
export const preferencesEquipment = 'Adicionamos novas opções de equipamento. Revise as suas.'
export const preferencesIncomplete =
  'Suas preferências não estão completas, então seu bloco pode não ser personalizado.'
export const preferencesComplete = 'Completar agora'
export const preferencesReview = 'Revisar agora'
/** Under Today: "12 workouts · 3 weeks streak". */
export const footer = (workouts: number, weeks: number) =>
  `${count(workouts, 'treino', 'treinos')} · ${plural(weeks, {
    one: weeks === 0 ? `${weeks} semanas seguidas` : `${weeks} semana seguida`,
    other: `${weeks} semanas seguidas`,
  })}`

// ---------- the Progress tab's frame ----------
export const progressOffline = 'O progresso precisa de conexão na primeira vez.'
export const historyFailed = 'Não foi possível carregar seu histórico.'

import type * as en from '../en/app.ts'
import type { ParityCheck } from '../types.ts'
import type * as self from './app.ts'

/** Parity with English, checked by tsc (docs/i18n.md). */
export type Parity = ParityCheck<typeof en, typeof self>
