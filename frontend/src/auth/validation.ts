import type { Dictionary } from "../i18n";

// These limits mirror the API (backend/app/schemas.py), which stays the authority.
const ACCOUNT_NAME_MAX = 200;
const PASSWORD_MIN = 10;
const PASSWORD_MAX = 128;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** A key of the dictionary, or null when the value is accepted. */
export type Problem = keyof Dictionary["validation"] | null;

/** Count characters as the API does: an emoji is one, although its JavaScript length is 2. */
export function countCharacters(value: string): number {
  return Array.from(value).length;
}

export function checkAccountName(value: string): Problem {
  const length = countCharacters(value.trim());
  if (length === 0) return "accountNameRequired";
  return length > ACCOUNT_NAME_MAX ? "accountNameTooLong" : null;
}

export function checkEmail(value: string): Problem {
  return EMAIL.test(value.trim()) ? null : "emailInvalid";
}

export function checkNewPassword(value: string): Problem {
  if (countCharacters(value) < PASSWORD_MIN) return "passwordTooShort";
  return checkPassword(value);
}

/** At login a short password is simply a wrong password. */
export function checkPassword(value: string): Problem {
  if (value === "") return "passwordRequired";
  return countCharacters(value) > PASSWORD_MAX ? "passwordTooLong" : null;
}
