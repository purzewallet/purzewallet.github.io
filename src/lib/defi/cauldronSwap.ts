// Instant token <-> BCH swaps routed straight through Cauldron pools.
//
// - Quotes are computed locally from a pool snapshot, so typing in the swap form costs no network
//   request. The snapshot is refreshed in the background by the caller.
// - The rate is exactly what Cauldron's pools give. Purze adds no fee of its own: the only costs are
//   the pools' built-in trading fee (part of the rate) and the normal miner fee of the transaction.
// - Execution re-fetches the pools and refuses to send when the fresh rate is worse than the
//   rate the person confirmed by more than their slippage tolerance.
import { PayoutAmountRuleType, SpendableCoinType } from '@cashlab/common';
import type { PayoutRule } from '@cashlab/common/types.js';
import ExchangeLab, { InsufficientCapitalInPools } from '@cashlab/cauldron/exchange-lab.js';
import type { PoolTrade, PoolV0 } from '@cashlab/cauldron';
import { HDWallet, NetworkType, Wallet } from 'mainnet-js';
import {
  BCH_TOKEN_ID,
  fetchCurrentPools,
  keyForAddress,
  LimitOrderBroadcastError,
  lockingBytecodeForAddress,
  spendableCoinsForOrder,
  TRANSACTION_FEE_PER_BYTE,
  verifyTradeTxLenient,
} from './cauldronLimitOrders';
import { marketPriceBchScaledFromSatsPerUnit, tradeAveragePriceBchScaled } from './limitOrderMath';
import { reserveSpotSatsPerUnit } from './cauldronSpotPrice';

/** buy = pay BCH, receive token. sell = pay token, receive BCH. */
export type SwapDirection = 'buy' | 'sell';
/** Which amount the person typed: what they pay, or what they want to receive. */
export type SwapEditedSide = 'pay' | 'receive';

export interface PoolSnapshot {
  exlab: ExchangeLab;
  pools: PoolV0[];
  category: string;
  fetchedAt: number;
}

export interface SwapQuote {
  supplyRaw: bigint;
  demandRaw: bigint;
  /** Average BCH per whole token, price impact and pool fee included. */
  averagePriceBchScaled: bigint;
  /** Pool-reserve (marginal) BCH per whole token, or null when it cannot be derived. */
  spotPriceBchScaled: bigint | null;
  /** How much worse than the spot price this trade is, in basis points (0 when better or unknown). */
  impactBps: bigint;
  poolCount: number;
}

export type SwapQuoteResult =
  | { kind: 'ok'; quote: SwapQuote }
  | { kind: 'unavailable'; message: string };

export interface SwapGuard {
  /** Exact-in swaps: refuse when the fresh quote returns less than this. */
  minDemandRaw?: bigint;
  /** Exact-out swaps: refuse when the fresh quote costs more than this. */
  maxSupplyRaw?: bigint;
}

export type SwapExecutionResult =
  | { kind: 'moved'; message: string }
  | { kind: 'filled'; transactionIds: string[]; supplyRaw: string; demandRaw: string };

export { openCauldronPoolFeed, type CauldronPoolFeed, type PoolFeedHandlers } from './cauldronPoolFeed';

export async function fetchSwapPools(category: string): Promise<PoolSnapshot> {
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');
  const exlab = new ExchangeLab();
  const pools = await fetchCurrentPools(category, exlab);
  return { exlab, pools, category, fetchedAt: Date.now() };
}

function tokenIds(direction: SwapDirection, category: string): { supply: string; demand: string } {
  return direction === 'buy'
    ? { supply: BCH_TOKEN_ID, demand: category }
    : { supply: category, demand: BCH_TOKEN_ID };
}

function sumEntries(entries: PoolTrade[]): { supply: bigint; demand: bigint } {
  return {
    supply: entries.reduce((sum, entry) => sum + entry.supply, 0n),
    demand: entries.reduce((sum, entry) => sum + entry.demand, 0n),
  };
}

type BuiltSwap =
  | { kind: 'ok'; entries: PoolTrade[]; supply: bigint; demand: bigint }
  | { kind: 'unavailable'; message: string };

