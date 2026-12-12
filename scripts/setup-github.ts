/**
 * `npm run setup -- --github`: sets the GitHub secrets and variables the workflows read (doctor's WORKFLOW_NEEDS) from the env
 * file, `.env.production` unless `--env local`. It prints names only, asks once (`--yes` skips the question), and hands each
 * value to `gh` on stdin, never as an argument, so no value reaches the process list, the shell history or the output.
 * Names already set are skipped unless `--overwrite`. `--dry-run` reads what is set and changes nothing.
 *
 * The planning is pure (`githubTargets`, `planGitHub`); `runGitHub` drives an injected `gh` runner, so tests never reach GitHub.
 */
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import { WORKFLOW_NEEDS, withoutUserinfo } from './doctor.ts';
import { githubRepo } from './upstream.ts';

export type Kind = 'secret' | 'variable';
/** One name and where it goes: the repository, or one GitHub environment. */
export interface Target {
  name: string;
  kind: Kind;
  environment?: string;
}
/** What is set at each place (`placeOf`), or why it could not be read. */
export type Existing = Record<string, string[] | { error: string; notFound: boolean }>;

export interface GitHubPlan {
  set: (Target & { replace: boolean })[];
  /** Already set and not to be replaced, or at a place that could not be read. */
  skipped: { target: Target; why: string }[];
  /** Names a workflow reads that the env file does not hold. */
  absent: string[];
  /** Held by the env file, but never set here. */
  held: string[];
}

/** One `gh` run: status and output, or `missing` when gh is not installed. The output is never printed as it comes. */
export type GhRunResult = { missing: true } | { missing: false; status: number; stdout: string; stderr: string };
export type GhRun = (args: string[], input?: string) => GhRunResult;

export interface GitHubOptions {
  /** The env file's path, for messages, and its text, or null when it is not there. */
  envFile: { path: string; text: string | null };
  /** The address of the git remote "origin", or null. */
  origin: string | null;
  yes: boolean;
  dryRun: boolean;
  overwrite: boolean;
}

export interface GitHubDeps {
  gh: GhRun;
  /** Asks one yes-or-no question; absent when there is no terminal. */
  confirm?: (question: string) => Promise<boolean>;
  log: (line: string) => void;
}

/** Set last, by hand, once everything else works (docs/self-hosting.md, step 11). */
const SET_LAST = ['ENABLE_SCHEDULED'];
const GH_TIMEOUT_MS = 30_000;
const HTTP_404 = /\(HTTP 404\)/;

/** The key of a place in `Existing`: `secret`, `variable`, or `secret@<environment>`. */
export const placeOf = (target: Pick<Target, 'kind' | 'environment'>): string => (target.environment ? `${target.kind}@${target.environment}` : target.kind);
const where = (target: Target): string => (target.environment ? `environment ${target.environment}` : 'repository');

/**
 * Where each secret and variable the workflows read belongs. A secret read only by the workflows of one environment goes to
 * that environment (DATABASE_URL_DIRECT to `production`, the backup's to `backup`); one read anywhere else goes to the
 * repository, which every job sees. Variables go to the repository. ENABLE_SCHEDULED is left out: it is set last.
 */
