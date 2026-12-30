import { vi } from "vitest";

/** An unsigned token with the same shape as the API's. Not a real credential. */
export function fakeToken(lifetimeSeconds = 1800, issuedAt = 1_700_000_000): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  return [
    encode({ alg: "none" }),
    encode({ sub: "demo", iat: issuedAt, exp: issuedAt + lifetimeSeconds }),
    "fake-signature",
  ].join(".");
}

export const ME = {
  user: { id: "u1", email: "demo@example.com", created_at: "2026-01-15T10:00:00Z" },
  account: { id: "a1", name: "Demo Studio", created_at: "2026-01-15T10:00:00Z" },
};

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const noContent = () => new Response(null, { status: 204 });

type Handler = (url: URL) => Response | Promise<Response>;

/** Fake the API: one handler per "METHOD /path". Anything else fails the call. */
export function fakeApi(handlers: Record<string, Handler>) {
  const fake = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const handler = handlers[`${init.method} ${url.pathname}`];
    if (!handler) throw new Error(`No fake for ${init.method} ${input}`);
    return handler(url);
  });
  vi.stubGlobal("fetch", fake);
  return fake;
}
