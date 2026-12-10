// The profile form (frontend) and save_profile (SQL) must agree: the form sends exactly the keys the
// recorded valid profile has, and every field the server can reject maps to a place in the form.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import cases from '../../db/tests/fixtures/profile-cases.json' with { type: 'json' };

// The form's data rules live in a plain module (no JSX) so Node can load it (it strips the types).
const load = () => import(pathToFileURL(join(import.meta.dirname, '../../frontend/src/components/profileForm.ts')).href);

test('the form sends exactly the keys of the recorded valid profile', async () => {
  const { toProfile } = await load();
  const valid = cases.cases.find((c) => c.label === 'valid');
  const sent = toProfile({
    experience: 'intermediate',
    goal: 'powerbuilding',
    daysMin: '3',
    daysMax: '4',
    sessionMinutes: '60',
    equipment: [],
    avoidEquipment: [],
    injuries: [],
    injuryNote: '',
    avoidNote: '',
    favouritesNote: '',
    remarks: '',
  });
  assert.deepEqual(Object.keys(sent).sort(), Object.keys(valid?.input ?? {}).sort());
});

test('every field the server reports an error for has a place in the form', async () => {
  const { SERVER_FIELD_TO_KEY } = await load();
  // Errors about fields the form cannot send (an unknown field, padding, the retired preferences_json)
  // are not the form's to show; "profile" is the whole-body error.
  const sendable = new Set([...Object.keys(cases.cases.find((c) => c.label === 'valid')?.input ?? {}), 'profile']);
  const fields = new Set(cases.cases.flatMap((c) => Object.keys(c.expected.errors ?? {})).filter((f) => sendable.has(f)));
  assert.ok(fields.size > 10, 'the fixture records rejected cases');
  for (const field of fields) assert.ok(field in SERVER_FIELD_TO_KEY, `${field} has no entry in SERVER_FIELD_TO_KEY`);
});