export function githubTargets(needs = WORKFLOW_NEEDS): Target[] {
  const secrets = new Map<string, Set<string | undefined>>();
  const variables = new Set<string>();
  for (const workflow of Object.values(needs)) {
    for (const name of [...workflow.secrets, ...workflow.optionalSecrets]) secrets.set(name, (secrets.get(name) ?? new Set()).add(workflow.environment));
    for (const name of workflow.optionalVariables) variables.add(name);
  }
  const targets: Target[] = [...secrets].map(([name, places]) => {
    const [only] = places;
    return places.size === 1 && only !== undefined ? { name, kind: 'secret', environment: only } : { name, kind: 'secret' };
  });
  for (const name of variables) if (!SET_LAST.includes(name)) targets.push({ name, kind: 'variable' });
  return targets.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

/** What to set, from the names the env file holds (values unread here) and what GitHub already has. */
export function planGitHub(targets: Target[], held: string[], existing: Existing, overwrite: boolean): GitHubPlan {
  const plan: GitHubPlan = { set: [], skipped: [], absent: [], held: held.filter((name) => SET_LAST.includes(name)) };
  for (const target of targets) {
    if (!held.includes(target.name)) {
      plan.absent.push(target.name);
      continue;
    }
    const there = existing[placeOf(target)];
    if (there === undefined || !Array.isArray(there)) {
      const why =
        there?.notFound && target.environment
          ? `the environment ${target.environment} does not exist: create it first (docs/runbooks/github-settings.md)`
          : `could not read what is set there (${there?.error ?? 'not read'})`;
      plan.skipped.push({ target, why });
      continue;
    }
    const isSet = there.includes(target.name);
    if (isSet && !overwrite) plan.skipped.push({ target, why: 'already set (--overwrite replaces it)' });
    else plan.set.push({ ...target, replace: isSet });
  }
  return plan;
}

/** The plan as printed lines: names and places only. */
export function describePlan(plan: GitHubPlan, file: string, repo: string, dryRun: boolean): string[] {
  const verb = dryRun ? 'would ' : '';
  const lines = plan.set.map((t) => `${verb}${t.replace ? 'replace' : 'set'} ${t.kind} ${t.name} (${where(t)})`);
  for (const { target, why } of plan.skipped) lines.push(`skip ${target.kind} ${target.name} (${where(target)}): ${why}`);
  if (plan.absent.length > 0) lines.push(`not in ${file}, left as they are on GitHub: ${plan.absent.join(', ')}`);
  for (const name of plan.held) lines.push(`skip ${name}: never set here; set it last, by hand (docs/self-hosting.md, step 11)`);
  if (plan.set.length === 0) lines.push(`nothing to set on ${repo}`);
  return lines;
}

const firstLine = (text: string): string => text.trim().split('\n')[0] ?? '';

/** The names at one place, through `gh secret list` or `gh variable list` (names only: `--json name`). */
function listNames(gh: GhRun, repo: string, place: Pick<Target, 'kind' | 'environment'>): string[] | { error: string; notFound: boolean } {
  const result = gh([place.kind, 'list', '--repo', repo, '--json', 'name', ...(place.environment ? ['--env', place.environment] : [])]);
  if (result.missing) return { error: 'gh is not installed', notFound: false };
  if (result.status !== 0) return { error: firstLine(result.stderr) || `gh exit ${result.status}`, notFound: HTTP_404.test(result.stderr) };
  try {
    const list: unknown = JSON.parse(result.stdout);
    if (!Array.isArray(list)) return { error: 'unexpected answer', notFound: false };
    return list.flatMap((item: unknown) => {
      const name = (item as { name?: unknown } | null)?.name;
      return typeof name === 'string' ? [name] : [];
    });
  } catch {
    return { error: 'unexpected answer', notFound: false };
  }
}

/** The whole `--github` run; resolves to the exit status. */
export async function runGitHub(options: GitHubOptions, { gh, confirm, log }: GitHubDeps): Promise<number> {
  const auth = gh(['auth', 'status']);
  if (auth.missing) {
    log('error: gh (the GitHub CLI) is not installed: https://cli.github.com, then `gh auth login`');
    return 1;
  }
  if (auth.status !== 0) {
    log('error: gh is not signed in: run `gh auth login`');
    return 1;
  }
  const repo = options.origin === null ? null : githubRepo(withoutUserinfo(options.origin));
  if (repo === null) {
    log('error: the git remote "origin" is not a GitHub repository address: setup sets the secrets of the repository "origin" points at');
    return 1;
  }
  const { path, text } = options.envFile;
  if (text === null) {
    log(`error: no ${path}: write it first (\`npm run setup -- --env production\`)`);
    return 1;
  }
  // Read here, used only as stdin of `gh ... set`: no value goes into a line, an argument or a plan.
  const values = new Map(Object.entries(parseEnv(text)).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== ''));
  const targets = githubTargets();
  const existing: Existing = {};
  for (const target of targets) {
    const place = placeOf(target);
    if (values.has(target.name) && existing[place] === undefined) existing[place] = listNames(gh, repo, target);
  }
  const plan = planGitHub(targets, [...values.keys()], existing, options.overwrite);
  log(`GitHub repository ${repo}, values from ${path} (names only; values are never shown):`);
  for (const line of describePlan(plan, path, repo, options.dryRun)) log(`  ${line}`);
  if (options.dryRun) {
    log('dry run: nothing set');
    return 0;
  }
  if (plan.set.length === 0) return 0;
  if (!options.yes) {
    if (confirm === undefined) {
      log('error: no terminal to ask in: pass --yes to set them, or --dry-run to only look');
      return 2;
    }
    if (!(await confirm(`Set these ${plan.set.length} on ${repo}?`))) {
      log('Nothing set.');
      return 1;
    }
  }
  let failed = 0;
  for (const target of plan.set) {
    const value = values.get(target.name) ?? '';
    const result = gh([target.kind, 'set', target.name, '--repo', repo, ...(target.environment ? ['--env', target.environment] : [])], value);
    if (!result.missing && result.status === 0) {
      log(`${target.replace ? 'replaced' : 'set'} ${target.kind} ${target.name} (${where(target)})`);
      continue;
    }
    failed += 1;
    // gh's error names the secret and the repository, never the value it read on stdin.
    log(`failed: ${target.kind} ${target.name} (${where(target)}): ${result.missing ? 'gh is not installed' : firstLine(result.stderr) || `gh exit ${result.status}`}`);
  }
  return failed > 0 ? 1 : 0;
}

/** The real `gh`: output captured, the value (if any) on stdin; prompts off, so a missing answer fails rather than waits. */
export const ghCli: GhRun = (args, input) => {
  const result = spawnSync('gh', args, {
    encoding: 'utf8',
    input: input ?? '',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: GH_TIMEOUT_MS,
    env: { ...process.env, GH_PROMPT_DISABLED: '1' },
  });
  if (result.error) return (result.error as NodeJS.ErrnoException).code === 'ENOENT' ? { missing: true } : { missing: false, status: 1, stdout: '', stderr: result.error.message };
  return { missing: false, status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
};
