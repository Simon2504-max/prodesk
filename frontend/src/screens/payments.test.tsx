import { act, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { getToken } from "../auth/session";
import { he } from "../i18n/he";
import { address, openLoggedIn } from "../test/app";
import { balance } from "../test/charges";
import { json } from "../test/fakes";

const RAW = "raw server text";
const LATE = balance({
  client_id: "c3",
  client_name: "Late Demo",
  total_paid_agorot: 5_000,
  remaining_agorot: 20_010,
  overdue_agorot: 10_020,
});
const PARTIAL = balance({
  client_id: "c1",
  client_name: "Dana Demo",
  total_paid_agorot: 7_500,
  remaining_agorot: 7_500,
});
const UNPAID = balance({ client_id: "c2", client_name: "Noam Demo" });
const PAID = balance({
  client_id: "c4",
  client_name: "Paid Demo",
  total_paid_agorot: 15_000,
  remaining_agorot: 0,
});

const cards = () => screen.findAllByRole("link", { name: /Demo/ });
const toggle = () => screen.findByLabelText(he.payments.onlyUnpaid);

it("shows that the balances are loading, then that there is none", async () => {
  let answer: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => (answer = resolve));
  openLoggedIn("/payments", { "GET /balances": () => response });

  expect(await screen.findByRole("heading", { name: he.shell.payments })).toBeVisible();
  expect(screen.getByText(he.shell.loading)).toBeVisible();
  await act(async () => answer(json(200, [])));

  const empty = (await screen.findByText(he.payments.noBalances)).parentElement as HTMLElement;
  expect(within(empty).getByRole("link")).toHaveAttribute("href", "/payments/new");
});

const rowNames = async () =>
  (await cards()).map((row) => row.querySelector(".balance-name")?.textContent);
/** Without the labels, which only screen readers get. */
const rowAmounts = (row: HTMLElement | undefined) =>
  [...(row?.children ?? [])].slice(1).map((cell) => cell.querySelector(".money, .zero > span")?.textContent);
const total = (label: string) =>
  screen.getByText(label, { selector: "dt" }).nextElementSibling?.querySelector(".money, .zero > span")
    ?.textContent;

it("shows one row per client, with a dash instead of zero", async () => {
  const both = balance({
    client_id: "c5",
    client_name: "Both Demo",
    remaining_agorot: 10_000,
    upcoming_agorot: 4_000,
  });
  const rows = json(200, [LATE, both, PAID]);
  openLoggedIn("/payments", { "GET /balances": () => rows });

  const [late, mixed, paid] = await cards();
  expect(rowAmounts(late)).toEqual(["200.10 ₪", "100.20 ₪", "–"]);
  expect(rowAmounts(mixed)).toEqual(["60.00 ₪", "–", "40.00 ₪"]);
  expect(rowAmounts(paid)).toEqual(["–", "–", "–"]);
  expect(late).toHaveAttribute("href", "/payments/clients/c3");
  // Screen readers get the label of each amount, and a word for the dash.
  expect(late).toHaveAccessibleName(
    new RegExp(`${he.payments.overdue}: ?100.20 ₪ ?${he.payments.expected}: ?${he.payments.zero}`),
  );
  expect(document.querySelector(".chip")).toBeNull();
});

it("sorts by late amount, then by amount due now, then by name", async () => {
  const row = (name: string, overdue_agorot: number, remaining_agorot: number) =>
    balance({ client_id: name, client_name: `${name} Demo`, overdue_agorot, remaining_agorot });
  const rows = json(200, [
    row("Dov", 0, 0),
    row("Noa", 0, 500),
    row("Avi", 0, 500),
    row("Gil", 0, 9_000),
    row("Ziv", 100, 100),
    row("Tal", 1_000, 1_000),
    row("Eli", 100, 2_000),
  ]);
  openLoggedIn("/payments", { "GET /balances": () => rows });

  expect(await rowNames()).toEqual(
    ["Tal", "Eli", "Ziv", "Gil", "Avi", "Noa", "Dov"].map((name) => `${name} Demo`),
  );
});

it("adds up every client in three totals, over several pages, without another request", async () => {
  const many = Array.from({ length: 100 }, (_, n) =>
    balance({
      client_id: `m${n}`,
      client_name: `Many ${n}`,
      remaining_agorot: 30,
      upcoming_agorot: 20,
    }),
  );
  const pages = [json(200, many), json(200, [LATE])];
  const { fake } = openLoggedIn("/payments", { "GET /balances": () => pages.shift() as Response });

  await cards();
  expect(total(he.payments.dueNow)).toBe("210.10 ₪");
  expect(total(he.payments.totalOverdue)).toBe("100.20 ₪");
  expect(total(he.payments.expected)).toBe("20.00 ₪");
  // The account, then the two pages.
  expect(fake).toHaveBeenCalledTimes(3);
});

