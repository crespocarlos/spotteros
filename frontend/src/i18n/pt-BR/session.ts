// The words of the precached lazy screens, which open with no connection: the set editor, the "How to" sheet, an
// exercise's Feedback, Plan's coach note, the weight unit setting, the crash screen, the late-block card, the
// sign-in screen, the Settings sheet and the effort prompt, plus the disclaimer several lazy screens show. One
// shared lazy chunk (`i18n-session`), precached (offline-chunks.json). Exercise names, muscles and guidance are the
// coach's data. One export per message: `import * as session` (docs/i18n.md).
import { brand } from '../../brand.ts'
import type { Exclusion, ReasonCode, Refusal } from '../../exerciseApi.ts'
import type { Exercise } from '../../types.ts'
import { plural } from '../format.ts'

// ---------- the set editor (`SetEditorSheet`): the sets panel and the plate line ----------

/** Under the steppers. */
export const unconfirmedOnly = 'Estes números valem para as séries que você ainda não confirmou.'
export const done = 'Pronto'
/** The section's name: "Weight and reps for Squat". */
export const panel = (name: string) => `Peso e repetições de ${name}`
/** What a stepper changes, as its buttons name it: data, looked up by the stepper's `what`. */
export const stepperWhat = { weight: 'peso', reps: 'repetições', seconds: 'segundos' }
export const stepperDecrease = (what: string, who: string) => `Diminuir ${what} de ${who}`
export const stepperIncrease = (what: string, who: string) => `Aumentar ${what} de ${who}`
/** The input's name: "Weight in kg for Squat". */
export const stepperInput = (label: string, who: string) => `${label} de ${who}`
/** The label over the weight stepper: "Weight (kg)". */
export const stepperWeight = (unit: string) => `Peso (${unit})`
export const stepperWeightIn = (unit: string) => `Peso em ${unit}`
export const stepperSeconds = 'Segundos'
export const stepperReps = 'Repetições'
export const addWeight = 'Adicionar peso'
export const removeWeight = 'Remover peso'
/** "Suggested weight 62.5 kg · Same weight: aim for 8 reps". */
export const suggested = (weight: string, reason: string) => `Peso sugerido ${weight} · ${reason}`
/** Before last time, with its separator. */
export const target = (target: string) => `Meta ${target} · `
export const lastTime = (summary: string) => `Última vez: ${summary}`
export const firstTime = 'Primeira vez: ainda sem histórico'
export const editSet = 'Editar uma série'
export const doneEditing = 'Terminar edição'
/** The heading of a confirmed set: "Set 2". */
export const setNumber = (n: number) => `Série ${n}`
/** Who a confirmed set's steppers are for: "Squat, set 2". */
export const setOf = (name: string, n: number) => `${name}, série ${n}`
// The plate line for a barbell exercise.

/** "Lighter than the bar (20 kg)". */
export const platesBelowBar = (bar: string) => `Mais leve que a barra (${bar})`
/** "Per side: 25 + 15 kg · bar 20 kg". */
export const platesExact = (plates: string, bar: string) => `Por lado: ${plates} · barra ${bar}`
/** "Bar only (20 kg)". */
export const platesBarOnly = (bar: string) => `Só a barra (${bar})`
/** "Closest: 60 kg · per side: 20 kg". */
export const platesClosest = (total: string, plates: string) =>
  `Mais próximo: ${total} · por lado: ${plates}`
/** "Closest: 20 kg · bar only". */
export const platesClosestBar = (total: string) => `Mais próximo: ${total} · só a barra`

// ---------- the "How to" sheet (`GuidanceSheet`) ----------

export const draft =
  'Escrito pelo app, ainda não revisado por um profissional. Pare e pergunte a alguém na academia se tiver dúvida.'
export const guidanceLoading = 'Carregando como fazer…'
/** One line about why the full text is missing, above the cues that stand in for it. */
export const unavailable = {
  offline:
    'O passo a passo completo precisa de conexão na primeira vez. Mostrando as dicas por enquanto.',
  missing:
    'O passo a passo completo ainda não está disponível para este exercício. Mostrando as dicas.',
}
export const feedback = 'Feedback'
export const close = 'Fechar'
export const sectionsVideo = 'Vídeo'
export const sectionsEquipment = 'Equipamento'
export const sectionsCues = 'Dicas'
export const sectionsMuscles = 'Músculos trabalhados'
export const sectionsAlternatives = 'Alternativas'
export const sectionsFindIt = 'Onde encontrar'
export const sectionsSetUp = 'Preparação'
export const sectionsSteps = 'Passos'
export const sectionsMistakes = 'Erros comuns'
export const sectionsBreathing = 'Respiração'
export const sectionsSafety = 'Segurança'
/** Between the primary and the secondary muscles. */
export const musclesThen = ', depois '
export const alternativesHelp = 'Estes trabalham músculos parecidos de outro jeito.'
export const checkGym = 'Confira com a sua academia'
/** "Equipment: Cable machine". */
export const equipmentLine = (machine: string) => `Equipamento: ${machine}`
/** The player's title: "Squat: How to squat". */
export const videoTitle = (name: string, video: string) => `${name}: ${video}`
export const videoPrivacy =
  'Reproduzir carrega o YouTube, que pode definir cookies e ver seu endereço IP.'
