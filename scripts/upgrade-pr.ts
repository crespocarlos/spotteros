/**
 * `npm run upgrade -- --pr`: the whole update as one pull request. On a new branch named after the target it merges the
 * template, runs the checks, pushes and opens a pull request whose description is the preview, so the review happens
 * there and nothing reaches the branch you deploy from until you merge it. The template-update workflow runs the same
 * command in a deployment. Behaviour: docs/self-hosting.md, "Updating from the template".
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { githubRepo } from './upstream.ts';

/** Every update branch starts with this, so an open update pull request is found whatever its target. */
export const UPDATE_BRANCH_PREFIX = 'template-update/';
/** GitHub refuses a pull request description over 65,536 characters; the preview is cut below that. */
const MAX_BODY = 60_000;
/** Lines of a failed check's output kept in the description. */
const FAILED_TAIL = 40;

export type CheckResult = { name: string; status: 'pass' | 'fail' | 'skipped'; tail?: string };

export interface PrBodyInput {
  /** The version the base branch is on, or null when none is recorded. */
  from: string | null;
  /** The merged target: a release tag, or `upstream/main`. */
  target: string;
  behind: number;
  /** As `planUpgrade` lists them: `v1.2.0: **Required action:** ...`. */
  required: string[];
  /** The preview, as `npm run upgrade` prints it. */
  preview: string[];
  /** Null when the checks were not run (`--no-checks`). */
  checks: CheckResult[] | null;
  /** The command that previews the same target locally. */
  previewCommand: string;
}

/** `template-update/v1.2.0`, or `template-update/main-abc1234` for an unreleased main. */
export function updateBranch(target: string, shortSha: string): string {
  return `${UPDATE_BRANCH_PREFIX}${target.startsWith('v') ? target : `main-${shortSha}`}`;
}

export function prTitle(target: string): string {
  return `Template update to ${target.startsWith('v') ? target : 'main'}`;
}

/** The pull request description: required actions first, then the checks, then the preview. */
export function prBody(input: PrBodyInput): string {
  const commits = `${input.behind} commit${input.behind === 1 ? '' : 's'}`;
  const parts = [`Merges the template from ${input.from ?? 'an unrecorded version'} to ${input.target} (${commits}), opened by \`npm run upgrade -- --pr\`.`];
  if (input.required.length > 0) {
    parts.push(
      '### Required actions',
      'Do the ones marked "before you merge" before merging this pull request: merging deploys it. Plan the others.',
      input.required.map((action) => `- [ ] ${action}`).join('\n'),
    );
  }
  parts.push('### Checks');
  if (input.checks === null) parts.push('Not run here (`--no-checks`): CI runs them on this pull request.');
  else {
    parts.push(input.checks.map((check) => `- ${check.status === 'pass' ? 'pass' : check.status === 'fail' ? '**fail**' : 'skipped'}: \`${check.name}\``).join('\n'));
    for (const check of input.checks.filter((c) => c.status === 'fail' && c.tail)) {
      parts.push(`<details><summary>${check.name}: the last lines</summary>\n\n\`\`\`text\n${check.tail}\n\`\`\`\n\n</details>`);
    }
  }
  const head = parts.join('\n\n');
  const preview = input.preview.join('\n');
  const room = MAX_BODY - head.length - 200;
  const shown = preview.length > room ? `${preview.slice(0, room)}\n\n_Cut here: run \`${input.previewCommand}\` for the whole preview._` : preview;
  return `${head}\n\n### Preview\n\n${shown}\n`;
}

/** The last lines of a command's output, for a failed check. */
export function tailOf(output: string, count = FAILED_TAIL): string {
  return output.trimEnd().split('\n').slice(-count).join('\n');
}

// ---- effects ----

export interface Effects {
  git: (args: string[]) => string;
  gitOrNull: (args: string[]) => string | null;
  fail: (message: string, fix?: string) => never;
}

