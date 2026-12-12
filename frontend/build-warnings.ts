// Settings the production build cannot work without but also cannot refuse to build for: a warning in the
// Netlify log, loud enough to see; and the missing own config, which stops a Netlify production build. Pure, so a node
// test can run it (`src/buildWarnings.test.ts`).

// Same rule as `supportAddress` in src/utils/support.ts: a bare address, nothing that adds headers or recipients.
const ADDRESS = /^[^\s@,?&;<>]+@[^\s@,?&;<>]+\.[^\s@,?&;<>]+$/

/**
 * Lines to print for a production build, empty when every launch-blocking setting is there. `exampleIcons`: the
 * deployment has its own config but neither `instance/logo.svg` nor `instance/icons/`, so its icons are the
 * template's example logo (the icons used to be tracked files; a deployment that relied on them must move them).
 * `exampleConfig`: there is no `instance/spotter.config.json`, so the build reads the template's example.
 */
export function launchWarnings(
  env: Record<string, string | undefined>,
  exampleIcons = false,
  exampleConfig = false,
): string[] {
  const lines: string[] = []
  if (exampleConfig) {
    lines.push(
      '!!! WARNING: there is no instance/spotter.config.json, so this build uses the template example config.',
      "!!! It ships the template's name, and a privacy notice that states the template's default operator facts.",
      '!!! Run npm run setup, then git add -f instance/spotter.config.json (it is git-ignored) and commit. See instance/README.md.',
    )
  }
  if (exampleIcons) {
    lines.push(
      "!!! WARNING: this deployment has its own instance/spotter.config.json but no logo, so the icons are the template's example logo.",
      '!!! Add instance/logo.svg, or a ready-made icon set in instance/icons/. See instance/README.md, "Logo".',
    )
  }
  if (!ADDRESS.test((env.VITE_SUPPORT_EMAIL ?? '').trim())) {
    lines.push(
      '!!! WARNING: VITE_SUPPORT_EMAIL is not set (or is not an address).',
      '!!! Every "Email support" link and the contact line of the crash screen will be missing from this build.',
      '!!! Set it in Netlify (Site configuration, Environment variables) and redeploy. See docs/self-hosting.md, "Variables".',
    )
  }
  return lines
}

/**
 * The one launch setting a production deploy refuses to build without: its own config. Netlify sets `NETLIFY=true` and
 * `CONTEXT=production` in a production deploy; a local build, CI and the demo have neither, and only warn.
 */
export function exampleConfigRefusal(
  env: Record<string, string | undefined>,
  exampleConfig: boolean,
): string | null {
  if (!exampleConfig || env.NETLIFY !== 'true' || env.CONTEXT !== 'production') return null
  return 'instance config: a Netlify production build needs its own instance/spotter.config.json, committed with git add -f (it is git-ignored); without it the site would ship the template example name and operator facts. Run npm run setup (instance/README.md).'
}
