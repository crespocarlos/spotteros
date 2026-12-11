// Mobile end-to-end tests (docs/e2e.md). The app is a production build served by `vite preview`; every network
// request of a test is answered by a Playwright route handler (e2e/support/fakeSupabase.ts), so no test needs a
// env file, a secret or a network. Not part of `npm test`. CI runs one project, `small-android`, on every pull
// request (the `e2e` job of .github/workflows/ci.yml); the others run by hand or from e2e.yml.
import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
const ORIGIN = `http://127.0.0.1:${PORT}`

// The dummy settings the build bakes in. They override anything in the repository's env files (a VITE_ variable of the
// process wins over the file), and nothing resolves: the Supabase host only exists inside the route handlers.
const BUILD_ENV = [
  'SPOTTER_NO_DOTENV=1',
  'VITE_SUPABASE_URL=https://e2e.supabase.test',
  'VITE_SUPABASE_ANON_KEY=e2e',
  'VITE_GOOGLE_CLIENT_ID=e2e',
  'VITE_SUPPORT_EMAIL=support@example.test',
  'VITE_OTP_LENGTH=6',
].join(' ')

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  // The real-backend flow has its own config (playwright.local-supabase.config.ts).
  testIgnore: 'local-supabase/**',
  outputDir: 'e2e/results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e/report', open: 'never' }]],
  use: {
    baseURL: ORIGIN,
    actionTimeout: 10_000,
    // The pages are driven with touch, like a phone. Reduced motion makes sheets and tabs settle at once.
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    locale: 'en-GB',
    timezoneId: 'Europe/Lisbon',
    // A service worker would answer some requests before a route handler sees them: off, except in the offline test.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // 375 x 667, WebKit: the smallest iPhone still sold.
    { name: 'iphone-se', use: { ...devices['iPhone SE (3rd gen)'] } },
    { name: 'iphone-14', use: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'], viewport: { width: 412, height: 915 } } },
    // A narrow Android: 360 x 740.
    {
      name: 'small-android',
      use: { ...devices['Pixel 5'], viewport: { width: 360, height: 740 } },
    },
    // A desktop window: the toast and the bars stay in the app column. Only the toast spec runs here.
    {
      name: 'desktop',
      testMatch: '**/toast.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, hasTouch: true },
    },
  ],
  webServer: {
    command: `${BUILD_ENV} npm run build -w frontend && ${BUILD_ENV} npm run preview -w frontend -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
