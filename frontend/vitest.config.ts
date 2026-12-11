import { defineConfig } from 'vitest/config'
import { DEFAULT_OPERATOR } from './src/operatorFacts'

// Component tests only (`*.test.tsx`); the node:test suites (`*.test.ts`) run under `npm run test:frontend`.
// A separate config keeps the PWA and Tailwind plugins out of the test run.
export default defineConfig({
  // A fixed brand and the template's operator facts, so the component tests do not depend on a deployment's own config file.
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
    __BRAND__: JSON.stringify({ name: 'Spotter', shortName: 'Spotter' }),
    __OPERATOR__: JSON.stringify(DEFAULT_OPERATOR),
  },
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.tsx'],
    // Google sign-in on, the template's default; a test turns it off with `vi.stubEnv`.
    env: { VITE_GOOGLE_CLIENT_ID: 'test-client' },
  },
})
