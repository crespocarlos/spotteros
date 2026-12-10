import assert from 'node:assert/strict';
import { test } from 'node:test';
import bank from '../../data/exercises.json' with { type: 'json' };
import vocab from '../../scripts/exercises/vocab.ts';

test('Node supports running TypeScript directly (22 or newer)', () => {
  const major = Number(process.versions.node.split('.')[0]);
  assert.ok(major >= 22, `coach/ needs Node 22.18 or newer, found ${process.versions.node}`);
});

test('the exercise bank and vocabulary load', () => {
  assert.ok(Array.isArray(bank) && bank.length > 0);
  assert.ok(vocab.PATTERNS.length > 0 && vocab.MUSCLES.length > 0);
});
