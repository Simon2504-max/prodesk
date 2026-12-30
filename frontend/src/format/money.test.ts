import { expect, it } from "vitest";
import { formatShekels, parseShekels, plainShekels, sumAgorot } from "./money";

it.each([
  [0, "0.00 ₪"],
  [1, "0.01 ₪"],
  [99, "0.99 ₪"],
  [100, "1.00 ₪"],
  [7500, "75.00 ₪"],
  [15000, "150.00 ₪"],
  [99_999, "999.99 ₪"],
  [100_000, "1,000.00 ₪"],
  [10_000_000, "100,000.00 ₪"],
  [123_456_789, "1,234,567.89 ₪"],
])("shows %i agorot as %s", (agorot, expected) => {
  expect(formatShekels(agorot)).toBe(expected);
});

it.each([-1, 75.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("refuses %d", (value) => {
  expect(() => formatShekels(value)).toThrow(RangeError);
});

it("adds amounts as integers", () => {
  expect(sumAgorot([])).toBe(0);
  // 0.1 + 0.2 is not 0.3 in floating point: 10 + 20 agorot is exactly 30.
  expect(formatShekels(sumAgorot([10, 20]))).toBe("0.30 ₪");
  expect(sumAgorot([10_000_000, 1, 7_499])).toBe(10_007_500);
  expect(() => sumAgorot([0.5])).toThrow(RangeError);
});

it.each([
  ["0", 0],
  ["150", 15_000],
  ["150.5", 15_050],
  ["150.05", 15_005],
  [" 75.00 ", 7_500],
  // 1.1 * 100 and 4.35 * 100 are not whole numbers in floating point.
  ["1.1", 110],
  ["4.35", 435],
  ["100000", 10_000_000],
])("reads %j as %i agorot", (text, agorot) => {
  expect(parseShekels(text)).toBe(agorot);
});

it.each(["", " ", "-1", "+1", "1.234", "1.", ".5", "1,500", "1e3", "abc", "150 ₪", "1".repeat(10)])(
  "refuses to read %j",
  (text) => {
    expect(parseShekels(text)).toBeNull();
  },
);

it.each([0, 5, 15_050, 10_000_000])("reads back what a field shows for %i", (agorot) => {
  expect(parseShekels(plainShekels(agorot))).toBe(agorot);
});
