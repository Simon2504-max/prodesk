import { act, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Attendance } from "../api/appointments";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn, sent } from "../test/app";
import { attendee, DANA, LESSON, NOAM, session } from "../test/appointments";
import { charge } from "../test/charges";
import { json, noContent } from "../test/fakes";

const RAW = "raw server text";
const DETAIL = "/agenda/a1";
const ROW = "/appointments/a1/attendees/c1";

const button = (name: string) => screen.findByRole("button", { name });
/** The buttons of one attendee. */
const row = (name: string) => screen.findByRole("group", { name });
const summary = (present: number, absent: number, expected: number) =>
  `${he.attendance.present}: ${present} · ${he.attendance.absent}: ${absent} · ` +
  `${he.attendance.expected}: ${expected}`;

function open(changes = {}, handlers = {}) {
  return openLoggedIn(DETAIL, {
    "GET /appointments/a1": () => json(200, session(changes)),
    "GET /clients": () => json(200, [DANA, NOAM]),
    ...handlers,
  });
}

it("shows the session, its service and its attendees", async () => {
  open(
    {
      service_id: "s1",
      note: "Demo note",
      attendees: [attendee(DANA, "present"), attendee(NOAM, "absent")],
    },
    { "GET /services/s1": () => json(200, LESSON) },
  );

  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Demo session");
  for (const text of ["03.01.2027", "10:00–11:00", LESSON.name, "Demo note"]) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(screen.getByText(summary(1, 1, 0))).toBeVisible();
  expect(screen.getByRole("link", { name: he.agenda.back })).toHaveAttribute(
    "href",
    "/agenda?week=2027-01-03",
  );
});

it("is called like its service when it has no title", async () => {
  const answers = { service: json(200, LESSON) };
  open(
    { title: null, service_id: "s1", service_name: LESSON.name },
    { "GET /services/s1": () => answers.service },
  );

  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(LESSON.name);
});

it("reports a session that does not exist", async () => {
  open({}, { "GET /appointments/a1": () => json(422, { detail: RAW }) });

  expect(await screen.findByText(he.errors.notFound)).toBeVisible();
});

const DELETE = "DELETE /appointments/a1";
const question = () => screen.findByRole("group", { name: new RegExp(he.agenda.deleteQuestion.slice(0, 12)) });

it("deletes only after a confirmation, then goes back to the week of the session", async () => {
  const answers = { deleted: noContent(), week: json(200, []) };
  const { user, fake } = open(
    { attendees: [attendee(DANA, "expected", "h1")] },
    { [DELETE]: () => answers.deleted, "GET /appointments": () => answers.week },
  );

  await user.click(await button(he.agenda.delete));
  expect(await question()).toHaveTextContent(he.agenda.deleteQuestion);
  expect(await question()).not.toHaveTextContent(he.agenda.alreadyPaid);
  await user.click(await button(he.payments.keep));
  expect(sent(fake, "DELETE")).toEqual([]);

  await user.click(await button(he.agenda.delete));
  await user.click(await button(he.agenda.confirmDelete));

  expect(await screen.findByText(he.agenda.deleted)).toBeVisible();
  expect(await screen.findByText(he.agenda.empty)).toBeVisible();
  expect(address()).toBe("/agenda?week=2027-01-03");
  expect(sent(fake, "DELETE")).toHaveLength(1);
});

it("names the amount already paid, even when it was paid after the screen was opened", async () => {
  const answers = [json(200, session()), json(200, session({ paid_agorot: 123_450 }))];
  const { user, fake } = open({}, { "GET /appointments/a1": () => answers.shift() });

  await user.click(await button(he.agenda.delete));

  const asked = await screen.findByRole("group", { name: new RegExp(he.agenda.alreadyPaid) });
  expect(asked).toHaveTextContent(`${he.agenda.alreadyPaid} 1,234.50 ₪${he.agenda.paidKept}`);
  expect(sent(fake, "DELETE")).toEqual([]);
});

it("asks nothing when the amount already paid cannot be read", async () => {
  const answers = [json(200, session()), json(500, { detail: RAW })];
  const { user } = open({}, { "GET /appointments/a1": () => answers.shift() });

  await user.click(await button(he.agenda.delete));

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(screen.queryByRole("button", { name: he.agenda.confirmDelete })).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(RAW);
});

