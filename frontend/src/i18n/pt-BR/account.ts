// The words of the screens opened now and then, away from a workout: export and delete, the privacy notice, the
// terms gate, importing workouts, the admin page and asking for a new block. One shared lazy chunk
// (`i18n-account`), loaded on demand. One export per message: `import * as account` (docs/i18n.md).
//
// The privacy notice and the terms gate are part of the accepted terms: a change to their words needs a
// `TEMPLATE_TERMS_VERSION` bump in constants/copy.ts, or a deliberate new hash in termsText.test.tsx.
import { brand } from '../../brand.ts'
import type { Operator } from '../../operatorFacts.ts'
import { formatList, formatNumber, plural } from '../format.ts'

// ---------- "Export my data" and "Delete my account" (`AccountData`) ----------

export const loading = 'Carregando…'
export const close = 'Fechar'
export const cancel = 'Cancelar'
export const signOut = 'Sair'
export const preparing = 'Preparando…'

export const exportTitle = 'Exportar meus dados'
export const exportIntro =
  'Salva um arquivo com tudo o que está guardado sobre você: seu perfil, planos, treinos, séries e o convite que você usou. Seus treinos também vêm em uma planilha (CSV): uma linha por série, com os pesos em quilogramas e libras.'
export const exportFailed =
  'Não foi possível exportar seus dados. Verifique sua conexão e tente de novo.'
/** The middle of the saved file's name, by kind: `<app>-<word>-<date>.json` or `.csv`. Data. */
export const exportFileWord = { json: 'dados', csv: 'treinos' }
export const exportSaved = (name: string) => `Salvo como ${name}.`
export const exportAsked =
  'Pedimos ao seu navegador para salvar o arquivo. Se nada aconteceu, copie o conteúdo da caixa abaixo.'
export const exportCopyLabel = 'Seus dados em texto'
export const downloadJson = 'Baixar meus dados'
export const downloadCsv = 'Baixar treinos em CSV'

export const deleteTitle = 'Excluir minha conta'
/** `retention` is the deployment's backup sentence (`DELETION_RETENTION`). */
export const deleteBody = (retention: string) =>
  `Isto exclui para sempre seu perfil, planos, treinos e séries, e seu login. Não dá para desfazer. Nada sobre você fica no app, e o convite que você usou também é excluído. Exporte seus dados antes se quiser uma cópia. ${retention}`
/** The word a person types to confirm. */
export const confirmWord = 'excluir'
export const confirmLabel = (word: string) => `Digite ${word} para confirmar`
export const confirmError = (word: string) => `Digite ${word} para confirmar.`
export const deleteFailed =
  'Não foi possível excluir sua conta. Talvez nada tenha mudado: tente de novo.'
export const deleting = 'Excluindo…'
export const deleteSubmit = 'Excluir minha conta e meus dados'

/** The account is deleted but the sign-in could not be removed. */
export const signInKeptTitle = 'Seus dados foram excluídos'
/** `contact` is `emailContact` or `accountAskInviter`. */
export const signInKeptBody = (contact: string) =>
  `Seu perfil, planos e treinos foram apagados. Não foi possível remover sua conta de login automaticamente. ${contact} e ela será removida: o responsável pode concluir isso pelo painel. Sair limpa este aparelho.`
export const emailContact = (address: string) => `Escreva para ${address}`
export const accountAskInviter = 'Fale com quem convidou você'

// ---------- the privacy notice (`PrivacyBody`; `deletionRetention` also for `operator.ts`) ----------
// In plain English. DRAFT: the operator reviews every sentence before it is final (docs/privacy-review.md lists
// what to confirm). The deployment facts it states (who runs the app, which companies handle the data, the
// backups) come from the `operator` object of the instance config, never from an edit here.
// DRAFT TRANSLATION: this Portuguese notice and the terms gate below are not reviewed by a lawyer. The operator has
// them reviewed legally before launch (docs/privacy-review.md, "Translations").

interface PrivacySection {
  title: string
  /** Paragraphs. */
  body: string[]
}

