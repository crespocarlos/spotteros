#!/usr/bin/env node
/**
 * Checks that this checkout is set up to build and run, and says what is missing. Read only: it prints names of
 * variables and secrets, never their values, and changes nothing.
 *
 *   npm run doctor                 # exits 1 only for a failure; a warning is something that will break, info is advice
 *   npm run doctor -- --strict     # warnings fail too: the gate before launch (docs/runbooks/launch.md)
 *
 * It runs the build's instance checks (a theme colour below a contrast rule warns, as in the build). Through `gh api`
 * (GET only) it reads names of secrets and variables; the one value it reads is BACKUP_RETENTION_DAYS, a day count.
 * With SUPABASE_ACCESS_TOKEN in the shell it reads the Supabase project's auth settings (a GET), and with the Netlify CLI
 * linked the names of the site's variables (scripts/doctor-platforms.ts).
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { blockWeeks, fallbackOnlyMode, MAX_BLOCK_WEEKS } from '../coach/config.ts';
import { catalogSyncProblems } from '../db/catalog-sync.ts';
import { type Language, loadInstance } from '../frontend/brand-config.ts';
import { DEFAULT_OPERATOR, type Operator } from '../frontend/src/operatorFacts.ts';
import { loadValidBank } from '../lib/catalog/validate.ts';
import { loadLocalEnv } from '../lib/env/load-env.ts';
import { MIN_BLOCK_WEEKS } from '../lib/schedule/weeks.ts';
import { diagnoseNetlify, diagnoseSupabase, NETLIFY_ENV, type NetlifyFacts, netlifyCli, readNetlify, readSupabase, SUPABASE_TOKEN, type SupabaseFacts } from './doctor-platforms.ts';
import { type IconSource, iconSource } from './icons.ts';
import { loadUpgradeNotes, NOTES_FILE, type UpgradeNote, type Where } from './upgrade-notes.ts';
import { githubRepo, UPSTREAM_REMOTE } from './upstream.ts';

export type Level = 'ok' | 'info' | 'warn' | 'fail';
export interface Check {
  level: Level;
  name: string;
  detail: string;
}

type Environment = 'production' | 'backup';
/** Names read from GitHub (`truncated` when more exist than the one page read), or why they could not be read. */
type Names = { names: string[]; truncated: boolean } | { error: string; status?: number };

/** What doctor read from GitHub: settings and names only, never a value. */
export interface GitHubFacts {
  repo: string;
  private: boolean;
  hasIssues: boolean;
  secrets: Names;
  variables: Names;
  /**
   * BACKUP_RETENTION_DAYS as backup.yml sees it (not a secret: compared with the notice): the `backup` environment's
   * variable, else the repository's, else null (unset); or why it could not be read. Absent when not read.
   */
  backupRetention?: { value: string | null; from: 'environment' | 'repository' | 'default' } | { error: string };
  environments: Record<Environment, Names>;
}

export interface DoctorInput {
  nodeVersion: string;
  env: Record<string, string | undefined>;
  /** The brand, the operator facts the privacy notice states and where they came from, or the message of the error that stopped loading them. */
  /** `language` is the build's (`language` of the config); absent is English. */
  /** `tracked`: whether git tracks the own file (it is git-ignored, so a deploy from the repository may lack it); absent when unknown. */
  instance: { brand: string; operator: Operator; source: 'own file' | 'template example'; icons: IconSource; language?: Language; tracked?: boolean; warnings?: string[] } | { error: string };
  /** The git remotes, or null when this is not a git checkout. */
  remotes: string[] | null;
  /** The repository on GitHub, or why it was not read. */
  github: GitHubFacts | { skipped: string };
  /** The template's upgrade notes (scripts/upgrade-notes.json), or why they could not be read. */
  notes: UpgradeNote[] | { error: string };
  /** The catalog syncs still to write (`catalogSyncProblems`), or the error of a broken overlay; not checked when absent. */
  catalog?: { problems: string[] } | { error: string };
  /** The Supabase project's auth settings, or why they were not read; not checked when absent. */
  supabase?: SupabaseFacts;
  /** The Netlify site's variable names, or why they were not read; absent counts as not read. */
  netlify?: NetlifyFacts;
}

export type GhResult = { ok: true; json: unknown } | { ok: false; status?: number; message: string };
/** Runs `gh api <path>`, a GET. Injected, so a test feeds canned answers and never reaches the network. */
export type GhApi = (path: string) => GhResult;

interface WorkflowNeeds {
  title: string;
  /** The GitHub environment its jobs run in: its secrets count as well as the repository's. */
  environment?: Environment;
  /** Secrets the workflow fails without. */
  secrets: string[];
  /** Secrets and variables it reads when set and does without otherwise. */
  optionalSecrets: string[];
  optionalVariables: string[];
  /** Needed only when the operator keeps its own backup (`operator.backups.enabled`). */
  backupsOnly?: boolean;
  /** Secrets of `secrets` the workflow does without while this repository variable exists (its value is not read). */
  waivedBy?: { variable: string; secrets: string[] };
}

/** Equals `engines.node` and `.nvmrc`: `npm ci` refuses an older Node (`.npmrc` `engine-strict`). */
const MIN_NODE = [22, 22, 1] as const;

