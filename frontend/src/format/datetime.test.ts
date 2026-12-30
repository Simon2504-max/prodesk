import { expect, it } from "vitest";
import { formatDate, formatDateTime, formatTime } from "./datetime";

it("shows a winter datetime two hours after UTC", () => {
  expect(formatDateTime("2026-01-15T10:00:00Z")).toBe("15.01.2026 12:00");
});

it("shows a summer datetime three hours after UTC", () => {
  expect(formatDateTime("2026-07-15T10:00:00Z")).toBe("15.07.2026 13:00");
});

it("shows the day in Israel, not the day in UTC", () => {
  expect(formatDate("2026-12-31T22:30:00.123456Z")).toBe("01.01.2027");
  expect(formatTime("2026-12-31T22:30:00.123456Z")).toBe("00:30");
});

it("accepts an explicit offset", () => {
  expect(formatTime("2026-01-15T10:00:00+00:00")).toBe("12:00");
});

it.each(["2026-01-15T10:00:00", "2026-01-15", "not a date", "2026-13-45T10:00:00Z", ""])(
  "refuses %j",
  (value) => {
    expect(() => formatDateTime(value)).toThrow(RangeError);
  },
);