/** The title of the section the support address follows. */
export const contactTitle = 'Contato'

/**
 * What happens to a deleted person's data in backups: ONE sentence, used by the privacy notice and the delete
 * sheet. It names the operator's own backup only when `backups.enabled` says there is one.
 */
export const deletionRetention = (op: Operator): string => {
  const { database, backups } = op
  const remain = `cópias de dados excluídos podem continuar lá por um tempo limitado, definido pelo plano do ${database}`
  return backups.enabled
    ? `O ${database} mantém seus próprios backups do banco de dados, e o responsável pelo app mantém um backup semanal criptografado por ${backups.retentionDays} dias; ${remain} e, no backup do responsável, por até ${backups.retentionDays} dias.`
    : `O ${database} mantém seus próprios backups do banco de dados; ${remain}.`
}

/**
 * The notice for one set of operator facts. `google`: the build offers Google sign-in, so Google is named; without
 * it the build's terms version carries a digest (`noticeDigest`, frontend/operator-config.ts).
 */
export const sections = (op: Operator, google: boolean): PrivacySection[] => [
  {
    title: `O que é ${brand.name}`,
    body: [
      `${brand.name} é ${op.description}. Ele monta para você um novo bloco de treino a cada poucas semanas e guarda seus treinos em um só lugar.`,
    ],
  },
  {
    title: 'Não é conselho médico',
    body: [
      `${brand.name} oferece orientação geral de treino. Não é conselho médico e não conhece seu histórico médico. Se você tem uma lesão ou um problema de saúde, consulte um médico ou fisioterapeuta antes de começar, e pare se algo doer.`,
      'Os planos são escritos por um programa de computador (um modelo de IA) a partir das suas respostas. Ele pode errar. Você é responsável pela forma como treina.',
      'Antes de começar, o app faz uma pergunta de saúde. Sua resposta não é guardada nem enviada a lugar nenhum: só fica registrado que você aceitou este aviso.',
    ],
  },
  {
    title: 'O que fica guardado sobre você',
    body: [
      'Seu nome e endereço de e-mail, e a data em que você aceitou este aviso.',
      'Seu perfil de treino: experiência, objetivo, dias por semana, duração do treino, equipamentos, lesões e as observações que você escreve.',
      'Seus planos (um novo bloco de treino a cada poucas semanas), as notas do coach escritas para eles e seus treinos: quando você treinou, por quanto tempo, quais exercícios, e o peso, as repetições e o esforço que você registrou.',
      'Seu celular também guarda uma cópia do seu plano atual, do treino em andamento e do próprio login, para o app abrir rápido e funcionar com conexão fraca. Sair ou excluir sua conta apaga essas cópias.',
      'Quando o app falha, ele pode enviar ao responsável um relatório de erro curto: a tela em que você estava, o tipo de erro e a versão do app, nunca nada que você digitou. São guardados no máximo 20 erros diferentes por dia, ligados à sua conta, por até 90 dias (os mais antigos são apagados sempre que o app envia um relatório novo), e eles são removidos quando você exclui a conta.',
      'Não há anúncios nem ferramentas de análise ou rastreamento.',
    ],
  },
  {
    title: 'Quem mais trata seus dados',
    body: [
      `O ${op.database} hospeda o banco de dados e o login, e envia o e-mail com seu código de login. Tudo o que está listado acima fica guardado lá.`,
      ...(op.mailProvider ? [`O e-mail de login é enviado pelo ${op.mailProvider}.`] : []),
      `O ${op.hosting} entrega o app ao seu celular. Como qualquer serviço de hospedagem na web, ele vê detalhes técnicos de cada acesso, como seu endereço IP.`,
      `A ${op.model.company} opera o modelo de IA${op.model.product ? ` (${op.model.product})` : ''} que escreve seu bloco. Ela recebe suas respostas de treino, suas observações, um resumo de como foram seus treinos recentes e as notas que você deixou sobre os treinos. Ela não recebe seu nome nem seu endereço de e-mail.`,
      ...(google
        ? [
            'O Google é contatado quando a tela de login abre, para desenhar o botão do Google, qualquer que seja a forma como você entra.',
          ]
        : []),
      'O YouTube (no modo sem cookies) é contatado só quando você aperta o play em um vídeo de exercício.',
    ],
  },
  {
    title: 'Por quanto tempo fica guardado',
    body: [
      'Seus dados ficam guardados até você excluir sua conta. Blocos e treinos antigos continuam lá para que seu progresso e seus gráficos continuem funcionando.',
      'Quando você exclui sua conta, os dados são removidos na hora, junto com seu login. Nada fica guardado sobre você, exceto o que diz a próxima frase.',
      deletionRetention(op),
      'Tentativas que falharam de usar um código de convite ficam guardadas por um dia, para impedir que alguém tente adivinhar códigos.',
    ],
  },
  {
    title: 'Suas escolhas',
    body: [
      'Em Configurações, "Exportar meus dados" gera um arquivo com tudo o que está guardado sobre você, e "Excluir minha conta" remove tudo, inclusive seu login. Os dois levam poucos segundos.',
      'Você também pode pedir por e-mail, usando o endereço abaixo.',
    ],
  },
  {
    title: contactTitle,
    body: ['Dúvidas sobre seus dados, ou um pedido que você não consegue fazer no app:'],
  },
  {
    title: 'Mudanças',
    body: [
      'Se este aviso mudar de um jeito que importe, o app pede que você o leia e aceite de novo.',
    ],
  },
]

