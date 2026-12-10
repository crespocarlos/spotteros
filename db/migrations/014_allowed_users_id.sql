-- A stable identity for a person that is not derived from their name (expand half; 015 drops slug).
-- `slug` is built from the name, cannot be renamed and reaches logs and the public run-alert issue;
-- `user_id` is null before the first sign-in and changes when an account is released.
-- Both columns have defaults, so a writer may leave them out; the SQL functions are unchanged and keep
-- writing `slug`, so a build that still talks to the old shape works while the code moves to `id`.
alter table public.allowed_users add column id uuid not null default gen_random_uuid();
create unique index allowed_users_id_key on public.allowed_users (id);
alter table public.allowed_users alter column slug set default (gen_random_uuid())::text;
