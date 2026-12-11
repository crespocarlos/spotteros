// The words of getting in: the invite code on the sign-in screen (`inviteFirst`) and after it (`InviteRedeem`), the
// not-enrolled screen, the profile form (`OnboardingForm`) and the wait for the first block (`PreferencesHolding`).
// One shared lazy chunk (`i18n-onboarding`), loaded on demand. One export per message: `import * as onboarding`,
// so the names minify (docs/i18n.md).
import { brand } from '../../brand.ts'
import { plural } from '../format.ts'

// ---------- the profile form: the first-run steps, "Edit my answers" and Preferences ----------
// The equipment names and categories are the catalogue's (data/equipment.json, translated in data/i18n/) and are not here.

/** pt-BR gives 0 the "one" form: 0 reads "0 dias". */
const days = (n: number) =>
  plural(n, { one: n === 0 ? `${n} dias` : `${n} dia`, other: `${n} dias` })

// The step titles.
export const stepAbout = 'Sobre você'
export const stepSchedule = 'Agenda'
export const stepEquipment = 'Equipamentos'
export const stepHealth = 'Saúde e observações'

/** The fields in "Please fix: …", by field. */
export const fieldLabels = {
  experience: 'experiência',
  goal: 'objetivo',
  days: 'dias por semana',
  sessionMinutes: 'duração do treino',
  equipment: 'equipamentos',
  avoidEquipment: 'equipamentos a evitar',
  injuries: 'lesões',
  notes: 'observações',
}
/** The experience choices, by value. */
export const experience = {
  beginner: {
    label: 'Iniciante',
    hint: 'Começando na musculação, ou voltando depois de muito tempo parado',
  },
  intermediate: { label: 'Intermediário', hint: 'Treinando com regularidade há um ano ou mais' },
  advanced: { label: 'Avançado', hint: 'Vários anos de treino estruturado' },
}
/** The goal choices, by value. */
export const goals = {
  powerbuilding: {
    label: 'Força e volume',
    hint: 'Levantamentos pesados e trabalho de hipertrofia, juntos',
  },
  hypertrophy: {
    label: 'Ganhar massa muscular',
    hint: 'Mais repetições e volume para aumentar os músculos',
  },
  strength: {
    label: 'Ficar mais forte',
    hint: 'Pesos maiores e menos repetições nos exercícios principais',
  },
  fat_loss: { label: 'Perder gordura', hint: 'Manter a massa muscular enquanto perde gordura' },
  maintenance: {
    label: 'Manter',
    hint: 'Conservar o condicionamento que você tem, com menos tempo',
  },
  general_fitness: {
    label: 'Condicionamento geral',
    hint: 'Uma mistura equilibrada para se sentir mais em forma e saudável',
  },
}
/** The workout lengths, by the minutes of the choice. */
export const sessionLengths = {
  30: 'Até 30 minutos',
  45: 'Até 45 minutos',
  60: 'Até 1 hora',
  75: 'Até 1h15',
  90: 'Até 1h30',
  120: 'Até 2 horas',
}
/** The injury choices, by value. */
export const injuries = {
  shoulder: 'Ombro',
  elbow: 'Cotovelo',
  wrist: 'Punho',
  'lower-back': 'Lombar',
  knee: 'Joelho',
  hip: 'Quadril',
  neck: 'Pescoço',
  other: 'Outra',
}

// A field's error.
export const errorExperience = 'Escolha seu nível de experiência.'
export const errorGoal = 'Escolha um objetivo.'
export const errorDays = 'Escolha quantos dias por semana você pode treinar.'
export const errorDaysOrder = 'O primeiro número não pode ser maior.'
export const errorSessionMinutes = 'Escolha uma duração de treino.'
export const errorEquipment = 'Escolha pelo menos um equipamento.'
export const errorEquipmentAllAvoided = 'Mantenha pelo menos um equipamento que você aceita usar.'
export const errorNotesTooLong = (max: number) => `As observações podem ter até ${max} caracteres.`