export const updated = 'Dezembro de 2026'
export const lastUpdated = (date: string) => `Última atualização: ${date}`
/** Instead of the address, when the build has none. */
export const privacyAskInviter = 'Fale com quem convidou você.'
/** The subject of the email the contact link starts (after the app's name). */
export const supportSubject = 'Privacidade'

// ---------- the terms gate before onboarding (`TermsGate`): the health question and the line a person ticks ----------
// Part of the accepted terms, with the notice above and `disclaimer` in session.ts.

export const termsTitle = 'Uma coisa antes de começar'
/** What the gate says the first time it appears for someone who was already using the app and never accepted any version. */
export const addedIntro =
  'Adicionamos um aviso de privacidade e um aviso de saúde. Leia e continue.'
/** What the gate says to someone who accepted an older version: the notice changed. */
export const returningIntro = 'Atualizamos o aviso de privacidade. Leia e continue.'
/** The one line the person ticks before onboarding. */
export const label = 'Li o aviso de privacidade e entendo que isto não é conselho médico.'
export const readNotice = 'Ler o aviso de privacidade'
export const continueLabel = 'Continuar'
export const saving = 'Salvando…'
export const otherAccount = 'Usar outra conta'
export const saveFailed = 'Não foi possível salvar. Verifique sua conexão e tente de novo.'
// What stops Continue, first unmet first.
export const missingAnswer = 'Responda à pergunta de saúde para continuar.'
export const missingAcknowledge = 'Marque "Entendo" para continuar.'
export const missingTick = 'Marque a caixa para continuar.'

export const screeningTitle = 'Uma pergunta de saúde'
/**
 * The answer is never stored or sent: a "yes" only asks for `screeningAck` before Continue, and the server keeps
 * the accepted terms version, as for every line here.
 */
export const screeningQuestion =
  'Algum médico já disse para você evitar exercícios, ou você tem um problema no coração, dor no peito ou desmaios quando está em atividade, ou uma lesão que limita seus movimentos?'
export const screeningYes = 'Sim'
export const screeningNo = 'Não'
/** Shown after a "yes". */
export const screeningAdvice =
  'Consulte um médico antes de começar e mostre a ele o tipo de treino que você pretende fazer. Você ainda pode continuar.'
/** The tick a "yes" needs before Continue. */
export const screeningAck = 'Entendo, e vou consultar um médico antes.'

