import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INJURY_TAGS } from '../../lib/profile/row.ts';
import { loadBank } from '../bank.ts';
import { GOAL_REPS, GOAL_REST, HOLD_SECONDS, SHORT_SESSION_REST_CAP } from '../config.ts';
import type { Goal, Role } from '../types.ts';
import { BEGINNER_MAIN_PATTERNS, dayMinutes, GOAL_STANDARDS, HOLD_WINDOW, INJURY_CONTRA, ISOLATION_PATTERNS } from './standards.ts';

const ROLES: Role[] = ['main', 'secondary', 'accessory', 'isolation', 'core'];
const GOALS = Object.keys(GOAL_STANDARDS) as Goal[];

test('every rep range and rest in the planner tables sits inside the goal window, for both phases', () => {
  assert.deepEqual(GOALS.sort(), Object.keys(GOAL_REPS).sort());
  assert.deepEqual(GOALS.sort(), Object.keys(GOAL_REST).sort());
  for (const goal of GOALS) {
    for (const role of ROLES) {
      const window = GOAL_STANDARDS[goal][role];
      for (const phase of ['default', 'intensity'] as const) {
        const [lo, hi] = GOAL_REPS[goal][role][phase];
        assert.ok(lo >= window.reps.min && hi <= window.reps.max && lo <= hi, `${goal} ${role} ${phase} reps ${lo}-${hi} outside ${window.reps.min}-${window.reps.max}`);
        const rest = GOAL_REST[goal][role][phase];
        assert.ok(rest >= window.rest.min && rest <= window.rest.max, `${goal} ${role} ${phase} rest ${rest} outside ${window.rest.min}-${window.rest.max}`);
      }
    }
  }
});

test('the short-session rest caps and the hold ranges sit inside their windows too', () => {
  for (const [goal, caps] of Object.entries(SHORT_SESSION_REST_CAP)) {
    for (const role of ROLES) {
      const cap = caps[role];
      const window = GOAL_STANDARDS[goal as Goal][role].rest;
      assert.ok(cap >= window.min && cap <= window.max, `${goal} ${role} cap ${cap} outside ${window.min}-${window.max}`);
    }
  }
  for (const [lo, hi] of Object.values(HOLD_SECONDS)) assert.ok(lo >= HOLD_WINDOW.min && hi <= HOLD_WINDOW.max);
});

test('the hand-written injury table names every injury tag, and every contra tag in the bank is blocked for some injury', () => {
  assert.deepEqual(Object.keys(INJURY_CONTRA).sort(), [...INJURY_TAGS].sort());
  const blocked = new Set(Object.values(INJURY_CONTRA).flat());
  const used = new Set(loadBank().flatMap((e) => e.contra));
  for (const tag of used) assert.ok(blocked.has(tag), `the bank tags "${tag}" and no injury here blocks it`);
});

test('the hand-written lists are real: isolation patterns are bank patterns, stable main patterns too', () => {
  const patterns = new Set(loadBank().map((e) => e.pattern));
  for (const p of [...ISOLATION_PATTERNS, ...BEGINNER_MAIN_PATTERNS]) assert.ok(patterns.has(p), p);
});

test('the independent day estimate counts reps, rest and set-up with its own numbers: 3 x 10 reps with 90 s rest is about 8 minutes', () => {
  const minutes = dayMinutes([{ sets: 3, rep_min: 8, rep_max: 12, rest_s: 90 }]);
  assert.ok(Math.abs(minutes - (3 * (10 * 3 + 12 + 90) + 60) / 60) < 1e-9);
  assert.ok(Math.abs(dayMinutes([{ sets: 2, rep_min: 30, rep_max: 40, rest_s: 45, logging: 'time' }]) - (2 * (35 + 45) + 60) / 60) < 1e-9, 'a hold counts its own seconds');
});