// The form around the steps.
export const titleUpdate = 'Atualizar preferências'
export const titleResubmit = 'Editar suas respostas'
export const titleFirst = 'Configure seu treino'
export const descriptionUpdate =
  'Revise e atualize suas preferências abaixo. Vamos usá-las para montar seu próximo bloco.'
export const descriptionFirst = 'Conte sobre seu treino para montarmos seu primeiro bloco.'
/** On the first run, under the description: `language` names the deployment's language in itself (`LANGUAGE_NAMES`). */
export const programLanguage = (language: string) => `Seu programa será escrito em ${language}.`
export const saving = 'Salvando…'
export const noChanges = 'Nenhuma alteração'
export const updatePreferences = 'Atualizar preferências'
export const saveChanges = 'Salvar alterações'
export const saveAndContinue = 'Salvar e continuar'
export const next = 'Próximo'
export const pleaseFix = (fields: string) => `Corrija: ${fields}.`
export const prefLoadError =
  'Não foi possível carregar suas preferências anteriores. Você pode preencher de novo abaixo.'
export const needsLook = 'Algumas respostas precisam de revisão.'
export const saveOffline =
  'Não foi possível acessar o servidor. Verifique sua conexão e tente de novo.'
export const saveFailed = 'Algo deu errado. Tente de novo.'
/** "Step 2 of 4". */
export const stepOf = (n: number, total: number) => `Passo ${n} de ${total}`
export const progressLabel = 'Progresso da configuração'

// About you.
export const experienceLabel = 'Nível de experiência'
export const goalLabel = 'O que você quer do treino?'

// Schedule.
export const daysLabel = 'Dias por semana'
export const flexible = 'Minha semana é flexível'
export const everyDay = 'Já é todo dia'
export const pickDays = 'Escolha quantos dias você pode treinar.'
export const exactlyDays = (n: number) => `Exatamente ${days(n)} por semana.`
export const upToDays = (min: number, max: number) =>
  `${days(min)} por semana, até ${max} quando der.`
export const lengthLabel = 'Duração do treino'
export const lengthHint = 'O máximo que um treino pode levar, com aquecimento.'
export const lengthPlaceholder = 'Escolha a duração do treino…'

// Equipment.
export const equipmentTitle = 'Seus equipamentos'
export const clearAll = 'Limpar tudo'
export const selectAll = 'Selecionar tudo'
export const equipmentHowTo = 'Toque uma vez se você tem, duas para nunca usar.'
export const notOwned = 'Não tenho'
export const haveIt = 'Tenho'
export const neverUse = 'Nunca usar'
export const quickStart = 'Início rápido'
export const presetHint = 'Comece com um modelo pronto e ajuste abaixo.'
/** The equipment presets, by key (`EQUIPMENT_PRESETS` in constants/equipment.ts). */
export const presets = {
  commercial_gym: 'Academia completa',
  home_dumbbells: 'Em casa: halteres e banco',
  bodyweight: 'Só peso do corpo',
}
export const categoryNone = 'Nenhum'
export const categoryAll = 'Todos'
/** An item's state, for a screen reader, by state. */
export const equipmentStates = { none: 'não selecionado', own: 'tenho', avoid: 'nunca usar' }
/** The accessible name of an item: its state and what the next tap does. */
export const equipmentChip = (label: string, state: string, next: string) =>
  `${label}, ${state}. Toque para marcar como ${next}`
/** Said after a tap. */
export const equipmentAnnounce = (label: string, state: string) => `${label}: ${state}`
export const equipmentCount = (have: number, avoid: number) =>
  avoid > 0 ? `tenho ${have} · evito ${avoid}` : `tenho ${have}`
/** `count` is an `equipmentCount` line. */
export const equipmentTotal = (count: string, total: number) => `${count} de ${total}`

// Health and notes.
export const injuriesLabel = 'Lesões ou limitações'
export const injuryDetails = 'Detalhes'
export const injuryDetailsPlaceholder = 'ex.: dor no ombro direito acima da cabeça'
export const avoidExercises = 'Exercícios a evitar'
export const avoidExercisesPlaceholder = 'ex.: flexão, barra fixa'
export const favourites = 'Exercícios favoritos'
export const favouritesPlaceholder = 'ex.: supino reto com barra, levantamento terra romeno'
export const remarks = 'Outras observações'
export const remarksPlaceholder = 'Mais alguma coisa para o coach…'

