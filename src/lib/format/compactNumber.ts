// One shared way to show prices and token amounts in lists and cards.
//
// Goals: never wrap onto a second line, always the same look, never hide that a value is tiny.
//  - Prices keep 4 significant digits. Long runs of leading zeros collapse into the usual subscript
//    notation: 0.000000184533 -> 0.0₆1845 (six zeros after the decimal point).
//  - Token amounts keep 2 decimals once they pass 1,000 and switch to K-free M/B/T suffixes from a
//    million: 98068.26095694 -> 98068.26, 2345678.9 -> 2.34M.
//  - Values are truncated, never rounded up, so a displayed amount is never more than what exists.
// Use these for display only. Inputs, math and detail rows that need the exact value keep full precision.

/**
 * Adds comma thousands separators to the whole-number part of a plain decimal string, for display only:
 * 282223004 -> 282,223,004 and -1234567.891 -> -1,234,567.891. The decimal point stays a dot (the same
 * format the amount inputs accept), and the fraction is never touched. Text that does not start with a
 * plain number, such as "<0.01", is returned as is.
 */
export function groupThousands(text: string): string {
  const match = /^([+-]?)(\d+)(.*)$/.exec(text);
  if (!match) return text;
  const [, sign, whole, rest] = match;
  return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${rest}`;
}

const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
/** From this many leading zeros after the decimal point, collapse them into a subscript count. */
export const SUBSCRIPT_MIN_ZEROS = 5;
export const PRICE_SIGNIFICANT_DIGITS = 4;

function toSubscript(count: number): string {
  return String(count)
    .split('')
    .map((digit) => SUBSCRIPT_DIGITS[Number(digit)])
    .join('');
}

/** Compacts a plain non-negative decimal string such as "0.000000001031050913". Other input is returned as is. */
export function compactDecimalText(text: string, significantDigits = PRICE_SIGNIFICANT_DIGITS): string {
  const clean = text.trim();
  if (!/^\d+(\.\d*)?$/.test(clean)) return text;
  const [rawWhole, fraction = ''] = clean.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '');

  if (whole !== '0') {
    // 1 or more: at least 2 decimals, fewer once the whole part already uses the significant digits.
    const decimals = Math.max(2, significantDigits - whole.length);
    const kept = fraction.slice(0, decimals).replace(/0+$/, '');
    return kept ? `${whole}.${kept}` : whole;
  }

  const zeros = fraction.search(/[1-9]/);
  if (zeros < 0) return '0';
  const digits = fraction.slice(zeros, zeros + significantDigits).replace(/0+$/, '');
  return zeros >= SUBSCRIPT_MIN_ZEROS
    ? `0.0${toSubscript(zeros)}${digits}`
    : `0.${'0'.repeat(zeros)}${digits}`;
}

/** Plain decimal text for a positive number, rounded to 10 significant digits so float noise (0.8529999…) is gone. */
function numberToPlainDecimal(value: number): string {
  const [mantissa, exponentText] = value.toExponential(9).split('e');
  const digits = mantissa.replace('.', '');
  const exponent = Number(exponentText);
  if (exponent >= 0) {
    const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, '0');
    return `${whole}.${digits.slice(exponent + 1)}`;
  }
  return `0.${'0'.repeat(-exponent - 1)}${digits}`;
}

/** Price decimal places chosen by the user. 'auto' keeps the compact significant-digit style above. */
export type PriceDecimals = 'auto' | 2 | 4 | 8;

/**
 * Plain non-negative decimal string with exactly `decimals` places, truncated (never rounded up).
 * A non-zero value that would show as all zeros becomes "<0.01" style so tiny prices are never hidden.
 * 'auto' falls back to compactDecimalText. Other input is returned as is.
 */
export function formatPriceDecimalText(text: string, decimals: PriceDecimals = 'auto'): string {
  if (decimals === 'auto') return compactDecimalText(text);
  const clean = text.trim();
  if (!/^\d+(\.\d*)?$/.test(clean)) return text;
  const [rawWhole, fraction = ''] = clean.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '');
  const kept = fraction.slice(0, decimals).padEnd(decimals, '0');
  if (whole === '0' && !/[1-9]/.test(kept) && /[1-9]/.test(fraction)) {
    return `<0.${'0'.repeat(decimals - 1)}1`;
  }
  return `${whole}.${kept}`;
}

/** USD price such as 0.000000184533 -> $0.0₆1845, or fixed places such as $0.99 / $0.9973 / $0.99730000. */
export function formatCompactUsdPrice(value: number | null, decimals: PriceDecimals = 'auto'): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  if (value <= 0) return decimals === 'auto' ? '$0' : `$${formatPriceDecimalText('0', decimals)}`;
  const text = formatPriceDecimalText(numberToPlainDecimal(value), decimals);
  if (text.startsWith('<')) return `<$${text.slice(1)}`;
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return `$${fraction === undefined ? grouped : `${grouped}.${fraction}`}`;
}

const SUFFIXES: Array<{ divisor: bigint; suffix: string }> = [
  { divisor: 1_000_000_000_000n, suffix: 'T' },
  { divisor: 1_000_000_000n, suffix: 'B' },
  { divisor: 1_000_000n, suffix: 'M' },
];

/** Token amount from its raw on-chain integer, shortened for lists. */
export function formatCompactTokenAmount(amount: bigint, decimals: number): string {
  if (amount <= 0n) return '0';
  const places = Math.max(0, decimals);
  const scale = 10n ** BigInt(places);
  const whole = amount / scale;
  const fraction = places > 0 ? (amount % scale).toString().padStart(places, '0') : '';

  for (const { divisor, suffix } of SUFFIXES) {
    if (whole >= divisor) {
      const hundredths = (whole * 100n) / divisor; // truncated to 2 decimals
      const text = `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, '0')}`.replace(/\.?0+$/, '');
      return `${text}${suffix}`;
    }
  }
  return groupThousands(compactDecimalText(fraction ? `${whole}.${fraction}` : whole.toString()));
}