export const videoPlay = 'Reproduzir vídeo'
export const videoOpen = 'Abrir no YouTube'
export const videoOpenUnchecked = 'Abrir no YouTube (não verificado)'
export const videoSearch = 'Pesquisar no YouTube'
export const videoSearchNote = (query: string) =>
  `Esta é uma pesquisa por “${query}”, não um vídeo verificado.`

// ---------- an exercise's Feedback (Swap, Rate, Never again) and Settings' "Excluded exercises" ----------
// (`ExerciseOptionsSheet`). Its Feedback title is `feedback` above.

/** The unresolved name's reason, shared by Swap and Rate. */
const NOT_IN_LIST = 'Este exercício não está na lista do coach'

export const reasons = {
  hurts: 'Dói',
  no_equipment: 'Sem equipamento',
  too_hard: 'Pesado demais',
  too_easy: 'Leve demais',
  dont_like: 'Não gosto',
  unclear: 'Não ficou claro',
} satisfies Record<ReasonCode, string>
/** The ratings. */
export const ratingGood = 'Bom'
export const ratingOk = 'OK'
export const ratingNotForMe = 'Não é para mim'
export const refusals = {
  stale_block: 'Seu plano mudou. Carregando o novo.',
  excluded: 'Esse exercício está fora do seu plano.',
  already_on_day: 'Esse exercício já está neste treino.',
  note_too_long: 'A observação é longa demais: no máximo 500 caracteres.',
  unknown_exercise:
    'Você pode avaliar ou tirar este exercício quando seu plano receber a atualização diária.',
} satisfies Partial<Record<Refusal, string>>
export const refusedOther = 'Isso não está mais disponível. Nada mudou.'
/** Why an alternative is offered (`match`, written by the coach). */
export const match = {
  movement: 'Mesmo movimento',
  muscle: 'Mesmos músculos',
} satisfies Record<NonNullable<Exercise['match']>, string>
export const exerciseOptionsOffline = 'Sem conexão. Nada mudou.'
export const exerciseOptionsSaveFailed = 'Não foi possível salvar. Nada mudou: tente de novo.'
export const noSwapLeft = 'Não há outro exercício para trocar neste bloco.'
export const swapped = (name: string) => `Trocado por ${name}`
export const noteSaved = 'Observação salva.'
export const saved = 'Salvo.'
export const rateFailed = 'Não foi possível salvar. Tente de novo.'
export const swapNoteNotInList = `${NOT_IN_LIST}, por isso não tem alternativas.`
export const swapNoteNotReady = 'As alternativas ainda não estão prontas para este bloco.'
export const swapNoteNothingFits = 'Nenhum outro exercício cabe aqui agora.'
export const swappedFrom = (name: string) => `Trocado de ${name}`
export const undoSwap = 'Desfazer troca'
export const swapTitle = 'Trocar pelo resto deste bloco'
export const rateTitle = 'Como foi?'
export const cannotRate = `${NOT_IN_LIST}, por isso não pode ser avaliado nem tirado.`
export const anythingToAdd = 'Algo a acrescentar? (opcional)'
/** After "it hurts": "Squat is left out from your next block." and why it cannot be swapped, if it cannot. */
export const leftOutNow = (name: string, whyNoSwap: string | null) =>
  `${name} fica fora do seu próximo bloco.${whyNoSwap ? ` ${whyNoSwap}` : ''}`
export const swapNow = 'Trocar agora'
export const noteLabel = 'Observação para o coach (opcional)'
export const saveNote = 'Salvar observação'
export const neverAgain = 'Nunca mais'
export const leftOut = 'Fora do seu próximo bloco. Você pode restaurar em Configurações.'
/** The confirmation of Never again. */
export const confirmLeaveOut = (name: string, whyNoSwap: string | null) =>
  `${name} vai ficar fora do seu próximo bloco. ${
    whyNoSwap
      ? `Este bloco continua com ele. ${whyNoSwap}`
      : 'Este bloco continua com ele, a não ser que você troque.'
  }`
export const swapItNow = 'Trocar agora'
export const leaveOut = 'Tirar do meu próximo bloco'
export const cancel = 'Cancelar'