/** Variables the app build needs, and variables only the coach and the operator tools need. */
const BUILD_ENV: [string, string][] = [
  ['VITE_SUPABASE_URL', 'the app cannot reach your Supabase project'],
  ['VITE_SUPABASE_ANON_KEY', 'the app cannot reach your Supabase project'],
  ['VITE_SUPPORT_EMAIL', 'launch-blocking: the support links and the crash screen lose their contact'],
];
const OPERATOR_ENV: [string, string][] = [['DATABASE_URL', 'the coach and the admin tools cannot reach the database']];

/**
 * What each workflow in .github/workflows reads from GitHub, by file name. workflows.test.ts keeps it equal to the
 * files: a new secret or variable fails there until it is listed here, as needed or optional.
 */
export const WORKFLOW_NEEDS: Record<string, WorkflowNeeds> = {
  'backup.yml': {
    title: 'Backup Database',
    environment: 'backup',
    secrets: ['BACKUP_AGE_PUBLIC_KEY', 'BACKUP_DATABASE_URL'],
    optionalSecrets: ['DATABASE_CA'],
    optionalVariables: ['BACKUP_PG_MAJOR', 'BACKUP_RETENTION_DAYS', 'BACKUP_SCHEMAS', 'ENABLE_SCHEDULED'],
    backupsOnly: true,
  },
  'ci.yml': { title: 'CI', secrets: [], optionalSecrets: [], optionalVariables: [] },
  'dependabot-scope.yml': { title: 'Dependabot scope', secrets: [], optionalSecrets: [], optionalVariables: [] },
  'e2e.yml': { title: 'Phone browser tests', secrets: [], optionalSecrets: [], optionalVariables: [] },
  'e2e-supabase.yml': { title: 'E2E against a local Supabase', secrets: [], optionalSecrets: [], optionalVariables: [] },
  'generate-workout.yml': {
    title: 'Generate Training Blocks',
    secrets: ['COACH_API_KEY', 'DATABASE_URL'],
    optionalSecrets: ['DATABASE_CA'],
    optionalVariables: [
      'COACH_BASE_URL',
      'COACH_BLOCK_WEEKS',
      'COACH_FALLBACK_ONLY',
      'COACH_FIRST_BLOCK_RUN',
      'COACH_MAX_USERS_PER_RUN',
      'COACH_MODEL',
      'COACH_PROVIDER',
      'COACH_TIME_BUDGET_MINUTES',
      'ENABLE_SCHEDULED',
    ],
    // The no-key mode: with COACH_FALLBACK_ONLY=true every block comes from the deterministic planner (docs/self-hosting.md).
    waivedBy: { variable: 'COACH_FALLBACK_ONLY', secrets: ['COACH_API_KEY'] },
  },
  'migrate.yml': { title: 'Migrate Database', environment: 'production', secrets: ['DATABASE_URL_DIRECT'], optionalSecrets: ['DATABASE_CA'], optionalVariables: [] },
  'smoke.yml': { title: 'Smoke Check', secrets: ['VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL'], optionalSecrets: [], optionalVariables: ['ENABLE_SCHEDULED'] },
  'template-update.yml': { title: 'Template update', secrets: [], optionalSecrets: ['TEMPLATE_UPDATE_TOKEN'], optionalVariables: ['ENABLE_SCHEDULED'] },
};

/** The site's build variables to check by hand when the Netlify CLI cannot list them. */
const NETLIFY_HAND_CHECK = NETLIFY_ENV.map((row) => (row.need === 'optional' ? `${row.name} (optional: ${row.why})` : row.name));
const PER_PAGE = 100;
/** The variable backup.yml reads for the artifact's retention-days, and the workflow's value without it. */
const BACKUP_RETENTION_VARIABLE = 'BACKUP_RETENTION_DAYS';
const WORKFLOW_RETENTION_DAYS = 30;
/**
 * The age up to which smoke.yml's backup-check counts the newest backup as fresh (`age_days -le 10`; workflows.test.ts
 * keeps the two equal). A backup kept fewer days can expire inside that window, and the check then opens its issue.
 */
export const BACKUP_FRESHNESS_DAYS = 10;
/** GitHub's longest artifact retention: 90 days in a public repository, up to 400 in a private one (its Actions setting). */
const MAX_ARTIFACT_DAYS = { public: 90, private: 400 };
const GH_TIMEOUT_MS = 15_000;
/** A remote address with any `user:token@` removed, so a skip reason never prints a credential. */
export const withoutUserinfo = (url: string): string => url.replace(/^([a-z+]+:\/\/)[^/@]*@/i, '$1');
const plural = (n: number, word: string): string => `${word}${n === 1 ? '' : 's'}`;

/** An info line when a list had more names than the one page read, so a name reported missing may exist. */
function truncation(list: Names, what: string): Check[] {
  if (!('names' in list) || !list.truncated) return [];
  return [{ level: 'info', name: `github ${what}`, detail: `more than ${PER_PAGE} ${what} listed: only the first page was read` }];
}

/**
 * The days backup.yml keeps the encrypted backup (BACKUP_RETENTION_DAYS of the `backup` environment, else of the
 * repository, else 30) against the days the privacy notice promises (operator.backups.retentionDays), against what GitHub
 * can keep at all, and against smoke.yml's freshness check.
 */
