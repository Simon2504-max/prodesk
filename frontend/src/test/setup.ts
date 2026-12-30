import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

beforeEach(() => {
  // Tests never reach the network: a call that is not faked fails.
  vi.stubGlobal("fetch", () => {
    throw new Error("Unexpected network call: fake fetch in this test");
  });
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});
