import { expect, it } from "vitest";
import { checkName, checkNote, checkOptionalEmail, checkPhone, checkPrice } from "./validation";

it.each([
  ["", "nameRequired"],
  ["   ", "nameRequired"],
  ["Dana Demo", null],
  ["x".repeat(100), null],
  ["🎵".repeat(100), null],
  ["x".repeat(101), "nameTooLong"],
])("checks the name %j", (value, problem) => {
  expect(checkName(value)).toBe(problem);
});

it.each([
  ["", null],
  [" +972 (50) 000-0000 ", null],
  ["0".repeat(30), null],
  ["0".repeat(31), "phoneInvalid"],
  ["050x", "phoneInvalid"],
])("checks the phone %j", (value, problem) => {
  expect(checkPhone(value)).toBe(problem);
});

it.each([
  ["", null],
  ["dana@example.com", null],
  ["dana@", "emailInvalid"],
])("checks the optional email %j", (value, problem) => {
  expect(checkOptionalEmail(value)).toBe(problem);
});

it("limits the note", () => {
  expect(checkNote("")).toBeNull();
  expect(checkNote("x".repeat(500))).toBeNull();
  expect(checkNote("x".repeat(501))).toBe("noteTooLong");
});

it.each([
  ["", "priceInvalid"],
  ["abc", "priceInvalid"],
  ["0", null],
  ["100000", null],
  ["100000.01", "priceTooHigh"],
])("checks the price %j", (value, problem) => {
  expect(checkPrice(value)).toBe(problem);
});
