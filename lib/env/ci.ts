/** Whether this process runs under CI (GitHub Actions sets both variables): either one set and non-empty. */
export const inCi = (env: Record<string, string | undefined>): boolean => Boolean(env.CI || env.GITHUB_ACTIONS);
