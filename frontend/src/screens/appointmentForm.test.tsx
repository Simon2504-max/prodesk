import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn, sent } from "../test/app";
import { attendee, DANA, LESSON, session } from "../test/appointments";
import { json } from "../test/fakes";

const RAW = "raw server text";
const NEW = "/agenda/new?week=2027-01-10";
const EDIT = "/agenda/a1/edit";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-05T10:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const field = (label: string) => screen.findByLabelText(label);
const save = async (user: UserEvent) =>
  user.click(await screen.findByRole("button", { name: he.records.save }));
/** Date and time inputs change as a whole. */
const set = async (label: string, value: string) =>
  fireEvent.change(await field(label), { target: { value } });

const active = { "GET /services": () => json(200, [LESSON]) };

async function fill(user: UserEvent) {
  await user.type(await field(he.fields.title), "  Demo session ");
  await set(he.fields.startTime, "10:00");
  await set(he.fields.endTime, "11:00");
}

it("creates a session and opens it", async () => {
  const { user, fake } = openLoggedIn(NEW, {
    ...active,
    "POST /appointments": () => json(201, session()),
    "GET /appointments/a1": () => json(200, session()),
    "GET /clients": () => json(200, []),
  });

  // The first day of the week that was on the screen.
  expect(await field(he.fields.date)).toHaveValue("2027-01-10");
  await fill(user);
  await user.selectOptions(await field(he.fields.service), LESSON.name);
  await set(he.fields.date, "2027-07-04");
  await user.type(await field(he.fields.note), "Demo note");
  await save(user);

  expect(await screen.findByText(he.records.saved)).toBeVisible();
  expect(address()).toBe("/agenda/a1");
  expect(sent(fake, "POST")).toEqual([
    {
      title: "Demo session",
      service_id: "s1",
      starts_at: "2027-07-04T07:00:00Z",
      ends_at: "2027-07-04T08:00:00Z",
      note: "Demo note",
    },
  ]);
});

it("proposes today in the current week, and sends empty optional fields as null", async () => {
  const { user, fake } = openLoggedIn("/agenda/new", {
    ...active,
    "POST /appointments": () => json(409, { detail: RAW }),
  });

  expect(await field(he.fields.date)).toHaveValue("2027-01-05");
  await fill(user);
  await save(user);

  expect(await screen.findByText(he.errors.conflict)).toBeVisible();
  expect(sent(fake, "POST")).toEqual([
    {
      title: "Demo session",
      service_id: null,
      starts_at: "2027-01-05T08:00:00Z",
      ends_at: "2027-01-05T09:00:00Z",
      note: null,
    },
  ]);
});

it("shows every problem next to its field, without calling the API", async () => {
  const { user, fake } = openLoggedIn(NEW, active);

  await set(he.fields.date, "");
  await set(he.fields.note, "x".repeat(501));
  await save(user);

  expect(await field(he.fields.title)).toHaveAccessibleDescription(he.validation.titleRequired);
  expect(await field(he.fields.date)).toHaveAccessibleDescription(he.validation.dateInvalid);
  expect(await field(he.fields.startTime)).toHaveAccessibleDescription(he.validation.timeRequired);
  expect(await field(he.fields.endTime)).toHaveAccessibleDescription(he.validation.timeRequired);
  expect(await field(he.fields.note)).toHaveAccessibleDescription(
    `${he.clients.noteHint} ${he.validation.noteTooLong}`,
  );
  const title = await field(he.fields.title);
  await waitFor(() => expect(title).toHaveFocus());
  expect(sent(fake, "POST")).toEqual([]);
});

it("refuses an end before the start, unless the session ends the next day", async () => {
  const { user, fake } = openLoggedIn(NEW, {
    ...active,
    "POST /appointments": () => json(500, {}),
  });

  await fill(user);
  await set(he.fields.startTime, "23:00");
  await set(he.fields.endTime, "00:30");
  await save(user);
  expect(await field(he.fields.endTime)).toHaveAccessibleDescription(
    he.validation.endNotAfterStart,
  );
  expect(sent(fake, "POST")).toEqual([]);

  await user.click(await field(he.fields.endsNextDay));
  await save(user);

  await screen.findByText(he.errors.server);
  expect(sent(fake, "POST")).toEqual([
    expect.objectContaining({
      starts_at: "2027-01-10T21:00:00Z",
      ends_at: "2027-01-10T22:30:00Z",
    }),
  ]);
});

it("explains a time that summer time skips", async () => {
  const { user, fake } = openLoggedIn(NEW, active);

  await fill(user);
  await set(he.fields.date, "2027-03-26");
  await set(he.fields.startTime, "02:30");
  await save(user);

  expect(await field(he.fields.startTime)).toHaveAccessibleDescription(he.validation.timeSkipped);
  expect(sent(fake, "POST")).toEqual([]);
});

