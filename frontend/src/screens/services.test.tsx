import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Service } from "../api/records";
import { he } from "../i18n/he";
import { address, openLoggedIn, sent } from "../test/app";
import { json } from "../test/fakes";

const LESSON: Service = {
  id: "s1",
  name: "Demo lesson",
  default_price_agorot: 150_050,
  archived_at: null,
};

const field = (label: string) => screen.findByLabelText(label);
const button = (name: string) => screen.findByRole("button", { name });

it("is reached from the navigation and shows prices in shekels", async () => {
  const { user } = openLoggedIn("/", { "GET /services": () => json(200, [LESSON]) });

  await user.click(screen.getByRole("link", { name: he.shell.services }));

  const card = await screen.findByRole("link", { name: /Demo lesson/ });
  expect(address()).toBe("/services");
  expect(card).toHaveTextContent("1,500.50 ₪");
  expect(card).not.toHaveTextContent("150050");
});

it("creates a service with an integer price in agorot", async () => {
  const { user, fake } = openLoggedIn("/services", {
    "GET /services": () => json(200, []),
    "POST /services": () => json(201, LESSON),
  });

  expect(await screen.findByText(he.services.empty)).toBeVisible();
  await user.click(screen.getByRole("link", { name: he.services.add }));
  await user.type(await field(he.fields.name), "Demo lesson");
  await user.type(await field(he.fields.defaultPrice), "4.35");
  await user.click(await button(he.records.save));

  expect(await screen.findByText(he.records.saved)).toBeVisible();
  expect(sent(fake, "POST")).toEqual([{ name: "Demo lesson", default_price_agorot: 435 }]);
});

it("changes only the price", async () => {
  const { user, fake } = openLoggedIn("/services/s1", {
    "GET /services/s1": () => json(200, LESSON),
    "GET /services": () => json(200, []),
    "PATCH /services/s1": () => json(200, LESSON),
  });

  const price = await field(he.fields.defaultPrice);
  expect(price).toHaveValue("1500.50");
  await user.clear(price);
  await user.type(price, "0");
  await user.click(await button(he.records.save));

  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([{ default_price_agorot: 0 }]);
});

it.each([
  ["abc", he.validation.priceInvalid],
  ["100000.01", he.validation.priceTooHigh],
])("refuses the price %s without calling the API", async (text, message) => {
  const { user, fake } = openLoggedIn("/services/new", {});

  await user.type(await field(he.fields.name), "Demo lesson");
  await user.type(await field(he.fields.defaultPrice), text);
  await user.click(await button(he.records.save));

  const price = await field(he.fields.defaultPrice);
  expect(price).toHaveAccessibleDescription(`${he.services.priceHint} ${message}`);
  await waitFor(() => expect(price).toHaveFocus());
  expect(sent(fake, "POST")).toEqual([]);
});

it("archives a service", async () => {
  const { user } = openLoggedIn("/services/s1", {
    "GET /services/s1": () => json(200, LESSON),
    "POST /services/s1/archive": () =>
      json(200, { ...LESSON, archived_at: "2026-02-01T10:00:00Z" }),
  });

  await user.click(await button(he.records.archive));

  expect(await screen.findByText(he.records.archived)).toBeVisible();
  expect(await button(he.records.unarchive)).toBeVisible();
});
