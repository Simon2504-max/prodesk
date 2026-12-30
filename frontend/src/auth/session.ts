import { useSyncExternalStore } from "react";

// Development limitation: any script running in the page could read sessionStorage.
// Refresh tokens and safer storage are planned before real users.
const KEY = "prodesk.session";

interface Session {
  token: string;
  expiresAt: number;
}

const listeners = new Set<() => void>();
let expiryTimer: ReturnType<typeof setTimeout> | undefined;

function read(): Session | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Session> | null;
    if (typeof value?.token !== "string" || typeof value.expiresAt !== "number") return null;
    return { token: value.token, expiresAt: value.expiresAt };
  } catch {
    return null;
  }
}

/** The lifetime written in the token. It is not verified here: only the API can do that. */
function lifetimeMs(token: string): number {
  const payload = (token.split(".")[1] ?? "").replaceAll("-", "+").replaceAll("_", "/");
  const { exp, iat } = JSON.parse(atob(payload)) as { exp?: unknown; iat?: unknown };
  if (typeof exp !== "number" || typeof iat !== "number") throw new Error("Unreadable token");
  return (exp - iat) * 1000;
}

function changed(): void {
  scheduleExpiry();
  for (const listener of listeners) listener();
}

function scheduleExpiry(): void {
  clearTimeout(expiryTimer);
  const session = read();
  if (session) {
    expiryTimer = setTimeout(clearSession, Math.max(0, session.expiresAt - Date.now()));
  }
}

/** Keep the token of a successful login. Throws when the token cannot be read. */
export function startSession(token: string): void {
  // Counted from now rather than from the token's own clock, so a computer whose clock is
  // wrong is not logged out at once.
  const expiresAt = Date.now() + lifetimeMs(token);
  sessionStorage.setItem(KEY, JSON.stringify({ token, expiresAt }));
  changed();
}

export function clearSession(): void {
  sessionStorage.removeItem(KEY);
  changed();
}

export function getToken(): string | null {
  const session = read();
  return session && session.expiresAt > Date.now() ? session.token : null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Also covers a session found in storage after a page reload.
  scheduleExpiry();
  return () => {
    listeners.delete(listener);
  };
}

/** The current token, or null. The component renders again when it changes. */
export function useToken(): string | null {
  return useSyncExternalStore(subscribe, getToken);
}
