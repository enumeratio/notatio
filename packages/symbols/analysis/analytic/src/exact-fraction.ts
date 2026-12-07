// Exact rationals as reduced bigint pairs, shared by the readers that must not round.

/** Largest numerator or denominator a coefficient or frequency may reach. */
export const MAX_PART = 10n ** 12n;

export type Frac = readonly [bigint, bigint]; // reduced, denominator > 0

export const gcd = (a: bigint, b: bigint): bigint => {
  [a, b] = [a < 0n ? -a : a, b < 0n ? -b : b];
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
export const lcm = (a: bigint, b: bigint): bigint => (a / gcd(a, b)) * b;
export const frac = (n: bigint, d: bigint): Frac => {
  const g = gcd(n, d) || 1n;
  const s = d < 0n ? -1n : 1n;
  return [(s * n) / g, (s * d) / g];
};
export const add = (a: Frac, b: Frac): Frac => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
export const mul = (a: Frac, b: Frac): Frac => frac(a[0] * b[0], a[1] * b[1]);
export const neg = (a: Frac): Frac => [-a[0], a[1]];
export const isZero = (a: Frac): boolean => a[0] === 0n;
export const tooBig = (a: Frac): boolean => a[0] > MAX_PART || a[0] < -MAX_PART || a[1] > MAX_PART;
export const HALF: Frac = [1n, 2n];

/** A double as a fraction with a small denominator, or `undefined`. */
export function fracOf(v: number): Frac | undefined {
  if (!Number.isFinite(v)) return undefined;
  for (let d = 1; d <= 1000; d++) {
    const n = Math.round(v * d);
    if (Math.abs(n / d - v) <= 1e-12 * Math.max(1, Math.abs(v))) return frac(BigInt(n), BigInt(d));
  }
  return undefined;
}
