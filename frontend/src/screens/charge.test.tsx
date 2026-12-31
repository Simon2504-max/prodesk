import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChargeDetail } from "../api/charges";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn, sent } from "../test/app";
import { DANA, LESSON } from "../test/appointments";
import { charge, halfPaid, payment } from "../test/charges";
import { json } from "../test/fakes";

const RAW = "raw server text";
const PATH = "/payments/charges/h1";
const ADD = "POST /charges/h1/payments";
const VOID_PAYMENT = "POST /payments/p1/void";
const VOID_CHARGE = "POST /charges/h1/void";

beforeEach(() => {
  // Only the date: the timers stay real. It is Tuesday 5 January 2027.
  vi.useFakeTimers({ now: new Date("2027-01-05T10:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Each reading of the charge gets the next answer, and then always the last one. */
function open(answers: (ChargeDetail | number)[], handlers = {}) {
  let read = 0;
  return openLoggedIn(PATH, {
    "GET /charges/h1": () => {
      const answer = answers[Math.min(read, answers.length - 1)];
      read += 1;
      return typeof answer === "number" ? json(answer, { detail: RAW }) : json(200, answer);
    },
    "GET /clients/c1": () => json(200, DANA),
    ...handlers,
  });
}

const field = (label: string) => screen.findByLabelText(label);
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (user: UserEvent, name: string | RegExp) => user.click(await button(name));
const voidPayment = new RegExp(`^${he.payments.voidPayment}`);
const detail = async (label: string) =>
  (await screen.findByText(label, { selector: "dt" })).nextElementSibling;
const amounts = async () => [
  (await detail(he.fields.amount))?.textContent,
  (await detail(he.payments.paid))?.textContent,
  (await detail(he.payments.remaining))?.textContent,
];

const FULL = halfPaid({
  paid_agorot: 15_000,
  remaining_agorot: 0,
  payment_status: "paid",
  payments: [payment({ id: "p2" }), payment()],
});

it("shows a charge of 150 shekels, half paid", async () => {
  open(
    [
      halfPaid({
        service_id: "s1",
        period_start: "2027-01-01",
        period_end: "2027-01-31",
        payments: [
          payment({ method: "Cash", note: "Demo note" }),
          payment({ id: "p0", amount_agorot: 1_000, status: "void" }),
        ],
      }),
    ],
    { "GET /services/s1": () => json(200, LESSON) },
  );

  expect(await amounts()).toEqual(["150.00 ₪", "75.00 ₪", "75.00 ₪"]);
  expect(await detail(he.fields.client)).toHaveTextContent("Dana Demo");
  expect(await detail(he.fields.service)).toHaveTextContent(LESSON.name);
  expect(await detail(he.fields.dueDate)).toHaveTextContent("10.01.2027");
  expect(await detail(he.payments.period)).toHaveTextContent("01.01.2027 – 31.01.2027");
  expect(screen.getByText(he.paymentStatus.partial)).toBeVisible();
  const [active, voided] = screen.getAllByRole("listitem");
  expect(active).toHaveTextContent("75.00 ₪04.01.2027CashDemo note");
  expect(voided).toHaveTextContent(`10.00 ₪04.01.2027${he.paymentStatus.void}`);
  expect(voided).toHaveClass("voided");
  // Only the payment that still counts can be voided.
  expect(screen.getAllByRole("button", { name: voidPayment })).toHaveLength(1);
  expect(screen.getByRole("link", { name: he.payments.backToClient })).toHaveAttribute(
    "href",
    "/payments/clients/c1",
  );
});

it("records a part, then exactly what remains", async () => {
  const { user, fake } = open([charge(), halfPaid(), FULL], {
    [ADD]: () => json(201, payment()),
  });
  expect(await screen.findByText(he.payments.noPayments)).toBeVisible();
  await press(user, he.payments.firstPayment);
  expect(await field(he.fields.amount)).toHaveFocus();
  expect(await field(he.fields.paidOn)).toHaveValue("2027-01-05");

  await user.type(await field(he.fields.amount), "75");
  await user.type(await field(he.fields.method), " Cash ");
  await press(user, he.payments.addPayment);

  expect(await screen.findByText(he.payments.paymentSaved)).toBeVisible();
  expect(await amounts()).toEqual(["150.00 ₪", "75.00 ₪", "75.00 ₪"]);
  expect(screen.getByRole("heading", { name: he.payments.history })).toHaveFocus();
  expect(await field(he.fields.amount)).toHaveValue("");

  await press(user, he.payments.payRemaining);
  expect(await field(he.fields.amount)).toHaveValue("75.00");
  await press(user, he.payments.addPayment);

  await waitFor(async () => expect(await amounts()).toEqual(["150.00 ₪", "150.00 ₪", "0.00 ₪"]));
  expect(screen.getByText(he.paymentStatus.paid, { selector: ".chip" })).toBeVisible();
  expect(screen.queryByLabelText(he.fields.amount)).not.toBeInTheDocument();
  expect(sent(fake, "POST")).toEqual([
    { amount_agorot: 7_500, paid_on: "2027-01-05", method: "Cash", note: null },
    { amount_agorot: 7_500, paid_on: "2027-01-05", method: null, note: null },
  ]);
});

it("shows every problem of a payment, without calling the API", async () => {
  const { user, fake } = open([charge()]);

  await user.type(await field(he.fields.amount), "0");
  fireEvent.change(await field(he.fields.paidOn), { target: { value: "2027-01-06" } });
  await user.type(await field(he.fields.method), "x".repeat(31));
  fireEvent.change(await field(he.fields.note), { target: { value: "x".repeat(201) } });
  await press(user, he.payments.addPayment);

  expect(await field(he.fields.amount)).toHaveAccessibleDescription(
    `${he.payments.amountHint} ${he.validation.amountTooLow}`,
  );
  expect(await field(he.fields.paidOn)).toHaveAccessibleDescription(
    he.validation.paidOnInFuture,
  );
  expect(await field(he.fields.method)).toHaveAccessibleDescription(
    `${he.payments.sensitiveHint} ${he.validation.methodTooLong}`,
  );
  expect(await field(he.fields.note)).toHaveAccessibleDescription(
    `${he.payments.sensitiveHint} ${he.validation.paymentNoteTooLong}`,
  );
  expect(sent(fake, "POST")).toEqual([]);
});

it("accepts today in Israel when it is still yesterday in UTC, and no later day", async () => {
  vi.setSystemTime(new Date("2027-01-05T22:30:00Z"));
  const { user, fake } = open([charge(), FULL], { [ADD]: () => json(201, payment()) });

  const paidOn = await field(he.fields.paidOn);
  expect(paidOn).toHaveValue("2027-01-06");
  expect(paidOn).toHaveAttribute("max", "2027-01-06");
  await press(user, he.payments.payRemaining);
  fireEvent.change(paidOn, { target: { value: "2027-01-07" } });
  await press(user, he.payments.addPayment);
  expect(paidOn).toHaveAccessibleDescription(he.validation.paidOnInFuture);
  expect(sent(fake, "POST")).toEqual([]);

  fireEvent.change(paidOn, { target: { value: "2027-01-06" } });
  await press(user, he.payments.addPayment);

  await screen.findByText(he.payments.paymentSaved);
  expect(sent(fake, "POST")).toMatchObject([{ paid_on: "2027-01-06" }]);
});

it("disables the button while the payment is sent", async () => {
  let answer: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => (answer = resolve));
  const { user, fake } = open([charge(), halfPaid()], { [ADD]: () => response });

  await user.type(await field(he.fields.amount), "75");
  await press(user, he.payments.addPayment);
  expect(await button(he.payments.adding)).toBeDisabled();
  await user.type(await field(he.fields.amount), "{Enter}");
  await act(async () => answer(json(201, payment())));

  expect(await screen.findByText(he.payments.paymentSaved)).toBeVisible();
  expect(sent(fake, "POST")).toHaveLength(1);
});

it("reads the charge again when a payment is above what remains", async () => {
  // Someone recorded the first half meanwhile.
  const { user } = open([charge(), halfPaid()], { [ADD]: () => json(409, { detail: RAW }) });

  await press(user, he.payments.payRemaining);
  await press(user, he.payments.addPayment);

  expect(await screen.findByText(he.errors.conflict)).toBeVisible();
  expect(await amounts()).toEqual(["150.00 ₪", "75.00 ₪", "75.00 ₪"]);
  expect(await field(he.fields.amount)).toHaveValue("150.00");
  expect(document.body).not.toHaveTextContent(RAW);
});

it.each([
  [404, he.errors.notFound],
  [422, he.errors.invalid],
  [500, he.errors.server],
])("keeps the form when a payment answers %i", async (status, message) => {
  const { user } = open([charge()], { [ADD]: () => json(status, { detail: RAW }) });

  await user.type(await field(he.fields.amount), "75");
  await press(user, he.payments.addPayment);

  expect(await screen.findByText(message)).toBeVisible();
  expect(await field(he.fields.amount)).toHaveValue("75");
  expect(document.body).not.toHaveTextContent(RAW);
});

it("warns that a payment may be recorded when the connection is lost, and shows it", async () => {
  const { user } = open([charge(), halfPaid()], {
    [ADD]: () => Promise.reject(new TypeError(RAW)),
  });

  await user.type(await field(he.fields.amount), "75");
  await press(user, he.payments.addPayment);

  expect(await screen.findByText(he.payments.connectionLost)).toBeVisible();
  expect(await button(voidPayment)).toBeVisible();
});

it("does not report a recorded payment as failed when only the reading fails", async () => {
  const { user, fake } = open([charge(), 500, halfPaid()], {
    [ADD]: () => json(201, payment()),
  });

  await user.type(await field(he.fields.amount), "75");
  await press(user, he.payments.addPayment);

  expect(await screen.findByText(he.payments.outdated)).toBeVisible();
  // Nothing can be done on amounts that are out of date.
  expect(screen.queryByLabelText(he.fields.amount)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: he.payments.voidCharge })).not.toBeInTheDocument();
  await press(user, he.shell.retry);

  await waitFor(() => expect(screen.queryByText(he.payments.outdated)).not.toBeInTheDocument());
  expect(await amounts()).toEqual(["150.00 ₪", "75.00 ₪", "75.00 ₪"]);
  expect(sent(fake, "POST")).toHaveLength(1);
});

it("voids a payment after a confirmation, which can be abandoned", async () => {
  const voided = charge({ payments: [payment({ status: "void" })] });
  const { user, fake } = open([halfPaid(), voided], {
    [VOID_PAYMENT]: () => json(200, payment({ status: "void" })),
  });

  await press(user, voidPayment);
  await press(user, he.payments.keep);
  expect(sent(fake, "POST")).toEqual([]);

  await press(user, voidPayment);
  expect(screen.getByText(he.payments.voidPaymentQuestion)).toBeVisible();
  await press(user, he.payments.confirmVoid);

  expect(await screen.findByText(he.payments.paymentVoided)).toBeVisible();
  expect(await amounts()).toEqual(["150.00 ₪", "0.00 ₪", "150.00 ₪"]);
  const row = screen.getByRole("listitem");
  expect(within(row).getByText(he.paymentStatus.void)).toBeVisible();
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  expect(sent(fake, "POST")).toHaveLength(1);
});

it("explains why a charge with a payment cannot be voided", async () => {
  open([halfPaid()]);

  expect(await screen.findByText(he.payments.voidPaymentsFirst)).toBeVisible();
  expect(screen.queryByRole("button", { name: he.payments.voidCharge })).not.toBeInTheDocument();
});

it("voids a charge after a confirmation, then offers no action", async () => {
  const { user, fake } = open([charge(), charge({ status: "void" })], {
    [VOID_CHARGE]: () => json(200, charge({ status: "void" })),
  });

  await press(user, he.payments.voidCharge);
  expect(sent(fake, "POST")).toEqual([]);
  await press(user, he.payments.confirmVoid);

  expect(await screen.findByText(he.payments.chargeVoided)).toBeVisible();
  expect(screen.getByText(he.paymentStatus.void)).toBeVisible();
  expect(screen.queryByText(he.paymentStatus.unpaid)).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: he.payments.editCharge })).not.toBeInTheDocument();
  expect(screen.queryByLabelText(he.fields.amount)).not.toBeInTheDocument();
  expect(screen.getAllByRole("button").map((one) => one.textContent)).toEqual([he.shell.logout]);
});

