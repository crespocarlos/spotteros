import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FlagSpec, parseFlags } from './args.ts';

const FLAGS = { yes: { type: 'boolean' }, user: { type: 'string' } } satisfies FlagSpec;

/** The message alone (a RegExp in `assert.throws` is matched against `Name: message`). */
const message = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '(no error)';
};

test('parseFlags: the strict grammar refuses what the CLIs document as errors, in argument order', () => {
  const cases: [string[], string][] = [
    [['--nope', '--user'], 'unknown argument: --nope'],
    [['--user=x'], 'unknown argument: --user=x'],
    [['-y'], 'unknown argument: -y'],
    [['x'], 'unknown argument: x'],
    [['--'], 'unknown argument: --'],
    [['--user'], '--user needs a value'],
    [['--user', '--yes'], '--user needs a value'],
  ];
  for (const [argv, expected] of cases)
    assert.equal(
      message(() => parseFlags(argv, FLAGS)),
      expected,
      argv.join(' '),
    );
  assert.equal(
    message(() => parseFlags(['--user', ''], FLAGS, { emptyIsMissing: true })),
    '--user needs a value',
  );
  assert.deepEqual({ ...parseFlags(['--user', '-x', '--yes', '--user', 'b'], FLAGS) }, { user: 'b', yes: true });
});

test('parseFlags: the lenient grammar takes the next argument as the value, and nothing as empty', () => {
  assert.deepEqual({ ...parseFlags(['--user', '--yes'], FLAGS, { lenient: true }) }, { user: '--yes' });
  assert.deepEqual({ ...parseFlags(['--yes', '--user'], FLAGS, { lenient: true }) }, { yes: true, user: '' });
  assert.equal(
    message(() => parseFlags(['--nope'], FLAGS, { lenient: true })),
    'unknown argument: --nope',
  );
});