export const excludedTitle = 'Exercícios excluídos'
export const excludedIntro =
  'Seus próximos blocos deixam estes de fora. Restaure um para que ele possa voltar.'
export const excludedReasons = {
  asked: 'Você escolheu Nunca mais',
  hurts: 'Você disse que dói',
} satisfies Record<Exclusion['reason'], string>
export const excludedRestored = (name: string) =>
  `${name} pode voltar a partir do seu próximo bloco.`
export const excludedRestoreFailed = 'Não foi possível restaurar. Nada mudou: tente de novo.'
export const excludedLoadFailed = 'Não foi possível carregar seus exercícios excluídos.'
export const excludedTryAgain = 'Tentar de novo'
export const excludedLoading = 'Carregando…'
export const excludedEmpty =
  'Nenhum exercício excluído. Para tirar um, abra o Feedback dele e escolha Nunca mais.'
export const excludedRestore = 'Restaurar'
export const excludedRestoreFor = (name: string) => `Restaurar ${name}`
export const excludedClose = 'Fechar'

// ---------- Plan's card of what the coach wrote for the block (`CoachNoteBody`) ----------

export const coachNoteTitle = 'Nota do coach'
export const showLess = 'Mostrar menos'
export const showAll = (n: number) => `Mostrar todas as ${n}`

// ---------- the weight unit setting (`WeightUnitField`) ----------

export const label = 'Unidade de peso'
export const hint = 'Suas séries são salvas do mesmo jeito; só muda o que você vê e digita.'
export const kg = 'Quilogramas (kg)'
export const lb = 'Libras (lb)'
export const weightUnitSaveFailed =
  'Não foi possível salvar sua unidade de peso. Verifique sua conexão e tente de novo.'

// ---------- the crash screen (`Crash`); its Reload button is `app.reload` ----------

export const crashTitle = 'Algo deu errado.'
export const startFresh = 'Sair e começar do zero'
export const confirmFresh = 'Sim, sair e limpar este aparelho'
/** The support email's subject (after the app's name). */
export const subject = 'O app parou de funcionar'
/** `address`: the support address, or null when the build has none. */
export const crashBody = (address: string | null) =>
  `Recarregue o app para continuar. Tudo o que você já salvou está seguro. ${
    address
      ? `Se continuar acontecendo, escreva para ${address}.`
      : 'Se continuar acontecendo, fale com quem convidou você.'
  }`
export const freshWarning =
  'Isto desconecta você e remove o que este aparelho guardou: um treino que você ainda não salvou será perdido. Toque de novo para continuar.'

// ---------- the card that says the next block is late (`PlanOverdueBody`) ----------

export const planOverdueTitle = 'Seu próximo bloco está atrasado'
/** `ago` is a plain-words time (`relativeDay`): "3 days ago". */
export const planOverdueBody = (ago: string) =>
  `Seu bloco terminou ${ago} e o próximo ainda não chegou. Você pode continuar treinando: os treinos deste bloco se repetem até o novo ficar pronto.`
/** The subject of the email the support link starts (after the app's name). */
export const supportSubject = 'Meu próximo bloco está atrasado'
export const emailSupport = 'Escrever para o suporte'

// ---------- the sign-in screen (`AuthGate`); the disclaimer under it is `disclaimer` below ----------
export const intro =
  'Um plano de treino feito para seus objetivos, equipamentos e agenda: um bloco novo de quatro semanas por mês, e seus treinos registrados em um só lugar.'
export const inviteOnly = 'Só por convite. Entre com o e-mail que recebeu o convite.'
export const haveInvite = 'Tenho um código de convite'
export const inviteLabel = 'Código de convite'
/** The code's shape in the empty field. */
export const invitePlaceholder = 'xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx'
export const inviteHint = 'É novo por aqui? Digite o código que você recebeu e entre abaixo.'
/** Between the Google button and the email form. */
export const or = 'ou'
export const email = 'E-mail'
export const emailMe = 'Enviar um código por e-mail'
export const sending = 'Enviando…'
export const sentCode = (length: number, email: string) =>
  `Enviamos um código de ${length} dígitos para ${email}.`
export const code = 'Código'
export const verify = 'Confirmar'
export const checking = 'Verificando…'
export const resendIn = (seconds: number) => `Enviar um código novo em ${seconds} s`
export const resend = 'Enviar um código novo'
export const canResend = 'Você já pode pedir um código novo.'
export const newCodeSent = 'Um código novo está a caminho.'
export const otherEmail = 'Usar outro e-mail'
export const acceptNotice = 'Ao continuar, você aceita o aviso de privacidade.'
export const enterCode = (length: number) => `Digite o código de ${length} dígitos do e-mail.`
// Errors. Only these sentences are shown: the provider's own message is read to pick one, never displayed.
export const tooManyCodes = 'Muitas tentativas. Espere um minuto e peça um código novo.'
export const codeWrong = 'Esse código está errado ou expirou. Confira ou peça um novo.'
export const authOffline =
  'Não foi possível acessar o servidor. Verifique sua conexão e tente de novo.'