it("treats a session that is already gone as deleted", async () => {
  const answers = { gone: json(404, { detail: RAW }), week: json(200, []) };
  const { user } = open(
    {},
    { [DELETE]: () => answers.gone, "GET /appointments": () => answers.week },
  );

  await user.click(await button(he.agenda.delete));
  await user.click(await button(he.agenda.confirmDelete));

  expect(await screen.findByText(he.agenda.deleted)).toBeVisible();
});

it("stays on the session when it could not be deleted", async () => {
  const failed = json(500, { detail: RAW });
  const { user } = open({}, { [DELETE]: () => failed });

  await user.click(await button(he.agenda.delete));
  await user.click(await button(he.agenda.confirmDelete));

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(address()).toBe(DETAIL);
  expect(document.body).not.toHaveTextContent(RAW);
});

it("ends the session when deleting answers 401", async () => {
  const refused = json(401, { detail: RAW });
  const { user } = open({}, { [DELETE]: () => refused });

  await user.click(await button(he.agenda.delete));
  await user.click(await button(he.agenda.confirmDelete));

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});

it("offers neither to cancel nor to restore", async () => {
  open();

  await button(he.agenda.addAttendee);
  const names = screen.getAllByRole("button").map((one) => one.textContent);
  expect(names).toEqual([he.shell.logout, he.agenda.delete, he.agenda.addAttendee]);
});

it("adds a client, who can then no longer be chosen", async () => {
  const { user, fake } = open(
    { attendees: [attendee(NOAM)] },
    { "POST /appointments/a1/attendees": () => json(201, attendee(DANA)) },
  );

  const choice = await screen.findByLabelText(he.fields.client);
  expect(within(choice).queryByText("Noam Demo")).not.toBeInTheDocument();
  await user.selectOptions(choice, "Dana Demo");
  await user.click(await button(he.agenda.addAttendee));

  expect(await row("Dana Demo")).toBeVisible();
  expect(screen.getByText(summary(0, 0, 2))).toBeVisible();
  expect(within(choice).queryByText("Dana Demo")).not.toBeInTheDocument();
  expect(screen.getByText(he.agenda.noMoreClients)).toBeVisible();
  expect(sent(fake, "POST")).toEqual([{ client_id: "c1" }]);
});

it("shows once a client who was already added elsewhere, with the recorded state", async () => {
  let answers = 0;
  const { user } = open(
    {},
    {
      "POST /appointments/a1/attendees": () => {
        answers += 1;
        return json(200, attendee(DANA, "present"));
      },
    },
  );

  const choice = await screen.findByLabelText(he.fields.client);
  await user.selectOptions(choice, "Dana Demo");
  await user.dblClick(await button(he.agenda.addAttendee));

  expect(await screen.findAllByRole("group", { name: "Dana Demo" })).toHaveLength(1);
  expect(screen.getByText(summary(1, 0, 0))).toBeVisible();
  expect(answers).toBe(1);
});

it("asks to choose a client first", async () => {
  const { user, fake } = open();

  await user.click(await button(he.agenda.addAttendee));

  expect(screen.getByLabelText(he.fields.client)).toHaveAccessibleDescription(
    he.validation.clientRequired,
  );
  expect(sent(fake, "POST")).toEqual([]);
});

it("changes the attendance, the chip and the summary", async () => {
  const answers: Attendance[] = ["present", "absent", "expected"];
  const { user, fake } = open(
    { attendees: [attendee(DANA), attendee(NOAM)] },
    { [`PATCH ${ROW}`]: () => json(200, attendee(DANA, answers.shift())) },
  );
  const dana = await row("Dana Demo");
  const mark = (value: Attendance) =>
    within(dana).getByRole("button", { name: he.attendance[value] });
  const remove = () => within(dana).queryByRole("button", { name: he.agenda.remove });
  expect(mark("expected")).toHaveAttribute("aria-pressed", "true");
  expect(remove()).toBeVisible();

  await user.click(mark("present"));
  expect(await screen.findByText(summary(1, 0, 1))).toBeVisible();
  expect(mark("present")).toHaveAttribute("aria-pressed", "true");
  expect(mark("present")).toHaveFocus();
  const chip = dana.closest("li")?.querySelector(".chip");
  expect(chip).toHaveTextContent(he.attendance.present);
  expect(chip?.querySelector("svg")).toBeInTheDocument();
  // The API refuses to remove a client whose attendance is recorded.
  expect(remove()).not.toBeInTheDocument();

  await user.click(mark("absent"));
  expect(await screen.findByText(summary(0, 1, 1))).toBeVisible();
  expect(remove()).not.toBeInTheDocument();

  await user.click(mark("expected"));
  expect(await screen.findByText(summary(0, 0, 2))).toBeVisible();
  expect(remove()).toBeVisible();

  await user.click(mark("expected"));
  expect(sent(fake, "PATCH")).toEqual([
    { attendance: "present" },
    { attendance: "absent" },
    { attendance: "expected" },
  ]);
});

