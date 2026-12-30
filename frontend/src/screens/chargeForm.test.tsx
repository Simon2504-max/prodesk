import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect, it } from "vitest";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn, sent } from "../test/app";
import { DANA, LESSON, NOAM } from "../test/appointments";
import { charge, halfPaid } from "../test/charges";
import { json } from "../test/fakes";

const RAW = "raw server text";
const NEW = "/payments/new";
const EDIT = "/payments/charges/h1/edit";

const field = (label: string) => screen.findByLabelText(label);
const save = async (user: UserEvent) =>
  user.click(await screen.findByRole("button", { name: he.records.save }));
/** Date inputs change as a whole. */
const set = async (label: string, value: string) =>
  fireEvent.change(await field(label), { target: { value } });

const openNew = (handlers = {}, path = NEW) =>
  openLoggedIn(path, {
    "GET /clients": () => json(200, [DANA, NOAM]),
    "GET /services": () => json(200, [LESSON]),
    "GET /clients/c1": () => json(200, DANA),
    "GET /charges/h1": () => json(200, charge()),
    ...handlers,
  });

const openEdit = (loaded = charge(), handlers = {}) =>
  openLoggedIn(EDIT, {
    "GET /clients/c1": () => json(200, DANA),
    "GET /charges/h1": () => json(200, loaded),
    ...handlers,
  });

async function fill(user: UserEvent) {
  await user.selectOptions(await field(he.fields.client), DANA.name);
  await user.type(await field(he.fields.description), "  January ");
  await user.type(await field(he.fields.amount), "150.5");
}

it("creates a charge in whole agorot, without any appointment, and opens it", async () => {
  const { user, fake } = openNew({ "POST /charges": () => json(201, charge()) });

  await fill(user);
  await save(user);

  expect(await screen.findByText(he.records.saved)).toBeVisible();
  expect(address()).toBe("/payments/charges/h1");
  expect(sent(fake, "POST")).toEqual([
    {
      client_id: "c1",
      service_id: null,
      description: "January",
      amount_agorot: 15_050,
      due_date: null,
      period_start: null,
      period_end: null,
    },
  ]);
});

it("creates a monthly fee from a service, whose name and price can still change", async () => {
  const { user, fake } = openNew(
    { "POST /charges": () => json(201, charge()) },
    `${NEW}?client=c1`,
  );

  expect(await field(he.fields.client)).toHaveValue("c1");
  expect(screen.queryByLabelText(he.fields.periodStart)).not.toBeInTheDocument();
  await user.type(await field(he.fields.description), "Typed before");
  await user.selectOptions(await field(he.fields.service), LESSON.name);
  expect(await field(he.fields.description)).toHaveValue(LESSON.name);
  expect(await field(he.fields.amount)).toHaveValue("150.00");
  await user.type(await field(he.fields.description), " January");
  await set(he.fields.dueDate, "2027-01-10");
  await user.click(await screen.findByRole("switch", { name: he.payments.monthlyFee }));
  await set(he.fields.periodStart, "2027-01-01");
  await set(he.fields.periodEnd, "2027-01-31");
  await save(user);

  await screen.findByText(he.records.saved);
  expect(sent(fake, "POST")).toEqual([
    {
      client_id: "c1",
      service_id: "s1",
      description: "Demo service January",
      amount_agorot: 15_000,
      due_date: "2027-01-10",
      period_start: "2027-01-01",
      period_end: "2027-01-31",
    },
  ]);
});

it("does not preselect a client who cannot be charged", async () => {
  openNew({}, `${NEW}?client=archived`);

  expect(await field(he.fields.client)).toHaveValue("");
});

it("shows every problem next to its field, without calling the API", async () => {
  const { user, fake } = openNew();

  await user.click(await screen.findByRole("switch", { name: he.payments.monthlyFee }));
  await set(he.fields.periodStart, "2027-01-01");
  await save(user);

  expect(await field(he.fields.client)).toHaveAccessibleDescription(he.validation.clientRequired);
  expect(await field(he.fields.description)).toHaveAccessibleDescription(
    he.validation.descriptionRequired,
  );
  expect(await field(he.fields.periodStart)).not.toHaveAccessibleDescription();
  expect(await field(he.fields.periodEnd)).toHaveAccessibleDescription(he.validation.dateInvalid);
  const client = await field(he.fields.client);
  await waitFor(() => expect(client).toHaveFocus());

  await set(he.fields.periodEnd, "2026-12-31");
  expect(await field(he.fields.periodEnd)).toHaveAccessibleDescription(
    he.validation.periodReversed,
  );
  expect(sent(fake, "POST")).toEqual([]);
});

