import { beforeEach, expect, it } from "vitest";
import { getToken, startSession } from "../auth/session";
import { fakeApi, fakeToken, json, noContent } from "../test/fakes";
import { listAppointments, removeAttendee } from "./appointments";
import { listActive, services } from "./records";

const PERIOD = { from: "2027-01-02T22:00:00Z", to: "2027-01-09T22:00:00Z" };
const items = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `x${from + index}` }));

beforeEach(() => {
  startSession(fakeToken());
});

it("asks for one period, cancelled appointments included", async () => {
  let asked = new URLSearchParams();
  fakeApi({
    "GET /appointments": (url) => {
      asked = url.searchParams;
      return json(200, []);
    },
  });

  await expect(listAppointments(PERIOD)).resolves.toEqual([]);

  expect(Object.fromEntries(asked)).toEqual({
    ...PERIOD,
    include_cancelled: "true",
    limit: "100",
    offset: "0",
  });
});

it("reads every page of a busy week, without showing a session twice", async () => {
  const fake = fakeApi({
    "GET /appointments": (url) =>
      json(200, url.searchParams.get("offset") === "0" ? items(0, 100) : items(99, 21)),
  });

  const found = await listAppointments(PERIOD);

  expect(fake).toHaveBeenCalledTimes(2);
  expect(found.map(({ id }) => id)).toEqual(items(0, 120).map(({ id }) => id));
});

it("reads every page of the active services", async () => {
  const fake = fakeApi({
    "GET /services": (url) => {
      expect(url.searchParams.get("include_archived")).toBe("false");
      return json(200, url.searchParams.get("offset") === "0" ? items(0, 50) : []);
    },
  });

  await expect(listActive(services)).resolves.toHaveLength(50);
  expect(fake).toHaveBeenCalledTimes(2);
});

it("accepts the empty answer to a removal", async () => {
  const fake = fakeApi({ "DELETE /appointments/a1/attendees/c1": noContent });

  await expect(removeAttendee("a1", "c1")).resolves.toBeUndefined();
  expect(new Headers(fake.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe(
    `Bearer ${fakeToken()}`,
  );
});

it.each([
  [404, "notFound"],
  [409, "conflict"],
  [500, "server"],
])("maps a removal that answers %i to %s", async (status, kind) => {
  fakeApi({ "DELETE /appointments/a1/attendees/c1": () => json(status, { detail: "raw" }) });

  await expect(removeAttendee("a1", "c1")).rejects.toMatchObject({ kind });
});

it("ends the session when a removal answers 401", async () => {
  fakeApi({ "DELETE /appointments/a1/attendees/c1": () => json(401, {}) });

  await expect(removeAttendee("a1", "c1")).rejects.toMatchObject({ kind: "unauthorized" });
  expect(getToken()).toBeNull();
});
