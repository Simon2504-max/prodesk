import { act, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn } from "../test/app";
import { DANA } from "../test/appointments";
import { charge, halfPaid } from "../test/charges";
import { json } from "../test/fakes";

const RAW = "raw server text";
const PATH = "/payments/clients/c1";
const VOID = charge({ id: "h9", description: "Voided charge", status: "void" });

const card = (name: string) => screen.findByRole("link", { name: new RegExp(name) });
const cards = () => screen.queryAllByRole("link", { name: /charge/ });
const chips = (one: HTMLElement) =>
  [...one.querySelectorAll(".chip")].map((chip) => chip.textContent);

function open(list: Parameters<typeof openLoggedIn>[1][string], path = PATH, client = DANA) {
  return openLoggedIn(path, { "GET /clients/c1": () => json(200, client), "GET /charges": list });
}

it("shows what is due, paid and remaining on each charge, in the order of the API", async () => {
  let asked = new URLSearchParams();
  open((url) => {
    asked = url.searchParams;
    return json(200, [
      charge({ id: "h3", description: "Late charge", overdue: true }),
      halfPaid({ description: "Half charge" }),
      charge({
        id: "h2",
        description: "Paid charge",
        paid_agorot: 15_000,
        remaining_agorot: 0,
        payment_status: "paid",
        due_date: null,
      }),
    ]);
  });

  const half = await card("Half charge");
  expect(cards().map((one) => one.querySelector(".card-title")?.textContent)).toEqual([
    "Late charge",
    "Half charge",
    "Paid charge",
  ]);
  expect(half.querySelector(".amount")).toHaveTextContent("150.00 ₪");
  expect(half).toHaveTextContent(`${he.payments.paid}: 75.00 ₪`);
  expect(half).toHaveTextContent(`${he.payments.remaining}: 75.00 ₪`);
  expect(half).toHaveTextContent(`${he.fields.dueDate}: 10.01.2027`);
  expect(half).toHaveAttribute("href", "/payments/charges/h1");
  expect(chips(half)).toEqual([he.paymentStatus.partial]);
  expect(chips(await card("Late charge"))).toEqual([
    he.paymentStatus.unpaid,
    he.paymentStatus.late,
  ]);
  const paid = await card("Paid charge");
  expect(chips(paid)).toEqual([he.paymentStatus.paid]);
  expect(paid).not.toHaveTextContent(he.fields.dueDate);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Dana Demo");
  expect(asked.get("client_id")).toBe("c1");
});

it("asks to review a charge left by a deleted session", async () => {
  const left = { source: "auto", appointment_deleted: true } as const;
  const rows = json(200, [charge({ id: "h2" }), halfPaid({ description: "Left charge", ...left })]);
  open(() => rows);

  expect(await card("Left charge")).toHaveTextContent(he.payments.sessionDeleted);
  expect(await card("Demo charge")).not.toHaveTextContent(he.payments.sessionDeleted);
});

it("shows void charges only on request, without any other status", async () => {
  const { user } = open((url) =>
    json(200, url.searchParams.get("include_void") === "true" ? [charge(), VOID] : [charge()]),
  );
  await card("Demo charge");
  expect(cards()).toHaveLength(1);

  await user.click(await screen.findByLabelText(he.payments.showVoid));

  const voided = await card("Voided charge");
  expect(chips(voided)).toEqual([he.paymentStatus.void]);
  expect(voided).toHaveClass("voided");
  expect(address()).toBe(`${PATH}?void=1`);
});

const section = (name: string) => screen.findByRole("region", { name });
const titles = (one: HTMLElement) =>
  [...one.querySelectorAll(".card-title")].map((title) => title.textContent);

