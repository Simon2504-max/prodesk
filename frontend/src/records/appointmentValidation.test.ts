import { expect, it } from "vitest";
import { checkService, checkTitle, periodFields, readPeriod } from "./appointmentValidation";

const FIELDS = { date: "2027-01-03", startTime: "10:00", endTime: "11:00", endsNextDay: false };
const NONE = { date: null, startTime: null, endTime: null };

it.each([
  ["", null],
  ["   ", null],
  ["Demo lesson", null],
  ["🎵".repeat(100), null],
  ["x".repeat(101), "titleTooLong"],
])("checks the title %j", (value, problem) => {
  expect(checkTitle(value)).toBe(problem);
});

it("requires a service", () => {
  expect(checkService("")).toBe("serviceRequired");
  expect(checkService("s1")).toBeNull();
});

it("reads a winter and a summer period", () => {
  expect(readPeriod(FIELDS, null)).toEqual({
    period: { starts_at: "2027-01-03T08:00:00Z", ends_at: "2027-01-03T09:00:00Z" },
    problems: NONE,
  });
  expect(readPeriod({ ...FIELDS, date: "2027-07-04" }, null).period).toEqual({
    starts_at: "2027-07-04T07:00:00Z",
    ends_at: "2027-07-04T08:00:00Z",
  });
});

it("keeps a session that ends after midnight on its start day", () => {
  const fields = { ...FIELDS, startTime: "23:00", endTime: "00:30", endsNextDay: true };
  const { period } = readPeriod(fields, null);

  expect(period).toEqual({
    starts_at: "2027-01-03T21:00:00Z",
    ends_at: "2027-01-03T22:30:00Z",
  });
  expect(period && periodFields(period)).toEqual(fields);
});

it.each([
  ["no date", { date: "" }, { date: "dateInvalid" }],
  ["an unlikely year", { date: "0202-01-03" }, { date: "dateInvalid" }],
  ["no times", { startTime: "", endTime: "" }, { startTime: "timeRequired", endTime: "timeRequired" }],
  ["an end before the start", { endTime: "09:00" }, { endTime: "endNotAfterStart" }],
  ["an end at the start", { endTime: "10:00" }, { endTime: "endNotAfterStart" }],
  ["more than 24 hours", { endTime: "10:01", endsNextDay: true }, { endTime: "periodTooLong" }],
  ["a skipped start", { date: "2027-03-26", startTime: "02:30" }, { startTime: "timeSkipped" }],
  [
    "a skipped end",
    { date: "2027-03-25", endTime: "02:30", endsNextDay: true },
    { endTime: "timeSkipped" },
  ],
])("refuses %s", (_, change, problems) => {
  expect(readPeriod({ ...FIELDS, ...change }, null)).toEqual({
    period: null,
    problems: { ...NONE, ...problems },
  });
});

it("accepts exactly 24 hours, measured in real time", () => {
  const wholeDay = { ...FIELDS, endTime: "10:00", endsNextDay: true };

  expect(readPeriod(wholeDay, null).problems).toEqual(NONE);
  // The night of the change to winter time lasts one hour more.
  expect(readPeriod({ ...wholeDay, date: "2027-10-30" }, null).problems.endTime).toBe(
    "periodTooLong",
  );
});

it("keeps the stored values that the form still shows", () => {
  // Seconds, and the second occurrence of a repeated hour: the fields show neither.
  const stored = { starts_at: "2027-10-30T23:15:20Z", ends_at: "2027-10-31T01:00:40Z" };
  const fields = periodFields(stored);

  expect(fields).toEqual({
    date: "2027-10-31",
    startTime: "01:15",
    endTime: "03:00",
    endsNextDay: false,
  });
  expect(readPeriod(fields, stored).period).toEqual(stored);
  expect(readPeriod({ ...fields, endTime: "04:00" }, stored).period).toEqual({
    starts_at: stored.starts_at,
    ends_at: "2027-10-31T02:00:00Z",
  });
  expect(readPeriod({ ...fields, startTime: "02:00" }, stored).period).toEqual({
    starts_at: "2027-10-31T00:00:00Z",
    ends_at: stored.ends_at,
  });
});