it.each([
  ["0", he.validation.amountTooLow],
  ["-5", he.validation.amountInvalid],
  ["abc", he.validation.amountInvalid],
  ["100000.01", he.validation.amountTooHigh],
])("refuses the amount %s", async (typed, message) => {
  const { user, fake } = openNew();

  await fill(user);
  await user.clear(await field(he.fields.amount));
  await user.type(await field(he.fields.amount), typed);
  await save(user);

  expect(await field(he.fields.amount)).toHaveAccessibleDescription(
    `${he.payments.amountHint} ${message}`,
  );
  expect(sent(fake, "POST")).toEqual([]);
});

it("sends only what changed, and shows the client and the service read-only", async () => {
  const { user, fake } = openEdit(
    charge({ service_id: "s1", period_start: "2027-01-01", period_end: "2027-01-31" }),
    {
      "GET /services/s1": () => json(200, LESSON),
      "PATCH /charges/h1": () => json(200, charge()),
    },
  );

  await user.click(await screen.findByRole("switch", { name: he.payments.monthlyFee }));
  expect(screen.getByText(DANA.name)).toBeVisible();
  expect(screen.getByText(LESSON.name)).toBeVisible();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  await set(he.fields.dueDate, "");
  await save(user);

  expect(await screen.findByText(he.records.saved)).toBeVisible();
  expect(address()).toBe("/payments/charges/h1");
  expect(sent(fake, "PATCH")).toEqual([
    { due_date: null, period_start: null, period_end: null },
  ]);
});

it("does not call the API when nothing changed", async () => {
  const { user, fake } = openEdit();

  await save(user);

  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([]);
});

it("refuses an amount below what is already paid", async () => {
  const { user, fake } = openEdit(halfPaid(), {
    "PATCH /charges/h1": () => json(200, halfPaid()),
  });
  const amount = await field(he.fields.amount);
  expect(amount).toHaveAccessibleDescription(`${he.payments.alreadyPaid} 75.00 ₪`);

  await user.clear(amount);
  await user.type(amount, "74.99");
  await save(user);
  expect(amount).toHaveAccessibleDescription(
    `${he.payments.alreadyPaid} 75.00 ₪ ${he.validation.amountBelowPaid}`,
  );
  expect(sent(fake, "PATCH")).toEqual([]);

  await user.clear(amount);
  await user.type(amount, "75");
  await save(user);
  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([{ amount_agorot: 7_500 }]);
});

it("opens a void charge instead of its form", async () => {
  openEdit(charge({ status: "void" }));

  expect(await screen.findByText(he.paymentStatus.void)).toBeVisible();
  expect(address()).toBe("/payments/charges/h1");
});

it.each([
  [404, he.errors.notFound],
  [409, he.errors.conflict],
  [422, he.errors.invalid],
  [500, he.errors.server],
])("keeps the form when saving answers %i", async (status, message) => {
  const { user } = openNew({ "POST /charges": () => json(status, { detail: RAW }) });

  await fill(user);
  await save(user);

  expect(await screen.findByText(message)).toBeVisible();
  expect(await field(he.fields.amount)).toHaveValue("150.5");
  expect(document.body).not.toHaveTextContent(RAW);
});

it("disables the button while sending", async () => {
  let answer: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => (answer = resolve));
  const { user, fake } = openNew({ "POST /charges": () => response });

  await fill(user);
  await save(user);
  expect(await screen.findByRole("button", { name: he.records.saving })).toBeDisabled();
  await act(async () => answer(json(201, charge())));

  await screen.findByText(he.records.saved);
  expect(sent(fake, "POST")).toHaveLength(1);
});

it("ends the session when saving answers 401", async () => {
  const { user } = openNew({ "POST /charges": () => json(401, { detail: RAW }) });

  await fill(user);
  await save(user);

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});