it("shows what is due now first, and what is upcoming apart, each with its subtotal", async () => {
  const later = { upcoming: true, due_date: "2027-03-01" };
  const rows = json(200, [
    charge({ id: "h1", description: "Late charge", overdue: true }),
    { ...VOID, id: "h2" },
    halfPaid({ id: "h3", description: "Half later charge", ...later }),
    charge({ id: "h4", description: "Later charge", ...later }),
    { ...VOID, id: "h5", description: "Voided later charge", ...later },
    // The API puts the charges without a due date last.
    charge({ id: "h6", description: "Undated charge", due_date: null }),
  ]);
  open(() => rows, `${PATH}?void=1`);

  const now = await section(he.payments.dueNow);
  const next = await section(he.payments.upcoming);
  expect(titles(now)).toEqual(["Late charge", "Voided charge", "Undated charge"]);
  expect(titles(next)).toEqual(["Half later charge", "Later charge", "Voided later charge"]);
  expect(now.querySelector(".subtotal")).toHaveTextContent(`${he.payments.subtotal}: 300.00 ₪`);
  expect(next.querySelector(".subtotal")).toHaveTextContent(`${he.payments.subtotal}: 225.00 ₪`);
  const order = now.compareDocumentPosition(next);
  expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(next).toHaveClass("quiet");
});

it("shows a dash for the subtotal of a section without charges", async () => {
  const [later, today] = [json(200, [charge({ upcoming: true })]), json(200, [charge()])];
  const { user } = open((url) =>
    url.searchParams.get("include_void") === "true" ? today : later,
  );

  const now = await section(he.payments.dueNow);
  const dash = `${he.payments.subtotal}: –${he.payments.zero}`;
  expect(now.querySelector(".subtotal")?.textContent).toBe(dash);
  expect(within(now).queryByRole("link")).not.toBeInTheDocument();
  expect(within(await section(he.payments.upcoming)).getByRole("link")).toBeVisible();

  await user.click(screen.getByLabelText(he.payments.showVoid));

  await waitFor(async () =>
    expect((await section(he.payments.upcoming)).querySelector(".subtotal")?.textContent).toBe(dash),
  );
  expect(within(await section(he.payments.dueNow)).getByRole("link")).toBeVisible();
});

it("adds up every charge, over several pages", async () => {
  const first = Array.from({ length: 100 }, (_, n) =>
    charge({ id: `a${n}`, description: `charge ${n}`, remaining_agorot: 10 }),
  );
  const pages = [json(200, first), json(200, [charge({ id: "z", description: "Last charge" })])];
  const { fake } = open(() => pages.shift() as Response);

  await card("Last charge");
  expect(cards()).toHaveLength(101);
  const now = await section(he.payments.dueNow);
  expect(now.querySelector(".subtotal")).toHaveTextContent("160.00 ₪");
  expect(fake.mock.calls.at(-1)?.[0]).toContain("offset=100");
});

it("proposes a first charge for this client, by id only", async () => {
  open(() => json(200, []));

  const empty = (await screen.findByText(he.payments.noCharges)).parentElement as HTMLElement;
  expect(within(empty).getByRole("link")).toHaveAttribute("href", "/payments/new?client=c1");
});

it("does not propose a new charge for an archived client", async () => {
  open(() => json(200, []), PATH, { ...DANA, archived_at: "2026-02-01T10:00:00Z" });

  expect(await screen.findByText(he.payments.noCharges)).toBeVisible();
  expect(screen.getByText(he.records.archived)).toBeVisible();
  expect(screen.queryByRole("link", { name: he.payments.addCharge })).not.toBeInTheDocument();
});

it("drops a late answer to the other filter", async () => {
  let answer: (response: Response) => void = () => undefined;
  const late = new Promise<Response>((resolve) => (answer = resolve));
  const { user } = open((url) =>
    url.searchParams.get("include_void") === "true" ? json(200, [VOID]) : late,
  );

  await user.click(await screen.findByLabelText(he.payments.showVoid));
  await card("Voided charge");
  await act(async () => answer(json(200, [charge({ description: "Late charge" })])));

  expect(cards()).toHaveLength(1);
});

it("explains a failure and loads again on request", async () => {
  let broken = true;
  const { user } = open(() => (broken ? json(500, { detail: RAW }) : json(200, [charge()])));

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(document.body).not.toHaveTextContent(RAW);
  broken = false;
  await user.click(screen.getByRole("button", { name: he.shell.retry }));

  expect(await card("Demo charge")).toBeVisible();
});

it("reports a client that does not exist", async () => {
  openLoggedIn("/payments/clients/nobody", {
    "GET /clients/nobody": () => json(422, { detail: RAW }),
  });

  expect(await screen.findByText(he.errors.notFound)).toBeVisible();
});

it("ends the session when the charges answer 401", async () => {
  open(() => json(401, { detail: RAW }));

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});
