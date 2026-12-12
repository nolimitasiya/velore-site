// C:\Users\Asiya\projects\dalra\lib\currency\utils.ts
import { isAllowedBrandCurrency } from "./codes";


export type Rates = Record<string, number>; // currency -> rate vs EUR

// Convert amount in `from` -> `to` using EUR as base
export function convert(amount: number, from: string, to: string, rates: Rates) {
  const f = String(from || "").toUpperCase();
  const t = String(to || "").toUpperCase();
  if (!f || !t || !Number.isFinite(amount)) return null;
  if (f === t) return amount;

  const rFrom = rates[f];
  const rTo = rates[t];

  if (
    !Number.isFinite(rFrom) ||
    !Number.isFinite(rTo) ||
    rFrom <= 0 ||
    rTo <= 0
  ) {
    return null;
  }

  const converted = (amount / rFrom) * rTo;

  return Number.isFinite(converted) ? converted : null;
}

// helper to keep conversions only within your Currency enum
export function safeCurrency(code: string): string | null {
  const c = String(code || "").trim().toUpperCase();
  return isAllowedBrandCurrency(c) ? c : null;
}

export function sumConvertedAmounts(
  amounts: readonly (number | null)[]
): number | null {
  let total = 0;

  for (const amount of amounts) {
    if (amount === null || !Number.isFinite(amount)) {
      return null;
    }

    total += amount;
  }

  return Number.isFinite(total) ? total : null;
}
