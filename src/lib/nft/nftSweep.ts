// Pure helpers for finding and sweeping NFTs during "Scan for missing funds" / "Consolidate".
// No wallet or network code lives here, so everything is unit-testable (tests/nftSweep.selftest.ts).

import type { NftCapability, NftHolding } from './nftUtils';

export interface ScanNftCategorySummary {
  category: string;
  count: number;
  mintingCount: number;
  mutableCount: number;
}

/** One line per collection: how many NFTs, and how many of them are minting / mutable. */
export function summarizeNftsByCategory(holdings: ReadonlyArray<NftHolding>): ScanNftCategorySummary[] {
  const groups = new Map<string, ScanNftCategorySummary>();
  for (const holding of holdings) {
    const group = groups.get(holding.category) ?? { category: holding.category, count: 0, mintingCount: 0, mutableCount: 0 };
    group.count += 1;
    if (holding.capability === 'minting') group.mintingCount += 1;
    if (holding.capability === 'mutable') group.mutableCount += 1;
    groups.set(holding.category, group);
  }
  return [...groups.values()].sort((a, b) => b.mintingCount - a.mintingCount || b.count - a.count || a.category.localeCompare(b.category));
}

export function totalNftCount(groups: ReadonlyArray<Pick<ScanNftCategorySummary, 'count'>>): number {
  return groups.reduce((sum, group) => sum + group.count, 0);
}

export function nftGroupsHaveMinting(groups: ReadonlyArray<Pick<ScanNftCategorySummary, 'mintingCount'>>): boolean {
  return groups.some((group) => group.mintingCount > 0);
}

/** "3 × Ape, 1 × Ticket (minting)". `nameOf` supplies the display name for a category. */
export function formatNftGroups(
  groups: ReadonlyArray<ScanNftCategorySummary>,
  nameOf: (category: string) => string = (category) => `${category.slice(0, 8)}…`,
): string {
  if (groups.length === 0) return 'none';
  return groups
    .map((group) => {
      const flags = [
        group.mintingCount > 0 ? `${group.mintingCount > 1 ? `${group.mintingCount} ` : ''}minting` : '',
        group.mutableCount > 0 ? `${group.mutableCount > 1 ? `${group.mutableCount} ` : ''}mutable` : '',
      ].filter(Boolean);
      return `${group.count} × ${nameOf(group.category)}${flags.length ? ` (${flags.join(', ')})` : ''}`;
    })
    .join(', ');
}

/** What to hand to mainnet-js' TokenSendRequest for one NFT. Its fungible amount rides along. */
export interface NftSendSpec {
  category: string;
  amount: bigint;
  nft: { capability: NftCapability; commitment: string };
}

export function nftSendSpec(holding: NftHolding): NftSendSpec {
  return {
    category: holding.category,
    amount: holding.tokenAmount,
    nft: { capability: holding.capability, commitment: holding.commitment },
  };
}

/**
 * Order NFTs for sweeping: minting first (so the most valuable thing moves while the path still has
 * the most BCH to pay fees), then mutable, then immutable. Stable otherwise.
 */
export function orderNftsForSweep(holdings: ReadonlyArray<NftHolding>): NftHolding[] {
  const rank: Record<NftCapability, number> = { minting: 0, mutable: 1, none: 2 };
  return [...holdings].sort((a, b) => rank[a.capability] - rank[b.capability] || a.id.localeCompare(b.id));
}

// --- fee top-up -----------------------------------------------------------------------------------

/** Legacy fungible-only rule: if the whole path holds less than this, top it up first. */
export const TOKEN_FEE_SAFE_THRESHOLD_SATS = 2000n;
export const TOKEN_FEE_TOPUP_SATS = 1500n;
/** Plain BCH budgeted per NFT transaction (network fee plus slack). */
export const NFT_SEND_FEE_BUDGET_SATS = 700n;
const NFT_TOPUP_SLACK_SATS = 500n;

type UtxoLike = { satoshis: bigint; token?: unknown };

/**
 * How much plain BCH to send to a source path before sweeping tokens off it (0n = none needed).
 *
 * Fungible-only paths keep the original rule. When NFTs are involved, the dust locked inside the token
 * UTXOs can't pay fees (each send needs its own), so the check is on plain BCH, scaled by the number of
 * transactions the sweep will make. Any surplus is swept back by the final BCH sweep.
 */
export function sweepFeeTopUp(utxos: ReadonlyArray<UtxoLike>, nftCount: number, otherSendCount: number): bigint {
  if (nftCount <= 0) {
    if (otherSendCount <= 0) return 0n;
    const total = utxos.reduce((sum, utxo) => sum + utxo.satoshis, 0n);
    return total < TOKEN_FEE_SAFE_THRESHOLD_SATS ? TOKEN_FEE_TOPUP_SATS : 0n;
  }
  const plain = utxos.filter((utxo) => utxo.token === undefined).reduce((sum, utxo) => sum + utxo.satoshis, 0n);
  const needed = NFT_SEND_FEE_BUDGET_SATS * BigInt(nftCount + otherSendCount);
  return plain < needed ? needed - plain + NFT_TOPUP_SLACK_SATS : 0n;
}

export function isMempoolConflictMessage(message: string): boolean {
  return message.includes('txn-mempool-conflict') || message.includes('code 18');
}

// --- reporting ------------------------------------------------------------------------------------

export interface MovedNftGroup extends ScanNftCategorySummary {
  displayName: string;
}

/** Adds one successfully moved NFT to a running per-collection tally. */
export function tallyMovedNft(moved: MovedNftGroup[], holding: NftHolding, displayName: string): MovedNftGroup[] {
  const existing = moved.find((group) => group.category === holding.category);
  if (existing) {
    existing.count += 1;
    if (holding.capability === 'minting') existing.mintingCount += 1;
    if (holding.capability === 'mutable') existing.mutableCount += 1;
    return moved;
  }
  moved.push({
    category: holding.category,
    displayName,
    count: 1,
    mintingCount: holding.capability === 'minting' ? 1 : 0,
    mutableCount: holding.capability === 'mutable' ? 1 : 0,
  });
  return moved;
}

/** Live fungible totals per category, from fresh UTXOs (used after NFTs have moved their attached amounts). */
export function fungibleTotalsFromUtxos(utxos: ReadonlyArray<{ token?: { category?: string; amount?: bigint } }>): Record<string, bigint> {
  const totals: Record<string, bigint> = {};
  for (const utxo of utxos) {
    const category = utxo.token?.category;
    const amount = utxo.token?.amount;
    if (!category || typeof amount !== 'bigint' || amount <= 0n) continue;
    totals[category] = (totals[category] ?? 0n) + amount;
  }
  return totals;
}
