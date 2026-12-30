import { clearSession, getToken } from "../auth/session";
import { ApiError, type ApiErrorKind } from "./errors";

const BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const TIMEOUT_MS = 15_000;

const KIND_BY_STATUS: Record<number, ApiErrorKind> = {
  401: "unauthorized",
  404: "notFound",
  409: "conflict",
  422: "invalid",
};

async function send(path: string, init: RequestInit, token?: string): Promise<Response> {
  const headers = new Headers();
  if (init.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  try {
    return await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers,
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError("network");
  }
}

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw new ApiError(KIND_BY_STATUS[response.status] ?? "server");
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("server");
  }
}

/** Call an endpoint that needs no login. A 401 here means wrong credentials. */
export async function postPublic<T>(path: string, body: unknown): Promise<T> {
  return read<T>(await send(path, { method: "POST", body: JSON.stringify(body) }));
}

/** Call an endpoint as the logged-in user. A 401 ends the session. */
async function callPrivate<T>(path: string, init: RequestInit): Promise<T> {
  const token = getToken();
  if (!token) {
    clearSession();
    throw new ApiError("unauthorized");
  }
  const response = await send(path, init, token);
  // A late answer to an old token must not end a newer session.
  if (response.status === 401 && getToken() === token) clearSession();
  return read<T>(response);
}

export function getPrivate<T>(path: string): Promise<T> {
  return callPrivate<T>(path, { method: "GET" });
}

export function postPrivate<T>(path: string, body?: unknown): Promise<T> {
  return callPrivate<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export function patchPrivate<T>(path: string, body: unknown): Promise<T> {
  return callPrivate<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}
