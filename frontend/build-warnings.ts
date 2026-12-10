// Settings the production build cannot work without but also cannot refuse to build for: a warning in the
// Netlify log, loud enough to see. Pure, so a node test can run it (`build-warnings.test.ts`).

// Same rule as `supportAddress` in src/utils/support.ts: a bare address, nothing that adds headers or recipients.
const ADDRESS = /^[^\s@,?&;<>]+@[^\s@,?&;<>]+\.[^\s@,?&;<>]+$/

/** Lines to print for a production build, empty when every launch-blocking setting is there. */
export function launchWarnings(env: Record<string, string | undefined>): string[] {
  const lines: string[] = []
  if (!ADDRESS.test((env.VITE_SUPPORT_EMAIL ?? '').trim())) {
    lines.push(
      '!!! WARNING: VITE_SUPPORT_EMAIL is not set (or is not an address).',
      '!!! Every "Email support" link and the contact line of the crash screen will be missing from this build.',
      '!!! Set it in Netlify (Site configuration, Environment variables) and redeploy. See docs/runbooks/launch.md.',
    )
  }
  return lines
}
