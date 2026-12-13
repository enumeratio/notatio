"""Collect mpmath's zeta(s, a) on a 100-digit grid of real s next to 1, 0 and the trivial zeros -2n.

Writes tests/zeta-near-integer-grid.mpmath.json: each row is an exact decimal s and a (strings) and
mpmath's value at 250 working digits, written to 110. a = 1 is the Riemann zeta; the other a's
exercise HurwitzZeta.

The points are s = m -/+ 10^-k for m = 1, 0, -1, -2, -4, ..., -20 and k = 3, 6, 10, 16, 20, 30, 50,
90 at a = 1; and at a = 1/4, 1/2, 3 and 7/3 for m = 1, 0, -2 and -10.

Run: python3 -I packages/ce-patches/scripts/collect-zeta-near-integer-grid-mpmath.py (mpmath 1.3).
"""

import json
import pathlib

from mpmath import mp, mpf, nstr, zeta

mp.dps = 250
OUT = pathlib.Path(__file__).resolve().parent.parent / "tests" / "zeta-near-integer-grid.mpmath.json"

BASES = [1, 0, -1] + [-2 * n for n in range(1, 11)]
K_VALUES = [3, 6, 10, 16, 20, 30, 50, 90]
# (decimal text, numerator, denominator)
SHIFTS = [("0.25", 1, 4), ("0.5", 1, 2), ("3", 3, 1), ("2.3333333333333333333333333333333333", 7, 3)]
SHIFT_BASES = [1, 0, -2, -10]

rows = []


def add(s_text: str, s: mpf, a_text: str, a: mpf) -> None:
    value = zeta(s, a)
    rows.append({"s": s_text, "a": a_text, "value": nstr(value, 110)})


for base in BASES:
    for k in K_VALUES:
        for sign in (1, -1):
            numerator = base * 10**k + sign
            add(f"{numerator}e-{k}", mpf(numerator) / mpf(10) ** k, "1", mpf(1))

for base in SHIFT_BASES:
    for k in (6, 20, 50):
        for sign in (1, -1):
            numerator = base * 10**k + sign
            for text, num, den in SHIFTS:
                # the text is exact for 1/4, 1/2 and 3; 7/3 is the decimal as written, not the fraction
                a = mpf(text)
                add(f"{numerator}e-{k}", mpf(numerator) / mpf(10) ** k, text, a)

OUT.write_text(json.dumps(rows, indent=0) + "\n")
print(len(rows), "rows")
