// The end-to-end test against a real, LOCAL Supabase (`supabase start`, docs/e2e.md "Against a local Supabase"). The
// app is built pointed at the local API with the local anon key, the real GoTrue sends the email code to the local
// Mailpit, and PostgREST runs the repo's migrations under row-level security. Run by `.github/workflows/e2e-supabase.yml`
// (manual only) or by hand; never part of `npm test` or of the pull request checks. The global setup refuses any
// setting that does not point at this machine.
import { defineConfig, devices } from '@playwright/test'

const PORT = 4174
const ORIGIN = `http://127.0.0.1:${PORT}`

// The build bakes these in. No Google client: the Google button reports itself unavailable and the test signs in
// with an email code. The code length is the one of e2e/local-supabase/supabase/config.jsonc.
const BUILD_ENV = {
  SPOTTER_NO_DOTENV: '1',
  VITE_SUPABASE_URL: process.env.E2E_SUPABASE_URL ?? '',
  VITE_SUPABASE_ANON_KEY: process.env.E2E_SUPABASE_ANON_KEY ?? '',
  VITE_GOOGLE_CLIENT_ID: '',
  VITE_SUPPORT_EMAIL: 'support@example.test',
  VITE_OTP_LENGTH: '6',
}

export default defineConfig({
  testDir: 'e2e/local-supabase',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/local-supabase/global-setup.ts',
  outputDir: 'e2e/results/local-supabase',
  // One flow, one person, one database: the steps run in order and nothing runs beside them.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e/report/local-supabase', open: 'never' }]],
  use: {
    ...devices['Pixel 5'],
    viewport: { width: 360, height: 740 },
    baseURL: ORIGIN,
    actionTimeout: 15_000,
    reducedMotion: 'reduce',
    locale: 'en-GB',
    timezoneId: 'Europe/Lisbon',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run build -w frontend && npm run preview -w frontend -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    env: BUILD_ENV,
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
