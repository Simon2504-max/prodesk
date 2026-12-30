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

it("shows one card per client, in the order of the API", async () => {
  openLoggedIn("/payments", { "GET /balances": () => json(200, [LATE, PARTIAL, UNPAID, PAID]) });

  const shown = await cards();
  const statuses = [
    ["Late Demo", "200.10 ₪", he.paymentStatus.late],
    ["Dana Demo", "75.00 ₪", he.paymentStatus.partial],
    ["Noam Demo", "150.00 ₪", he.paymentStatus.unpaid],
    ["Paid Demo", "0.00 ₪", he.paymentStatus.allPaid],
  ] as const;
  expect(shown).toHaveLength(statuses.length);
  statuses.forEach(([name, remaining, status], index) => {
    const card = shown[index] as HTMLElement;
    expect(card).toHaveTextContent(name);
    expect(card.querySelector(".amount")).toHaveTextContent(remaining);
    expect(card.querySelector(".chip")).toHaveTextContent(status);
  });
  expect(shown[0]).toHaveTextContent(`${he.payments.paid}: 50.00 ₪`);
  expect(shown[0]).toHaveTextContent(`${he.payments.overdue}: 100.20 ₪`);
  expect(shown[1]).not.toHaveTextContent(he.payments.overdue);
  expect(shown[0]).toHaveAttribute("href", "/payments/clients/c3");
});

it("adds up every client, over several pages, without another request", async () => {
  const many = Array.from({ length: 100 }, (_, n) =>
    balance({ client_id: `m${n}`, client_name: `Many ${n}`, remaining_agorot: 10 }),
  );
  const { fake } = openLoggedIn("/payments", {
    "GET /balances": (url) => json(200, url.searchParams.get("offset") === "0" ? many : [LATE]),
  });

  const remaining = await screen.findByText(he.payments.totalRemaining);
  expect(remaining.nextElementSibling).toHaveTextContent("210.10 ₪");
  expect(screen.getByText(he.payments.totalOverdue).nextElementSibling).toHaveTextContent(
    "100.20 ₪",
  );
  // The account, then the two pages.
  expect(fake).toHaveBeenCalledTimes(3);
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
