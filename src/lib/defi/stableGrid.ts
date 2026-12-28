// Stable mode for the Auto spot grid. Pure rules; App.vue applies them. Prices are USD scaled by 1e18.
import { parseFixedDecimal } from './limitOrderMath';

export interface StableRules { buyMax: string; sellMin: string; pauseBelow: string }
export const STABLE_DEFAULTS: StableRules = { buyMax: '0.99', sellMin: '1.01', pauseBelow: '0.95' };

/** true = on by default, false = listed but experimental (off until the user turns it on). */
export const STABLE_TOKENS: Record<string, boolean> = {
  '2469acc5afa4b10cb5b5c04afb89c3a3ffd61c5da9c01e26d00951cae2a02544': true, // PUSD
  '905c7a59452f4d2bad9a5d4938dd1c3e08aa77148b34d42ec5d5b7e419216e70': true, // MUSD
  '4046913cba6b70b2214a048a3df92252849f481ffa1455ed7faf17243c36bf67': false, // MUSDv0
  'b38a33f750f84c5c169a6f23cb873e6e79605021585d4f3408789689ed87f366': false, // MUSDv1
};
/** Staked MUSD earns yield, so it is not pegged to $1. */
export const SMUSD_CATEGORY = 'a32fbab0c6524dc7bd4195dcd6056c741c0e2ad1f8d7c3a55afa8cf1d70e9cfe';

const usd = (text: string) => parseFixedDecimal(text, 18);

/** Returns the rules only when they are valid: 0 < pause < buy < sell. */
export function parseStableRules(value: unknown): StableRules | undefined {
  const r = value as Partial<StableRules> | undefined;
  if (!r) return undefined;
  try {
    const rules = { buyMax: String(r.buyMax), sellMin: String(r.sellMin), pauseBelow: String(r.pauseBelow) };
    const pause = usd(rules.pauseBelow), buy = usd(rules.buyMax), sell = usd(rules.sellMin);
    return pause > 0n && pause < buy && buy < sell ? rules : undefined;
  } catch {
    return undefined;
  }
}

/** Level triggers clamped so the worst fill (trigger plus tolerance) never breaks the rules. */
export function stableTriggers(levels: readonly bigint[], rules: StableRules, toleranceBps: number) {
  const tol = BigInt(toleranceBps);
  const maxBuy = (usd(rules.buyMax) * 10_000n) / (10_000n + tol);
  const minSell = (usd(rules.sellMin) * 10_000n + 9_999n - tol) / (10_000n - tol);
  return {
    buy: levels.map((level) => (level < maxBuy ? level : maxBuy)),
    sell: levels.map((level) => (level > minSell ? level : minSell)),
  };
}

export function stableBuyState(priceUsdScaled: bigint, rules: StableRules): 'paused' | 'wait' | 'buy' {
  if (priceUsdScaled < usd(rules.pauseBelow)) return 'paused';
  return priceUsdScaled <= usd(rules.buyMax) ? 'buy' : 'wait';
}
