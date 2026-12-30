import { countCharacters, type Problem } from "../auth/validation";
import { isDate, today } from "../format/datetime";
import { parseShekels } from "../format/money";
import { PRICE_MAX_AGOROT } from "./validation";

// These limits mirror the API (backend/app/schemas.py and charges.py), which stays the authority.
const DESCRIPTION_MAX = 200;
const METHOD_MAX = 30;
const PAYMENT_NOTE_MAX = 200;

export function checkDescription(value: string): Problem {
  const length = countCharacters(value.trim());
  if (length === 0) return "descriptionRequired";
  return length > DESCRIPTION_MAX ? "descriptionTooLong" : null;
}

/** Unlike a price, an amount cannot be zero. A charge cannot go below what is paid. */
export function checkAmount(value: string, paidAgorot = 0): Problem {
  const agorot = parseShekels(value);
  if (agorot === null) return "amountInvalid";
  if (agorot === 0) return "amountTooLow";
  if (agorot > PRICE_MAX_AGOROT) return "amountTooHigh";
  return agorot < paidAgorot ? "amountBelowPaid" : null;
}

export function checkOptionalDate(value: string): Problem {
  return value === "" || isDate(value) ? null : "dateInvalid";
}

/** Both days are required. Days written 2027-01-03 sort like text. */
export function checkChargePeriod(start: string, end: string) {
  const problems: Record<"start" | "end", Problem> = {
    start: isDate(start) ? null : "dateInvalid",
    end: isDate(end) ? null : "dateInvalid",
  };
  if (!problems.start && !problems.end && end < start) problems.end = "periodReversed";
  return problems;
}

/**
 * Today in Israel at the latest. The API accepts up to tomorrow in UTC, which is never
 * earlier, so it cannot refuse a date accepted here.
 */
export function checkPaidOn(value: string): Problem {
  if (!isDate(value)) return "dateInvalid";
  return value > today() ? "paidOnInFuture" : null;
}

export function checkMethod(value: string): Problem {
  return countCharacters(value.trim()) > METHOD_MAX ? "methodTooLong" : null;
}

export function checkPaymentNote(value: string): Problem {
  return countCharacters(value.trim()) > PAYMENT_NOTE_MAX ? "paymentNoteTooLong" : null;
}
