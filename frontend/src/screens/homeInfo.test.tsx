import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { he } from "../i18n/he";
import { address, openLoggedIn } from "../test/app";
import { DANA, NOAM, session } from "../test/appointments";
import { balance } from "../test/charges";
import { json } from "../test/fakes";

const TILES = {
  clients: { call: "GET /clients", info: `${he.home.activeClients}: 2` },
  agenda: { call: "GET /appointments", info: `${he.home.sessionsToday}: 1` },
  payments: { call: "GET /balances", info: `${he.payments.dueNow}: 1,250.50 ₪` },
} as const;
type Section = keyof typeof TILES;
const SECTIONS = Object.keys(TILES) as Section[];

const ANSWERS = {
  "GET /clients": () => json(200, [DANA, NOAM]),
  "GET /appointments": () => json(200, [session()]),
  "GET /balances": () =>
    json(200, [
      balance({ remaining_agorot: 120_050, upcoming_agorot: 5_000 }),
      balance({ client_id: NOAM.id, remaining_agorot: 10_000 }),
    ]),
};

const plain = (section: Section) => `${he.shell[section]} ${he.home[section]}`;
const complete = (section: Section) => `${plain(section)} ${TILES[section].info}`;
const tile = (name: string) => screen.findByRole("link", { name });

beforeEach(() => {
  // Sunday 3 January 2027, noon in Israel.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-03T10:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

it("shows an information line on each tile", async () => {
  const { fake } = openLoggedIn("/", ANSWERS);

  for (const section of SECTIONS) expect(await tile(complete(section))).toBeVisible();

  const urls = fake.mock.calls.map(([url]) => new URL(url));
  const query = (path: string) => urls.find(({ pathname }) => pathname === path)?.searchParams;
  expect(query("/clients")?.get("include_archived")).toBe("false");
  expect(query("/appointments")?.get("from")).toBe("2027-01-02T22:00:00Z");
  expect(query("/appointments")?.get("to")).toBe("2027-01-03T22:00:00Z");
});

it.each(SECTIONS)("hides only the line of %s when its request fails", async (failed) => {
  const { user } = openLoggedIn("/", { ...ANSWERS, [TILES[failed].call]: () => json(500, {}) });

  for (const section of SECTIONS) {
    expect(await tile(section === failed ? plain(section) : complete(section))).toBeVisible();
  }
  expect(screen.getByRole("alert")).toBeEmptyDOMElement();

  await user.click(await tile(plain(failed)));
  expect(address()).toBe(`/${failed}`);
});

it("shows zero when there is nothing", async () => {
  const none = () => json(200, []);
  openLoggedIn("/", { "GET /clients": none, "GET /appointments": none, "GET /balances": none });

  expect(await tile(`${plain("clients")} ${he.home.activeClients}: 0`)).toBeVisible();
  expect(await tile(`${plain("agenda")} ${he.home.sessionsToday}: 0`)).toBeVisible();
  expect(await tile(`${plain("payments")} ${he.payments.dueNow}: 0.00 ₪`)).toBeVisible();
});

it("does not count a session that started the day before", async () => {
  const overnight = session({
    id: "a0",
    starts_at: "2027-01-02T21:00:00Z",
    ends_at: "2027-01-02T23:00:00Z",
  });
  openLoggedIn("/", {
    ...ANSWERS,
    "GET /appointments": () => json(200, [overnight, session()]),
  });

  expect(await tile(complete("agenda"))).toBeVisible();
});

it("drops a late answer after leaving the screen", async () => {
  let answer: (response: Response) => void = () => undefined;
  const late = new Promise<Response>((resolve) => (answer = resolve));
  const errors = vi.spyOn(console, "error");
  const { user, fake } = openLoggedIn("/", { ...ANSWERS, "GET /balances": () => late });
  await user.click(await tile(complete("clients")));
  expect(await screen.findByRole("heading", { name: he.shell.clients })).toBeVisible();
  await waitFor(() =>
    expect(fake.mock.calls.some(([url]) => url.includes("/balances"))).toBe(true),
  );

  await act(async () => answer(ANSWERS["GET /balances"]()));

  expect(address()).toBe("/clients");
  expect(document.body).not.toHaveTextContent(he.payments.dueNow);
  for (const alert of screen.getAllByRole("alert")) expect(alert).toBeEmptyDOMElement();
  expect(errors).not.toHaveBeenCalled();
});