// ---------- "Have an invite code?" after sign-in (`InviteRedeem`) ----------

export const label = 'Código de convite'
/** The code's shape in the empty field. */
export const placeholder = 'xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx'
export const join = 'Entrar'
export const checking = 'Verificando…'
export const empty = 'Digite o código que você recebeu.'
export const inviteOffline =
  'Não foi possível verificar o código. Verifique sua conexão e tente de novo.'
/** Why `redeem_invite` refused, by reason. */
export const inviteRefusals = {
  invalid_code: 'Esse código está errado, já foi usado ou expirou. Confira ou peça um novo.',
  too_many_attempts: 'Muitas tentativas. Espere uma hora e tente de novo.',
  already_enrolled: 'Este endereço já está na lista.',
  removed: 'Esta conta foi removida. Escreva para o suporte se for um engano.',
}
/** `google`: the build offers Google sign-in. */
export const notVerified = (google: boolean) =>
  `Seu endereço de e-mail não está confirmado. Saia, entre com um código por e-mail${google ? ' ou com o Google' : ''} e tente de novo.`

// ---------- the invite code typed on the sign-in screen (`inviteFirst`) ----------
// What the invite field says when the address could not be reserved.

/** Why `reserve_invite` refused, by reason. */
export const inviteFirstRefusals = {
  invalid_code:
    'Esse código de convite está errado, já foi usado ou expirou. Confira ou peça um novo.',
  too_many_attempts: 'Este código de convite foi tentado com endereços demais. Peça um novo.',
  invalid_email: 'Digite um endereço de e-mail válido.',
}
export const noEmail =
  'Não foi possível ler o endereço dessa conta do Google. Use um código por e-mail.'
export const inviteFirstOffline =
  'Não foi possível acessar o servidor. Verifique sua conexão e tente de novo.'
export const notChecked = 'Não foi possível verificar o código de convite. Tente de novo.'

// ---------- the person may not use the app yet (`NotEnrolled`) ----------
export const notEnrolledMessage = `Este endereço de e-mail não está na lista de ${brand.name}.`
export const notEnrolledNext = `${brand.name} funciona só por convite. Tem um código de convite? Digite abaixo. Se não tiver, peça a quem convidou você para adicionar este endereço, ou entre com o endereço que foi convidado.`
export const notEnrolledSubject = 'Pedido de acesso'
export const haveInviteCode = 'Tem um código de convite?'

// ---------- the profile is saved and the first block is not ready, or generation went wrong (`PreferencesHolding`) ----------
export const holdingPostGeneration = 'Estamos montando seu primeiro bloco.'
export const holdingWaiting =
  'Suas respostas foram salvas e seu primeiro bloco está sendo preparado.'
export const holdingEscalatedTimeout = 'Seu bloco está demorando mais que o esperado.'
export const holdingError = 'Houve um problema ao montar seu bloco.'
export const editAnswers = 'Editar minhas respostas'
export const holdingSubject = 'Primeiro bloco'
export const holdingEmailUs = 'Escreva para nós e vamos resolver.'
/**
 * What the waiting screen says about how long the first block takes. True with and without the optional
 * first-block run (COACH_FIRST_BLOCK_RUN, docs/coach.md "First block"): the build cannot know which is on.
 */
export const holdingUsualWait = 'Seu primeiro bloco costuma chegar em até um dia.'
export const holdingUnreachable = 'Não foi possível acessar o servidor. Tentando de novo.'
export const holdingChecksItself =
  'Esta página verifica sozinha. Você pode fechar o app e voltar depois.'

import type * as en from '../en/onboarding.ts'
import type { ParityCheck } from '../types.ts'
import type * as self from './onboarding.ts'

/** Parity with English, checked by tsc (docs/i18n.md). */
export type Parity = ParityCheck<typeof en, typeof self>