// ---------- "Import workouts" from a Strong or Hevy export (`ImportHistory`, its parser and its calls) ----------
// Not here: the titles an import stores on its workouts (`IMPORT_BLOCK_TITLE`, utils/importCsv.ts), which are data.

/** "1 treino", "1.200 treinos". pt-BR gives 0 the "one" form, so 0 takes the plural word: "0 treinos". */
const count = (n: number, one: string, other: string): string =>
  plural(n, {
    one: `${formatNumber(n)} ${n === 0 ? other : one}`,
    other: `${formatNumber(n)} ${other}`,
  })
const workouts = (n: number): string => count(n, 'treino', 'treinos')
const sets = (n: number): string => count(n, 'série', 'séries')

export const importTitle = 'Importar treinos'
export const importIntro =
  'Adicione seus treinos anteriores a partir de uma exportação do Strong ou do Hevy (um arquivo CSV de até 5 MB). Eles aparecem no seu histórico e no seu progresso, e o coach lê esses treinos. Exercícios que o app não conhece ficam de fora.'
export const fileLabel = 'Arquivo CSV'
export const unitLabel = 'Os pesos deste arquivo estão em'
export const unitHint =
  'Este arquivo não registra a unidade: o Strong grava os pesos na unidade em que o app estava configurado. Escolha a unidade antes de importar.'
export const chooseUnit = 'Escolha uma unidade'
export const kilograms = 'Quilogramas (kg)'
export const pounds = 'Libras (lb)'
export const importing = 'Importando…'
export const importButton = (n: number) => `Importar ${workouts(n)}`
export const tooLarge = 'Este arquivo tem mais de 5 MB. Exporte um período menor e tente de novo.'
export const unreadable = 'Não foi possível ler este arquivo. Escolha o arquivo CSV de novo.'

/** The parser's answers (utils/importCsv.ts). */
export const unknownHeader =
  'Este arquivo não é uma exportação do Strong ou do Hevy. Exporte seus treinos em CSV pelo Strong ou pelo Hevy e escolha esse arquivo.'
export const emptyFile = 'Este arquivo não tem nenhum treino.'

/** The server's refusal (importApi.ts). */
export const tooMany =
  'Você já importou o máximo de treinos que o app guarda (5.000). Não dá para adicionar mais.'
export const importRefused = 'A importação foi recusada.'
export const addedBeforeRefusal = (added: number) =>
  ` ${plural(added, {
    one: `${workouts(added)} deste arquivo ${added === 0 ? 'foram adicionados' : 'foi adicionado'}.`,
    other: `${workouts(added)} deste arquivo foram adicionados.`,
  })}`
export const notFinished = (added: number) =>
  `Não foi possível concluir a importação${added > 0 ? ` (${plural(added, { one: `${workouts(added)} adicionado`, other: `${workouts(added)} adicionados` })})` : ''}. Verifique sua conexão e importe o mesmo arquivo de novo: os treinos já adicionados não entram duas vezes.`
export const added = (created: number, existing: number) =>
  `${plural(created, {
    one: created === 0 ? 'Nenhum treino adicionado.' : `${workouts(created)} adicionado.`,
    other: `${workouts(created)} adicionados.`,
  })}${
    existing > 0
      ? plural(existing, {
          one: ` ${workouts(existing)} deste arquivo já estava lá.`,
          other: ` ${workouts(existing)} deste arquivo já estavam lá.`,
        })
      : ''
  }`

export const summaryToImport = (workoutCount: number, setCount: number) =>
  `${workouts(workoutCount)}, ${sets(setCount)} para importar.`
/** `names` are the first few unrecognised exercises as written in the file; `more` is how many others. */
export const summaryUnmatched = (
  exercises: number,
  setCount: number,
  names: string[],
  more: number,
) =>
  `${plural(exercises, {
    one:
      exercises === 0
        ? `${count(exercises, 'exercício', 'exercícios')} não reconhecidos`
        : `${count(exercises, 'exercício', 'exercícios')} não reconhecido`,
    other: `${count(exercises, 'exercício', 'exercícios')} não reconhecidos`,
  })}, por isso ${plural(setCount, {
    one: setCount === 0 ? `as ${sets(setCount)} ficam` : `a ${sets(setCount)} fica`,
    other: `as ${sets(setCount)} ficam`,
  })} de fora: ${formatList(names)}${more > 0 ? ` e mais ${more}` : ''}.`
