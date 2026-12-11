/**
 * The pure core of `npm run setup` (scripts/setup.ts): from the answers and the files as they are, what to write, what to run
 * and what is left to do by hand. Nothing here reads a file, the environment or the clock, so a table test covers every case.
 *
 * - Values that hold a password or a key never appear in anything meant to be printed: errors name the variable, previews
 *   list names, and a database is shown by `dbHost` (host, port and database, never the user or the password).
 * - An existing env file is never replaced, and an existing instance config only when the answers say so.
 * - The checklist follows the numbered steps of docs/self-hosting.md.
 */
import { parseEnv } from 'node:util';
import { parseBrand } from '../frontend/brand-config.ts';
import { parseOperator } from '../frontend/operator-config.ts';
import { parseTheme } from '../frontend/theme-config.ts';
import { dbHost } from '../lib/db/client.ts';

export type EnvTarget = 'local' | 'production';
export type EnvName = (typeof ENV_NAMES)[number];
/** `ask`: the shell confirms the printed host first; `yes`: confirmed already (`--migrate`); `no`: not run. */
export type MigrateChoice = 'ask' | 'yes' | 'no';

export interface BrandAnswers {
  name: string;
  /** The name when absent. */
  shortName?: string;
  /** Absent keeps the template's colour (or the saved one when replacing a config). */
  accent?: string;
}

export interface Answers {
  /** Absent: the instance config is left alone. */
  brand?: BrandAnswers | undefined;
  /** Replace an existing `instance/spotter.config.json` (its `operator` and `theme` are carried over). */
  overwriteConfig: boolean;
  envTarget: EnvTarget;
  values: Partial<Record<EnvName, string>>;
  /** `COACH_FALLBACK_ONLY=true`: plan without a model. */
  noKey: boolean;
  migrate: MigrateChoice;
  doctor: boolean;
}

/** The files the plan reads, as text; null when the file is not there. */
export interface Files {
  exampleConfig: string;
  config: string | null;
  envExample: string;
  envFile: string | null;
}

export interface Write {
  /** Relative to the repository root. */
  path: string;
  content: string;
  mode: number;
  /** Write over a file that is there (only ever the instance config, when asked). */
  overwrite: boolean;
  /** What may be printed about this write: never a secret. */
  preview: string;
}

export interface Command {
  kind: 'migrate' | 'doctor';
  /** Arguments after the script path. */
  args: string[];
  /** What is printed before it runs. */
  label: string;
  /** The question asked before it runs; absent runs it without asking. */
  confirm?: string;
}

export interface Plan {
  writes: Write[];
  commands: Command[];
  notes: string[];
  checklist: string[];
}

export type PlanResult = ({ ok: true } & Plan) | { ok: false; errors: string[] };

export const ENV_NAMES = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'DATABASE_URL', 'DATABASE_URL_DIRECT', 'VITE_SUPPORT_EMAIL', 'VITE_OTP_LENGTH', 'COACH_API_KEY'] as const;
export const REQUIRED: readonly EnvName[] = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'DATABASE_URL', 'DATABASE_URL_DIRECT'];
/** Never echoed while typed and never printed. */
export const SECRET: readonly EnvName[] = ['DATABASE_URL', 'DATABASE_URL_DIRECT', 'COACH_API_KEY'];
export const CONFIG_PATH = 'instance/spotter.config.json';
export const envPath = (target: EnvTarget): string => (target === 'production' ? '.env.production' : '.env.local');

