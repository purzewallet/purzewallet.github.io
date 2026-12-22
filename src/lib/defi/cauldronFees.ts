// Fees a Cauldron pool has earned, worked out from the pool's own transaction history.
//
// A Cauldron pool keeps no separate fee bucket. Every trade takes 0.3% of the amount the trader puts
// in (the same rule as calcTradeFee in @cashlab/cauldron) and that fee simply stays in the pool's
// reserves. So the chain never says "you earned X". It has to be replayed:
//
//  1. Find every transaction in the pool's chain, from the one that created it to the unspent output.
//  2. For each trade, the side whose reserve went UP is what the trader paid in; 0.3% of that increase
//     is the fee. Trades and owner actions are told apart by the unlocking script: a trade only pushes
//     the redeem script, an owner action also carries a signature and public key.
//  3. For each owner action (a withdrawal or a deposit) the fee pot is reduced by what was taken out,
//     fees first, so a "withdraw fees" done earlier is not counted again. Deposits change nothing.
//
// Nothing here touches the network by itself. The caller supplies a small data source.
import {
  binToHex,
  decodeTransaction,
  hash256,
  hexToBin,
  lockingBytecodeToCashAddress,
  type Transaction,
} from '@bitauth/libauth';
import { cauldronPoolLockingBytecode, cauldronRedeemScript, WITHDRAW_SHARE_DENOMINATOR, type WithdrawShare } from './cauldronWithdraw';

/** The pool contract takes 0.3% of the amount a trader pays in. Same rule as calcTradeFee in cashlab. */
export const CAULDRON_TRADE_FEE_NUM = 3n;
export const CAULDRON_TRADE_FEE_DEN = 1000n;

/** Pools with more transactions than this are summed up to here only, and flagged as partial. */
export const FEES_MAX_HISTORY_TXS = 3_000;
const FETCH_CONCURRENCY = 6;

/** What the fee replay needs from the network. The wallet's Electrum connection can provide all of it. */
export interface CauldronFeesSource {
  /** Every transaction that touched `address`, confirmed or not. */
  getHistory(address: string): Promise<Array<{ txid: string; height: number }>>;
  /** Raw bytes of one transaction. */
  getRawTransaction(txid: string): Promise<Uint8Array>;
  /** Block time (unix seconds) for a confirmed height. Optional: only used for the "opened on" date. */
  getBlockTime?(height: number): Promise<number | undefined>;
}

export interface PoolFees {
  /** Fees still in the pool: BCH side (sats) and token side. */
  feeSats: bigint;
  feeTokens: bigint;
  /** Trades the pool has had since it opened. */
  trades: number;
  /** Unix seconds the pool opened, when known. */
  openedAt?: number;
  /** False when the history was cut short (very busy pool, or a transaction could not be read). */
  complete: boolean;
}

export interface FeesPoolRef {
  txid: string;
  vout: number;
  ownerPkh: string;
  tokenId: string;
  satoshis: bigint;
  tokenAmount: bigint;
}

interface ParsedTx {
  txid: string;
  tx: Transaction;
  height: number;
}

/** The cashaddr (p2sh32) of the pool contract for an owner hash. This is what Electrum is asked about. */
export function cauldronPoolAddress(ownerPkh: string): string {
  const address = lockingBytecodeToCashAddress({ bytecode: cauldronPoolLockingBytecode(ownerPkh), prefix: 'bitcoincash' });
  if (typeof address === 'string') throw new Error(`Could not derive the pool address: ${address}`);
  return address.address;
}