function diagnoseRetention(github: GitHubFacts, days: number): Check {
  const name = `github ${BACKUP_RETENTION_VARIABLE}`;
  const read = github.backupRetention;
  if (read === undefined || 'error' in read) {
    const why = read === undefined ? '' : ` (${read.error})`;
    return { level: 'info', name, detail: `could not read it${why}: check by hand that it is ${days}, the days the privacy notice promises (the environment "backup" wins over the repository)` };
  }
  const limit = github.private ? MAX_ARTIFACT_DAYS.private : MAX_ARTIFACT_DAYS.public;
  if (days > limit) {
    const where = github.private ? 'a private repository' : `a public repository (${MAX_ARTIFACT_DAYS.private} in a private one)`;
    return {
      level: 'warn',
      name,
      detail: `the privacy notice promises ${days} days, but GitHub keeps an artifact at most ${limit} days in ${where}: lower operator.backups.retentionDays`,
    };
  }
  const raw = read.value?.trim() ?? null;
  const kept = raw === null ? WORKFLOW_RETENTION_DAYS : /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  const where = read.from === 'environment' ? `the variable ${BACKUP_RETENTION_VARIABLE} of the environment "backup"` : `the repository variable ${BACKUP_RETENTION_VARIABLE}`;
  if (!Number.isInteger(kept) || kept < 1) {
    return { level: 'warn', name, detail: `${where} must be a whole number of days; the backup upload stops on any other value: set it to ${days}` };
  }
  if (kept !== days) {
    const why = raw === null ? ` (the workflow's default: the variable is not set)` : read.from === 'environment' ? ' (the environment "backup" sets it)' : '';
    return { level: 'warn', name, detail: `the privacy notice promises ${days} days, but backup.yml keeps the backup ${kept}${why}: set ${where} to ${days}` };
  }
  if (kept < BACKUP_FRESHNESS_DAYS) {
    return {
      level: 'warn',
      name,
      detail: `the backup is kept ${kept} days, but smoke.yml's weekly check counts a backup up to ${BACKUP_FRESHNESS_DAYS} days old as fresh: keep at least ${BACKUP_FRESHNESS_DAYS} (operator.backups.retentionDays and ${BACKUP_RETENTION_VARIABLE}; docs/self-hosting.md#variables)`,
    };
  }
  const setting = days > MAX_ARTIFACT_DAYS.public ? `; check that Settings, Actions, General, "Artifact and log retention" allows ${days} days (default ${MAX_ARTIFACT_DAYS.public})` : '';
  return { level: 'ok', name, detail: `backup.yml keeps the backup ${kept} days, as the privacy notice says${setting}` };
}

function diagnoseGitHub(github: DoctorInput['github'], backupsEnabled: boolean, retentionDays?: number): Check[] {
  // A warning, so the strict launch gate cannot pass without GitHub having been checked.
  if ('skipped' in github) {
    return [
      {
        level: 'warn',
        name: 'github',
        detail: `GitHub not checked: ${github.skipped}. Sign in with \`gh auth login\`, and check that the git remote "origin" is your repository's GitHub copy`,
      },
    ];
  }
  const checks: Check[] = [];
  checks.push(
    github.private
      ? { level: 'ok', name: 'github repository', detail: `${github.repo} is private` }
      : {
          level: 'warn',
          name: 'github repository',
          detail: `${github.repo} is public: anyone can read its Actions logs and alert issues and download the encrypted backup artifacts. Make it private: Settings, General, Danger Zone (docs/self-hosting.md#1-copy-the-project)`,
        },
  );
  checks.push(
    github.hasIssues
      ? { level: 'ok', name: 'github issues', detail: 'on: a failed scheduled run opens an alert issue' }
      : {
          level: 'warn',
          name: 'github issues',
          detail: 'switched off: the block run, the smoke check and the backup report a failure by opening an issue, so their alerts go nowhere. Switch Issues on: Settings, General, Features',
        },
  );

  const repoSecrets = github.secrets;
  if (!('names' in repoSecrets)) {
    checks.push({ level: 'info', name: 'github secrets', detail: `could not read the repository secrets (${repoSecrets.error}): check the secrets of docs/self-hosting.md "Variables" by hand` });
  } else {
    checks.push(...truncation(repoSecrets, 'secrets'));
    for (const [file, needs] of Object.entries(WORKFLOW_NEEDS)) {
      if (needs.secrets.length === 0) continue;
      const name = `github ${file}`;
      if (needs.backupsOnly && !backupsEnabled) {
        checks.push({ level: 'info', name, detail: 'not checked: operator.backups.enabled is false, so no backup of yours is promised' });
        continue;
      }
      const envSecrets: Names = needs.environment ? github.environments[needs.environment] : { names: [], truncated: false };
      const has = (s: string) => repoSecrets.names.includes(s) || ('names' in envSecrets && envSecrets.names.includes(s));
      const waiver = needs.waivedBy && 'names' in github.variables && github.variables.names.includes(needs.waivedBy.variable) ? needs.waivedBy : undefined;
      const waived = (waiver?.secrets ?? []).filter((s) => !has(s));
      const required = needs.secrets.filter((s) => !waived.includes(s));
      const absent = required.filter((s) => !has(s));
      // Names only: doctor cannot tell `true` from `false`, so it says what it cannot know. Advice: either way a block is made.
      const unused = waiver ? waiver.secrets.filter(has) : [];
      if (waiver && unused.length > 0) {
        checks.push({
          level: 'info',
          name: `github ${waiver.variable}`,
          detail: `${unused.join(', ')} is set and ${waiver.variable} exists: if it is true the key is unused; delete the variable to use the model`,
        });
      }
      if (absent.length === 0) {
        const without = waiver && waived.length > 0 ? `; no ${waived.join(', ')}: runs with no key only if ${waiver.variable} is exactly true (doctor does not read values)` : '';
        checks.push({ level: 'ok', name, detail: `${needs.title}: ${plural(required.length, 'secret')} ${required.join(', ')} found${without}` });
      } else if (!('names' in envSecrets) && envSecrets.status === 404) {
        // The repository secrets were readable, so a 404 here means the environment does not exist.
        checks.push({
          level: 'warn',
          name,
          detail: `${needs.title} needs the GitHub environment "${needs.environment}" with ${plural(absent.length, 'secret')} ${absent.join(', ')}: create it (docs/runbooks/github-settings.md)`,
        });
      } else if (!('names' in envSecrets)) {
        checks.push({
          level: 'info',
          name,
          detail: `${needs.title}: ${absent.join(', ')} not among the repository secrets, and the secrets of the environment "${needs.environment}" could not be read (${envSecrets.error}): check by hand`,
        });
      } else {
        checks.push(...truncation(envSecrets, `secrets of the environment "${needs.environment}"`));
        const where = needs.environment ? `a secret of the environment "${needs.environment}" (or of the repository)` : 'a repository secret';
        checks.push({ level: 'warn', name, detail: `${needs.title} fails without ${plural(absent.length, 'secret')} ${absent.join(', ')}: add each as ${where}` });
      }
    }
  }

  checks.push(...truncation(github.variables, 'variables'));
  if (!('names' in github.variables)) {
    checks.push({ level: 'info', name: 'github variables', detail: `could not read the repository variables (${github.variables.error})` });
  } else if (github.variables.names.includes('ENABLE_SCHEDULED')) {
    checks.push({ level: 'ok', name: 'github ENABLE_SCHEDULED', detail: 'set (its value is not read): the scheduled workflows run while it is true' });
  } else {
    checks.push({
      level: 'info',
      name: 'github ENABLE_SCHEDULED',
      detail: 'not set: the scheduled workflows (the daily block run, the smoke check, the weekly backup) are off. Set it to true last (docs/self-hosting.md, step 11)',
    });
  }
  if (backupsEnabled && retentionDays !== undefined) checks.push(diagnoseRetention(github, retentionDays));
  return checks;
}