function buildSwapTrade(
  exlab: ExchangeLab,
  pools: PoolV0[],
  category: string,
  direction: SwapDirection,
  edited: SwapEditedSide,
  amountRaw: bigint,
): BuiltSwap {
  if (pools.length === 0) return { kind: 'unavailable', message: 'No active Cauldron pools for this token' };
  if (amountRaw <= 0n) return { kind: 'unavailable', message: 'Enter an amount' };
  const ids = tokenIds(direction, category);
  try {
    const trade = edited === 'pay'
      ? exlab.constructTradeBestRateForTargetSupply(ids.supply, ids.demand, amountRaw, pools, TRANSACTION_FEE_PER_BYTE)
      : exlab.constructTradeBestRateForTargetDemand(ids.supply, ids.demand, amountRaw, pools, TRANSACTION_FEE_PER_BYTE);
    const { supply, demand } = sumEntries(trade.entries);
    if (supply <= 0n || demand <= 0n) {
      return { kind: 'unavailable', message: 'This amount is too small to trade at the current price' };
    }
    return { kind: 'ok', entries: trade.entries, supply, demand };
  } catch (error) {
    if (error instanceof InsufficientCapitalInPools) {
      return { kind: 'unavailable', message: 'Not enough liquidity on Cauldron for this amount' };
    }
    return {
      kind: 'unavailable',
      message: `This amount cannot be traded: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * Reserve-weighted price of all pools: BCH per whole token at limit-price scale. Same source and same
 * rounding as the order/grid market price (see cauldronSpotPrice), so every screen shows one price.
 */
export function spotPriceFromPools(pools: PoolV0[], tokenDecimals: number): bigint | null {
  const satsPerUnit = reserveSpotSatsPerUnit(pools);
  if (satsPerUnit === null) return null;
  try {
    return marketPriceBchScaledFromSatsPerUnit(satsPerUnit, tokenDecimals);
  } catch {
    return null;
  }
}

function impactBpsFor(direction: SwapDirection, average: bigint, spot: bigint | null): bigint {
  if (spot === null || spot <= 0n) return 0n;
  const worse = direction === 'buy' ? average - spot : spot - average;
  return worse > 0n ? (worse * 10_000n) / spot : 0n;
}

/** Pure and synchronous: safe to call on every keystroke. */
export function quoteFromSnapshot(
  snapshot: PoolSnapshot,
  direction: SwapDirection,
  edited: SwapEditedSide,
  amountRaw: bigint,
  tokenDecimals: number,
): SwapQuoteResult {
  const built = buildSwapTrade(snapshot.exlab, snapshot.pools, snapshot.category, direction, edited, amountRaw);
  if (built.kind === 'unavailable') return built;
  const average = tradeAveragePriceBchScaled(
    direction === 'buy' ? 'buy' : 'sell',
    built.supply,
    built.demand,
    tokenDecimals,
  );
  const spot = spotPriceFromPools(snapshot.pools, tokenDecimals);
  return {
    kind: 'ok',
    quote: {
      supplyRaw: built.supply,
      demandRaw: built.demand,
      averagePriceBchScaled: average,
      spotPriceBchScaled: spot,
      impactBps: impactBpsFor(direction, average, spot),
      poolCount: snapshot.pools.length,
    },
  };
}

/** Applies a slippage tolerance (in basis points) to a quote the person confirmed. */
export function guardFromQuote(edited: SwapEditedSide, quote: SwapQuote, slippageBps: bigint): SwapGuard {
  if (slippageBps < 0n || slippageBps > 5_000n) throw new Error('Slippage tolerance is out of range');
  return edited === 'pay'
    ? { minDemandRaw: (quote.demandRaw * (10_000n - slippageBps)) / 10_000n }
    : { maxSupplyRaw: (quote.supplyRaw * (10_000n + slippageBps) + 9_999n) / 10_000n };
}

export async function executeCauldronSwap(
  wallet: Wallet | HDWallet,
  walletAddress: string,
  category: string,
  direction: SwapDirection,
  edited: SwapEditedSide,
  amountRaw: bigint,
  guard: SwapGuard,
  canBroadcast: () => boolean,
): Promise<SwapExecutionResult> {
  if (wallet.network !== NetworkType.Mainnet) throw new Error('Swaps are supported on Mainnet only');
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');

  const exlab = new ExchangeLab();
  const pools = await fetchCurrentPools(category, exlab);
  const built = buildSwapTrade(exlab, pools, category, direction, edited, amountRaw);
  if (built.kind === 'unavailable') return { kind: 'moved', message: `${built.message}. Nothing was sent.` };

  if (guard.minDemandRaw !== undefined && built.demand < guard.minDemandRaw) {
    return { kind: 'moved', message: 'The rate moved past your slippage tolerance. Nothing was sent; review the new rate and try again.' };
  }
  if (guard.maxSupplyRaw !== undefined && built.supply > guard.maxSupplyRaw) {
    return { kind: 'moved', message: 'The price moved past your slippage tolerance. Nothing was sent; review the new price and try again.' };
  }

  const payoutKey = keyForAddress(wallet, walletAddress);
  if (!payoutKey) throw new Error('Signing key for the selected wallet address is unavailable');
  const payoutRule: PayoutRule = {
    type: PayoutAmountRuleType.CHANGE,
    locking_bytecode: lockingBytecodeForAddress(walletAddress),
    spending_parameters: { type: SpendableCoinType.P2PKH, key: payoutKey },
    allow_mixing_native_and_token: false,
  };
  const coins = await spendableCoinsForOrder(wallet, { side: direction, category });
  const transactions = await exlab.createChainedTradeTx(
    built.entries,
    coins,
    [payoutRule],
    null,
    TRANSACTION_FEE_PER_BYTE,
  );
  if (transactions.length === 0) throw new Error('Cauldron did not build a transaction for this swap');
  for (const transaction of transactions) verifyTradeTxLenient(exlab, transaction);
  if (!canBroadcast()) return { kind: 'moved', message: 'Swap paused because this wallet or tab is no longer active. Nothing was sent.' };

  const transactionIds: string[] = [];
  try {
    for (const transaction of transactions) {
      if (transactionIds.length > 0 && !canBroadcast()) {
        throw new Error('Wallet or tab changed while broadcasting a chained trade');
      }
      transactionIds.push(await wallet.submitTransaction(transaction.txbin));
    }
  } catch (error) {
    throw new LimitOrderBroadcastError(
      `Could not confirm every transaction broadcast: ${error instanceof Error ? error.message : String(error)}`,
      transactionIds,
    );
  }
  return {
    kind: 'filled',
    transactionIds,
    supplyRaw: built.supply.toString(),
    demandRaw: built.demand.toString(),
  };
}