function txidOf(raw: Uint8Array): string {
  return binToHex(hash256(raw).reverse());
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * True when this unlocking bytecode is the owner path (signature + public key + redeem script).
 * A trade only pushes the redeem script, so it is not much longer than the script itself.
 */
function isOwnerPath(unlocking: Uint8Array, redeemLength: number): boolean {
  return unlocking.length > redeemLength + 3;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

// Raw transactions never change once confirmed, so they are kept for the session. Reopening the
// sheet, or a pool that traded once more, then only fetches what is new.
const rawTxCache = new Map<string, Uint8Array>();

/** Test hook: forget cached transactions. */
export function clearCauldronFeesCache(): void {
  rawTxCache.clear();
}

/**
 * Replays the pool's history and returns the fees it still holds. Never throws for a partial
 * history: it returns what it could count with `complete: false`. Throws only when the pool's own
 * address history cannot be read at all.
 */
export async function loadPoolFees(source: CauldronFeesSource, pool: FeesPoolRef): Promise<PoolFees> {
  const poolLocking = cauldronPoolLockingBytecode(pool.ownerPkh);
  const redeemLength = cauldronRedeemScript(pool.ownerPkh).length;
  const category = hexToBin(pool.tokenId);
  const history = await source.getHistory(cauldronPoolAddress(pool.ownerPkh));

  let complete = true;
  let entries = history;
  if (entries.length > FEES_MAX_HISTORY_TXS) {
    complete = false;
    // Keep the newest ones: the chain is walked backwards from the unspent output.
    entries = [...entries].sort((a, b) => heightRank(b.height) - heightRank(a.height)).slice(0, FEES_MAX_HISTORY_TXS);
  }

  const parsed = new Map<string, ParsedTx>();
  await mapLimit(entries, FETCH_CONCURRENCY, async (entry) => {
    try {
      let raw = rawTxCache.get(entry.txid);
      if (!raw) {
        raw = await source.getRawTransaction(entry.txid);
        // Trust the bytes only if they hash to the id that was asked for.
        if (txidOf(raw) !== entry.txid) throw new Error('Transaction does not match its id');
        rawTxCache.set(entry.txid, raw);
      }
      const decoded = decodeTransaction(raw);
      if (typeof decoded === 'string') throw new Error(decoded);
      parsed.set(entry.txid, { txid: entry.txid, tx: decoded, height: entry.height });
    } catch {
      complete = false;
    }
  });

  const isPoolOutput = (txid: string, index: number): boolean => {
    const known = parsed.get(txid);
    const output = known?.tx.outputs[index];
    if (!output || !equalBytes(output.lockingBytecode, poolLocking)) return false;
    return !!output.token && equalBytes(output.token.category, category);
  };

  // Walk backwards from the unspent output to the transaction that created the pool.
  interface Link {
    txid: string;
    vout: number;
    /** Index of the input that spent the previous pool output; -1 for the creating transaction. */
    spendIndex: number;
  }
  const chain: Link[] = [];
  let currentTxid = pool.txid;
  let currentVout = pool.vout;
  const seen = new Set<string>();
  for (;;) {
    const key = `${currentTxid}:${currentVout}`;
    if (seen.has(key)) break; // a loop cannot happen on a real chain; never spin on bad data
    seen.add(key);
    const here = parsed.get(currentTxid);
    if (!here) {
      complete = false;
      chain.push({ txid: currentTxid, vout: currentVout, spendIndex: -1 });
      break;
    }
    const candidates: number[] = [];
    here.tx.inputs.forEach((input, index) => {
      const prevTxid = binToHex(input.outpointTransactionHash);
      if (isPoolOutput(prevTxid, input.outpointIndex)) candidates.push(index);
    });
    // Trades keep the same index for the pool's input and output; owner actions may not.
    const spendIndex = candidates.includes(currentVout) ? currentVout : candidates.length === 1 ? candidates[0] : -1;
    chain.push({ txid: currentTxid, vout: currentVout, spendIndex });
    if (spendIndex < 0) break;
    const input = here.tx.inputs[spendIndex];
    currentTxid = binToHex(input.outpointTransactionHash);
    currentVout = input.outpointIndex;
  }
  chain.reverse(); // creation first

  let feeSats = 0n;
  let feeTokens = 0n;
  let trades = 0;
  for (let i = 1; i < chain.length; i++) {
    const before = outputState(parsed.get(chain[i - 1].txid), chain[i - 1].vout);
    const after = outputState(parsed.get(chain[i].txid), chain[i].vout);
    const link = chain[i];
    const spend = parsed.get(link.txid)?.tx.inputs[link.spendIndex];
    if (!before || !after || !spend) {
      complete = false;
      continue;
    }
    const dSats = after.sats - before.sats;
    const dTokens = after.tokens - before.tokens;

    if (!isOwnerPath(spend.unlockingBytecode, redeemLength)) {
      // A trade: whichever reserve grew is what the trader paid in.
      if (dSats > 0n && dTokens < 0n) {
        feeSats += (dSats * CAULDRON_TRADE_FEE_NUM) / CAULDRON_TRADE_FEE_DEN;
        trades++;
      } else if (dTokens > 0n && dSats < 0n) {
        feeTokens += (dTokens * CAULDRON_TRADE_FEE_NUM) / CAULDRON_TRADE_FEE_DEN;
        trades++;
      }
      continue;
    }

    // Owner action. Only what leaves the pool matters: it uses up the fees first.
    const tookSats = dSats < 0n ? -dSats : 0n;
    const tookTokens = dTokens < 0n ? -dTokens : 0n;
    if (tookSats === 0n && tookTokens === 0n) continue;
    const feeValue = feeValueSats(feeSats, feeTokens, before.sats, before.tokens);
    if (feeValue <= 0n) continue;
    const tookValue = tookSats + (before.tokens > 0n ? (tookTokens * before.sats) / before.tokens : 0n);
    if (tookValue >= feeValue) {
      feeSats = 0n;
      feeTokens = 0n;
    } else {
      feeSats = (feeSats * (feeValue - tookValue)) / feeValue;
      feeTokens = (feeTokens * (feeValue - tookValue)) / feeValue;
    }
  }

  let openedAt: number | undefined;
  const first = chain[0] ? parsed.get(chain[0].txid) : undefined;
  if (first && first.height > 0 && source.getBlockTime) {
    try {
      openedAt = await source.getBlockTime(first.height);
    } catch {
      openedAt = undefined;
    }
  }

  return { feeSats, feeTokens, trades, openedAt, complete };
}

function heightRank(height: number): number {
  // Unconfirmed (0 or -1) counts as the newest.
  return height <= 0 ? Number.MAX_SAFE_INTEGER : height;
}

function outputState(entry: ParsedTx | undefined, vout: number): { sats: bigint; tokens: bigint } | undefined {
  const output = entry?.tx.outputs[vout];
  if (!output) return undefined;
  return { sats: output.valueSatoshis, tokens: output.token?.amount ?? 0n };
}

/** Value of a fee amount in sats at the pool's price (the two sides of a pool are worth the same). */
export function feeValueSats(feeSats: bigint, feeTokens: bigint, poolSats: bigint, poolTokens: bigint): bigint {
  if (poolTokens <= 0n) return feeSats;
  return feeSats + (feeTokens * poolSats) / poolTokens;
}

/**
 * The slice of the pool that is worth exactly the fees, as a fraction of both reserves, so taking it
 * leaves the pool's price unchanged. Returns undefined when there is nothing to withdraw.
 */
export function feeShareOfPool(fees: Pick<PoolFees, 'feeSats' | 'feeTokens'>, pool: Pick<FeesPoolRef, 'satoshis' | 'tokenAmount'>): WithdrawShare | undefined {
  const value = feeValueSats(fees.feeSats, fees.feeTokens, pool.satoshis, pool.tokenAmount);
  const poolValue = pool.satoshis * 2n;
  if (value <= 0n || poolValue <= 0n) return undefined;
  let num = (value * WITHDRAW_SHARE_DENOMINATOR) / poolValue;
  // Fees can never be the whole pool; keep a clear margin so a fee withdrawal never closes it.
  if (num >= WITHDRAW_SHARE_DENOMINATOR) num = WITHDRAW_SHARE_DENOMINATOR - 1n;
  if (num < 1n) return undefined;
  return { num, den: WITHDRAW_SHARE_DENOMINATOR };
}
