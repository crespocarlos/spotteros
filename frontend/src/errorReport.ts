// What an error report may say. Pure and free of imports, so it runs under Node in its test. The
// rules are the privacy promise of the notice: a report holds WHERE (the hash route, never a query
// string), WHAT (the scope the code gave it and the kind of error), a short stack (code positions)
// and WHICH BUILD, and never anything the person typed. Messages that can quote data (a JSON syntax
// error quotes the text it choked on) are cut to their kind, and ids and addresses are blanked. What no
// code caught (scopes `error` and `reject`, the global handlers) can carry any text at all, so only the
// error's name and the first 80 characters of its message are kept, with every number and every quoted
// string blanked: that is what makes "never anything you typed" true. Benign network failures, aborted
// requests, observer noise and errors thrown from browser extensions are not reported at all.

export interface ErrorReport {
  route: string
  message: string
  stack: string
  build: string
}

// The server cuts to the same bounds (`report_error`); cutting here keeps the request small.
const MAX = { route: 200, message: 300, stack: 1000, build: 64 }

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const EMAIL = /[^\s@()<>"']+@[^\s@()<>"']+/g
const ORIGIN = /https?:\/\/[^/\s)]+/g

/** Errors that say nothing the owner can act on (a cross-origin script, a layout observer). */
const NOISE = /^(script error\.?|resizeobserver loop)/i
/** A request that failed or was cancelled on the person's side of the network: a flaky signal, not a defect. */
const NETWORK =
  /^(load failed|failed to fetch|networkerror when attempting to fetch resource\.?|network request failed|the network connection was lost\.?|the operation was aborted\.?|signal is aborted.*|the user aborted a request\.?|cancelled|canceled)$/i
/** Code from a browser extension is not ours. */
const EXTENSION = /(chrome|moz|safari|safari-web)-extension:\/\//i
/** The global handlers' scopes: anything can reach them, so their text is cut hard. */
const GLOBAL_SCOPES = new Set(['error', 'reject'])
const GLOBAL_TEXT = 80

/** Quoted strings and numbers blanked: what is left of a message is its shape, not its data. */
const blank = (text: string): string =>
  text.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""').replace(/\d+/g, '#')

const scrub = (text: string): string =>
  text
    .replace(UUID, '<id>')
    .replace(EMAIL, '<email>')
    .replace(ORIGIN, '')
    .replace(/\s+/g, ' ')
    .trim()

const messageOf = (error: unknown): string => {
  if (typeof error === 'string') return error
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const m = (error as { message?: unknown }).message
    return typeof m === 'string' ? m : ''
  }
  return ''
}

const nameOf = (error: unknown): string => {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const n = (error as { name?: unknown }).name
    if (typeof n === 'string' && n) return n.slice(0, 40)
  }
  return typeof error === 'string' ? 'Error' : typeof error
}

/** The report for one error, or null when it is noise. `hash` is `location.hash`, `build` the deploy's id. */
export const buildReport = (
  scope: string,
  error: unknown,
  ctx: { hash: string; build: string },
): ErrorReport | null => {
  const raw = messageOf(error).trim()
  const name = nameOf(error)
  const stackText =
    typeof error === 'object' && error !== null && 'stack' in error
      ? String((error as { stack?: unknown }).stack ?? '')
      : ''
  if (NOISE.test(raw) || NETWORK.test(raw) || name === 'AbortError') return null
  if (EXTENSION.test(stackText) || EXTENSION.test(raw)) return null
  // SyntaxError messages quote the text that failed to parse: keep the kind only.
  let detail = name === 'SyntaxError' ? '' : scrub(raw)
  if (GLOBAL_SCOPES.has(scope)) detail = blank(detail).slice(0, GLOBAL_TEXT).trim()
  const message = `${scope}: ${name}${detail ? `: ${detail}` : ''}`
  const stack = scrub(stackText.split('\n').slice(1).join(' | '))
  // The server keeps only `#/` plus lowercase letters and slashes (anything else is stored as #/other).
  const route = ctx.hash.split('?')[0] ?? ''
  return {
    route: route.slice(0, MAX.route),
    message: message.slice(0, MAX.message),
    stack: stack.slice(0, MAX.stack),
    build: ctx.build.slice(0, MAX.build),
  }
}
