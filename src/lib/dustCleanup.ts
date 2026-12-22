// Pure helpers for the "Clean up dust" tool: find fungible CashTokens that are worth burning (to get back the
// BCH locked inside their UTXOs) or selling, without touching NFTs or tokens reserved by orders/grids.
// No wallet or network code lives here, so everything is unit-testable (tests/dustCleanup.selftest.ts).

export interface DustUtxo {
  satoshis: bigint;
  token?: { category: string; amount: bigint; nft?: unknown };
}

/** Approximate size of one P2PKH input, and of the transaction frame plus one change output, in bytes. */
export const DUST_INPUT_BYTES = 148n;
export const DUST_TX_OVERHEAD_BYTES = 44n;
/** Fee rate used for the estimate (sat/byte). Real fee is what the wallet pays; this only decides what to suggest. */
export const DUST_FEE_RATE_SATS_PER_BYTE = 1n;
/** Never suggest selling a token worth less than this many sats: the swap's own fee and minimum output eat it. */
export const DUST_SELL_MIN_VALUE_SATS = 3_000n;

export type DustAdvice = 'burn' | 'sell' | 'keep' | 'skip';

export interface DustCandidate {
  category: string;
  /** Fungible amount that a burn would destroy (raw units). */
  burnAmount: bigint;
  utxoCount: number;
  /** BCH currently sitting inside this token's UTXOs. */
  lockedSats: bigint;
  /** Estimated miner fee to burn it. */
  feeSats: bigint;
  /** BCH expected back after the fee (can be <= 0). */
  netSats: bigint;
  /** Market value in sats from the Cauldron price, or null when there is no price. */
  valueSats: bigint | null;
  advice: DustAdvice;
  /** Why the advice is 'skip' or 'keep'. */
  reason?: string;
}

export interface DustInput {
  utxos: ReadonlyArray<DustUtxo>;
  /** Cauldron price in sats per smallest token unit, by category. Missing or null = unpriced. */
  priceSatsPerUnit: Readonly<Record<string, number | null | undefined>>;
  /** Raw token amount held by open orders/grids, by category. */
  lockedAmounts: Readonly<Record<string, bigint | undefined>>;
}

export function burnFeeEstimateSats(utxoCount: number): bigint {
  return (DUST_INPUT_BYTES * BigInt(utxoCount) + DUST_TX_OVERHEAD_BYTES) * DUST_FEE_RATE_SATS_PER_BYTE;
}

function tokenValueSats(amount: bigint, price: number | null | undefined): bigint | null {
  if (price === null || price === undefined || !Number.isFinite(price) || price < 0) return null;
  const value = Number(amount) * price;
  if (!Number.isFinite(value)) return null;
  return BigInt(Math.floor(value));
}

export function findDustCandidates(input: DustInput): DustCandidate[] {
  const byCategory = new Map<string, DustUtxo[]>();
  for (const utxo of input.utxos) {
    if (!utxo.token) continue;
    const list = byCategory.get(utxo.token.category) ?? [];
    list.push(utxo);
    byCategory.set(utxo.token.category, list);
  }

  const candidates: DustCandidate[] = [];
  for (const [category, utxos] of byCategory) {
    const fungibleOnly = utxos.filter((utxo) => utxo.token && !utxo.token.nft && utxo.token.amount > 0n);
    const hasNft = utxos.some((utxo) => utxo.token?.nft);
    if (fungibleOnly.length === 0) continue; // an NFT-only category has nothing fungible to clean up

    const burnAmount = fungibleOnly.reduce((sum, utxo) => sum + (utxo.token?.amount ?? 0n), 0n);
    const lockedSats = fungibleOnly.reduce((sum, utxo) => sum + utxo.satoshis, 0n);
    const feeSats = burnFeeEstimateSats(fungibleOnly.length);
    const netSats = lockedSats - feeSats;
    const valueSats = tokenValueSats(burnAmount, input.priceSatsPerUnit[category]);
    const reserved = input.lockedAmounts[category.toLowerCase()] ?? input.lockedAmounts[category] ?? 0n;

    const base = { category, burnAmount, utxoCount: fungibleOnly.length, lockedSats, feeSats, netSats, valueSats };
    if (reserved > 0n) {
      candidates.push({ ...base, advice: 'skip', reason: 'Part of this balance is reserved by an open order or grid' });
    } else if (hasNft) {
      candidates.push({ ...base, advice: 'skip', reason: 'This collection also holds NFTs, so it is left alone' });
    } else if (valueSats !== null && valueSats >= DUST_SELL_MIN_VALUE_SATS && valueSats >= netSats * 3n) {
      candidates.push({ ...base, advice: 'sell' });
    } else if (netSats <= 0n) {
      candidates.push({ ...base, advice: 'keep', reason: 'The network fee would be more than the BCH it frees' });
    } else {
      candidates.push({ ...base, advice: 'burn' });
    }
  }

  // Most BCH back first, then biggest market value.
  return candidates.sort((a, b) => {
    if (a.netSats !== b.netSats) return a.netSats > b.netSats ? -1 : 1;
    const av = a.valueSats ?? -1n;
    const bv = b.valueSats ?? -1n;
    return av === bv ? 0 : av > bv ? -1 : 1;
  });
}

export function summariseDustSelection(candidates: ReadonlyArray<DustCandidate>, selected: ReadonlySet<string>): {
  count: number;
  netSats: bigint;
  valueSats: bigint;
  unpricedCount: number;
} {
  let netSats = 0n;
  let valueSats = 0n;
  let count = 0;
  let unpricedCount = 0;
  for (const candidate of candidates) {
    if (!selected.has(candidate.category) || candidate.advice === 'skip') continue;
    count++;
    netSats += candidate.netSats;
    if (candidate.valueSats === null) unpricedCount++;
    else valueSats += candidate.valueSats;
  }
  return { count, netSats, valueSats, unpricedCount };
}
