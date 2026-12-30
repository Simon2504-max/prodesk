import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeToken } from "../test/fakes";
import { clearSession, getToken, startSession } from "./session";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  clearSession();
  vi.useRealTimers();
});

it("keeps the token in sessionStorage only", () => {
  startSession(fakeToken());

  expect(getToken()).toBe(fakeToken());
  expect(sessionStorage).toHaveLength(1);
  expect(localStorage).toHaveLength(0);
});

it("removes the token when it expires", () => {
  startSession(fakeToken(1800));

  vi.advanceTimersByTime(1799_000);
  expect(getToken()).not.toBeNull();
  vi.advanceTimersByTime(1_000);
  expect(getToken()).toBeNull();
  expect(sessionStorage).toHaveLength(0);
});

it("counts the lifetime from the login, even if the computer's clock is wrong", () => {
  vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));

  startSession(fakeToken(1800));

  expect(getToken()).not.toBeNull();
});

it("removes the token on logout", () => {
  startSession(fakeToken());

  clearSession();

  expect(getToken()).toBeNull();
  expect(sessionStorage).toHaveLength(0);
});

it("refuses an unreadable token", () => {
  expect(() => startSession("not-a-token")).toThrow();
  expect(getToken()).toBeNull();
});

it("ignores a damaged stored value", () => {
  sessionStorage.setItem("prodesk.session", "{broken");

  expect(getToken()).toBeNull();
});
