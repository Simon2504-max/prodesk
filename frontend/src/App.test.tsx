import { act, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { getToken, startSession } from "./auth/session";
import { he } from "./i18n/he";
import { address, openApp, openLoggedIn } from "./test/app";
import { session } from "./test/appointments";
import { charge } from "./test/charges";
import { fakeApi, fakeToken, json, ME } from "./test/fakes";

const RAW = "raw server text";
const PASSWORD = "demo-password-123";

const field = (label: string) => screen.getByLabelText(label);
const button = (name: string) => screen.getByRole("button", { name });
const navigation = () => within(screen.getByRole("navigation"));
const loggedIn = () => json(200, { access_token: fakeToken(), token_type: "bearer" });

async function fillLogin(user: UserEvent) {
  await user.type(field(he.fields.email), "demo@example.com");
  await user.type(field(he.fields.password), PASSWORD);
}

async function fillRegister(user: UserEvent, password = PASSWORD) {
  await user.type(field(he.fields.accountName), "Demo Studio");
  await user.type(field(he.fields.email), "demo@example.com");
  await user.type(field(he.fields.password), password);
}

it.each(["/", "/clients", "/services/new", "/agenda", "/agenda/a1", "/payments", "/unknown"])(
  "sends a visitor from %s to login",
  (path) => {
    openApp(path);

    expect(address()).toBe("/login");
    expect(screen.getByRole("heading", { name: he.login.title })).toBeVisible();
  },
);

it.each([
  ["/login", he.login.title],
  ["/register", he.register.title],
])("welcomes a visitor on %s", (path, title) => {
  openApp(path);

  const main = within(screen.getByRole("main"));
  expect(main.getByText(he.auth.welcome)).toBeVisible();
  expect(main.getByText(he.appName)).toBeVisible();
  expect(main.getByRole("heading", { level: 1 })).toHaveTextContent(title);
});

it("logs in and shows the account name and the navigation", async () => {
  const fake = fakeApi({ "POST /auth/login": loggedIn, "GET /me": () => json(200, ME) });
  const user = openApp("/login");

  await fillLogin(user);
  await user.keyboard("{Enter}");

  expect(await screen.findByText("Demo Studio")).toBeVisible();
  expect(address()).toBe("/");
  const links = navigation().getAllByRole("link");
  expect(links.map((link) => link.textContent.trim())).toEqual([
    he.shell.home,
    he.shell.clients,
    he.shell.services,
    he.shell.agenda,
    he.shell.payments,
  ]);
  for (const [url] of fake.mock.calls) expect(url).not.toContain(PASSWORD);
});

it("sends a logged-in user from login to the application", async () => {
  startSession(fakeToken());
  fakeApi({ "GET /me": () => json(200, ME) });
  openApp("/login");

  expect(await screen.findByText("Demo Studio")).toBeVisible();
  expect(address()).toBe("/");
});

it.each([
  [he.shell.agenda, "GET /appointments"],
  [he.shell.payments, "GET /balances"],
])("opens the section %s", async (name, call) => {
  const { user } = openLoggedIn("/", { [call]: () => json(200, []) });

  await user.click(navigation().getByRole("link", { name }));

  expect(await screen.findByRole("heading", { name })).toBeVisible();
});

const RECORD = { id: "x1", name: "Demo record", archived_at: null };

const records = {
  "GET /clients": () => json(200, []),
  "GET /clients/x1": () => json(200, { ...RECORD, phone: null, email: null, note: null }),
  "GET /services": () => json(200, []),
  "GET /services/x1": () => json(200, { ...RECORD, default_price_agorot: 15_000 }),
  "GET /appointments": () => json(200, []),
  "GET /appointments/a1": () => json(200, session()),
  "GET /balances": () => json(200, []),
  "GET /charges": () => json(200, []),
  "GET /charges/h1": () => json(200, charge({ client_id: "x1" })),
};

it.each([
  ["/", he.shell.welcome],
  ["/clients", he.shell.clients],
  ["/clients/new", he.clients.add],
  ["/clients/x1", he.clients.edit],
  ["/services", he.shell.services],
  ["/services/new", he.services.add],
  ["/services/x1", he.services.edit],
  ["/agenda", he.shell.agenda],
  ["/agenda/new", he.agenda.add],
  ["/agenda/a1", "Demo session"],
  ["/agenda/a1/edit", he.agenda.edit],
  ["/payments", he.shell.payments],
  ["/payments/clients/x1", `${he.payments.chargesOf} Demo record`],
  ["/payments/new", he.payments.addCharge],
  ["/payments/charges/h1", "Demo charge"],
  ["/payments/charges/h1/edit", he.payments.editCharge],
])("puts the home link first in the navigation on %s", async (path, title) => {
  openLoggedIn(path, records);
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeVisible();

  const [first] = navigation().getAllByRole("link");

  expect(first).toHaveAccessibleName(he.shell.home);
  expect(first).toHaveAttribute("href", "/");
  if (path === "/") expect(first).toHaveAttribute("aria-current", "page");
  else expect(first).not.toHaveAttribute("aria-current");
});

it("goes home with the keyboard", async () => {
  const { user } = openLoggedIn("/agenda", { "GET /appointments": () => json(200, []) });
  const home = navigation().getByRole("link", { name: he.shell.home });

  // The ProDesk name and the logout button come before the navigation.
  await user.tab();
  await user.tab();
  await user.tab();
  expect(home).toHaveFocus();
  await user.keyboard("{Enter}");

  expect(address()).toBe("/");
  expect(home).toHaveAttribute("aria-current", "page");
});

it("clears the token on logout", async () => {
  startSession(fakeToken());
  fakeApi({ "GET /me": () => json(200, ME) });
  const user = openApp("/");
  await screen.findByText("Demo Studio");

  await user.click(button(he.shell.logout));

  expect(address()).toBe("/login");
  expect(getToken()).toBeNull();
  expect(sessionStorage).toHaveLength(0);
  expect(screen.queryByText("Demo Studio")).not.toBeInTheDocument();
});

it("returns to login when the token expires while the page is open", async () => {
  vi.useFakeTimers();
  try {
    startSession(fakeToken(60));
    fakeApi({ "GET /me": () => json(200, ME) });
    openApp("/");
    await act(() => vi.advanceTimersByTimeAsync(59_000));
    expect(address()).toBe("/");

    await act(() => vi.advanceTimersByTimeAsync(1_000));

    expect(address()).toBe("/login");
  } finally {
    vi.useRealTimers();
  }
});

it("returns to login when the API refuses the token", async () => {
  startSession(fakeToken());
  fakeApi({ "GET /me": () => json(401, { detail: RAW }) });
  openApp("/");

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
  expect(document.body).not.toHaveTextContent(RAW);
});

it("offers to retry when the account cannot be loaded", async () => {
  startSession(fakeToken());
  let broken = true;
  fakeApi({ "GET /me": () => (broken ? json(500, { detail: RAW }) : json(200, ME)) });
  const user = openApp("/");

  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(he.errors.server));
  expect(document.body).not.toHaveTextContent(RAW);
  broken = false;
  await user.click(button(he.shell.retry));

  expect(await screen.findByText("Demo Studio")).toBeVisible();
  expect(screen.getByRole("alert")).toBeEmptyDOMElement();
});

