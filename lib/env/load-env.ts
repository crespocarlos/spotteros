/**
 * Loads `.env.local`, or `.env.production` with `--prod` (removed from the arguments), into process.env for a CLI.
 * A variable already set wins, SPOTTER_NO_DOTENV=1 skips every file, and a plain `.env` stops the command.
 * It prints the name of the file it loaded on stderr, never a value.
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
