import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { App } from "../App";
import { startSession } from "../auth/session";
import { fakeApi, fakeToken, json, ME } from "./fakes";

function Address() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="address">{pathname + search + hash}</output>;
}

/** Open the application at an address. */
export function openApp(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Address />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

/** The same, already logged in and with a fake API that knows the account. */
export function openLoggedIn(path: string, handlers: Parameters<typeof fakeApi>[0]) {
  startSession(fakeToken());
  const fake = fakeApi({ "GET /me": () => json(200, ME), ...handlers });
  return { user: openApp(path), fake };
}

export const address = () => screen.getByTestId("address").textContent;

/** The bodies sent with one method, in order. */
export function sent(fake: ReturnType<typeof fakeApi>, method: string): unknown[] {
  return fake.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : null));
}