const editable = (changes = {}) => ({
  ...active,
  "GET /appointments/a1": () => json(200, session(changes)),
  "PATCH /appointments/a1": () => json(200, session(changes)),
  "GET /clients": () => json(200, []),
});

it.each([
  ["the title", { title: "New title" }, () => set(he.fields.title, "New title")],
  ["the note", { note: null }, () => set(he.fields.note, "")],
  ["the end", { ends_at: "2027-01-03T10:00:00Z" }, () => set(he.fields.endTime, "12:00")],
  [
    "the date",
    { starts_at: "2027-07-04T07:00:00Z", ends_at: "2027-07-04T08:00:00Z" },
    () => set(he.fields.date, "2027-07-04"),
  ],
])("sends only %s when nothing else changed", async (_, changes, change) => {
  const { user, fake } = openLoggedIn(EDIT, editable({ note: "Demo note" }));

  expect(await field(he.fields.startTime)).toHaveValue("10:00");
  await change();
  await save(user);

  await screen.findByText(he.records.saved);
  expect(address()).toBe("/agenda/a1");
  expect(sent(fake, "PATCH")).toEqual([changes]);
});

it("sends nothing when nothing changed", async () => {
  const { user, fake } = openLoggedIn(EDIT, editable());

  await save(user);

  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([]);
});

it("keeps an archived service that the session already uses", async () => {
  const old = { ...LESSON, id: "s9", name: "Old service", archived_at: "2026-12-01T10:00:00Z" };
  const { user, fake } = openLoggedIn(EDIT, {
    ...editable({ service_id: "s9" }),
    "GET /services/s9": () => json(200, old),
  });

  expect(await field(he.fields.service)).toHaveDisplayValue("Old service");
  await set(he.fields.title, "New title");
  await save(user);

  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([{ title: "New title" }]);
});

it("does not open the form of a cancelled session", async () => {
  openLoggedIn(EDIT, editable({ status: "cancelled" }));

  expect(await screen.findByText(he.agenda.cancelledHint)).toBeVisible();
  expect(address()).toBe("/agenda/a1");
});

it.each([
  [404, he.errors.notFound],
  [409, he.errors.conflict],
  [422, he.errors.invalid],
  [500, he.errors.server],
])("shows a generic message when saving answers %i", async (status, message) => {
  const { user } = openLoggedIn(EDIT, {
    ...editable(),
    "PATCH /appointments/a1": () => json(status, { detail: RAW }),
  });

  await set(he.fields.title, "New title");
  await save(user);

  expect(await screen.findByText(message)).toBeVisible();
  expect(document.body).not.toHaveTextContent(RAW);
  expect(await field(he.fields.title)).toHaveValue("New title");
});

it("disables the button while sending, and ends the session on a 401", async () => {
  let answer: (response: Response) => void = () => undefined;
  const { user, fake } = openLoggedIn(NEW, {
    ...active,
    "POST /appointments": () => new Promise<Response>((resolve) => (answer = resolve)),
  });

  await fill(user);
  await save(user);
  expect(screen.getByRole("button", { name: he.records.saving })).toBeDisabled();
  expect(sent(fake, "POST")).toHaveLength(1);
  await act(async () => answer(json(401, { detail: RAW })));

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});

it("says that unpaid charges follow a new service or start, and only then", async () => {
  const booked = json(200, session({ attendees: [attendee(DANA, "expected", "h1")] }));
  const { user } = openLoggedIn(EDIT, { ...active, "GET /appointments/a1": () => booked });
  const note = () => screen.queryByText(he.agenda.chargesFollow);

  await set(he.fields.endTime, "11:30");
  await user.type(await field(he.fields.title), " changed");
  expect(note()).not.toBeInTheDocument();

  await user.selectOptions(await field(he.fields.service), LESSON.name);
  expect(note()).toHaveAttribute("aria-live", "polite");
  await user.selectOptions(await field(he.fields.service), he.agenda.noService);
  expect(note()).not.toBeInTheDocument();

  await set(he.fields.startTime, "10:15");
  expect(note()).toBeVisible();
  await set(he.fields.startTime, "10:00");
  expect(note()).not.toBeInTheDocument();
  await set(he.fields.date, "2027-01-04");
  expect(note()).toBeVisible();
});

it("says nothing about charges when nobody attends", async () => {
  const empty = json(200, session());
  openLoggedIn(EDIT, { ...active, "GET /appointments/a1": () => empty });

  await set(he.fields.startTime, "10:15");

  expect(screen.queryByText(he.agenda.chargesFollow)).not.toBeInTheDocument();
});