it("removes an expected client, who can then be chosen again", async () => {
  const { user, fake } = open({ attendees: [attendee(DANA)] }, { [`DELETE ${ROW}`]: noContent });

  await user.click(within(await row("Dana Demo")).getByRole("button", { name: he.agenda.remove }));

  expect(await screen.findByText(he.agenda.noAttendees)).toBeVisible();
  expect(screen.queryByRole("group", { name: "Dana Demo" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: he.agenda.attendees })).toHaveFocus();
  expect(screen.getByRole("option", { name: "Dana Demo" })).toBeInTheDocument();
  expect(sent(fake, "DELETE")).toEqual([null]);
});

it("sends one change at a time for an attendee", async () => {
  let answer: (response: Response) => void = () => undefined;
  const { user, fake } = open(
    { attendees: [attendee(DANA)] },
    { [`PATCH ${ROW}`]: () => new Promise<Response>((resolve) => (answer = resolve)) },
  );
  const dana = within(await row("Dana Demo"));

  await user.click(dana.getByRole("button", { name: he.attendance.present }));
  expect(dana.getByRole("button", { name: he.attendance.absent })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await user.click(dana.getByRole("button", { name: he.attendance.absent }));
  await user.click(dana.getByRole("button", { name: he.agenda.remove }));
  expect(sent(fake, "PATCH")).toHaveLength(1);
  await act(async () => answer(json(200, attendee(DANA, "present"))));

  expect(await screen.findByText(summary(1, 0, 0))).toBeVisible();
});

it.each([
  [404, he.errors.notFound],
  [409, he.errors.conflict],
  [422, he.errors.invalid],
  [500, he.errors.server],
])("keeps the shown state when a change answers %i", async (status, message) => {
  const { user } = open(
    { attendees: [attendee(DANA)] },
    { [`PATCH ${ROW}`]: () => json(status, { detail: RAW }) },
  );

  await user.click(
    within(await row("Dana Demo")).getByRole("button", { name: he.attendance.present }),
  );

  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByText(summary(0, 0, 1))).toBeVisible();
  expect(document.body).not.toHaveTextContent(RAW);
});

it.each([
  ["marking", he.attendance.present, `PATCH ${ROW}`],
  ["removing", he.agenda.remove, `DELETE ${ROW}`],
])("ends the session when %s answers 401", async (_, name, call) => {
  const { user } = open(
    { attendees: [attendee(DANA)] },
    { [call]: () => json(401, { detail: RAW }) },
  );

  await user.click(await button(name));

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});

const PRICED = { service_id: "s1" };
const service = { "GET /services/s1": () => json(200, LESSON) };
const ADD = "POST /appointments/a1/attendees";
const CHARGE = "/payments/charges/h1";
/** The message about charges, once it is there. */
const notice = async (text: string) => {
  const found = await screen.findByText(text, { exact: false, selector: "[role=status]" });
  expect(found).toHaveAttribute("aria-live", "polite");
  return found;
};
const addDana = async (user: ReturnType<typeof open>["user"]) => {
  await user.selectOptions(await screen.findByLabelText(he.fields.client), "Dana Demo");
  await user.click(await button(he.agenda.addAttendee));
};
const press = async (user: ReturnType<typeof open>["user"], name: string) =>
  user.click(within(await row("Dana Demo")).getByRole("button", { name }));
