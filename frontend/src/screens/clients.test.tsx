import { act, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Client } from "../api/records";
import { he } from "../i18n/he";
import { address, openLoggedIn, sent } from "../test/app";
import { json } from "../test/fakes";

const RAW = "raw server text";
const ARCHIVED_AT = "2026-02-01T10:00:00Z";

function client(changes: Partial<Client> = {}): Client {
  return {
    id: "c1",
    name: "Dana Demo",
    phone: "050-000-0000",
    email: "dana@example.com",
    note: "Prefers mornings",
    archived_at: null,
    ...changes,
  };
}

const field = (label: string) => screen.findByLabelText(label);
const button = (name: string) => screen.findByRole("button", { name });
const cards = () => screen.queryAllByRole("link", { name: /Demo/ });

it("lists the clients as cards that open them", async () => {
  const { user } = openLoggedIn("/clients", {
    "GET /clients": () => json(200, [client(), client({ id: "c2", name: "Noa Demo" })]),
    "GET /clients/c1": () => json(200, client()),
  });

  const card = await screen.findByRole("link", { name: /Dana Demo/ });
  expect(cards()).toHaveLength(2);
  expect(card).toHaveTextContent("050-000-0000");
  expect(card).toHaveTextContent("dana@example.com");
  await user.click(card);

  expect(address()).toBe("/clients/c1");
  expect(await field(he.fields.name)).toHaveValue("Dana Demo");
});

it("says when there is no client", async () => {
  openLoggedIn("/clients", { "GET /clients": () => json(200, []) });

  expect(await screen.findByText(he.clients.empty)).toBeVisible();
});

it("shows archived clients only on request, with a text and an icon", async () => {
  const { user } = openLoggedIn("/clients", {
    "GET /clients": (url) =>
      json(200, [
        client(),
        ...(url.searchParams.get("include_archived") === "true"
          ? [client({ id: "c2", name: "Old Demo", archived_at: ARCHIVED_AT })]
          : []),
      ]),
  });
  await screen.findByRole("link", { name: /Dana Demo/ });
  expect(screen.queryByText(he.records.archived)).not.toBeInTheDocument();

  await user.click(await field(he.records.showArchived));

  const chip = await screen.findByText(he.records.archived);
  expect(chip.querySelector("svg")).toBeInTheDocument();
  expect(address()).toBe("/clients?archived=1");
  expect(cards()).toHaveLength(2);

  await user.click(await field(he.records.showArchived));

  await waitFor(() => expect(cards()).toHaveLength(1));
  expect(address()).toBe("/clients");
});

it("ignores a late answer to the previous filter", async () => {
  let answerFirst: (response: Response) => void = () => undefined;
  const { user } = openLoggedIn("/clients", {
    "GET /clients": (url) =>
      url.searchParams.get("include_archived") === "true"
        ? json(200, [client({ name: "Newer Demo" })])
        : new Promise<Response>((resolve) => (answerFirst = resolve)),
  });

  await user.click(await field(he.records.showArchived));
  await screen.findByRole("link", { name: /Newer Demo/ });
  await act(async () => answerFirst(json(200, [client({ id: "c9", name: "Late Demo" })])));

  expect(cards()).toHaveLength(1);
  expect(screen.queryByText("Late Demo")).not.toBeInTheDocument();
});

it("loads more, without showing a client twice, and moves the focus to the new cards", async () => {
  const first = Array.from({ length: 50 }, (_, n) => client({ id: `a${n}`, name: `Demo ${n}` }));
  const { user, fake } = openLoggedIn("/clients", {
    "GET /clients": (url) =>
      url.searchParams.get("offset") === "0"
        ? json(200, first)
        : json(200, [first[49], client({ id: "b1", name: "Last Demo" })]),
  });

  await user.click(await button(he.records.loadMore));

  const last = await screen.findByRole("link", { name: /Last Demo/ });
  expect(cards()).toHaveLength(51);
  await waitFor(() => expect(last).toHaveFocus());
  expect(screen.queryByRole("button", { name: he.records.loadMore })).not.toBeInTheDocument();
  expect(fake.mock.calls.at(-1)?.[0]).toContain("offset=50");
});

it("offers to retry when the list cannot be loaded", async () => {
  let broken = true;
  const { user } = openLoggedIn("/clients", {
    "GET /clients": () => (broken ? json(500, { detail: RAW }) : json(200, [client()])),
  });

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(document.body).not.toHaveTextContent(RAW);
  expect(screen.queryByText(he.clients.empty)).not.toBeInTheDocument();
  broken = false;
  await user.click(await button(he.shell.retry));

  expect(await screen.findByRole("link", { name: /Dana Demo/ })).toBeVisible();
  expect(screen.queryByText(he.errors.server)).not.toBeInTheDocument();
});

