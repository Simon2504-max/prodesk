import { afterEach, expect, it, vi } from "vitest";
import {
  checkAmount,
  checkChargePeriod,
  checkDescription,
  checkMethod,
  checkOptionalDate,
  checkPaidOn,
  checkPaymentNote,
} from "./chargeValidation";

afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ["", "descriptionRequired"],
  ["   ", "descriptionRequired"],
  ["January", null],
  ["🎵".repeat(200), null],
  ["x".repeat(201), "descriptionTooLong"],
])("checks the description %j", (value, problem) => {
  expect(checkDescription(value)).toBe(problem);
});

it.each([
  ["", "amountInvalid"],
  ["abc", "amountInvalid"],
  ["-1", "amountInvalid"],
  ["1.234", "amountInvalid"],
  ["0", "amountTooLow"],
  ["0.00", "amountTooLow"],
  ["0.01", null],
  ["100000", null],
  ["100000.01", "amountTooHigh"],
])("checks the amount %j", (value, problem) => {
  expect(checkAmount(value)).toBe(problem);
});

it("refuses an amount below what is paid", () => {
  expect(checkAmount("74.99", 7_500)).toBe("amountBelowPaid");
  expect(checkAmount("75", 7_500)).toBeNull();
});

it("accepts a missing optional date, not an impossible one", () => {
  expect(checkOptionalDate("")).toBeNull();
  expect(checkOptionalDate("2027-01-31")).toBeNull();
  expect(checkOptionalDate("2027-02-31")).toBe("dateInvalid");
});

it.each([
  ["2027-01-01", "2027-01-31", null, null],
  ["2027-01-01", "2027-01-01", null, null],
  ["2027-01-31", "2027-01-01", null, "periodReversed"],
  ["2027-01-01", "", null, "dateInvalid"],
  ["", "2027-01-31", "dateInvalid", null],
])("checks the period from %j to %j", (start, end, startProblem, endProblem) => {
  expect(checkChargePeriod(start, end)).toEqual({ start: startProblem, end: endProblem });
});

it.each([
  // Noon, then half past midnight in Israel, when it is still the day before in UTC.
  ["2027-01-05T10:00:00Z", "2027-01-05", "2027-01-06"],
  ["2027-01-04T22:30:00Z", "2027-01-05", "2027-01-06"],
  // The same in summer time, three hours ahead of UTC.
  ["2027-07-04T21:30:00Z", "2027-07-05", "2027-07-06"],
])("at %s accepts a payment on %s but not on %s", (now, day, tomorrow) => {
  vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });

  expect(checkPaidOn(day)).toBeNull();
  expect(checkPaidOn(tomorrow)).toBe("paidOnInFuture");
  // What the API refuses: any day after tomorrow in UTC.
  const lastAccepted = new Date(Date.parse(now) + 86_400_000).toISOString().slice(0, 10);
  expect(day <= lastAccepted).toBe(true);
});

it("requires a real payment date", () => {
  expect(checkPaidOn("")).toBe("dateInvalid");
  expect(checkPaidOn("2026-02-31")).toBe("dateInvalid");
});

it("limits the method and the note of a payment", () => {
  expect(checkMethod("")).toBeNull();
  expect(checkMethod("x".repeat(30))).toBeNull();
  expect(checkMethod("x".repeat(31))).toBe("methodTooLong");
  expect(checkPaymentNote("x".repeat(200))).toBeNull();
  expect(checkPaymentNote("x".repeat(201))).toBe("paymentNoteTooLong");
});