/**
 * The names a place holds, as far as doctor could read them, or null when it could not: the env as given, GitHub's
 * repository secrets plus those of the environments it could read, GitHub's variables, the Netlify site's variables.
 */
function namesAt(where: Where, input: DoctorInput): ((name: string) => boolean) | null {
  if (where === 'env') return (name) => (input.env[name] ?? '').trim() !== '';
  if (where === 'netlify') {
    const netlify = input.netlify;
    return netlify !== undefined && 'names' in netlify ? (name) => netlify.names.includes(name) : null;
  }
  if ('skipped' in input.github) return null;
  const { secrets, variables, environments } = input.github;
  if (where === 'github-variable') return 'names' in variables ? (name) => variables.names.includes(name) : null;
  if (!('names' in secrets)) return null;
  const all = [secrets, ...Object.values(environments)].flatMap((list) => ('names' in list ? list.names : []));
  return (name) => all.includes(name);
}

type NoteKind = 'renamed' | 'required' | 'removed';

/** Per place it is read: the check's name for each kind of note, the noun for a name there, and the fix for a rename. */
const PLACE: Record<Where, { check: (kind: NoteKind) => string; noun: string; add: string; fix: (from: string, to: string) => string }> = {
  env: {
    check: (kind) => kind,
    noun: 'variable',
    add: 'set it in your env file (.env.local, .env.production)',
    fix: (from, to) => `rename ${from} to ${to} in your env file (.env.local, .env.production) and your shell profile`,
  },
  'github-secret': {
    check: () => 'github secret',
    noun: 'secret',
    add: 'add it as a repository secret',
    fix: (from, to) => `GitHub cannot rename a secret: add ${to} where ${from} is, with the same value, then delete ${from}`,
  },
  'github-variable': {
    check: () => 'github variable',
    noun: 'variable',
    add: 'add it as a repository variable',
    fix: (from, to) => `add the repository variable ${to} with the value of ${from}, then delete ${from}`,
  },
  netlify: {
    check: () => 'netlify',
    noun: 'Netlify variable',
    add: 'add it in Site configuration, Environment variables',
    fix: (from, to) => `add ${to} in Site configuration, Environment variables, with the value of ${from}, then delete ${from}`,
  },
};

/**
 * The upgrade notes against what is set, wherever doctor can read (the env, GitHub through `gh`, Netlify through its CLI;
 * an unread Netlify goes in netlifyAdvice): a renamed name still set under its old name and missing under the new one, and a newly required name
 * missing, are warnings (failures with --strict); a removed name still set is advice. Never prints a value.
 */
