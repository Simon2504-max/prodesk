export type ApiErrorKind = 
  "network" | "unauthorized" | "notFound" | "conflict" | "invalid" | "server";

/** A failed call. It never carries the server's text: screens translate the kind. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;

  constructor(kind: ApiErrorKind) {
    super(`API call failed: ${kind}`);
    this.name = "ApiError";
    this.kind = kind;
  }
}

export function errorKind(error: unknown): ApiErrorKind {
  return error instanceof ApiError ? error.kind : "server";
}
