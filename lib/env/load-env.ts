/**
 * Load one of the repository's env files into process.env for a command-line script.
 *
 * - By default the file is `.env.local`: a local or development database and key. With `--prod` on the command
 *   line it is `.env.production`, so reaching production is always typed in the command.
 * - `--prod` is removed from the argument list it is read from (process.argv by default), so a command's own
 *   argument parser never sees it. Every CLI calls this before it parses its arguments.
 * - A plain `.env` stops the command: it used to be read and held production values, and guessing which of the
 *   two it holds now would be wrong one time in two.
 * - A variable that is already set (even to an empty string) is never overridden, so Netlify, CI and
 *   an explicit `VAR=x node ...` always win over the file.
 * - No `.env.local` is fine: production builds and CI have none. With `--prod`, a missing `.env.production` is an error.
 * - SPOTTER_NO_DOTENV=1 skips every file. The CLI tests set it so a developer's real file cannot fill in a
 *   variable a test removed on purpose.
 * - The name of the file loaded goes to stderr, never a value.
 *
 * Needs Node 22.18 or newer (`process.loadEnvFile`), which `engines` already requires.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');

interface LoadEnvOptions {
  /** The arguments `--prod` is read from and removed from, in place. */
  argv?: string[];
  /** The directory that holds the env files. */
  dir?: string;
  log?: (line: string) => void;
}

/** Returns the name of the file loaded, or null when none was. */
function loadLocalEnv({ argv = process.argv, dir = ROOT, log = (line) => console.error(line) }: LoadEnvOptions = {}): string | null {
  const prod = argv.includes('--prod');
  for (let i = argv.indexOf('--prod'); i >= 0; i = argv.indexOf('--prod')) argv.splice(i, 1);
  if (process.env.SPOTTER_NO_DOTENV === '1') return null;
  // The old name is not honoured, but ignoring it would read a real env file in a command meant to only look.
  if (process.env.CEBOLA_NO_DOTENV !== undefined) throw new Error('CEBOLA_NO_DOTENV is no longer read: set SPOTTER_NO_DOTENV=1 instead (and unset the old name)');
  if (existsSync(join(dir, '.env'))) {
    throw new Error('.env is no longer read. Rename it: to .env.production if it holds production values (then pass --prod to use them), else to .env.local');
  }
  const name = prod ? '.env.production' : '.env.local';
  const file = join(dir, name);
  if (!existsSync(file)) {
    // Asked for production by name: running on whatever the shell holds instead would be a silent guess.
    if (prod) throw new Error(`--prod reads .env.production, and there is none in ${dir}. Create it from .env.example, or drop --prod`);
    return null;
  }
  process.loadEnvFile(file);
  log(`env: loaded ${name}`);
  return name;
}

export { loadLocalEnv };
