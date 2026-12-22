// Turns one wallet history entry into one Activity row: what kind of transaction it was, the net BCH
// change, and the net change of every token it touched.

export type ActivityKind = 'sent' | 'received' | 'swapped' | 'combined';

export type ActivityTokenChange = {
  category: string;
  amount: bigint;
  nftAmount: bigint;
};

export type ConsolidatedTx = {
  kind: ActivityKind;
  sats: bigint;
  /** Outgoing changes first, then incoming. */
  tokens: ActivityTokenChange[];
};

// Fees and the dust that travels with tokens stay below this, so BCH moving the other way by more
// than this counts as the other side of a trade.
export const TRADE_MIN_SATS = 5_000n;

const signOf = (change: ActivityTokenChange): bigint => (change.amount !== 0n ? change.amount : change.nftAmount);

export function consolidateTx(item: { valueChange?: number; tokenAmountChanges?: ActivityTokenChange[] }): ConsolidatedTx | null {
  const rawSats = Math.trunc(item.valueChange ?? 0);
  const sats = Number.isFinite(rawSats) ? BigInt(rawSats) : 0n;
  const tokens = (item.tokenAmountChanges ?? [])
    .filter((change) => signOf(change) !== 0n)
    .sort((a, b) => Number(signOf(a) > 0n) - Number(signOf(b) > 0n));
  if (sats === 0n && tokens.length === 0) return null;

  const out = tokens.some((change) => signOf(change) < 0n);
  const inn = tokens.some((change) => signOf(change) > 0n);
  let kind: ActivityKind;
  if (out && inn) kind = 'combined';
  else if (out) kind = sats >= TRADE_MIN_SATS ? 'swapped' : 'sent';
  else if (inn) kind = sats <= -TRADE_MIN_SATS ? 'swapped' : 'received';
  else kind = sats < 0n ? 'sent' : 'received';
  return { kind, sats, tokens };
}