const chargeLink = () => screen.queryByRole("link", { name: `${he.agenda.toCharge}: Dana Demo` });

it("announces the charge of an added client, with a link to it", async () => {
  const added = json(201, attendee(DANA, "expected", "h1"));
  const { user } = open(PRICED, { ...service, [ADD]: () => added });

  await addDana(user);

  const message = await notice(he.agenda.chargeCreated);
  expect(message).toHaveTextContent("Dana Demo");
  expect(within(message).getByRole("link")).toHaveAttribute("href", CHARGE);
  expect(chargeLink()).toHaveAttribute("href", CHARGE);
});

it.each([
  ["no service", null, he.agenda.noChargeWithoutService],
  ["no price", { ...LESSON, default_price_agorot: 0 }, he.agenda.noChargeWithoutPrice],
])("explains that nothing was charged: %s", async (_, found, text) => {
  const answers = { added: json(201, attendee(DANA)), service: json(200, found) };
  const { user } = open(found ? PRICED : {}, {
    "GET /services/s1": () => answers.service,
    [ADD]: () => answers.added,
  });

  await addDana(user);

  expect(within(await notice(text)).queryByRole("link")).not.toBeInTheDocument();
  expect(chargeLink()).not.toBeInTheDocument();
});

it("says that marking absent cancelled the charge, and that coming back charges again", async () => {
  const answers = [
    json(200, attendee(DANA, "absent")),
    json(200, attendee(DANA, "present", "h2")),
  ];
  const { user } = open(
    { ...PRICED, attendees: [attendee(DANA, "expected", "h1")] },
    { ...service, [`PATCH ${ROW}`]: () => answers.shift() },
  );

  await press(user, he.attendance.absent);
  await notice(he.agenda.chargeCancelled);
  expect(chargeLink()).not.toBeInTheDocument();

  await press(user, he.attendance.present);
  const message = await notice(he.agenda.chargeCreated);
  expect(within(message).getByRole("link")).toHaveAttribute("href", "/payments/charges/h2");
  expect(screen.queryByText(he.agenda.reviewCharge)).not.toBeInTheDocument();
});

it("says nothing about the charge when marking present keeps it", async () => {
  const answer = json(200, attendee(DANA, "present", "h1"));
  const { user } = open(
    { ...PRICED, attendees: [attendee(DANA, "expected", "h1")] },
    { ...service, [`PATCH ${ROW}`]: () => answer },
  );

  await press(user, he.attendance.present);

  expect(await screen.findByText(summary(1, 0, 0))).toBeVisible();
  expect(document.querySelector("p[aria-live]")).toBeEmptyDOMElement();
  expect(chargeLink()).toBeVisible();
});

it("asks to review the charge of an absent client when it has payments", async () => {
  const answer = json(200, attendee(DANA, "absent", "h1"));
  const { user } = open(
    { ...PRICED, attendees: [attendee(DANA, "expected", "h1")] },
    { ...service, [`PATCH ${ROW}`]: () => answer },
  );

  await press(user, he.attendance.absent);

  const message = await notice(he.agenda.chargeKept);
  expect(within(message).getByRole("link")).toHaveAttribute("href", CHARGE);
  // Stays after the message is gone.
  expect(screen.getByText(he.agenda.reviewCharge)).toBeVisible();
});

it.each([
  ["cancelled", 200, "void", he.agenda.chargeCancelled, false],
  ["kept", 200, "active", he.agenda.chargeKept, true],
  ["unknown", 500, "active", he.agenda.chargeUnknown, true],
] as const)("tells what a removal did to the charge: %s", async (_, code, status, text, linked) => {
  const answers = { removed: noContent(), charge: json(code, charge({ status })) };
  const { user } = open(
    { ...PRICED, attendees: [attendee(DANA, "expected", "h1")] },
    {
      ...service,
      [`DELETE ${ROW}`]: () => answers.removed,
      "GET /charges/h1": () => answers.charge,
    },
  );

  await press(user, he.agenda.remove);

  const message = await notice(text);
  expect(message).toHaveTextContent("Dana Demo");
  expect(within(message).queryAllByRole("link")).toHaveLength(linked ? 1 : 0);
  expect(screen.getByText(he.agenda.noAttendees)).toBeVisible();
});