export const noName = '(sem nome)'
export const summaryWarmups = (n: number) =>
  `${count(n, 'série de aquecimento', 'séries de aquecimento')} ${plural(n, {
    one: n === 0 ? 'deixadas' : 'deixada',
    other: 'deixadas',
  })} de fora.`
export const summaryOtherSkipped = (n: number) =>
  `${count(n, 'linha', 'linhas')} ${plural(n, {
    one: n === 0 ? 'deixadas' : 'deixada',
    other: 'deixadas',
  })} de fora: sem repetições nem tempo, um valor fora do intervalo ou uma data que não pôde ser lida.`

export const removeAsk = (source: string) =>
  `Remover todos os treinos importados do ${source}, com as séries deles? Os treinos que você registrou no app continuam. Você pode importar o arquivo de novo depois.`
export const removeButton = (source: string) => `Remover treinos importados do ${source}`
export const removing = 'Removendo…'
export const importRemoveFailed =
  'Não foi possível remover os treinos. Verifique sua conexão e tente de novo.'
export const removeDone = (n: number) =>
  plural(n, {
    one: n === 0 ? 'Nenhum treino removido.' : `${workouts(n)} removido.`,
    other: `${workouts(n)} removidos.`,
  })

// ---------- the in-app admin page (`#/admin`, `AdminPage`): people, invites, errors and admin activity ----------

export const adminTitle = 'Administração'
export const description =
  'Pessoas, convites e erros desta instalação. Os dados brutos estão no Supabase Studio (docs/admin.md).'
export const forbidden =
  'Esta página é para quem administra esta instalação. Sua conta não é uma delas.'
export const tryAgain = 'Tentar de novo'

export const failedAccess = 'Não foi possível verificar seu acesso.'
export const failedPeople = 'Não foi possível carregar as pessoas.'
export const failedInvites = 'Não foi possível carregar os convites.'
export const failedErrors = 'Não foi possível carregar os erros.'
export const failedActivity = 'Não foi possível carregar a atividade.'

/** What the database says when it refuses, in words for the screen (adminApi.ts). Data: by refusal code. */
export const adminReasons: Readonly<Record<string, string>> = {
  invalid_name: 'O nome precisa ter de 1 a 100 caracteres.',
  invalid_days: 'Os dias precisam ser de 1 a 30.',
  rate_limited: 'Convites demais na última hora. Tente de novo mais tarde.',
  not_open: 'Esse convite já foi usado, revogado ou expirou.',
  unknown_person: 'Essa pessoa não está na lista.',
  is_admin: 'Não dá para remover um admin aqui. Tire a permissão de admin antes (docs/admin.md).',
  already_removed: 'Essa pessoa já foi removida.',
}
export const adminRefused = 'O banco de dados recusou.'
export const unexpectedAnswer = 'resposta inesperada'

export const peopleTitle = (count: number) => `Pessoas (${count})`
export const adminBadge = 'admin'
/** Data: by a person's state. */
export const personStates = {
  active: 'Ativa',
  invited: 'Convidada, ainda não entrou',
  removed: 'Removida',
}
/** `state` is one of `personStates`; `lastWorkout` a `YYYY-MM-DD` date or null. */
export const personLine = (shortId: string, state: string, lastWorkout: string | null) =>
  `${shortId} · ${state}${lastWorkout ? ` · último treino ${lastWorkout}` : ''}`
export const remove = 'Remover'
export const removeLabel = (name: string) => `Remover ${name}`
export const removeConfirm = (name: string, shortId: string) =>
  `Remover ${name} (${shortId})? A pessoa perde o acesso agora. Os dados dela continuam.`
