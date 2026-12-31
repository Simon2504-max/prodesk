import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn } from "../test/app";
import { attendee, DANA, NOAM, session } from "../test/appointments";
import { json } from "../test/fakes";

const RAW = "raw server text";
const WEEK = "/agenda?week=2027-01-03";

beforeEach(() => {
  // Only the date: the timers stay real. It is Tuesday 5 January 2027.
  vi.useFakeTimers({ now: new Date("2027-01-05T10:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const link = (name: string) => screen.findByRole("link", { name });
const range = () => screen.findByRole("heading", { level: 2 });
/** The column of a day, found by its date. */
async function day(date: string) {
  const heading = await screen.findByRole("heading", { level: 3, name: new RegExp(date) });
  return heading.closest("li") as HTMLElement;
}

it("shows that the week is loading, then that it is empty", async () => {
  let answer: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => (answer = resolve));
  openLoggedIn("/agenda", { "GET /appointments": () => response });

  expect(await range()).toHaveTextContent("03.01.2027 – 09.01.2027");
  expect(screen.getByText(he.shell.loading)).toBeVisible();
  await act(async () => answer(json(200, [])));

  expect(await screen.findByText(he.agenda.empty)).toBeVisible();
  const days = screen.getAllByRole("heading", { level: 3 });
  expect(days).toHaveLength(7);
  expect(days[0]).toHaveTextContent("יום ראשון 03.01.2027");
  expect(days[6]).toHaveTextContent("09.01.2027");
  expect(days.filter((one) => one.getAttribute("aria-current") === "date")).toEqual([days[2]]);
});

it("shows each session on the day it starts, in Israel time", async () => {
  let asked = new URLSearchParams();
  openLoggedIn(WEEK, {
    "GET /appointments": (url) => {
      asked = url.searchParams;
      return json(200, [
        session({
          id: "before",
          title: "Previous week",
          starts_at: "2027-01-02T21:00:00Z",
          ends_at: "2027-01-02T23:00:00Z",
        }),
        session({ id: "early", title: "First", starts_at: "2027-01-02T22:30:00Z" }),
        session({ id: "later", title: null }),
        session({
          id: "night",
          title: "Late night",
          starts_at: "2027-01-04T21:00:00Z",
          ends_at: "2027-01-04T22:30:00Z",
        }),
      ]);
    },
  });

  const sunday = within(await day("03.01.2027")).getAllByRole("link");
  expect(sunday).toHaveLength(2);
  expect(sunday[0]).toHaveTextContent("00:30–11:00 First");
  expect(sunday[1]).toHaveTextContent(he.agenda.untitled);
  expect(sunday[1]).toHaveAttribute("href", "/agenda/later");
  const night = within(await day("04.01.2027")).getByRole("link");
  expect(night).toHaveTextContent(`23:00–00:30 ${he.agenda.nextDay}Late night`);
  expect(within(await day("05.01.2027")).queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByText("Previous week")).not.toBeInTheDocument();
  expect(asked.get("from")).toBe("2027-01-02T22:00:00Z");
  expect(asked.get("to")).toBe("2027-01-09T22:00:00Z");
});

it("shows the name of the service when there is no title, and who takes part", async () => {
  const people = ["Dana Demo", "Noam Demo", "נועה", "Ziv Demo", "Zoe Demo"].map((name, n) =>
    attendee({ ...DANA, id: `c${n}`, name }),
  );
  const untitled = { title: null, service_name: "Demo lesson" };
  const week = json(200, [
    session({ id: "none", ...untitled }),
    session({ id: "three", ...untitled, attendees: people.slice(0, 3) }),
    session({ id: "five", title: "Own title", attendees: people }),
  ]);
  openLoggedIn(WEEK, { "GET /appointments": () => week });

  const [none, three, five] = within(await day("03.01.2027")).getAllByRole("link");
  expect(none?.textContent.trim()).toBe("10:00–11:00 Demo lesson");
  expect(three).toHaveTextContent("Demo lessonDana Demo, Noam Demo, נועה");
  expect(three).not.toHaveTextContent("+");
  expect(five).toHaveTextContent("Own titleDana Demo, Noam Demo, נועה +2");
  expect(five).not.toHaveTextContent("Ziv Demo");
  expect(within(five as HTMLElement).getByText("נועה").tagName).toBe("BDI");
  expect(within(five as HTMLElement).getByText("+2")).toHaveAttribute("dir", "ltr");
});

it("marks a cancelled session with an icon and a text, and keeps its names", async () => {
  const cancelled = session({ status: "cancelled", attendees: [attendee(NOAM)] });
  const week = json(200, [cancelled]);
  openLoggedIn(WEEK, { "GET /appointments": () => week });

  const card = within(await day("03.01.2027")).getByRole("link");
  expect(card).toHaveClass("cancelled");
  expect(card).toHaveTextContent(NOAM.name);
  const chip = within(card).getByText(he.agenda.cancelled);
  expect(chip).toBeVisible();
  expect(chip.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
});

it("moves between weeks and back to today", async () => {
  const { user } = openLoggedIn("/agenda", { "GET /appointments": () => json(200, []) });

  await user.click(await link(he.agenda.previousWeek));
  expect(address()).toBe("/agenda?week=2026-12-27");
  expect(await range()).toHaveTextContent("27.12.2026 – 02.01.2027");
  await user.click(await link(he.agenda.nextWeek));
  await user.click(await link(he.agenda.nextWeek));
  expect(address()).toBe("/agenda?week=2027-01-10");
  await user.click(await link(he.agenda.today));

  expect(address()).toBe("/agenda");
  expect(await range()).toHaveTextContent("03.01.2027 – 09.01.2027");
});

it.each([
  ["2027-01-09", "03.01.2027"],
  ["2027-02-31", "03.01.2027"],
  ["<b>", "03.01.2027"],
  ["9999-01-01", "03.01.2027"],
  ["2027-03-26", "21.03.2027"],
])("opens ?week=%s on the week of %s", async (week, sunday) => {
  openLoggedIn(`/agenda?week=${encodeURIComponent(week)}`, {
    "GET /appointments": () => json(200, []),
  });

  expect((await range()).textContent.startsWith(sunday)).toBe(true);
});

it("drops a late answer for the previous week", async () => {
  let late: (response: Response) => void = () => undefined;
  const { user } = openLoggedIn(WEEK, {
    "GET /appointments": (url) =>
      url.searchParams.get("from") === "2027-01-02T22:00:00Z"
        ? new Promise<Response>((resolve) => (late = resolve))
        : json(200, [
            session({
              title: "Next week",
              starts_at: "2027-01-10T08:00:00Z",
              ends_at: "2027-01-10T09:00:00Z",
            }),
          ]),
  });

  await user.click(await link(he.agenda.nextWeek));
  expect(await screen.findByText("Next week")).toBeVisible();
  await act(async () => late(json(200, [session({ title: "Too late" })])));

  expect(screen.getByText("Next week")).toBeVisible();
  expect(screen.queryByText("Too late")).not.toBeInTheDocument();
});

it("explains a failure and loads again on request", async () => {
  let broken = true;
  const { user } = openLoggedIn(WEEK, {
    "GET /appointments": () => (broken ? json(500, { detail: RAW }) : json(200, [session()])),
  });

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(document.body).not.toHaveTextContent(RAW);
  broken = false;
  await user.click(screen.getByRole("button", { name: he.shell.retry }));

  expect(await screen.findByText("Demo session")).toBeVisible();
});

it("ends the session when the week answers 401", async () => {
  openLoggedIn(WEEK, { "GET /appointments": () => json(401, { detail: RAW }) });

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});
