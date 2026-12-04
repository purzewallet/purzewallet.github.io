import { cashAddressToLockingBytecode, hexToBin } from '@bitauth/libauth';
import { PayoutAmountRuleType, SpendableCoinType } from '@cashlab/common';
import type { PayoutRule, SpendableCoin } from '@cashlab/common/types.js';
import { ElectrumClient, type ElectrumClientEvents, type RPCNotification } from '@electrum-cash/network';
import { ElectrumWebSocket } from '@electrum-cash/web-socket';
import ExchangeLab, { InsufficientCapitalInPools } from '@cashlab/cauldron/exchange-lab.js';
import type { PoolTrade, PoolV0 } from '@cashlab/cauldron';
import { HDWallet, NetworkType, Wallet } from 'mainnet-js';
import type { LimitOrder } from './limitOrderMath';
import type { LimitOrderSide } from './limitOrderMath';
import { findClosestDemandAtOrBelow, formatFixedDecimal, isBuyFillCloseEnough, isSellFillCloseEnough, isTradeWithinLimit, LIMIT_PRICE_DECIMALS, LIMIT_PRICE_SCALE, parseFixedDecimal, tradeAveragePriceBchScaled } from './limitOrderMath';

export const CAULDRON_ROSTRUM_HOST = 'rostrum.riften.net';
export const CAULDRON_ROSTRUM_PORT = 443;
export const CAULDRON_ELECTRUM_VERSION = '1.4.3';
export const CAULDRON_POOL_METHOD = 'cauldron.contract.subscribe';
export const CONNECTION_TIMEOUT_MS = 12_000;
export const TRANSACTION_FEE_PER_BYTE = 1n;
export const BCH_TOKEN_ID = 'BCH';

type CauldronPoolEvent = {
  type?: unknown;
  utxos?: unknown;
};

type CauldronPoolUtxo = {
  is_withdrawn?: unknown;
  pkh?: unknown;
  new_utxo_n?: unknown;
  new_utxo_txid?: unknown;
  sats?: unknown;
  token_amount?: unknown;
  token_id?: unknown;
};

function safeNonNegativeIndex(value: unknown): number | undefined {
  try {
    const index = BigInt(value as string | number | bigint);
    if (index < 0n || index > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
    return Number(index);
  } catch {
    return undefined;
  }
}

export class CauldronPoolFeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CauldronPoolFeedError';
  }
}

export class LimitOrderBroadcastError extends Error {
  readonly transactionIds: string[];

  constructor(message: string, transactionIds: string[]) {
    super(message);
    this.name = 'LimitOrderBroadcastError';
    this.transactionIds = transactionIds;
  }
}