it("lists a client with only upcoming charges, and shows dashes in the other totals", async () => {
  const later = balance({
    client_id: "c6",
    client_name: "Later Demo",
    remaining_agorot: 7_000,
    upcoming_agorot: 7_000,
  });
  const rows = json(200, [later]);
  openLoggedIn("/payments", { "GET /balances": () => rows });

  const [row] = await cards();
  expect(rowAmounts(row)).toEqual(["–", "–", "70.00 ₪"]);
  expect(total(he.payments.dueNow)).toBe("–");
  expect(total(he.payments.totalOverdue)).toBe("–");
  expect(total(he.payments.expected)).toBe("70.00 ₪");
});

it("searches by name in the rows already loaded, and keeps the totals", async () => {
  const answers = [json(200, [LATE, PARTIAL, UNPAID]), json(200, [PARTIAL, UNPAID])];
  const { user, fake } = openLoggedIn("/payments", {
    "GET /balances": () => answers.shift() as Response,
  });
  await cards();
  const search = () => screen.findByLabelText(he.payments.search);

  await user.type(await search(), " dANA ");
  expect(await rowNames()).toEqual(["Dana Demo"]);
  expect(total(he.payments.dueNow)).toBe("425.10 ₪");
  expect(fake).toHaveBeenCalledTimes(2);
  // The name of a client stays out of the address.
  expect(address()).toBe("/payments");

  // The search stays when the other filter changes.
  await user.click(await toggle());
  expect(await search()).toHaveValue(" dANA ");
  expect(await rowNames()).toEqual(["Dana Demo"]);

  await user.type(await search(), "x");
  expect(await screen.findByText(he.payments.noMatch)).toBeVisible();
  await user.clear(await search());
  expect(await cards()).toHaveLength(2);
});

it("keeps only the clients who owe, on request", async () => {
  const { user } = openLoggedIn("/payments", {
    "GET /balances": (url) =>
      json(200, url.searchParams.get("only_unpaid") === "true" ? [UNPAID] : [UNPAID, PAID]),
  });
  expect(await cards()).toHaveLength(2);

  await user.click(await toggle());

  await waitFor(async () => expect(await cards()).toHaveLength(1));
  expect(address()).toBe("/payments?unpaid=1");
  await user.click(await toggle());
  await waitFor(async () => expect(await cards()).toHaveLength(2));
  expect(address()).toBe("/payments");
});

it("is happy when nobody owes money", async () => {
  openLoggedIn("/payments?unpaid=1", { "GET /balances": () => json(200, []) });

  expect(await screen.findByText(he.payments.nobodyOwes)).toBeVisible();
  expect(screen.getByRole("link", { name: he.payments.showEveryone })).toHaveAttribute(
    "href",
    "/payments",
  );
});

it("drops a late answer to the other filter", async () => {
  let answer: (response: Response) => void = () => undefined;
  const late = new Promise<Response>((resolve) => (answer = resolve));
  const { user } = openLoggedIn("/payments", {
    "GET /balances": (url) =>
      url.searchParams.get("only_unpaid") === "true" ? json(200, [UNPAID]) : late,
  });

  await user.click(await toggle());
  expect(await screen.findByText("Noam Demo")).toBeVisible();
  await act(async () => answer(json(200, [PAID])));

  expect(screen.queryByText("Paid Demo")).not.toBeInTheDocument();
  expect(screen.getByText("Noam Demo")).toBeVisible();
});

it("explains a failure and loads again on request", async () => {
  let broken = true;
  const { user } = openLoggedIn("/payments", {
    "GET /balances": () => (broken ? json(500, { detail: RAW }) : json(200, [UNPAID])),
  });

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(document.body).not.toHaveTextContent(RAW);
  broken = false;
  await user.click(screen.getByRole("button", { name: he.shell.retry }));

  expect(await screen.findByText("Noam Demo")).toBeVisible();
});

it("ends the session when the balances answer 401", async () => {
  openLoggedIn("/payments", { "GET /balances": () => json(401, { detail: RAW }) });

  await waitFor(() => expect(address()).toBe("/login"));
  expect(getToken()).toBeNull();
});
