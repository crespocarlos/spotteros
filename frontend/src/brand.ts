/**
 * The deployment's name, baked in at build time from `instance/spotter.config.json` (see instance/README.md).
 * The node:test suites run without Vite, so `__BRAND__` is missing there: they get the template's default.
 */
export const brand: { name: string; shortName: string } =
  typeof __BRAND__ === 'undefined' ? { name: 'Spotter', shortName: 'Spotter' } : __BRAND__

/** The name as a file-name part: "Iron Den" is "iron-den". */
export const brandSlug: string =
  brand.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'app'
