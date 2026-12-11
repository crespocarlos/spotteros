import assert from 'node:assert/strict';
import test from 'node:test';
import { fileAlert, type GhOut, type GhRun, type StepInput } from './coach-alert.ts';

const NOW = new Date('2026-12-11T08:00:00.000Z');
const daysAgo = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const REASONS = [
  { kind: 'skipped', person: 'ab12cd34' },
  { kind: 'failed', person: 'ef567890' },
];
/** The marker the shell step wrote for REASONS (`jq ... | sha256sum | cut -c1-12`): an issue opened before this script keeps it. */
const SHELL_MARKER = '<!-- reasons:d9f6a93146bd -->';
const alertFile = (alert: boolean): string =>
  JSON.stringify({ alert, title: 'Training block run needs attention', reasons: alert ? REASONS : [], body: alert ? 'ab12cd34 skipped: the model is unavailable' : '' });
const base: StepInput = {
  alertFile: alertFile(true),
  runOutcome: 'success',
  manual: false,
  runUrl: 'https://github.com/o/r/actions/runs/1',
  runbookUrl: 'https://github.com/o/r/blob/main/docs/runbooks/model-down.md',
  now: NOW,
};
const issue = (body: string, createdAt = daysAgo(30)) => ({ number: 7, body, createdAt });
const refused: GhOut = { ok: false, message: "gh issue list failed: the 'o/r' repository has disabled issues" };
const forbidden: GhOut = { ok: false, message: 'gh issue edit failed: HTTP 403: Resource not accessible by integration' };

/** A fake `gh`: answers by its first two arguments (`issue list`), and every call it got. */
const fakeGh = (answers: Record<string, GhOut>): GhRun & { calls: { args: string[]; stdin?: string }[] } => {
  const calls: { args: string[]; stdin?: string }[] = [];
  const gh: GhRun = (args, stdin) => {
    calls.push({ args, ...(stdin === undefined ? {} : { stdin }) });
    return answers[args.slice(0, 2).join(' ')] ?? { ok: true, stdout: '' };
  };
  return Object.assign(gh, { calls });
};
const listing = (...issues: object[]): GhOut => ({ ok: true, stdout: JSON.stringify(issues) });
const verbs = (gh: { calls: { args: string[] }[] }): string[] => gh.calls.map((c) => c.args.slice(0, 2).join(' '));

test('when GitHub refuses the issue, an alert goes to the job summary and a warning and the step fails; no alert is a warning only', () => {
  type Case = { name: string; input: Partial<StepInput>; answers: Record<string, GhOut>; exitCode: 0 | 1; summary: RegExp | null; cause?: string; calls?: string[] };
  const cases: Case[] = [
    { name: 'alert, list refused', input: {}, answers: { 'issue list': refused }, exitCode: 1, summary: /ab12cd34 skipped: the model is unavailable/ },
    { name: 'alert, no issue, create refused', input: {}, answers: { 'issue list': listing(), 'label create': refused, 'issue create': refused }, exitCode: 1, summary: /ab12cd34 skipped/ },
    { name: 'alert, edit refused', input: {}, answers: { 'issue list': listing(issue(SHELL_MARKER)), 'issue edit': refused }, exitCode: 1, summary: /ab12cd34 skipped/ },
    {
      name: 'alert, reasons changed, edit refused for another cause: no "reasons changed" comment',
      input: {},
      answers: { 'issue list': listing(issue('old')), 'issue edit': forbidden },
      exitCode: 1,
      summary: /ab12cd34 skipped/,
      cause: 'GitHub refused',
      calls: ['issue list', 'issue edit'],
    },
    {
      name: 'run died before its report, list refused',
      input: { alertFile: null, runOutcome: 'failure' },
      answers: { 'issue list': refused },
      exitCode: 1,
      summary: /stopped before it could write its report/,
    },
    { name: 'manual alert, comment refused', input: { manual: true }, answers: { 'issue list': listing(issue('')), 'issue comment': refused }, exitCode: 1, summary: /ab12cd34 skipped/ },
    { name: 'no alert, list refused', input: { alertFile: alertFile(false) }, answers: { 'issue list': refused }, exitCode: 0, summary: null },
    { name: 'no alert, close refused', input: { alertFile: alertFile(false) }, answers: { 'issue list': listing(issue('')), 'issue close': refused }, exitCode: 0, summary: null },
  ];
  for (const c of cases) {
    const gh = fakeGh(c.answers);
    const result = fileAlert({ ...base, ...c.input }, gh);
    const cause = c.cause ?? 'Issues unavailable';
    assert.equal(result.exitCode, c.exitCode, c.name);
    if (c.calls) assert.deepEqual(verbs(gh), c.calls, c.name);
    assert.ok(
      result.log.some((l) => l.startsWith('::warning::')),
      `${c.name}: a warning annotation`,
    );
    assert.ok(
      result.log.every((l) => !l.includes('\n')),
      `${c.name}: a workflow command stays on one line`,
    );
    if (c.summary) {
      assert.match(result.summary, new RegExp(`^### Alert not filed: ${cause}$`, 'm'), c.name);
      assert.equal(result.summary.includes('Switch Issues on'), cause === 'Issues unavailable', `${c.name}: the fix only for Issues off`);
      assert.match(result.summary, /Training block run needs attention/, `${c.name}: the title`);
      assert.match(result.summary, c.summary, `${c.name}: the body`);
      assert.ok(result.log.join('\n').includes(`::warning::alert not filed: ${cause} (`), c.name);
    } else {
      assert.equal(result.summary, '', `${c.name}: no summary`);
    }
  }
});

