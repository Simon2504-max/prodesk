import { afterEach, expect, it, vi } from "vitest";
import {
  addDays,
  dayPeriod,
  formatDay,
  formatWeekday,
  isDate,
  toLocal,
  today,
  toUtc,
  weekPeriod,
  weekStart,
} from "./datetime";

afterEach(() => {
  vi.useRealTimers();
});

const hours = ({ from, to }: { from: string; to: string }) =>
  (Date.parse(to) - Date.parse(from)) / 3_600_000;

it("runs on a computer that is not in Israel", () => {
  // Set in vite.config.ts, so that using the computer's own time zone fails a test.
  expect(new Date("2027-01-03T12:00:00Z").getHours()).toBe(7);
});

it.each([
  ["winter", "2027-01-03", "10:00", "2027-01-03T08:00:00Z"],
  ["summer", "2027-07-04", "10:00", "2027-07-04T07:00:00Z"],
  ["the previous day in UTC", "2027-01-03", "00:30", "2027-01-02T22:30:00Z"],
  ["before summer time starts", "2027-03-26", "01:59", "2027-03-25T23:59:00Z"],
  ["after summer time starts", "2027-03-26", "03:00", "2027-03-26T00:00:00Z"],
  ["before the repeated hour", "2027-10-31", "00:59", "2027-10-30T21:59:00Z"],
  ["the repeated hour, first time", "2027-10-31", "01:30", "2027-10-30T22:30:00Z"],
  ["after the repeated hour", "2027-10-31", "02:00", "2027-10-31T00:00:00Z"],
])("converts both ways: %s", (_, date, time, utc) => {
  expect(toUtc(date, time)).toBe(utc);
  expect(toLocal(utc)).toEqual({ date, time });
});

it("reads the second occurrence of the repeated hour", () => {
  expect(toLocal("2027-10-30T23:30:00Z")).toEqual({ date: "2027-10-31", time: "01:30" });
});

it.each(["02:00", "02:30", "02:59"])("finds no instant for %s when it is skipped", (time) => {
  expect(toUtc("2027-03-26", time)).toBeNull();
});

it("finds no instant for an unfinished date or time", () => {
  expect(toUtc("", "10:00")).toBeNull();
  expect(toUtc("2027-01-03", "")).toBeNull();
});

it("does not drift, for every hour of two years", () => {
  const start = Date.UTC(2026, 0, 1);
  const drifted: string[] = [];
  for (let hour = 0; hour < 2 * 365 * 24; hour += 1) {
    const iso = new Date(start + hour * 3_600_000).toISOString().replace(".000Z", "Z");
    const { date, time } = toLocal(iso);
    const back = toUtc(date, time);
    if (back !== iso) drifted.push(iso);
  }
  // Only the second occurrence of the hour that repeats each autumn.
  expect(drifted).toEqual(["2026-10-24T23:00:00Z", "2027-10-30T23:00:00Z"]);
});

it.each([
  ["2027-01-03", "2027-01-03"],
  ["2027-01-09", "2027-01-03"],
  ["2027-01-01", "2026-12-27"],
  ["2027-03-01", "2027-02-28"],
  ["2028-03-01", "2028-02-27"],
])("starts the week of %s on Sunday %s", (date, sunday) => {
  expect(weekStart(date)).toBe(sunday);
});

it("adds days across months, years and clock changes", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  expect(addDays("2027-03-21", 7)).toBe("2027-03-28");
  expect(addDays("2027-10-31", 1)).toBe("2027-11-01");
});

it.each([
  ["2026-12-27", 168, "2026-12-26T22:00:00Z", "2027-01-02T22:00:00Z"],
  ["2027-03-21", 167, "2027-03-20T22:00:00Z", "2027-03-27T21:00:00Z"],
  ["2027-10-31", 169, "2027-10-30T21:00:00Z", "2027-11-06T22:00:00Z"],
])("asks for the week of %s from midnight to midnight (%i hours)", (sunday, length, from, to) => {
  expect(weekPeriod(sunday)).toEqual({ from, to });
  expect(hours(weekPeriod(sunday))).toBe(length);
});

it("finds both ends of every week an agenda can show", () => {
  let sunday = weekStart("2000-01-01");
  while (sunday <= "2100-12-31") {
    expect([167, 168, 169]).toContain(hours(weekPeriod(sunday)));
    sunday = addDays(sunday, 7);
  }
});

it.each(["2027-01-03", "2028-02-29", "2000-01-01", "2100-12-31"])("accepts %s", (text) => {
  expect(isDate(text)).toBe(true);
});

it.each(["", "2027-02-29", "2027-13-01", "2027-1-3", "0202-01-03", "2101-01-01", "x2027-01-03"])(
  "refuses the date %j",
  (text) => {
    expect(isDate(text)).toBe(false);
  },
);

it("knows which day it is in Israel", () => {
  vi.useFakeTimers({ now: new Date("2027-01-02T22:30:00Z") });

  expect(today()).toBe("2027-01-03");
});

it("writes a day in Hebrew, without moving it", () => {
  expect(formatDay("2027-01-03")).toBe("03.01.2027");
  expect(formatWeekday("2027-01-03")).toBe("יום ראשון");
});

it.each([
  ["an ordinary day", "2027-01-03", 24],
  ["the day summer time starts", "2027-03-26", 23],
  ["the day winter time starts", "2027-10-31", 25],
])("covers %s from midnight to midnight", (_, date, length) => {
  const day = dayPeriod(date);

  expect(hours(day)).toBe(length);
  expect(toLocal(day.from)).toEqual({ date, time: "00:00" });
  expect(toLocal(day.to)).toEqual({ date: addDays(date, 1), time: "00:00" });
});