it.each([
  [404, he.errors.notFound],
  [500, he.errors.server],
])("keeps the payment when voiding it answers %i", async (status, message) => {
  const { user } = open([halfPaid()], {
    [VOID_PAYMENT]: () => json(status, { detail: RAW }),
  });

  await press(user, voidPayment);
  await press(user, he.payments.confirmVoid);

  expect(await screen.findByText(message)).toBeVisible();
  expect(await amounts()).toEqual(["150.00 ₪", "75.00 ₪", "75.00 ₪"]);
  expect(document.body).not.toHaveTextContent(RAW);
});

it.each([404, 422])("reports a charge that does not exist (%i)", async (status) => {
  open([status]);

  expect(await screen.findByText(he.errors.notFound)).toBeVisible();
});

it("offers to retry when the charge cannot be loaded", async () => {
  const { user } = open([500, charge()]);

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  await press(user, he.shell.retry);

  expect(await screen.findByRole("heading", { name: "Demo charge" })).toBeVisible();
});

it.each([
  ["voiding a payment", halfPaid(), voidPayment, VOID_PAYMENT],
  ["voiding a charge", charge(), he.payments.voidCharge, VOID_CHARGE],
])("ends the session when %s answers 401", async (_, loaded, name, call) => {
  const { user } = open([loaded], { [call]: () => json(401, { detail: RAW }) });

  await press(user, name);
  await press(user, he.payments.confirmVoid);

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});

it("ends the session when adding a payment answers 401", async () => {
  const { user } = open([charge()], { [ADD]: () => json(401, { detail: RAW }) });

  await user.type(await field(he.fields.amount), "75");
  await press(user, he.payments.addPayment);

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});

it.each([
  ["auto", 1],
  ["manual", 0],
] as const)("tells whether a charge was created automatically: %s", async (source, lines) => {
  open([charge({ source })]);

  expect(await amounts()).toHaveLength(3);
  expect(screen.queryAllByText(he.payments.automatic)).toHaveLength(lines);
});

it.each([
  ["an automatic charge", { source: "auto", appointment_deleted: true }, true],
  ["a void charge", { source: "auto", appointment_deleted: true, status: "void" }, false],
  ["a manual charge", { source: "manual", appointment_deleted: true }, false],
  ["a session still there", { source: "auto", appointment_deleted: false }, false],
] as const)("asks to review a charge left by a deleted session: %s", async (_, changes, shown) => {
  open([halfPaid(changes)]);

  await detail(he.fields.amount);
  expect(screen.queryAllByText(he.payments.sessionDeleted)).toHaveLength(shown ? 1 : 0);
});