test('a clean full run closes the issue only when its last alert is more than 3 days old: the body stamp, else its creation', () => {
  const cases: { name: string; open: object; runOutcome?: string; closes: boolean }[] = [
    { name: 'stamp 1 day old on a month-old issue', open: issue(`x\n<!-- last-alert:${daysAgo(1)} -->`), closes: false },
    { name: 'stamp 4 days old', open: issue(`x\n<!-- last-alert:${daysAgo(4)} -->`, daysAgo(10)), closes: true },
    { name: 'no stamp, created 5 days ago', open: issue('x', daysAgo(5)), closes: true },
    { name: 'no stamp, created 1 day ago', open: issue('x', daysAgo(1)), closes: false },
    { name: 'unreadable stamp, created 5 days ago', open: issue('<!-- last-alert:soon -->', daysAgo(5)), closes: true },
    { name: 'old stamp, but the generator did not succeed', open: issue(`<!-- last-alert:${daysAgo(9)} -->`), runOutcome: 'failure', closes: false },
  ];
  for (const c of cases) {
    const gh = fakeGh({ 'issue list': listing(c.open) });
    const result = fileAlert({ ...base, alertFile: alertFile(false), runOutcome: c.runOutcome ?? 'success' }, gh);
    assert.equal(result.exitCode, 0, c.name);
    assert.equal(verbs(gh).includes('issue close'), c.closes, c.name);
  }
});

test('a manual run never edits or closes the issue: it only comments "manual run:" on an open one', () => {
  const cases: { name: string; alert: boolean; open: object[]; calls: string[] }[] = [
    { name: 'alert, open issue', alert: true, open: [issue(`x\n<!-- last-alert:${daysAgo(1)} -->`)], calls: ['issue list', 'issue comment'] },
    { name: 'alert, no issue', alert: true, open: [], calls: ['issue list'] },
    { name: 'no alert, old issue', alert: false, open: [issue('x', daysAgo(30))], calls: [] },
  ];
  for (const c of cases) {
    const gh = fakeGh({ 'issue list': listing(...c.open) });
    const result = fileAlert({ ...base, manual: true, alertFile: alertFile(c.alert) }, gh);
    assert.equal(result.exitCode, 0, c.name);
    assert.deepEqual(verbs(gh), c.calls, c.name);
    for (const call of gh.calls.filter((x) => x.args[1] === 'comment')) assert.match(call.stdin ?? '', /^manual run: /, c.name);
  }
});

test('a full run with an alert comments, after the edit, only when the set of reasons changed, and every write stamps the last alert', () => {
  const stamp = `<!-- last-alert:${NOW.toISOString()} -->`;
  const cases: { name: string; open: object[]; calls: string[] }[] = [
    { name: 'no open issue', open: [], calls: ['issue list', 'label create', 'issue create'] },
    { name: 'same reasons as the shell step wrote', open: [issue(`old body\n${SHELL_MARKER}`)], calls: ['issue list', 'issue edit'] },
    { name: 'reasons changed', open: [issue('old body\n<!-- reasons:000000000000 -->')], calls: ['issue list', 'issue edit', 'issue comment'] },
  ];
  for (const c of cases) {
    // The label usually exists already, so its create fails: that is not a refusal.
    const gh = fakeGh({ 'issue list': listing(...c.open), 'label create': { ok: false, message: 'already exists' }, 'issue create': { ok: true, stdout: 'https://github.com/o/r/issues/8\n' } });
    const result = fileAlert(base, gh);
    assert.equal(result.exitCode, 0, c.name);
    assert.deepEqual(verbs(gh), c.calls, c.name);
    const written = gh.calls.find((x) => x.args[0] === 'issue' && (x.args[1] === 'create' || x.args[1] === 'edit'))?.stdin ?? '';
    assert.ok(written.includes(SHELL_MARKER) && written.includes(stamp), `${c.name}: the reasons marker and the last-alert stamp`);
  }
});

test('a run with neither an alert nor a clean report touches nothing', () => {
  const gh = fakeGh({});
  const result = fileAlert({ ...base, alertFile: '{"alert":"yes"}', runOutcome: 'success' }, gh);
  assert.deepEqual({ exitCode: result.exitCode, calls: gh.calls.length }, { exitCode: 0, calls: 0 });
});
