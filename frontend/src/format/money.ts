const AGOROT_PER_SHEKEL = 100;

/**
 * Show an amount in shekels: 7500 gives "75.00 ₪". Amounts are integer agorot everywhere
 * else; both divisions below are exact, so no floating-point amount ever exists.
 */
export function formatShekels(agorot: number): string {
  if (!Number.isSafeInteger(agorot) || agorot < 0) {
    throw new RangeError("An amount must be a non-negative integer number of agorot");
  }
  const cents = agorot % AGOROT_PER_SHEKEL;
  const shekels = (agorot - cents) / AGOROT_PER_SHEKEL;
  const grouped = String(shekels).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${grouped}.${String(cents).padStart(2, "0")} ₪`;
}
