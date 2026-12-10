import { defineConfig } from 'vitest/config'

// Component tests only (`*.test.tsx`); the node:test suites (`*.test.ts`) run under `npm run test:frontend`.
// A separate config keeps the PWA and Tailwind plugins out of the test run.
export default defineConfig({
  // A fixed brand, so the component tests do not depend on a deployment's own config file.
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
    __BRAND__: JSON.stringify({ name: 'Spotter', shortName: 'Spotter' }),
  },
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.tsx'],
  },
})
