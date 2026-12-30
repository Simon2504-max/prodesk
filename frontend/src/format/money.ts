const AGOROT_PER_SHEKEL = 100;

/** An amount in shekels without grouping or sign, as typed in a field: 150000 gives "1500.00". */
export function plainShekels(agorot: number): string {
  if (!Number.isSafeInteger(agorot) || agorot < 0) {
    throw new RangeError("An amount must be a non-negative integer number of agorot");
  }
  const cents = agorot % AGOROT_PER_SHEKEL;
  // Exact: the remainder was taken off first, so no floating-point amount ever exists.
  const shekels = (agorot - cents) / AGOROT_PER_SHEKEL;
  return `${shekels}.${String(cents).padStart(2, "0")}`;
}

/** Show an amount in shekels: 7500 gives "75.00 ₪". Amounts are integer agorot elsewhere. */
export function formatShekels(agorot: number): string {
  return `${plainShekels(agorot).replace(/\B(?=(\d{3})+\.)/g, ",")} ₪`;
}

/** Add amounts, as integers from start to end. */
export function sumAgorot(amounts: number[]): number {
  const total = amounts.reduce((sum, agorot) => sum + agorot, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError("Amounts must be integers of agorot");
  return total;
}

/**
 * Read an amount typed in shekels: "150.5" gives 15050. Null when it is not a plain amount
 * with at most two decimals. The two parts are read as integers, never as a decimal number.
 */
export function parseShekels(text: string): number | null {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, shekels = "", cents = ""] = match;
  return Number(shekels) * AGOROT_PER_SHEKEL + Number(cents.padEnd(2, "0"));
}
