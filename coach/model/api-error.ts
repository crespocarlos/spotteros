/** A provider's machine error code or type: printed only when it is this plain, so no free text rides along. */
const MACHINE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/;

/** The thrown error of a failed model call: what the generation loop's retry policy reads is `status`. */
export type ModelApiError = Error & { status?: number };

/**
 * The machine code of a parsed provider error body: `error.code`, else `error.type` (OpenAI-compatible servers set
 * either; Anthropic sets `error.type`). Null when neither is a plain token.
 */
function machineCodeOf(body: unknown): string | null {
  const inner = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined;
  if (typeof inner !== 'object' || inner === null) return null;
  const { code, type } = inner as { code?: unknown; type?: unknown };
  const found = [code, type].find((v): v is string => typeof v === 'string' && MACHINE_CODE.test(v));
  return found ?? null;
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
  return error;
}