export const removeNow = 'Remover agora'
export const checkFailed = 'Não foi possível verificar essa pessoa.'
export const adminRemoveFailed = 'Não foi possível remover essa pessoa.'

export const invitesTitle = 'Convites'
export const inviteNameLabel = 'Nome da pessoa'
export const inviteDaysLabel = 'Válido por (dias)'
export const inviteDaysHint = 'De 1 a 30. O código só pode ser usado uma vez.'
export const createInvite = 'Criar convite'
export const createFailed =
  'Não foi possível criar o convite. Confira a lista abaixo antes de tentar de novo.'
export const revokeFailed = 'Não foi possível revogar o convite.'
/** The note above a new code: `createdLead`, then `createdOnce` in bold, then `createdTail`. */
export const createdLead = (name: string) => `Convite para ${name}. `
export const createdOnce = 'Este código aparece só uma vez.'
export const createdTail =
  ' Ele não fica guardado, só uma impressão digital dele. Envie para a pessoa agora.'
export const validUntil = (date: string) => `Válido até ${date}.`
export const copyCode = 'Copiar código'
export const copied = 'Copiado'
export const done = 'Pronto'
/** Data: by an invite's status. */
export const inviteStatuses = {
  open: 'aberto',
  used: 'usado',
  revoked: 'revogado',
  expired: 'expirado',
}
export const until = (date: string) => ` · até ${date}`
export const revoke = 'Revogar'
export const revokeLabel = (name: string) => `Revogar o convite de ${name}`

export const errorsTitle = 'Erros do app, últimos 7 dias'
export const noErrors = 'Nenhum erro relatado.'
/** `lastSeen` is `YYYY-MM-DD HH:MM`. */
export const errorLine = (occurrences: number, people: number, lastSeen: string) =>
  `${occurrences}× · ${plural(people, {
    one: people === 0 ? `${people} pessoas` : `${people} pessoa`,
    other: `${people} pessoas`,
  })} · último ${lastSeen}`
export const activityTitle = 'Atividade de administração'
export const noActivity = 'Nada ainda.'
/** Data: by the action code of the activity log. */
export const actions: Readonly<Record<string, string>> = {
  create_invite: 'criou um convite',
  revoke_invite: 'revogou um convite',
  remove_person: 'removeu uma pessoa',
}
/** `at` is `YYYY-MM-DD HH:MM`; `action` is one of `actions` (or the raw code); `target` may be null. */
export const activityLine = (at: string, who: string, action: string, target: string | null) =>
  `${at} · ${who} ${action}${target ? ` ${target}` : ''}`

// ---------- "Ask for a new block" and "What the coach used for this block" (`BlockRequestSheet`, from Plan) ----------
// The records are data, indexed at runtime.

const REFUSED: Readonly<Record<string, string>> = {
  no_block: 'Seu primeiro bloco ainda está a caminho. Você pode pedir outro quando ele chegar.',
  invalid: 'Esse motivo não foi aceito. Escolha um da lista e tente de novo.',
}

/** After "Ask for a new block", and while that request is open. True with and without the first-block run. */
export const requested = 'Pedido feito. Seu bloco novo costuma chegar em até um dia.'
/**
 * What the sheet says when `request_new_block` refuses (the codes of db/migrations/022_block_requests.sql);
 * undefined for a code it does not know. `limit` is the server's (`block_request_status`), never a number here.
 */
export const blockRequestRefused = (code: string, limit: number): string | undefined =>
  code === 'limit_reached'
    ? plural(limit, {
        one: 'Você pediu um bloco novo nos últimos 30 dias. Pode pedir de novo quando esse pedido tiver mais de 30 dias.',
        other: `Você pediu ${limit} blocos novos nos últimos 30 dias. Pode pedir de novo quando um deles tiver mais de 30 dias.`,
      })
    : REFUSED[code]