function diagnoseNotes(input: DoctorInput): Check[] {
  if ('error' in input.notes) return [{ level: 'warn', name: 'upgrade notes', detail: `${input.notes.error}: renamed and required variables not checked (read the CHANGELOG)` }];
  const checks: Check[] = [];
  /** The places of a note doctor can read, each with its test for a name. */
  const readable = (where: Where[]) =>
    where.flatMap((place) => {
      const has = namesAt(place, input);
      return has === null ? [] : [{ ...PLACE[place], has }];
    });
  for (const note of input.notes) {
    for (const { from, to, where } of note.renamed) {
      for (const { check, noun, fix, has } of readable(where)) {
        if (!has(from) || has(to)) continue;
        checks.push({
          level: 'warn',
          name: `${check('renamed')} ${to}`,
          detail: `missing; you still have the ${noun} ${from} (renamed to ${to} in ${note.version}, ${from} is no longer read): ${fix(from, to)}`,
        });
      }
    }
    for (const { name, where } of note.required) {
      for (const { check, noun, add, has } of readable(where)) {
        if (has(name)) continue;
        checks.push({ level: 'warn', name: `${check('required')} ${name}`, detail: `missing: a ${noun} required since ${note.version}; ${add} (CHANGELOG.md, ${note.version})` });
      }
    }
    for (const { name, where } of note.removed) {
      for (const { check, has } of readable(where)) {
        if (!has(name)) continue;
        checks.push({ level: 'info', name: `${check('removed')} ${name}`, detail: `still set, but no longer read since ${note.version}: you can delete it` });
      }
    }
  }
  return checks;
}

/** The Netlify advice when its CLI did not list the names: the variables to check by hand, and any name the upgrade notes renamed or require there. */
function netlifyAdvice(notes: DoctorInput['notes'], why: string): Check {
  const there = 'error' in notes ? [] : notes;
  const renamed = there.flatMap((note) => note.renamed.filter((r) => r.where.includes('netlify')).map((r) => `${r.from} is now ${r.to} (${note.version})`));
  const required = there.flatMap((note) => note.required.filter((r) => r.where.includes('netlify')).map((r) => `${r.name} (${note.version})`));
  const also = [
    ...(required.length > 0 ? [`; that these newly required ones are set: ${required.join(', ')}`] : []),
    ...(renamed.length > 0 ? [`; and that no old name is left: ${renamed.join(', ')}`] : []),
  ].join('');
  return { level: 'info', name: 'netlify', detail: `not checked (${why}): in Site configuration, Environment variables, check ${NETLIFY_HAND_CHECK.join(', ')}${also}` };
}

type Env = DoctorInput['env'];
type LoadedInstance = Exclude<DoctorInput['instance'], { error: string }>;

const isSet = (env: Env, name: string): boolean => (env[name] ?? '').trim() !== '';

/** `version` is at or above `min`, compared part by part (missing parts count as 0). */
function atLeast(version: number[], min: readonly number[]): boolean {
  for (const [i, floor] of min.entries()) {
    const part = version[i] ?? 0;
    if (part !== floor) return part > floor;
  }
  return true;
}

function diagnoseNode(version: string): Check {
  const parts = version.split('.').map(Number);
  const nodeOk = atLeast(parts, MIN_NODE);
  return {
    level: nodeOk ? 'ok' : 'fail',
    name: 'node',
    detail: nodeOk ? `Node ${version}` : `Node ${version} is too old: this project needs ${MIN_NODE.join('.')} or newer (.nvmrc)`,
  };
}

/** A colour below a contrast rule builds as given; the build prints the same line. */
function diagnoseTheme(instance: LoadedInstance): Check[] {
  return (instance.warnings ?? []).map((warning) => ({ level: 'warn', name: 'theme contrast', detail: `${warning} (the build warns and uses the colour as given)` }));
}

/** The own config is git-ignored: missing, or on disk but not committed, the deploy ships the template's example. */
function diagnoseOwnConfig(instance: LoadedInstance): Check[] {
  if (instance.source === 'template example') {
    return [
      {
        level: 'warn',
        name: 'own config',
        detail: "no instance/spotter.config.json: the build uses the template's example name and operator facts (a Netlify production build stops). Run npm run setup (instance/README.md)",
      },
    ];
  }
  if (instance.tracked !== false) return [];
  return [
    {
      level: 'warn',
      name: 'own config',
      detail: 'instance/spotter.config.json is not tracked by git (it is git-ignored), so a deploy from the repository does not have it: git add -f instance/spotter.config.json and commit',
    },
  ];
}

/** A deployment with its own config and no logo of its own gets the template's example icons: advice, the build still works. */
function diagnoseIcons(instance: LoadedInstance): Check {
  const exampleIcons = instance.source === 'own file' && instance.icons === 'example';
  return {
    level: exampleIcons ? 'info' : 'ok',
    name: 'icons',
    detail: exampleIcons
      ? "rendered from the template's example logo: add instance/logo.svg, or a ready-made set in instance/icons/ (instance/README.md)"
      : { prebuilt: 'the ready-made set in instance/icons/', logo: 'rendered from instance/logo.svg', example: "rendered from the template's example logo" }[instance.icons],
  };
}

