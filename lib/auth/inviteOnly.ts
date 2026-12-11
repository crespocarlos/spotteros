// The refusal of the "Before User Created" hook (db/migrations/019_invite_first.sql), shared by the app and
// the tests. The hook returns INVITE_REQUIRED_MESSAGE; Supabase Auth passes it on to the client, and the
// app's error mapper (frontend/src/data.ts) recognises it with INVITE_REQUIRED_PATTERN.
// db/tests/invites.test.ts asserts the hook's literal equals the message and matches the pattern.

export const INVITE_REQUIRED_MESSAGE = 'This app is invite-only: enter your invite code first';

export const INVITE_REQUIRED_PATTERN = /invite-only/i;
