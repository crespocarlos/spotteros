// What the Node CLIs share about their arguments: the strict flag grammar and the exit on a bad call.

/** The flags a CLI accepts, by name without the leading `--`. */
export type FlagSpec = Record<string, { type: 'boolean' | 'string' }>;

/** What `parseFlags` returns: a boolean or a string per flag given, undefined for a flag not given. */
export type FlagValues<T extends FlagSpec> = { [K in keyof T]?: T[K]['type'] extends 'boolean' ? boolean : string };

/** A CLI's exit on a bad call. Give the result an explicit type (`const fail: Fail = ...`) so TypeScript narrows after a call. */
export type Fail = (message: string) => never;

interface FlagOptions<T extends FlagSpec> {
  /** Called with the message of the first problem instead of throwing an `ArgError`: the CLI's own exit. */
  fail?: Fail;
  /** Per valued flag, a check that throws on a bad value; run as the flag is read, so the first problem in argument order wins. */
  checks?: { [K in keyof T]?: (value: string) => void };
  /**
   * The admin tools' grammar: the argument after a valued flag is its value whatever it is, and a valued flag at the
   * end reads as ''. Without it, a value that is missing or starts with `--` is an error (docs/coach.md), so
   * `--model --dry-run` cannot turn a preview into a save.
   */
  lenient?: boolean;
  /** An empty value is missing too (`coach:generate`). */
  emptyIsMissing?: boolean;
}

/** A bad call: `unknown argument: <arg>` or `<flag> needs a value`. */
export class ArgError extends Error {
  readonly problem: 'unknown' | 'missing';
  /** The argument as it was given. */
  readonly arg: string;

  constructor(problem: 'unknown' | 'missing', arg: string) {
    super(problem === 'unknown' ? `unknown argument: ${arg}` : `${arg} needs a value`);
    this.name = 'ArgError';
    this.problem = problem;
    this.arg = arg;
  }
}

/**
 * The strict flag grammar every CLI documents: `--flag` and `--flag <value>` only (no `--flag=value`, no short flags, no
 * positionals; a repeated flag keeps its last value). The first problem in argument order goes to `fail`, else throws an
 * `ArgError`.
 */
export function parseFlags<T extends FlagSpec>(argv: readonly string[], spec: T, { fail, checks = {}, lenient = false, emptyIsMissing = false }: FlagOptions<T> = {}): FlagValues<T> {
  const refuse = (problem: 'unknown' | 'missing', arg: string): never => {
    const error = new ArgError(problem, arg);
    if (fail) fail(error.message);
    throw error;
  };
  const values: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const name = arg.startsWith('--') ? arg.slice(2) : '';
    const flag = Object.hasOwn(spec, name) ? spec[name] : undefined;
    if (!flag) refuse('unknown', arg);
    else if (flag.type === 'boolean') values[name] = true;
    else {
      i++;
      const value = argv[i];
      if (lenient) values[name] = value ?? '';
      else if (value === undefined || value.startsWith('--') || (emptyIsMissing && value === '')) refuse('missing', arg);
      else {
        checks[name]?.(value);
        values[name] = value;
      }
    }
  }
  // Every key is a flag of `spec`: true for a boolean flag, the value for a valued one.
  return values as FlagValues<T>;
}

/** The exit of a bad call: the message, then the usage, on stderr; exit code 1. */
export const usageFailure =
  (usage: string): Fail =>
  (message) => {
    console.error(`${message}\n${usage}`);
    process.exit(1);
  };
