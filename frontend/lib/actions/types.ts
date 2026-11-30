/**
 * Server-action envelope + typed API error (frontend-web/_shared/data-layer.md, api-contract.md).
 * Every server action returns ActionResult — reads included — and never throws: Next replaces
 * thrown messages in production, so errors must cross the boundary as data.
 */

export interface FieldError {
  field: string;
  message: string;
}

/** `status`: HTTP status of the failed call (401 → sign out). `fieldErrors`: 422 details. */
export type ActionFailure = { data: null; error: string; status?: number; fieldErrors?: FieldError[] };
export type ActionResult<T> = { data: T; error: null } | ActionFailure;

export const success = <T>(data: T): ActionResult<T> => ({ data, error: null });
export const failure = <T>(
  error: string,
  extra?: Pick<ActionFailure, "status" | "fieldErrors">,
): ActionResult<T> => ({ data: null, error, ...extra });

export const isSessionFailure = (r: ActionResult<unknown>): boolean => r.error !== null && r.status === 401;

/**
 * Normalized API error. apiFetch throws this on any non-2xx so callers get one shape.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;
  readonly fieldErrors?: FieldError[];

  constructor(
    message: string,
    code = "UNKNOWN_ERROR",
    status = 500,
    details?: Record<string, unknown>,
    fieldErrors?: FieldError[],
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.fieldErrors = fieldErrors;
  }

  is(code: string): boolean {
    return this.code === code;
  }

  isAuth(): boolean {
    return this.code.startsWith("AUTH_") || this.status === 401 || this.status === 403;
  }
}

/** Extract a user-facing message from anything thrown. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return "An unexpected error occurred";
}

/** Server side: fold any failure into an ActionResult. */
export async function run<T>(request: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return success(await request());
  } catch (error) {
    if (!(error instanceof ApiError)) {
      console.error("[action] unexpected failure:", error);
      return failure(getErrorMessage(error));
    }
    return failure(error.message, { status: error.status, fieldErrors: error.fieldErrors });
  }
}

/** Client side, for useQuery: throw so isError/retry work; the backend message survives. */
export async function unwrap<T>(result: Promise<ActionResult<T>>): Promise<T> {
  const { data, error } = await result;
  if (error !== null) throw new Error(error);
  return data as T;
}