it("announces a failed login and keeps the user on the form", async () => {
  fakeApi({ "POST /auth/login": () => json(401, { detail: RAW }) });
  const user = openApp("/login");

  await fillLogin(user);
  await user.click(button(he.login.submit));

  const alert = screen.getByRole("alert");
  await waitFor(() => expect(alert).toHaveTextContent(he.login.wrongCredentials));
  expect(alert).toHaveAttribute("aria-live", "assertive");
  expect(document.body).not.toHaveTextContent(RAW);
  expect(button(he.login.submit)).toBeEnabled();
  expect(address()).toBe("/login");
});

it("disables the button while sending", async () => {
  let answer: (response: Response) => void = () => undefined;
  const fake = fakeApi({
    "POST /auth/login": () => new Promise<Response>((resolve) => (answer = resolve)),
  });
  const user = openApp("/login");

  await fillLogin(user);
  await user.keyboard("{Enter}");
  expect(button(he.login.sending)).toBeDisabled();
  await user.type(field(he.fields.password), "{Enter}");
  expect(fake).toHaveBeenCalledTimes(1);

  await act(async () => answer(json(500, {})));
  expect(button(he.login.submit)).toBeEnabled();
});

it("shows field errors in Hebrew, linked to the fields, without calling the API", async () => {
  const fake = fakeApi({});
  const user = openApp("/register");

  await user.click(button(he.register.submit));

  expect(field(he.fields.accountName)).toHaveAccessibleDescription(
    he.validation.accountNameRequired,
  );
  expect(field(he.fields.email)).toHaveAccessibleDescription(he.validation.emailInvalid);
  expect(field(he.fields.password)).toHaveAccessibleDescription(
    `${he.register.passwordHint} ${he.validation.passwordTooShort}`,
  );
  await waitFor(() => expect(field(he.fields.accountName)).toHaveFocus());
  expect(fake).not.toHaveBeenCalled();
});

it("registers, then opens login with the email filled in and out of the address", async () => {
  fakeApi({ "POST /auth/register": () => json(201, ME) });
  const user = openApp("/register");

  await fillRegister(user);
  await user.click(button(he.register.submit));

  expect(await screen.findByText(he.login.registered)).toBeVisible();
  expect(field(he.fields.email)).toHaveValue("demo@example.com");
  expect(field(he.fields.password)).toHaveValue("");
  expect(address()).toBe("/login");
});

it.each([
  [409, he.register.refused],
  [422, he.errors.invalid],
  [500, he.errors.server],
])("shows a generic message when registering answers %i", async (status, message) => {
  fakeApi({ "POST /auth/register": () => json(status, { detail: RAW }) });
  const user = openApp("/register");

  await fillRegister(user);
  await user.click(button(he.register.submit));

  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(message));
  expect(document.body).not.toHaveTextContent(RAW);
});

it("explains a network error", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError(RAW)));
  const user = openApp("/login");

  await fillLogin(user);
  await user.click(button(he.login.submit));

  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(he.errors.network));
});