/** The operator facts the privacy notice states, its language, and whether it names the company that runs the model. */
function diagnoseNotice(instance: LoadedInstance, env: Env): Check[] {
  const { model, hosting, database, mailProvider, backups } = instance.operator;
  const checks: Check[] = [
    {
      level: 'ok',
      name: 'operator',
      detail: `the privacy notice names: model ${model.company}${model.product ? ` (${model.product})` : ''}, hosting ${hosting}, database ${database}, sign-in email by ${mailProvider || database}, ${backups.enabled ? `own backup kept ${backups.retentionDays} days` : 'no own backup'}`,
    },
  ];
  // Only the English notice is the template's reviewed text: a translation is a draft (docs/privacy-review.md).
  const language = instance.language ?? 'en';
  if (language !== 'en') {
    checks.push({ level: 'info', name: 'language', detail: `${language}: the privacy notice translation is a draft: have it reviewed before launch (docs/privacy-review.md)` });
  }
  // Only a COACH_PROVIDER set here is seen: one set as a GitHub repository variable alone is not.
  const provider = (env.COACH_PROVIDER ?? '').trim();
  if (provider !== '' && provider !== 'anthropic' && model.company === DEFAULT_OPERATOR.model.company) {
    checks.push({
      level: 'fail',
      name: 'operator.model.company',
      detail: `COACH_PROVIDER is not anthropic, but the privacy notice still names ${model.company}: set operator.model.company and .product (instance/README.md#operator-facts-in-the-privacy-notice)`,
    });
  }
  return checks;
}

function diagnoseInstance(instance: DoctorInput['instance'], env: Env): Check[] {
  if ('error' in instance) return [{ level: 'fail', name: 'instance config', detail: `${instance.error} (the build stops on the same error)` }];
  return [
    { level: 'ok', name: 'instance config', detail: `brand "${instance.brand}" from the ${instance.source}; the build accepts the theme and the operator facts` },
    ...diagnoseTheme(instance),
    ...diagnoseOwnConfig(instance),
    diagnoseIcons(instance),
    ...diagnoseNotice(instance, env),
  ];
}

/** The build's variables, the optional Google client, and the variables of the coach and the operator tools. */
function diagnoseBuildEnv(env: Env): Check[] {
  const required = (list: [string, string][]): Check[] =>
    list.map(([name, consequence]) => (isSet(env, name) ? { level: 'ok', name, detail: 'set' } : { level: 'warn', name, detail: `not set: ${consequence}` }));
  // Optional: without it the sign-in screen offers the emailed code alone and the notice leaves Google out.
  const google = isSet(env, 'VITE_GOOGLE_CLIENT_ID');
  return [
    ...required(BUILD_ENV),
    {
      level: google ? 'ok' : 'info',
      name: 'VITE_GOOGLE_CLIENT_ID',
      detail: google
        ? 'set: Google sign-in on (Supabase needs the Google provider with the same client)'
        : 'Google sign-in off: not set, so the sign-in screen offers the emailed code alone (docs/auth.md)',
    },
    ...required(OPERATOR_ENV),
  ];
}

/** The model settings: the provider, the key (one name for every provider) or the no-key mode, and the block length. */
function diagnoseCoach(env: Env): Check[] {
  const checks: Check[] = [];
  const provider = (env.COACH_PROVIDER ?? '').trim();
  const other = provider === 'openai-compatible';
  if (provider !== '' && provider !== 'anthropic' && !other) {
    checks.push({ level: 'warn', name: 'COACH_PROVIDER', detail: 'must be anthropic or openai-compatible; every coach command stops on any other value (docs/coach.md)' });
  }
  const hasKey = isSet(env, 'COACH_API_KEY');
  let noKeyMode = false;
  try {
    noKeyMode = fallbackOnlyMode(env.COACH_FALLBACK_ONLY);
  } catch {
    checks.push({ level: 'warn', name: 'COACH_FALLBACK_ONLY', detail: 'must be true or false; every coach:run stops on any other value (docs/self-hosting.md)' });
  }
  if (noKeyMode) {
    checks.push({
      level: 'info',
      name: 'COACH_API_KEY',
      detail: `${hasKey ? 'set, but not used by coach:run' : 'not needed'}: COACH_FALLBACK_ONLY=true, so every block comes from the deterministic planner, with no model call (docs/self-hosting.md, "No model key")`,
    });
  } else {
    checks.push({
      level: hasKey ? 'ok' : 'warn',
      name: 'COACH_API_KEY',
      detail: hasKey
        ? 'set'
        : 'not set: you bring your own key. Without one, set COACH_FALLBACK_ONLY=true here and as a repository variable for plans with no model (docs/self-hosting.md, "No model key")',
    });
  }
  if (other && !noKeyMode) {
    for (const name of ['COACH_BASE_URL', 'COACH_MODEL']) {
      const set = isSet(env, name);
      checks.push({ level: set ? 'ok' : 'warn', name, detail: set ? 'set' : 'not set: COACH_PROVIDER=openai-compatible needs it (docs/coach.md)' });
    }
  }
  // Optional: only a value that is set can be wrong. The check never prints it, like every other one.
  if (isSet(env, 'COACH_BLOCK_WEEKS')) {
    try {
      blockWeeks(env.COACH_BLOCK_WEEKS);
      checks.push({ level: 'ok', name: 'COACH_BLOCK_WEEKS', detail: 'set' });
    } catch {
      checks.push({
        level: 'warn',
        name: 'COACH_BLOCK_WEEKS',
        detail: `must be a whole number from ${MIN_BLOCK_WEEKS} to ${MAX_BLOCK_WEEKS}; every coach run that builds a block stops on any other value (docs/coach.md)`,
      });
    }
  }
  return checks;
}

