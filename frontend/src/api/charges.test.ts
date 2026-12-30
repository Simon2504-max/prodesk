import { beforeEach, expect, it } from "vitest";
import { startSession } from "../auth/session";
import { balance, charge, payment } from "../test/charges";
import { fakeApi, fakeToken, json } from "../test/fakes";
import { addPayment, getCharge, listBalances, listCharges, voidCharge, voidPayment } from "./charges";

beforeEach(() => {
  startSession(fakeToken());
});

it("reads every page of the balances, in the order of the API", async () => {
  const rows = Array.from({ length: 130 }, (_, n) => balance({ client_id: `c${n}` }));
  const fake = fakeApi({
    "GET /balances": (url) => {
      expect(url.searchParams.get("only_unpaid")).toBe("true");
      const offset = Number(url.searchParams.get("offset"));
      return json(200, rows.slice(offset, offset + 100));
    },
  });

  const found = await listBalances(true);

  expect(fake).toHaveBeenCalledTimes(2);
  expect(found.map(({ client_id }) => client_id)).toEqual(rows.map(({ client_id }) => client_id));
});

it("asks for one page of the charges of a client", async () => {
  let asked = new URLSearchParams();
  fakeApi({
    "GET /charges": (url) => {
      asked = url.searchParams;
      return json(200, [charge()]);
    },
  });

  await expect(
    listCharges({ clientId: "c1", includeVoid: false, offset: 100 }),
  ).resolves.toHaveLength(1);

  expect(Object.fromEntries(asked)).toEqual({
    client_id: "c1",
    include_void: "false",
    limit: "100",
    offset: "100",
  });
});

it("keeps an id from the address bar in one segment of the path", async () => {
  const fake = fakeApi({ "GET /charges/..%2Fclients": () => json(200, charge()) });

  await getCharge("../clients");

  expect(fake).toHaveBeenCalledTimes(1);
});

it("adds and voids at the addresses of the API", async () => {
  const fake = fakeApi({
    "POST /charges/h1/payments": () => json(201, payment()),
    "POST /charges/h1/void": () => json(200, charge({ status: "void" })),
    "POST /payments/p1/void": () => json(200, payment({ status: "void" })),
  });

  await addPayment("h1", {
    amount_agorot: 7_500,
    paid_on: "2027-01-04",
    method: null,
    note: null,
  });
  await voidPayment("p1");
  await voidCharge("h1");

  expect(fake).toHaveBeenCalledTimes(3);
});