/** Runs a command, captured; the result and the output. */
function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): { ok: boolean; output: string } {
  const result = spawnSync(command, args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ? String(result.error) : ''}` };
}

/**
 * `gh` is installed and signed in, and `origin` is a GitHub repository: checked before anything changes. Returns
 * `--repo owner/name` for every gh call, because with an `upstream` remote gh would otherwise pick the template.
 */
export function checkPrTools({ git, gitOrNull, fail }: Effects): string[] {
  if (!git(['remote']).split('\n').includes('origin')) fail('no "origin" remote to push the update branch to', 'git remote add origin <your repository>');
  // The address as configured: `remote get-url` would apply an `insteadOf` rewrite, which gh does not see.
  const url = gitOrNull(['config', '--get', 'remote.origin.url']) ?? '';
  const repo = githubRepo(url) ?? fail(`origin (${url}) is not a GitHub repository, so gh cannot open the pull request there`, 'merge locally with --apply');
  const auth = run('gh', ['auth', 'status']);
  if (!auth.ok) fail(`--pr opens the pull request with gh, which is not installed or not signed in: ${tailOf(auth.output, 3)}`, 'gh auth login, or merge locally with --apply');
  return ['--repo', repo];
}

/** The open update pull request, if any: a second one would only pile up beside it. */
export function openUpdatePr({ fail }: Effects, repo: string[]): string | null {
  const list = run('gh', ['pr', 'list', ...repo, '--state', 'open', '--json', 'headRefName,url', '--limit', '100']);
  if (!list.ok) fail(`gh pr list failed: ${tailOf(list.output, 3)}`);
  let prs: { headRefName: string; url: string }[];
  try {
    prs = JSON.parse(list.output);
  } catch (error) {
    return fail(`gh pr list answered something other than JSON (${(error as Error).message}): ${tailOf(list.output, 3)}`);
  }
  return prs.find((pr) => pr.headRefName.startsWith(UPDATE_BRANCH_PREFIX))?.url ?? null;
}

/** npm ci, then the tests and doctor with no env file, as CI runs them. A failed install skips the rest. */
export function runChecks(): CheckResult[] {
  const noEnv = { ...process.env, SPOTTER_NO_DOTENV: '1' };
  const steps: [string, string[], NodeJS.ProcessEnv][] = [
    ['npm ci', ['ci'], process.env],
    ['npm test', ['test'], noEnv],
    ['npm run doctor', ['run', 'doctor'], noEnv],
  ];
  const results: CheckResult[] = [];
  for (const [name, args, env] of steps) {
    if (results[0]?.status === 'fail') {
      results.push({ name, status: 'skipped' });
      continue;
    }
    console.log(`checking: ${name}`);
    const { ok, output } = run('npm', args, env);
    results.push(ok ? { name, status: 'pass' } : { name, status: 'fail', tail: tailOf(output) });
    console.log(`${ok ? 'pass' : 'FAIL'}: ${name}`);
  }
  return results;
}

/** Pushes the update branch and opens the pull request against `base`; the pull request's address. */
export function pushAndOpen({ fail }: Effects, repo: string[], branch: string, base: string, title: string, body: string, draft: boolean): string {
  const push = run('git', ['push', '-u', 'origin', branch]);
  if (!push.ok) {
    fail(
      `git push of ${branch} failed: ${tailOf(push.output, 5)}`,
      /workflow/i.test(push.output)
        ? 'the update changes a file under .github/workflows/, which the workflow token may not push: set the TEMPLATE_UPDATE_TOKEN secret, or run npm run upgrade -- --pr on your machine'
        : 'check that you may push to origin; the merged branch is still here',
    );
  }
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-pr-'));
  try {
    const file = join(dir, 'body.md');
    writeFileSync(file, body);
    const create = run('gh', ['pr', 'create', ...repo, '--base', base, '--head', branch, '--title', title, '--body-file', file, ...(draft ? ['--draft'] : [])]);
    if (!create.ok) {
      fail(
        `gh pr create failed: ${tailOf(create.output, 5)}`,
        /not permitted to create/i.test(create.output)
          ? 'allow it in Settings, Actions, General, "Allow GitHub Actions to create and approve pull requests", or set TEMPLATE_UPDATE_TOKEN'
          : `the branch ${branch} is pushed: open the pull request by hand`,
      );
    }
    return tailOf(create.output, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