export const codeFailed = 'Esse código não funcionou. Confira ou peça um novo.'
export const notInvited =
  'Esse endereço não está na lista de convidados. Use o e-mail que recebeu o convite.'
export const tooManyEmails = 'Muitos e-mails. Espere um minuto e tente de novo.'
export const sendFailed = 'Não foi possível enviar o código. Confira o endereço e tente de novo.'
export const googleFailed =
  'O login com o Google não funcionou. Tente de novo ou use um código por e-mail.'
export const googleUnavailable = 'O login com o Google está indisponível. Use um código por e-mail.'
/** The sign-up hook refused a new account: the address is not on the list and holds no reservation. */
export const inviteRequired =
  'Este app funciona só por convite. Digite seu código de convite acima e entre de novo.'

// ---------- the Settings sheet (`SettingsSheet`): its rows, the glossary and the version line ----------
// Loading and Privacy are app.ts's. Sign out is also the waiting screen's (`PreferencesHolding`).
export const signOut = 'Sair'
export const preferences = 'Preferências'
export const excluded = 'Exercícios excluídos'
export const admin = 'Administração'
export const exportData = 'Exportar meus dados'
export const importWorkouts = 'Importar treinos'
export const help = 'Ajuda e glossário'
export const deleteAccount = 'Excluir minha conta'
export const version = (version: string) => `Versão ${version}`
/** One term per concept, the same words the screens use (docs/ux/glossary.md). Data: drawn as a list. */
export const glossary: [term: string, meaning: string][] = [
  [
    'Bloco',
    'Seus treinos por algumas semanas, terminando com uma semana mais leve. Um bloco novo é montado quando ele termina.',
  ],
  [
    'Treino',
    'Um dia de treino do bloco: uma lista de exercícios que você faz em uma ida à academia.',
  ],
  ['Exercício', 'Um movimento dentro de um treino, como um agachamento ou uma remada.'],
  ['Série', 'Um grupo de repetições feitas sem pausa.'],
  ['Séries × repetições', '"3 × 8" quer dizer 3 séries de 8 repetições cada.'],
  [
    'Esforço',
    'Quão pesado o treino pareceu, de 1 (fácil) a 5 (máximo). Ele orienta seu próximo bloco.',
  ],
  ['Descanso', 'A pausa entre as séries. O cronômetro começa quando você conclui um exercício.'],
]

// ---------- after a workout: the effort prompt (`EffortPrompt`) and a new record (`NewRecord`) ----------
/** The effort sheet after Done. */
export const effortLogged = 'Treino registrado'
/** " · 45 min", after the lead. */
export const effortMinutes = (n: number) => ` · ${n} min`
/** " · 4/5 exercises". */
export const effortCount = (done: number, total: number) =>
  plural(total, {
    one: total === 0 ? ` · ${done}/${total} exercícios` : ` · ${done}/${total} exercício`,
    other: ` · ${done}/${total} exercícios`,
  })
/** "New personal record: Squat, Bench". */
export const effortRecords = (lead: string, names: string) => `${lead}: ${names}`
export const effortTitle = 'Como foi esse treino?'
export const effortHelp =
  'Esforço é quão pesado o treino pareceu: 1 é fácil, 5 é o máximo que você aguenta.'
/** The five ratings, easiest first. */
export const effortLabels = ['Fácil', 'Leve', 'Moderado', 'Pesado', 'Máximo'] as const
/** The marker on an exercise row whose confirmed sets beat every earlier workout (glossary: personal record). */
export const prMark = 'PR'
/** Its accessible name, and the lead of the line in the summary after Done. */
export const newPr = 'Novo recorde pessoal'
/** The "PR" mark's name for a screen reader: "New personal record: about 100 kg for one rep". */
export const prSpoken = (lead: string, weight: string) =>
  `${lead}: cerca de ${weight} para uma repetição`

// ---------- shared by lazy screens: the disclaimer (sign-in, terms gate, first-run form) and a required field ----------
// The disclaimer is part of the accepted terms (docs/i18n.md).
/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const disclaimer = `${brand.name} oferece orientação geral de treino, não conselho médico. Se você tem uma lesão ou um problema de saúde, consulte um médico ou fisioterapeuta antes de começar.`
/** After a label: the field must be filled in. */
export const required = '(obrigatório)'

import type * as en from '../en/session.ts'
import type { ParityCheck } from '../types.ts'
import type * as self from './session.ts'

/** Parity with English, checked by tsc (docs/i18n.md). */
export type Parity = ParityCheck<typeof en, typeof self>