export const blockRequestTitle = 'Pedir um bloco novo'
export const loadFailed = 'Não foi possível verificar seus pedidos. Tente de novo daqui a pouco.'
export const sendFailed = 'Não foi possível enviar seu pedido. Tente de novo daqui a pouco.'
export const keepTraining =
  'Continue treinando neste bloco até lá. O que você registra fica no seu histórico.'
export const blockRequestIntro =
  'O coach monta um bloco novo para você, normalmente em até um dia. Ele substitui este a partir do dia em que chegar. O que você registra fica no seu histórico.'
export const why = 'Por quê? (opcional)'
/** The reasons to choose from, by `BlockRequestReason`. */
export const blockRequestReasons = {
  too_hard: 'Pesado demais',
  too_easy: 'Leve demais',
  wrong_equipment: 'Equipamento errado',
  other: 'Outro motivo',
}
/** "You can ask twice in 30 days. 1 left." */
export const budget = (limit: number, left: number) => {
  const times = limit === 1 ? 'uma vez' : limit === 2 ? 'duas vezes' : `${limit} vezes`
  const rest =
    left === 0
      ? 'Nenhum restante agora.'
      : plural(left, { one: `Resta ${left}.`, other: `Restam ${left}.` })
  return `Você pode pedir ${times} em 30 dias. ${rest}`
}
export const sending = 'Enviando…'
export const send = 'Pedir um bloco novo'

// ---------- what the coach used for this block ----------
export const inputsTitle = 'O que o coach usou para este bloco'
export const inputsNothing = 'Nada foi registrado para este bloco.'
/** The reasons in the sentence "Because ...", by `BlockRequestReason`. */
export const reasonWords = {
  too_hard: 'estava pesado demais',
  too_easy: 'estava leve demais',
  wrong_equipment: 'usava o equipamento errado',
  other: 'outro motivo',
}
/** The first-run form's labels (`GOALS`, `EXPERIENCE_OPTIONS` in onboarding/model.ts), copied: BlockRequestSheet.test.tsx keeps them equal. */
export const goals: Readonly<Record<string, string>> = {
  powerbuilding: 'Força e volume',
  hypertrophy: 'Ganhar massa muscular',
  strength: 'Ficar mais forte',
  fat_loss: 'Perder gordura',
  maintenance: 'Manter',
  general_fitness: 'Condicionamento geral',
}
export const experience: Readonly<Record<string, string>> = {
  beginner: 'Iniciante',
  intermediate: 'Intermediário',
  advanced: 'Avançado',
}
export const goalTerm = 'Objetivo'
export const experienceTerm = 'Experiência'
export const daysTerm = 'Dias por semana'
export const daysRange = (low: number, high: number) =>
  low === high ? `${low}` : `${low} a ${high}`
export const lengthTerm = 'Duração do treino'
export const minutes = (n: number) => `Até ${n} minutos`
export const equipmentTerm = 'Equipamentos'
export const items = (n: number) =>
  plural(n, { one: n === 0 ? `${n} itens` : `${n} item`, other: `${n} itens` })
export const adherenceTerm = 'Treinos feitos no último bloco'
export const percentPlanned = (pct: number) => `${pct}% do planejado`
export const effortTerm = 'Esforço médio'
export const effortOf5 = (n: number) => `${n} de 5`
export const chosenByTerm = 'Exercícios escolhidos por'
export const chosenByModel = 'O coach'
export const chosenByPlanner = 'O planejador padrão'
export const askedTerm = 'Você pediu este bloco'
export const because = (reason: string) => `Porque ${reason}`
export const noReason = 'Nenhum motivo informado'
// The notes reach only the model (the prompt); injuries filter the exercises for both the model and the planner.
export const modelCaption =
  'Suas observações e lesões também foram usadas, do jeito que você escreveu no seu perfil.'
export const plannerCaption =
  'Suas lesões também foram usadas, para deixar de fora exercícios que conflitam com elas.'

import type * as en from '../en/account.ts'
import type { ParityCheck } from '../types.ts'
import type * as self from './account.ts'

/** Parity with English, checked by tsc (docs/i18n.md). */
export type Parity = ParityCheck<typeof en, typeof self>