export type LimitOrderExecutionResult =
  | { kind: 'waiting'; message: string }
  | { kind: 'filled'; transactionIds: string[]; supplyRaw: string; demandRaw: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CauldronPoolFeedError(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function parsePool(exlab: ExchangeLab, value: unknown, category: string): PoolV0 | null {
  if (!isRecord(value)) throw new CauldronPoolFeedError('Cauldron returned an invalid pool record');
  const pool = value as CauldronPoolUtxo;
  if (pool.is_withdrawn === true || pool.is_withdrawn === 1 || pool.is_withdrawn === 1n) return null;
  const poolIndex = safeNonNegativeIndex(pool.new_utxo_n);

  if (
    typeof pool.pkh !== 'string'
    || !/^[0-9a-f]{40}$/i.test(pool.pkh)
    || typeof pool.new_utxo_txid !== 'string'
    || !/^[0-9a-f]{64}$/i.test(pool.new_utxo_txid)
    || poolIndex === undefined
    || typeof pool.token_id !== 'string'
    || pool.token_id.toLowerCase() !== category.toLowerCase()
  ) {
    throw new CauldronPoolFeedError('Cauldron returned malformed pool identifiers');
  }

  let sats: bigint;
  let tokenAmount: bigint;
  try {
    sats = BigInt(pool.sats as string | number | bigint);
    tokenAmount = BigInt(pool.token_amount as string | number | bigint);
  } catch {
    throw new CauldronPoolFeedError('Cauldron returned invalid pool amounts');
  }
  if (sats <= 0n || tokenAmount <= 0n) return null;

  const parameters = { withdraw_pubkey_hash: hexToBin(pool.pkh) };
  return {
    version: '0',
    parameters,
    outpoint: {
      index: poolIndex,
      txhash: hexToBin(pool.new_utxo_txid),
    },
    output: {
      locking_bytecode: exlab.generatePoolV0LockingBytecode(parameters),
      token: { amount: tokenAmount, token_id: category },
      amount: sats,
    },
  };
}

export async function fetchCurrentPools(category: string, exlab: ExchangeLab): Promise<PoolV0[]> {
  const socket = new ElectrumWebSocket(CAULDRON_ROSTRUM_HOST, {
    port: CAULDRON_ROSTRUM_PORT,
    encrypted: true,
    timeoutInMilliSeconds: CONNECTION_TIMEOUT_MS,
  });
  const client = new ElectrumClient<ElectrumClientEvents>(
    'purze-limit-orders',
    CAULDRON_ELECTRUM_VERSION,
    socket,
    { useBigInt: true },
  );
  let operationError: unknown;

  try {
    await withTimeout(client.connect(), CONNECTION_TIMEOUT_MS, 'Timed out connecting to Cauldron');
    const initialPools = new Promise<PoolV0[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        client.removeListener('notification', onNotification);
        reject(new CauldronPoolFeedError('Timed out waiting for Cauldron pool data'));
      }, CONNECTION_TIMEOUT_MS);

      const onNotification = (notification: RPCNotification) => {
        if (notification.method !== CAULDRON_POOL_METHOD || !Array.isArray(notification.params)) return;
        const [version, subscribedCategory, rawEvent] = notification.params;
        const isVersion2 = (version as unknown) === 2 || (version as unknown) === 2n;
        if (!isVersion2 || subscribedCategory !== category || !isRecord(rawEvent)) return;
        const event = rawEvent as CauldronPoolEvent;
        if (event.type !== 'initial' || !Array.isArray(event.utxos)) return;
        clearTimeout(timer);
        client.removeListener('notification', onNotification);
        try {
          resolve(event.utxos.map((utxo) => parsePool(exlab, utxo, category)).filter((pool): pool is PoolV0 => pool !== null));
        } catch (error) {
          reject(error);
        }
      };

      client.on('notification', onNotification);
      void client.subscribe(CAULDRON_POOL_METHOD, 2, category).catch((error: unknown) => {
        clearTimeout(timer);
        client.removeListener('notification', onNotification);
        reject(new CauldronPoolFeedError(`Could not subscribe to Cauldron pools: ${error instanceof Error ? error.message : String(error)}`));
      });
    });

    return await initialPools;
  } catch (error) {
    operationError = error;
    if (error instanceof CauldronPoolFeedError) throw error;
    throw new CauldronPoolFeedError(`Could not load Cauldron pools: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    try {
      await client.disconnect(true, false);
    } catch (disconnectError) {
      if (operationError === undefined) {
        throw new CauldronPoolFeedError(`Could not close Cauldron pool connection: ${disconnectError instanceof Error ? disconnectError.message : String(disconnectError)}`);
      }
      console.error('Could not close Cauldron pool connection after a failed request:', disconnectError);
    }
  }
}

export function keyForAddress(wallet: Wallet | HDWallet, address: string): Uint8Array | undefined {
  if (wallet instanceof HDWallet) return wallet.walletCache.get(address)?.privateKey;
  return wallet.privateKey;
}

export function lockingBytecodeForAddress(address: string): Uint8Array {
  const result = cashAddressToLockingBytecode(address);
  if (typeof result === 'string') throw new Error(`Could not decode wallet address: ${result}`);
  return result.bytecode;
}

export async function spendableCoinsForOrder(wallet: Wallet | HDWallet, order: Pick<LimitOrder, 'side' | 'category'>): Promise<SpendableCoin[]> {
  const utxos = await wallet.getUtxos();
  return utxos.flatMap((utxo) => {
    const token = utxo.token;
    if (token?.nft) return [];
    const isOrderToken = token?.category.toLowerCase() === order.category.toLowerCase();
    const neededForOrder = order.side === 'buy' ? token === undefined : token === undefined || isOrderToken;
    if (!neededForOrder) return [];
    if (token && !isOrderToken) return [];

    const key = keyForAddress(wallet, utxo.address);
    if (!key) throw new Error(`Signing key is unavailable for wallet UTXO ${utxo.txid}:${utxo.vout}`);
    if (!/^[0-9a-f]{64}$/i.test(utxo.txid) || !Number.isSafeInteger(utxo.vout) || utxo.vout < 0) {
      throw new Error('Wallet returned an invalid UTXO outpoint');
    }

    return [{
      type: SpendableCoinType.P2PKH,
      outpoint: { txhash: hexToBin(utxo.txid), index: utxo.vout },
      output: {
        locking_bytecode: lockingBytecodeForAddress(utxo.address),
        amount: BigInt(utxo.satoshis),
        token: token ? { token_id: token.category, amount: BigInt(token.amount) } : undefined,
      },
      key,
    }];
  });
}

/** Trims a buy so it takes at most `targetDemand` tokens, landing as close to it as one-satoshi steps allow. */
function adjustBuyEntriesToDemand(
  exlab: ExchangeLab,
  entries: PoolTrade[],
  targetDemand: bigint,
): PoolTrade[] | null {
  const totalSupply = entries.reduce((sum, entry) => sum + entry.supply, 0n);
  const best = findClosestDemandAtOrBelow(totalSupply, targetDemand, (reduction) => {
    const adjusted = exlab.reconstructTradePoolsByReducingSupply(
      entries.map((entry) => ({ ...entry })),
      reduction,
    );
    return { demand: adjusted.reduce((sum, entry) => sum + entry.demand, 0n), value: adjusted };
  });
  return best?.value ?? null;
}

/** Trims a sell that came back with more tokens than the order holds, down to exactly the order amount. */
function trimSellEntriesToSupply(exlab: ExchangeLab, entries: PoolTrade[], targetSupply: bigint): PoolTrade[] | null {
  const totalSupply = entries.reduce((sum, entry) => sum + entry.supply, 0n);
  if (totalSupply <= targetSupply) return entries;
  try {
    const adjusted = exlab.reconstructTradePoolsByReducingSupply(
      entries.map((entry) => ({ ...entry })),
      totalSupply - targetSupply,
    );
    const adjustedSupply = adjusted.reduce((sum, entry) => sum + entry.supply, 0n);
    return adjustedSupply > 0n && adjustedSupply <= targetSupply ? adjusted : null;
  } catch {
    return null;
  }
}

type BuiltTrade =
  | { kind: 'waiting'; message: string }
  | { kind: 'ok'; entries: PoolTrade[]; supply: bigint; demand: bigint };

/** Builds a trade for the exact order amount against the given pools, or explains why it cannot. */
function buildExactTrade(
  exlab: ExchangeLab,
  pools: PoolV0[],
  side: LimitOrderSide,
  category: string,
  amount: bigint,
): BuiltTrade {
  let trade;
  try {
    trade = side === 'buy'
      ? exlab.constructTradeBestRateForTargetDemand(BCH_TOKEN_ID, category, amount, pools, TRANSACTION_FEE_PER_BYTE)
      : exlab.constructTradeBestRateForTargetSupply(category, BCH_TOKEN_ID, amount, pools, TRANSACTION_FEE_PER_BYTE);
  } catch (error) {
    if (error instanceof InsufficientCapitalInPools) {
      return { kind: 'waiting', message: 'Current Cauldron liquidity cannot fill the full order' };
    }
    throw error;
  }

  let entries = trade.entries;
  if (side === 'buy' && trade.summary.demand > amount) {
    const trimmedEntries = adjustBuyEntriesToDemand(exlab, entries, amount);
    if (!trimmedEntries) return { kind: 'waiting', message: 'Current pools cannot fill this buy amount without exceeding it' };
    entries = trimmedEntries;
  }
  if (side === 'sell') {
    // Never sell more than the order holds; trim back to the exact amount when the quote overshoots.
    const trimmedEntries = trimSellEntriesToSupply(exlab, entries, amount);
    if (trimmedEntries) entries = trimmedEntries;
  }
  const supply = entries.reduce((sum, entry) => sum + entry.supply, 0n);
  const demand = entries.reduce((sum, entry) => sum + entry.demand, 0n);
  if (side === 'buy') {
    // One satoshi can buy many units of a very cheap token, so the exact amount is often unreachable: accept the closest fill below it.
    if (!isBuyFillCloseEnough(demand, amount)) {
      return { kind: 'waiting', message: 'The buy amount is too small for this token\u2019s one-satoshi price step. Increase the amount.' };
    }
  } else if (supply !== amount && !isSellFillCloseEnough(supply, amount)) {
    // Raw token units, so a mismatch can be diagnosed from the message alone.
    return { kind: 'waiting', message: `Cauldron can fill ${supply} of ${amount} token units right now; retrying` };
  }
  return { kind: 'ok', entries, supply, demand };
}

export type LimitOrderQuote =
  | { kind: 'unavailable'; message: string }
  | { kind: 'ok'; supplyRaw: string; demandRaw: string; averagePriceBchScaled: string };

/** Read-only: what the full amount would cost or return right now, with price impact. Signs and broadcasts nothing. */
export async function quoteCauldronTrade(
  category: string,
  side: LimitOrderSide,
  amountRaw: bigint,
  decimals: number,
): Promise<LimitOrderQuote> {
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');
  const exlab = new ExchangeLab();
  const pools = await fetchCurrentPools(category, exlab);
  if (pools.length === 0) return { kind: 'unavailable', message: 'No active Cauldron pools are available yet' };
  const built = buildExactTrade(exlab, pools, side, category, amountRaw);
  if (built.kind === 'waiting') return { kind: 'unavailable', message: built.message };
  return {
    kind: 'ok',
    supplyRaw: built.supply.toString(),
    demandRaw: built.demand.toString(),
    averagePriceBchScaled: tradeAveragePriceBchScaled(side, built.supply, built.demand, decimals).toString(),
  };
}

/**
 * Local pre-broadcast check. cashlab's verifier runs an older libauth VM that still enforces the pre-2025
 * 8-byte VM number limit. Cauldron pools of high-supply tokens multiply reserves (sats x token amount) above
 * 2^63, so the check fails locally with "exceeds the range of VM Numbers" even though the network (BigInt
 * upgrade, May 2025) accepts the spend. Only that specific false negative is skipped; any other verification
 * failure still blocks the broadcast, and the node remains the final validator.
 */
export function verifyTradeTxLenient(exlab: ExchangeLab, transaction: Parameters<ExchangeLab['verifyTradeTx']>[0]): void {
  try {
    exlab.verifyTradeTx(transaction);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/range of VM Numbers/i.test(message)) {
      console.warn('Skipping local VM-number-limit check; the network validates on broadcast:', message);
      return;
    }
    throw error;
  }
}

export async function executeCauldronLimitOrder(
  wallet: Wallet | HDWallet,
  walletAddress: string,
  order: LimitOrder,
  canBroadcast: () => boolean,
): Promise<LimitOrderExecutionResult> {
  if (wallet.network !== NetworkType.Mainnet) throw new Error('Limit orders are supported on Mainnet only');
  if (!/^[0-9a-f]{64}$/i.test(order.category)) throw new Error('Invalid CashToken category');

  const amount = BigInt(order.amountRaw);
  const limitPrice = parseFixedDecimal(order.limitPriceBch, LIMIT_PRICE_DECIMALS);
  const exlab = new ExchangeLab();
  const pools = await fetchCurrentPools(order.category, exlab);
  if (pools.length === 0) return { kind: 'waiting', message: 'No active Cauldron pools are available yet' };

  const built = buildExactTrade(exlab, pools, order.side, order.category, amount);
  if (built.kind === 'waiting') return built;
  const trade = { entries: built.entries };
  const tradeSupply = built.supply;
  const tradeDemand = built.demand;
  if (!isTradeWithinLimit(order.side, tradeSupply, tradeDemand, limitPrice, order.decimals)) {
    const average = tradeAveragePriceBchScaled(order.side, tradeSupply, tradeDemand, order.decimals);
    return {
      kind: 'waiting',
      message: `Expected average price ${formatFixedDecimal(average, LIMIT_PRICE_DECIMALS)} BCH (price impact included) is ${order.side === 'buy' ? 'above' : 'below'} your limit ${order.limitPriceBch}; monitoring continues`,
    };
  }

  const payoutKey = keyForAddress(wallet, walletAddress);
  if (!payoutKey) throw new Error('Signing key for the selected wallet address is unavailable');
  const payoutRule: PayoutRule = {
    type: PayoutAmountRuleType.CHANGE,
    locking_bytecode: lockingBytecodeForAddress(walletAddress),
    spending_parameters: { type: SpendableCoinType.P2PKH, key: payoutKey },
    allow_mixing_native_and_token: false,
  };
  const transactions = await exlab.createChainedTradeTx(
    trade.entries,
    await spendableCoinsForOrder(wallet, order),
    [payoutRule],
    null,
    TRANSACTION_FEE_PER_BYTE,
  );
  if (transactions.length === 0) throw new Error('Cauldron did not build a transaction for this order');
  for (const transaction of transactions) verifyTradeTxLenient(exlab, transaction);
  if (!canBroadcast()) return { kind: 'waiting', message: 'Execution paused because this wallet or tab is no longer active' };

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
    supplyRaw: tradeSupply.toString(),
    demandRaw: tradeDemand.toString(),
  };
}
