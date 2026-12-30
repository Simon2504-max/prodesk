import { expect, it } from "vitest";
import { checkAccountName, checkEmail, checkNewPassword, checkPassword } from "./validation";

it.each([
  [9, "passwordTooShort"],
  [10, null],
  [128, null],
  [129, "passwordTooLong"],
])("checks a new password of %i characters", (length, problem) => {
  expect(checkNewPassword("x".repeat(length))).toBe(problem);
  expect(checkNewPassword("🙂".repeat(length))).toBe(problem);
});

it("accepts a short password at login, but not an empty one", () => {
  expect(checkPassword("short")).toBeNull();
  expect(checkPassword("")).toBe("passwordRequired");
  expect(checkPassword("x".repeat(129))).toBe("passwordTooLong");
});

it.each(["demo@example.com", " demo+1@mail.example.co.il "])("accepts the email %j", (value) => {
  expect(checkEmail(value)).toBeNull();
});

it.each(["", "demo", "demo@", "@example.com", "demo@example", "a b@example.com", "a@b..com"])(
  "refuses the email %j",
  (value) => {
    expect(checkEmail(value)).toBe("emailInvalid");
  },
);

it("checks the account name without its outer spaces", () => {
  expect(checkAccountName("   ")).toBe("accountNameRequired");
  expect(checkAccountName(` ${"x".repeat(200)} `)).toBeNull();
  expect(checkAccountName("x".repeat(201))).toBe("accountNameTooLong");
});