const ENV_MODE = 0o600;
const CONFIG_MODE = 0o644;
const DEFAULT_OTP_LENGTH = '6';
const FALLBACK_ONLY = 'COACH_FALLBACK_ONLY';
/** The names an env file needs before launch (the model key or the no-key line is checked apart). */
const LAUNCH_NAMES: readonly string[] = [...REQUIRED, 'VITE_SUPPORT_EMAIL', 'VITE_OTP_LENGTH'];
const ENV_LINE = /^#?\s*([A-Z][A-Z0-9_]*)=/;
const PLAIN_VALUE = /^[^\s#'"`\\]*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_LENGTH = /^(?:[6-9]|10)$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The `role` claim of a JWT-shaped key, or undefined. */
function jwtRole(key: string): unknown {
  const parts = key.split('.');
  if (parts.length !== 3) return undefined;
  try {
    return (JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8')) as { role?: unknown }).role;
  } catch {
    // Not a JWT: the newer publishable keys are plain strings.
    return undefined;
  }
}

function checkUrl(value: string, protocols: readonly string[]): boolean {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** Why a value cannot be used, or undefined; the message names the variable and never repeats the value. */
export function checkValue(name: EnvName, value: string): string | undefined {
  if (/[\r\n]/.test(value)) return `${name} must be one line`;
  if (value.trim() !== value || value === '') return `${name} must not be empty or start or end with a space`;
  switch (name) {
    case 'VITE_SUPABASE_URL': {
      if (!checkUrl(value, ['https:', 'http:'])) return `${name} must be a URL like https://<project-ref>.supabase.co`;
      const url = new URL(value);
      if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) return `${name} must be https (http only for localhost)`;
      return undefined;
    }
    case 'VITE_SUPABASE_ANON_KEY':
      if (/\s/.test(value)) return `${name} must not contain spaces`;
      if (value.startsWith('sb_secret_') || jwtRole(value) === 'service_role') return `${name} is a secret (service role) key: use the anon or publishable key, which is built into the app`;
      return undefined;
    case 'DATABASE_URL':
    case 'DATABASE_URL_DIRECT':
      return checkUrl(value, ['postgres:', 'postgresql:']) ? undefined : `${name} must be a postgresql:// connection URL`;
    case 'VITE_SUPPORT_EMAIL':
      return EMAIL.test(value) ? undefined : `${name} must be an email address`;
    case 'VITE_OTP_LENGTH':
      return OTP_LENGTH.test(value) ? undefined : `${name} must be a whole number from 6 to 10`;
    case 'COACH_API_KEY':
      return /\s/.test(value) ? `${name} must not contain spaces` : undefined;
    default: {
      const unknown: never = name;
      return `unknown variable ${String(unknown)}`;
    }
  }
}

/** A value as `process.loadEnvFile` reads it back unchanged; undefined when no quoting can carry it. */
function quoteEnv(value: string): string | undefined {
  if (PLAIN_VALUE.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !value.includes('\\')) return `"${value}"`;
  return undefined;
}

function parseObject(text: string, what: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${what} is not valid JSON (${(error as Error).message})`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${what} does not hold a JSON object`);
  return raw as Record<string, unknown>;
}

/**
 * The config to write: the example's sections (or, replacing a saved config, its `theme` and `operator`) with the new brand,
 * checked by the build's own parsers. Throws a message that names the field.
 */
export function buildConfig(brand: BrandAnswers, files: Pick<Files, 'exampleConfig' | 'config'>): Record<string, unknown> {
  const base = files.config === null ? parseObject(files.exampleConfig, 'instance/spotter.config.example.json') : parseObject(files.config, CONFIG_PATH);
  const savedTheme = base.theme === undefined ? {} : parseTheme(base.theme);
  const theme = brand.accent === undefined || brand.accent === '' ? savedTheme : { ...savedTheme, accent: brand.accent };
  const config: Record<string, unknown> = {
    $schema: './spotter.config.schema.json',
    brand: { name: brand.name.trim(), shortName: (brand.shortName ?? brand.name).trim() },
    ...(Object.keys(theme).length > 0 ? { theme } : {}),
    ...(base.operator !== undefined ? { operator: base.operator } : {}),
  };
  parseBrand(config);
  parseTheme(config.theme);
  parseOperator(config.operator);
  return config;
}

/** `.env.example` with each given name set on its own line (commented or not), the placeholder support address commented out when none is given. */
function renderEnv(example: string, values: ReadonlyMap<string, string>): string {
  const left = new Map(values);
  const lines = example.split('\n').map((line) => {
    const name = ENV_LINE.exec(line)?.[1];
    if (name === undefined) return line;
    const value = left.get(name);
    if (value !== undefined) {
      left.delete(name);
      return `${name}=${value}`;
    }
    // A live placeholder of the example would reach the build as if it were real.
    if (name === 'VITE_SUPPORT_EMAIL' && !line.startsWith('#')) return `# ${name}=`;
    return line;
  });
  const extra = [...left].map(([name, value]) => `${name}=${value}`);
  const body = lines.join('\n').replace(/\n*$/, '\n');
  return extra.length > 0 ? `${body}${extra.join('\n')}\n` : body;
}

function envWrite(answers: Answers, files: Files, errors: string[]): { write: Write; values: Map<string, string> } | undefined {
  const values = new Map<string, string>();
  for (const name of ENV_NAMES) {
    const value = answers.values[name];
    if (value === undefined || value === '') {
      if (REQUIRED.includes(name)) errors.push(`${name} is required`);
      continue;
    }
    const problem = checkValue(name, value);
    if (problem) {
      errors.push(problem);
      continue;
    }
    const quoted = quoteEnv(value);
    if (quoted === undefined) errors.push(`${name} holds both kinds of quote and a backslash or a quote of each kind, which an env file cannot carry`);
    else values.set(name, quoted);
  }
  if (answers.noKey && answers.values.COACH_API_KEY) errors.push(`choose a model key (COACH_API_KEY) or the no-key mode (${FALLBACK_ONLY}), not both`);
  if (answers.noKey) values.set(FALLBACK_ONLY, 'true');
  if (errors.length > 0) return undefined;
  const path = envPath(answers.envTarget);
  const set = [...values.keys()];
  const unset = [...ENV_NAMES, FALLBACK_ONLY].filter((name) => !values.has(name));
  return {
    values,
    write: {
      path,
      content: renderEnv(files.envExample, values),
      mode: ENV_MODE,
      overwrite: false,
      preview: `${path} (mode 600): sets ${set.join(', ')}; left unset: ${unset.join(', ')}. Values are not shown.`,
    },
  };
}

/** The names an existing env file lacks for launch; it is read for its names and the database host only. */
function missingNames(text: string): string[] {
  const parsed = parseEnv(text);
  const has = (name: string): boolean => (parsed[name] ?? '') !== '';
  const missing = LAUNCH_NAMES.filter((name) => !has(name));
  if (!has('COACH_API_KEY') && parsed[FALLBACK_ONLY] !== 'true') missing.push(`COACH_API_KEY (or ${FALLBACK_ONLY}=true)`);
  return missing;
}

function migrateCommand(answers: Answers, envText: string | undefined, notes: string[]): Command | undefined {
  if (answers.migrate === 'no') return undefined;
  const file = envPath(answers.envTarget);
  const parsed = envText === undefined ? {} : parseEnv(envText);
  const url = parsed.DATABASE_URL_DIRECT || parsed.DATABASE_URL;
  if (!url) {
    notes.push(`migrate: skipped, ${file} has no DATABASE_URL_DIRECT or DATABASE_URL`);
    return undefined;
  }
  const host = dbHost(url);
  const prod = answers.envTarget === 'production' ? ['--prod'] : [];
  return {
    kind: 'migrate',
    args: [...prod, '--yes'],
    label: `npm run migrate -- ${[...prod, '--yes'].join(' ')}   (database ${host}, from ${file})`,
    ...(answers.migrate === 'ask' ? { confirm: `Apply the pending migrations to ${host} (from ${file})?` } : {}),
  };
}

function checklist(answers: Answers, wroteConfig: boolean, hasConfig: boolean, migratedProd: boolean, otpLength: string): string[] {
  const items: string[] = [];
  if (!wroteConfig && !hasConfig) items.push('2. Name it: `npm run setup -- --name "<your name>"` or `npm run customize`, then keep the file with `git add -f instance/spotter.config.json`.');
  else items.push('2. Keep your name in your repository: `git add -f instance/spotter.config.json` (and `instance/logo.svg` for your icons).');
  if (answers.envTarget === 'local') items.push('3. Production values go in `.env.production`, read only by a command with `--prod`: `npm run setup -- --env-file production` writes it the same way.');
  if (!migratedProd) items.push('4. Migrate production: `npm run migrate -- --prod --yes` (it prints the host first).');
  items.push(
    `5. In the Supabase dashboard: the Email provider with "Confirm email" on and \`{{ .Token }}\` in the template, linked accounts, a custom SMTP sender, and the Email OTP length (${otpLength}, the value of VITE_OTP_LENGTH). Then the LAUNCH-BLOCKING sign-up hook, Before User Created: docs/runbooks/supabase-cutover.md, step 8.`,
    '6. Netlify: add the site from your repository, set every variable whose row of docs/self-hosting.md "Variables" says Netlify, and turn on failed-deploy email notifications.',
    '7. GitHub: Issues on, the environments `production` and `backup`, the Actions settings of docs/runbooks/github-settings.md, and every secret and variable whose row names GitHub (`gh secret set <NAME>`, `gh variable set <NAME> --body <value>`).',
  );
  if (answers.noKey) items.push(`8. No model key: \`gh variable set ${FALLBACK_ONLY} --body true\` (docs/self-hosting.md "No model key").`);
  else if (answers.values.COACH_API_KEY)
    items.push('8. The model key: set a monthly spend limit with your provider, then `gh secret set COACH_API_KEY` (it asks for the value; never pass it on the command line).');
  else items.push(`8. The model: a key (\`gh secret set COACH_API_KEY\`, spend limit first) or the no-key mode (\`gh variable set ${FALLBACK_ONLY} --body true\`).`);
  items.push(
    '9. Review the privacy notice (frontend/src/content/privacy.ts) and the `operator` facts of instance/spotter.config.json: docs/privacy-review.md.',
    '10. `gh auth login`, then `npm run doctor -- --prod --strict` until it ends with 0 failures, 0 warnings; invite yourself: `node scripts/admin/invite.ts create --name "Your Name" --prod`.',
    '11. Run Backup Database and Smoke Check once from Actions, then `gh variable set ENABLE_SCHEDULED --body true`.',
    '12. Invite the first friend: `node scripts/admin/invite.ts create --name "<their name>" --prod`.',
  );
  return items;
}

/** What `npm run setup` does for these answers and files. Errors never repeat a value. */
export function planSetup(answers: Answers, files: Files): PlanResult {
  const errors: string[] = [];
  const writes: Write[] = [];
  const notes: string[] = [];

  let wroteConfig = false;
  if (answers.brand === undefined) {
    if (files.config === null) notes.push(`${CONFIG_PATH}: not written (no product name given)`);
  } else if (files.config !== null && !answers.overwriteConfig) {
    notes.push(`${CONFIG_PATH}: kept, it is already there (replace it with --overwrite-config; its operator and theme are carried over)`);
  } else {
    try {
      const content = `${JSON.stringify(buildConfig(answers.brand, files), null, 2)}\n`;
      writes.push({ path: CONFIG_PATH, content, mode: CONFIG_MODE, overwrite: files.config !== null, preview: `${CONFIG_PATH}:\n${content}` });
      wroteConfig = true;
    } catch (error) {
      errors.push((error as Error).message);
    }
  }

  const file = envPath(answers.envTarget);
  let envText: string | undefined;
  if (files.envFile !== null) {
    envText = files.envFile;
    const missing = missingNames(files.envFile);
    notes.push(`${file}: kept, it is already there (setup never replaces an env file)`);
    notes.push(missing.length > 0 ? `${file} lacks: ${missing.join(', ')}` : `${file} sets every name needed before launch`);
  } else {
    const env = envWrite(answers, files, errors);
    if (env) {
      writes.push(env.write);
      envText = env.write.content;
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const commands: Command[] = [];
  const migrate = migrateCommand(answers, envText, notes);
  if (migrate) commands.push(migrate);
  if (answers.doctor) commands.push({ kind: 'doctor', args: answers.envTarget === 'production' ? ['--prod'] : [], label: `npm run doctor${answers.envTarget === 'production' ? ' -- --prod' : ''}` });

  const otpLength = (envText === undefined ? undefined : parseEnv(envText).VITE_OTP_LENGTH) || DEFAULT_OTP_LENGTH;
  return { ok: true, writes, commands, notes, checklist: checklist(answers, wroteConfig, files.config !== null, migrate !== undefined && answers.envTarget === 'production', otpLength) };
}