/** Advice: nothing breaks without the template remote, only template updates need it. */
function diagnoseRemotes(remotes: string[] | null): Check[] {
  if (remotes === null) return [];
  const linked = remotes.includes(UPSTREAM_REMOTE);
  return [
    {
      level: linked ? 'ok' : 'info',
      name: 'template remote',
      detail: linked ? `"${UPSTREAM_REMOTE}" is set` : `no "${UPSTREAM_REMOTE}" remote: run npm run upstream:link to be able to take template updates`,
    },
  ];
}

/** The catalog syncs still to write warn (so the strict gate fails: the next deploy would); a broken overlay fails outright. */
function diagnoseCatalog(catalog: DoctorInput['catalog']): Check[] {
  if (catalog === undefined) return [];
  if ('error' in catalog) return [{ level: 'fail', name: 'catalog', detail: `${catalog.error} (the build and the coach stop on the same error)` }];
  if (catalog.problems.length > 0) return [{ level: 'warn', name: 'catalog', detail: `${catalog.problems.join('; ')}: until then npm run migrate, and so the deploy, refuses` }];
  return [{ level: 'ok', name: 'catalog', detail: 'the equipment and guidance syncs match data/ with the overlays of instance/' }];
}

/** The checks for one checkout. Pure, so a test can run it. */
export function diagnose(input: DoctorInput): Check[] {
  // Without a loaded config the backup is checked: the template's default promises one.
  const backupsEnabled = 'error' in input.instance || input.instance.operator.backups.enabled;
  const retentionDays = 'error' in input.instance ? undefined : input.instance.operator.backups.retentionDays;
  return [
    diagnoseNode(input.nodeVersion),
    ...diagnoseInstance(input.instance, input.env),
    ...diagnoseBuildEnv(input.env),
    ...diagnoseCoach(input.env),
    ...diagnoseRemotes(input.remotes),
    ...diagnoseCatalog(input.catalog),
    ...diagnoseGitHub(input.github, backupsEnabled, retentionDays),
    ...diagnoseNotes(input),
    ...(input.netlify !== undefined && 'names' in input.netlify ? diagnoseNetlify(input.netlify.names) : [netlifyAdvice(input.notes, input.netlify?.skipped ?? 'no Netlify CLI')]),
    ...(input.supabase === undefined ? [] : diagnoseSupabase(input.supabase, input.env)),
  ];
}

/** The names under `key` of a GitHub list answer (`{ secrets: [{ name }] }`), or why there are none. */
function namesFrom(result: GhResult, key: string): Names {
  if (!result.ok) return result.status ? { error: `HTTP ${result.status}`, status: result.status } : { error: result.message };
  const answer = result.json as Record<string, unknown> | null;
  const list = answer?.[key];
  if (!Array.isArray(list)) return { error: 'unexpected answer' };
  const names = list.flatMap((item: unknown) => {
    const name = (item as { name?: unknown } | null)?.name;
    return typeof name === 'string' ? [name] : [];
  });
  const total = answer?.total_count;
  return { names, truncated: typeof total === 'number' && total > list.length };
}

/** One variable's value from `gh api .../variables/<name>`: null for a 404 (unset), or why it could not be read. */
function variableAt(result: GhResult): { value: string | null } | { error: string } {
  if (!result.ok) return result.status === 404 ? { value: null } : { error: result.status ? `HTTP ${result.status}` : result.message };
  const value = (result.json as { value?: unknown } | null)?.value;
  return typeof value === 'string' ? { value } : { error: 'unexpected answer' };
}

/**
 * BACKUP_RETENTION_DAYS as the backup job sees it: it runs in the environment `backup`, whose variable wins over the
 * repository's. A day count, not a secret by design: the one variable value doctor reads.
 */
function readRetention(repo: string, gh: GhApi): NonNullable<GitHubFacts['backupRetention']> {
  const env = variableAt(gh(`repos/${repo}/environments/backup/variables/${BACKUP_RETENTION_VARIABLE}`));
  if ('error' in env) return env;
  if (env.value !== null) return { value: env.value, from: 'environment' };
  const repository = variableAt(gh(`repos/${repo}/actions/variables/${BACKUP_RETENTION_VARIABLE}`));
  if ('error' in repository) return repository;
  return repository.value !== null ? { value: repository.value, from: 'repository' } : { value: null, from: 'default' };
}

/** The repository's settings and the names of its secrets and variables, read through `gh`; or why it was not read. */
export function readGitHub(originUrl: string | null, gh: GhApi): DoctorInput['github'] {
  if (originUrl === null) return { skipped: 'this checkout has no git remote "origin"' };
  // A token in an https remote (`https://user:token@github.com/...`) is dropped before matching, and never printed.
  const repo = githubRepo(withoutUserinfo(originUrl));
  if (repo === null) {
    return {
      skipped: `the git remote "origin" (${withoutUserinfo(originUrl)}) is not a GitHub repository address; an ssh host alias (git@<alias>:<owner>/<repo>) is not recognised`,
    };
  }
  const meta = gh(`repos/${repo}`);
  if (!meta.ok) return { skipped: meta.status ? `could not read ${repo} (HTTP ${meta.status})` : meta.message };
  const { private: isPrivate, has_issues: hasIssues } = (meta.json ?? {}) as { private?: unknown; has_issues?: unknown };
  if (typeof isPrivate !== 'boolean' || typeof hasIssues !== 'boolean') return { skipped: `unexpected answer for ${repo}` };
  const envSecrets = (env: Environment): Names => namesFrom(gh(`repos/${repo}/environments/${env}/secrets?per_page=${PER_PAGE}`), 'secrets');
  return {
    repo,
    private: isPrivate,
    hasIssues,
    secrets: namesFrom(gh(`repos/${repo}/actions/secrets?per_page=${PER_PAGE}`), 'secrets'),
    variables: namesFrom(gh(`repos/${repo}/actions/variables?per_page=${PER_PAGE}`), 'variables'),
    backupRetention: readRetention(repo, gh),
    environments: { production: envSecrets('production'), backup: envSecrets('backup') },
  };
}

