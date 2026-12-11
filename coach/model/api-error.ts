/** A provider's machine error code or type: printed only when it is this plain, so no free text rides along. */
const MACHINE_CODE = /^[a-z0-9_]{1,40}$/i;
/** The most of a provider's own message kept for a local terminal. */
const MAX_DETAIL = 500;

/**
 * The thrown error of a failed model call: what the generation loop's retry policy reads is `status`. `detail` is the
 * provider's own message, non-enumerable and never in `message`: for a local terminal only (`modelErrorDetail`).
 */
export type ModelApiError = Error & { status?: number; detail?: string };

/** Every error `modelApiError` built, so its clean message can be told from any other error's. */
const BUILT = new WeakSet<Error>();

const errorOf = (body: unknown): unknown => (typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined);

/**
 * The machine code of a parsed provider error body: `error.code`, else `error.type` (OpenAI-compatible servers set
 * either; Anthropic sets `error.type`). A plain token or an integer; null otherwise.
 */
function machineCodeOf(body: unknown): string | null {
  const inner = errorOf(body);
  if (typeof inner !== 'object' || inner === null) return null;
  const { code, type } = inner as { code?: unknown; type?: unknown };
  for (const value of [code, type]) {
    if (typeof value === 'number' && Number.isInteger(value)) return String(value);
    if (typeof value === 'string' && MACHINE_CODE.test(value)) return value;
  }
  return null;
}

/** The provider's own words: `error.message`, or `error` when it is a string. */
function providerMessageOf(body: unknown): string | null {
  const inner = errorOf(body);
  const text = typeof inner === 'string' ? inner : typeof inner === 'object' && inner !== null ? (inner as { message?: unknown }).message : undefined;
  return typeof text === 'string' && text.trim() !== '' ? text.slice(0, MAX_DETAIL) : null;
}

/**
 * The error of a failed model call, built from the HTTP status and the parsed body only. The body's free text (its
 * `message`, a proxy's page) never enters the message: it travels into the run log, the job summary and the alert
 * issue, which are public on a public repository. `status` is undefined for an error body sent with a 200.
 */
export function modelApiError(status: number | undefined, body: unknown): ModelApiError {
  const code = machineCodeOf(body);
  const what = status === undefined ? 'an error' : String(status);
  const error: ModelApiError = new Error(`model API returned ${what}${code ? ` (${code})` : ''}`);
  if (status !== undefined) error.status = status;
  const detail = providerMessageOf(body);
  if (detail) Object.defineProperty(error, 'detail', { value: detail, enumerable: false });
  BUILT.add(error);
  return error;
}

/** Whether `modelApiError` built this error: its message is safe for public logs, with or without a status. */
export const isModelApiError = (error: unknown): error is ModelApiError => error instanceof Error && BUILT.has(error);

/**
 * The full text of a failed model call, for a local terminal only: the provider's own message (`modelApiError`), else
 * the message of any other error (a fetch rejection, a timeout). Null for a `modelApiError` without a body message:
 * its own message is already the public reason.
 */
export function modelErrorDetail(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if (isModelApiError(error)) return error.detail ?? null;
  return error.message.trim() === '' ? null : error.message.slice(0, MAX_DETAIL);
}
