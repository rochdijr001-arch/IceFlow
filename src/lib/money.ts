// Tunisian dinar arithmetic. Amounts are summed as integer millimes (1 DT = 1000 millimes), so
// totals match the database (numeric(12,3)) instead of drifting with binary floating point.

/** Dinars → integer millimes (rounded half away from zero). */
export const toMillimes = (dt: number) => Math.sign(dt) * Math.round(Math.abs(dt) * 1000);

/** Integer millimes → dinars. */
export const fromMillimes = (m: number) => m / 1000;

/** Exact sum of dinar amounts. */
export function sumMoney(values: Iterable<number>): number {
  let m = 0;
  for (const v of values) m += toMillimes(v || 0);
  return fromMillimes(m);
}

/** Exact sum of a field over rows: sumBy(ventes, (v) => v.total). */
export const sumBy = <T>(rows: readonly T[], pick: (row: T) => number) => sumMoney(rows.map(pick));

/**
 * Parses an amount typed by a user (dot or comma decimal separator) to dinars rounded to the
 * millime; null when the text is not a valid non-negative amount.
 */
export function parseMoney(text: string): number | null {
  const s = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;
  return fromMillimes(toMillimes(Number(s)));
}