/** The instance config as the build loads it (`loadInstance`), or the message the build would stop with. */
export function gatherInstance(dir: URL): DoctorInput['instance'] {
  try {
    const { brand, operator, language, warnings } = loadInstance(dir);
    const own = existsSync(new URL('spotter.config.json', dir));
    const tracked = own ? gatherTracked(dir) : undefined;
    return {
      brand: brand.name,
      operator: operator.facts,
      source: own ? 'own file' : 'template example',
      icons: iconSource(dir),
      language,
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(tracked === undefined ? {} : { tracked }),
    };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/** Whether git tracks `<dir>/spotter.config.json`: exit 1 is untracked; anything else (no git, not a checkout) is unknown. */
function gatherTracked(dir: URL): boolean | undefined {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', 'spotter.config.json'], { cwd: fileURLToPath(dir), stdio: 'ignore' });
    return true;
  } catch (error) {
    return (error as { status?: number }).status === 1 ? false : undefined;
  }
}

function gatherNotes(): DoctorInput['notes'] {
  try {
    return loadUpgradeNotes();
  } catch (error) {
    const message = (error as Error).message;
    return { error: message.startsWith(NOTES_FILE) ? message : `${NOTES_FILE}: ${message}` };
  }
}

/** The overlays checked as the build checks them, then the syncs still to write; or the message of the first error. */
function gatherCatalog(): NonNullable<DoctorInput['catalog']> {
  try {
    loadValidBank();
    return { problems: catalogSyncProblems() };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

function gatherRemotes(): string[] | null {
  try {
    return execFileSync('git', ['remote'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .filter((r) => r !== '');
  } catch {
    return null;
  }
}

/** The address of a git remote ("origin" by default) of the checkout at `cwd` (default: the current directory), or null. */
export function gatherOrigin(cwd?: string, remote = 'origin'): string | null {
  try {
    return execFileSync('git', ['remote', 'get-url', remote], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], ...(cwd ? { cwd } : {}) }).trim();
  } catch {
    return null;
  }
}

/** The real `gh api` call. A non-2xx answer exits non-zero with `gh: <message> (HTTP <status>)` on stderr. */
const ghApi: GhApi = (path) => {
  try {
    const out = execFileSync('gh', ['api', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: GH_TIMEOUT_MS, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
    return { ok: true, json: JSON.parse(out) };
  } catch (error) {
    const { code, stderr } = error as { code?: string; stderr?: string };
    if (code === 'ENOENT') return { ok: false, message: 'gh (the GitHub CLI) is not installed' };
    if (code === 'ETIMEDOUT') return { ok: false, message: `gh api ${path} took longer than ${GH_TIMEOUT_MS / 1000} s` };
    const text = (stderr ?? '').trim();
    const status = /\(HTTP (\d{3})\)/.exec(text)?.[1];
    return { ok: false, ...(status ? { status: Number(status) } : {}), message: `gh api failed: ${text.split('\n')[0] || (error as Error).message}` };
  }
};

/** Whether doctor exits 1: on a failure, or with `--strict` on a warning too. */
export const fails = (checks: Check[], strict: boolean): boolean => checks.some((c) => c.level === 'fail' || (strict && c.level === 'warn'));

async function main(): Promise<void> {
  // Shell only: read before the env file is loaded, then removed, so no child process (gh, git, netlify) inherits it.
  const token = process.env[SUPABASE_TOKEN];
  loadLocalEnv();
  delete process.env[SUPABASE_TOKEN];
  const strict = process.argv.includes('--strict');
  const checks = diagnose({
    nodeVersion: process.versions.node,
    env: process.env,
    instance: gatherInstance(new URL('../instance/', import.meta.url)),
    remotes: gatherRemotes(),
    github: readGitHub(gatherOrigin(), ghApi),
    notes: gatherNotes(),
    catalog: gatherCatalog(),
    supabase: await readSupabase(token, process.env.VITE_SUPABASE_URL, fetch),
    netlify: readNetlify(netlifyCli),
  });
  const mark: Record<Level, string> = { ok: 'ok  ', info: 'info', warn: 'warn', fail: 'FAIL' };
  for (const check of checks) console.log(`${mark[check.level]}  ${check.name}: ${check.detail}`);
  const failed = checks.filter((c) => c.level === 'fail').length;
  const warned = checks.filter((c) => c.level === 'warn').length;
  console.log(`${failed} failure${failed === 1 ? '' : 's'}, ${warned} warning${warned === 1 ? '' : 's'}`);
  if (fails(checks, strict)) process.exit(1);
}

if (import.meta.main) await main();