it("creates a client: trimmed values, null for what is empty", async () => {
  const { user, fake } = openLoggedIn("/clients", {
    "GET /clients": () => json(200, []),
    "POST /clients": () => json(201, client()),
  });

  await user.click(await screen.findByRole("link", { name: he.clients.add }));
  await user.type(await field(he.fields.name), "  Dana Demo ");
  await user.click(await button(he.records.save));

  expect(await screen.findByText(he.records.saved)).toBeVisible();
  expect(address()).toBe("/clients");
  expect(sent(fake, "POST")).toEqual([
    { name: "Dana Demo", phone: null, email: null, note: null },
  ]);
});

it("shows field errors in Hebrew without calling the API", async () => {
  const { user, fake } = openLoggedIn("/clients/new", {});

  await user.type(await field(he.fields.phone), "abc");
  await user.type(await field(he.fields.email), "dana@");
  await user.click(await button(he.records.save));

  expect(await field(he.fields.name)).toHaveAccessibleDescription(he.validation.nameRequired);
  expect(await field(he.fields.phone)).toHaveAccessibleDescription(he.validation.phoneInvalid);
  expect(await field(he.fields.email)).toHaveAccessibleDescription(he.validation.emailInvalid);
  await waitFor(() => expect(screen.getByLabelText(he.fields.name)).toHaveFocus());
  expect(sent(fake, "POST")).toEqual([]);
});

it("sends only what changed, and null for a cleared field", async () => {
  const { user, fake } = openLoggedIn("/clients/c1", {
    "GET /clients/c1": () => json(200, client()),
    "GET /clients": () => json(200, []),
    "PATCH /clients/c1": () => json(200, client()),
  });

  await user.clear(await field(he.fields.phone));
  await user.type(await field(he.fields.name), " Cohen");
  await user.click(await button(he.records.save));

  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([{ name: "Dana Demo Cohen", phone: null }]);
});

it("does not call the API when nothing changed", async () => {
  const { user, fake } = openLoggedIn("/clients/c1", {
    "GET /clients/c1": () => json(200, client()),
    "GET /clients": () => json(200, []),
  });

  await field(he.fields.name);
  await user.click(await button(he.records.save));

  await screen.findByText(he.records.saved);
  expect(sent(fake, "PATCH")).toEqual([]);
});

it("disables the button while saving and keeps the form after a failure", async () => {
  let answer: (response: Response) => void = () => undefined;
  const { user } = openLoggedIn("/clients/new", {
    "POST /clients": () => new Promise<Response>((resolve) => (answer = resolve)),
  });

  await user.type(await field(he.fields.name), "Dana Demo");
  await user.click(await button(he.records.save));
  expect(await button(he.records.saving)).toBeDisabled();
  await act(async () => answer(json(422, { detail: RAW })));

  expect(await screen.findByText(he.errors.invalid)).toBeVisible();
  expect(await button(he.records.save)).toBeEnabled();
  expect(await field(he.fields.name)).toHaveValue("Dana Demo");
  expect(document.body).not.toHaveTextContent(RAW);
});

it("archives and restores without losing what is typed", async () => {
  const { user, fake } = openLoggedIn("/clients/c1", {
    "GET /clients/c1": () => json(200, client()),
    "POST /clients/c1/archive": () => json(200, client({ archived_at: ARCHIVED_AT })),
    "POST /clients/c1/unarchive": () => json(200, client()),
  });

  await user.type(await field(he.fields.name), " Cohen");
  await user.click(await button(he.records.archive));
  expect(await screen.findByText(he.records.archived)).toBeVisible();
  await user.click(await button(he.records.unarchive));

  expect(await button(he.records.archive)).toBeVisible();
  expect(screen.queryByText(he.records.archived)).not.toBeInTheDocument();
  expect(await field(he.fields.name)).toHaveValue("Dana Demo Cohen");
  expect(sent(fake, "POST")).toEqual([null, null]);
});

it("explains a failed archive", async () => {
  const { user } = openLoggedIn("/clients/c1", {
    "GET /clients/c1": () => json(200, client()),
    "POST /clients/c1/archive": () => json(500, { detail: RAW }),
  });

  await user.click(await button(he.records.archive));

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  expect(screen.queryByText(he.records.archived)).not.toBeInTheDocument();
});

it.each([404, 422])("says that an unknown client does not exist (%i)", async (status) => {
  openLoggedIn("/clients/unknown", {
    "GET /clients/unknown": () => json(status, { detail: RAW }),
  });

  expect(await screen.findByText(he.errors.notFound)).toBeVisible();
  expect(screen.queryByRole("button", { name: he.shell.retry })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: he.records.back })).toHaveAttribute("href", "/clients");
});

it("returns to login when the token is refused while saving", async () => {
  const { user } = openLoggedIn("/clients/new", {
    "POST /clients": () => json(401, { detail: RAW }),
  });

  await user.type(await field(he.fields.name), "Dana Demo");
  await user.click(await button(he.records.save));

  await waitFor(() => expect(address()).toBe("/login"));
});
