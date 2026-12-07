// U(a, b, z) exactly, for integers a, b, z where it is a finite sum (a rational number):
//   a ≤ 0:      U(−m, b, z) = (−1)^m (b)_m M(−m, b, z)                 (DLMF 13.2.7, b ≥ 1)
//   1 ≤ a ≤ b−1: U(a, n+1, z) = 1/Γ(a) Σ_{k=1}^{n} (k−1)! (1−a+k)_{n−k}/(n−k)! z^{−k}   (DLMF 13.2.9, n = b−1,
//                where 1/Γ(a−n) = 0 drops the logarithmic series)
//   b ≤ 0:      U(a, b, z) = z^{1−b} U(a−b+1, 2−b, z)                  (DLMF 13.2.12)
// Any other integers give a logarithm (a > b−1) and are left to the numeric kernel.

type Rat = readonly [bigint, bigint];

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};

const rat = (n: bigint, d: bigint = 1n): Rat => {
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1n;
  return [n / g, d / g];
};
const radd = (x: Rat, y: Rat): Rat => rat(x[0] * y[1] + y[0] * x[1], x[1] * y[1]);
const rmul = (x: Rat, y: Rat): Rat => rat(x[0] * y[0], x[1] * y[1]);
const rdiv = (x: Rat, y: Rat): Rat => rat(x[0] * y[1], x[1] * y[0]);

const factorial = (n: bigint): bigint => (n <= 1n ? 1n : n * factorial(n - 1n));

/** The order of the sum is a, b: past this the exact value is huge and the numeric kernel answers instead. */
const MAX_ORDER = 200n;

/** U(a, b, z) as [numerator, denominator], or `undefined` where the value is not a finite sum. */
export function exactTricomiU(a: bigint, b: bigint, z: bigint): Rat | undefined {
  if (z === 0n || a > MAX_ORDER || a < -MAX_ORDER || b > MAX_ORDER || b < -MAX_ORDER) return undefined;
  if (b <= 0n) {
    const inner = exactTricomiU(a - b + 1n, 2n - b, z);
    return inner === undefined ? undefined : rmul(inner, rat(z ** BigInt(1n - b)));
  }
  const n = b - 1n;
  if (a <= 0n) {
    const m = -a;
    // (−1)^m (b)_m Σ_{k≤m} (−m)_k/((b)_k k!) z^k
    let term: Rat = rat(1n);
    let sum: Rat = rat(1n);
    let pochhammer = 1n;
    for (let k = 0n; k < m; k++) {
      term = rdiv(rmul(rmul(term, rat(-m + k)), rat(z)), rat((b + k) * (k + 1n)));
      sum = radd(sum, term);
      pochhammer *= b + k;
    }
    return rmul(sum, rat(m % 2n === 0n ? pochhammer : -pochhammer));
  }
  if (a > n) return undefined;
  let sum: Rat = rat(0n);
  for (let k = 1n; k <= n; k++) {
    let coefficient = factorial(k - 1n);
    for (let j = 0n; j < n - k; j++) coefficient *= 1n - a + k + j;
    sum = radd(sum, rat(coefficient, factorial(n - k) * z ** k));
  }
  return rdiv(sum, rat(factorial(a - 1n)));
}
