/**
 * Load the repository's `.env` into process.env for a command-line script, the way the Python admin
 * scripts do with python-dotenv.
 *
 * - A variable that is already set (even to an empty string) is never overridden, so Netlify, CI and
 *   an explicit `VAR=x node ...` always win over the file.
 * - No `.env` is fine: production builds and CI have none.
 * - SPOTTER_NO_DOTENV=1 skips it. The CLI tests set it so a developer's real `.env` cannot fill in a
 *   variable a test removed on purpose.
 *
 * Needs Node 22.18 or newer (`process.loadEnvFile`), which `engines` already requires.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

function loadLocalEnv(file: string = join(import.meta.dirname, '..', '..', '.env')): boolean {
  if (process.env.SPOTTER_NO_DOTENV === '1') return false;
  // The old name is not honoured, but ignoring it would read a real `.env` in a command meant to only look.
  if (process.env.CEBOLA_NO_DOTENV !== undefined) throw new Error('CEBOLA_NO_DOTENV is no longer read: set SPOTTER_NO_DOTENV=1 instead (and unset the old name)');
  if (!existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}

export { loadLocalEnv };
