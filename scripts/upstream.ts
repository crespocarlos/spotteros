#!/usr/bin/env node
/**
 * Points this repository at the template it came from, so `npm run upgrade` can take later changes.
 *
 *   npm run upstream:link                      # the template's default address
 *   npm run upstream:link -- <github-url>      # a fork or a mirror
 *
 * It only adds or updates the git remote named `upstream`; it never fetches, merges or pushes.
 */
import { execFileSync } from 'node:child_process';

export const UPSTREAM_REMOTE = 'upstream';
export const DEFAULT_TEMPLATE_URL = 'https://github.com/crespocarlos/spotteros.git';

const HTTPS_GITHUB = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(\.git)?$/;
const SSH_GITHUB = /^git@github\.com:([\w.-]+)\/([\w.-]+?)(\.git)?$/;
// Read only by githubRepo: upstream:link keeps accepting the two forms above.
const SSH_URL_GITHUB = /^ssh:\/\/(?:git@)?github\.com\/([\w.-]+)\/([\w.-]+?)(\.git)?$/;

/** True for a GitHub https or ssh repository address; anything else (a flag, a local path, another host) is refused. */
export function isTemplateUrl(url: string): boolean {
  return HTTPS_GITHUB.test(url) || SSH_GITHUB.test(url);
}

/** `owner/name` of a GitHub https, scp-style ssh or `ssh://` repository address, or null for anything else (an ssh host alias included). */
export function githubRepo(url: string): string | null {
  const m = HTTPS_GITHUB.exec(url) ?? SSH_GITHUB.exec(url) ?? SSH_URL_GITHUB.exec(url);
  return m ? `${m[1]}/${m[2]}` : null;
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function main(): void {
  const url = process.argv[2] ?? DEFAULT_TEMPLATE_URL;
  if (!isTemplateUrl(url)) {
    console.error(`error: "${url}" is not a GitHub repository address (https://github.com/<owner>/<repo>.git or git@github.com:<owner>/<repo>.git)`);
    process.exit(1);
  }
  const remotes = git(['remote']).split('\n');
  if (remotes.includes(UPSTREAM_REMOTE)) {
    const current = git(['remote', 'get-url', UPSTREAM_REMOTE]);
    if (current === url) {
      console.log(`${UPSTREAM_REMOTE} already points at ${url}`);
      return;
    }
    git(['remote', 'set-url', UPSTREAM_REMOTE, '--', url]);
    console.log(`${UPSTREAM_REMOTE} changed from ${current} to ${url}`);
  } else {
    git(['remote', 'add', UPSTREAM_REMOTE, '--', url]);
    console.log(`${UPSTREAM_REMOTE} added: ${url}`);
  }
  console.log('next: npm run upgrade   (a preview; nothing is merged until you add --apply)');
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`error: git failed: ${(error as { stderr?: string }).stderr?.trim() || (error as Error).message}`);
    console.error('fix: run this inside the git checkout of your repository');
    process.exit(1);
  }
}
