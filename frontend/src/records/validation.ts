import { checkEmail, countCharacters, type Problem } from "../auth/validation";
import { parseShekels } from "../format/money";

// These limits mirror the API (backend/app/schemas.py), which stays the authority.
const NAME_MAX = 100;
const NOTE_MAX = 500;
export const PRICE_MAX_AGOROT = 10_000_000;
const PHONE = /^[0-9 +\-()]{1,30}$/;

export function checkName(value: string): Problem {
  const length = countCharacters(value.trim());
  if (length === 0) return "nameRequired";
  return length > NAME_MAX ? "nameTooLong" : null;
}

export function checkPhone(value: string): Problem {
  const phone = value.trim();
  return phone === "" || PHONE.test(phone) ? null : "phoneInvalid";
}

export function checkOptionalEmail(value: string): Problem {
  return value.trim() === "" ? null : checkEmail(value);
}

export function checkNote(value: string): Problem {
  return countCharacters(value.trim()) > NOTE_MAX ? "noteTooLong" : null;
}

export function checkPrice(value: string): Problem {
  const agorot = parseShekels(value);
  if (agorot === null) return "priceInvalid";
  return agorot > PRICE_MAX_AGOROT ? "priceTooHigh" : null;
}
