import { expect, it } from "vitest";
import { formatShekels } from "./money";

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
