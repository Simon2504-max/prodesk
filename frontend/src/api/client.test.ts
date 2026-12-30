import { expect, it, vi } from "vitest";
import { clearSession, getToken, startSession } from "../auth/session";
import { fakeApi, fakeToken, json, ME } from "../test/fakes";
import { getMe, login, register } from "./auth";
import { ApiError } from "./errors";

const RAW = "raw server text";

function headersOf(fake: ReturnType<typeof fakeApi>): Headers {
  return new Headers(fake.mock.calls[0]?.[1]?.headers);
}

async function failure(call: Promise<unknown>): Promise<ApiError> {
  const error = await call.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

it("attaches the token to private calls", async () => {
  startSession(fakeToken());
  const fake = fakeApi({ "GET /me": () => json(200, ME) });

  await expect(getMe()).resolves.toEqual(ME);

  expect(fake.mock.calls[0]?.[0]).toBe("http://localhost:8000/me");
  expect(headersOf(fake).get("Authorization")).toBe(`Bearer ${fakeToken()}`);
});

it("sends credentials in the body only, without a token", async () => {
  startSession(fakeToken());
  const fake = fakeApi({ "POST /auth/login": () => json(200, { access_token: "new" }) });

  await expect(login("demo@example.com", "demo-password-123")).resolves.toBe("new");

  const [url, init] = fake.mock.calls[0] ?? [];
  expect(url).toBe("http://localhost:8000/auth/login");
  expect(headersOf(fake).has("Authorization")).toBe(false);
  expect(JSON.parse(String(init?.body))).toEqual({
    email: "demo@example.com",
    password: "demo-password-123",
  });
});

it("registers with the field names of the API", async () => {
  const fake = fakeApi({ "POST /auth/register": () => json(201, ME) });

  await register({ accountName: "Demo", email: "demo@example.com", password: "x".repeat(10) });

  expect(JSON.parse(String(fake.mock.calls[0]?.[1]?.body))).toEqual({
    account_name: "Demo",
    email: "demo@example.com",
    password: "x".repeat(10),
  });
});

it("ends the session on a 401", async () => {
  startSession(fakeToken());
  fakeApi({ "GET /me": () => json(401, { detail: RAW }) });

  expect((await failure(getMe())).kind).toBe("unauthorized");
  expect(getToken()).toBeNull();
});

it("keeps a newer session when an old token is refused late", async () => {
  startSession(fakeToken());
  const newer = fakeToken(900);
  fakeApi({
    "GET /me": () => {
      startSession(newer);
      return json(401, { detail: RAW });
    },
  });

  await failure(getMe());

  expect(getToken()).toBe(newer);
});

it("does not end a session when login is refused", async () => {
  startSession(fakeToken());
  fakeApi({ "POST /auth/login": () => json(401, { detail: RAW }) });

  expect((await failure(login("demo@example.com", "wrong"))).kind).toBe("unauthorized");
  expect(getToken()).toBe(fakeToken());
});

it("does not call the API without a token", async () => {
  clearSession();
  const fake = fakeApi({});

  expect((await failure(getMe())).kind).toBe("unauthorized");
  expect(fake).not.toHaveBeenCalled();
});

it("reports a network error", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  expect((await failure(login("demo@example.com", "x"))).kind).toBe("network");
});

it.each([
  [409, "conflict"],
  [422, "invalid"],
  [500, "server"],
  [404, "server"],
])("maps %i to %s without the server text", async (status, kind) => {
  fakeApi({ "POST /auth/login": () => json(status, { detail: RAW }) });

  const error = await failure(login("demo@example.com", "x"));

  expect(error.kind).toBe(kind);
  expect(String(error) + JSON.stringify(error)).not.toContain(RAW);
});

it("treats an unreadable answer as a server error", async () => {
  fakeApi({ "POST /auth/login": () => new Response("<html>", { status: 200 }) });

  expect((await failure(login("demo@example.com", "x"))).kind).toBe("server");
});
