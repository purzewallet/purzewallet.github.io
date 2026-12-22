import {
  GUANACO_ALLOCATION_DUST_SATS, GUANACO_POOL_MIN_BCH_SATS, allocationOutputSats, covenantAccepts, quoteGuanacoBuy, quoteGuanacoSell,
  type GuanacoFee,
} from './guanacoMath';
import { GUANACO_ALLOCATION_P2PKH } from './guanacoScript';

/**
 * Plans a Guanaco swap as plain data: which coins are spent, what every output carries, and what it costs.
 * Nothing here signs, sends, or touches the network, and nothing here is used by the Cauldron swap.
 *
 * Layout required by the V1 covenant (see docs/guanaco-integration-notes.md): transaction version 2; the pool
 * is input 0 and its successor is output 0, with the same token category and locking bytecode; the allocation
 * output to the buyback address is the LAST output (outputCount - 1 - poolIndex). Wallet coins come after the pool.
 *
 * `checkGuanacoPlan` re-verifies a finished plan from scratch against the covenant rules, value and token
 * conservation, and what the wallet itself pays and receives. A plan that fails it must never be signed.
 */

/** Value carried by a token output the wallet receives (relay dust for an output holding tokens). */
export const TOKEN_OUTPUT_DUST_SATS = 800n;
/** Smallest plain BCH output that relays. */
export const BCH_OUTPUT_DUST_SATS = 546n;
/** Upper bound on the network fee a plan may pay; a plan above it is refused. */
export const MAX_MINER_FEE_SATS = 20_000n;

const WALLET_INPUT_BYTES = 148n;
const TX_OVERHEAD_BYTES = 10n;
const SIZE_SAFETY_BYTES = 20n;
const OUTPUT_TOKEN_PREFIX_BYTES = 43n; // 0xef + category (32) + bitfield (1) + largest amount encoding (9)

export type SwapDirection = 'buy' | 'sell';

export interface PlanPoolUtxo {
  txid: string;
  vout: number;
  satoshis: bigint;
  tokenRaw: bigint;
  category: string;
  /** The pool's P2SH32 locking bytecode, hex. */
  lockingBytecode: string;
}

export interface PlanWalletUtxo {
  txid: string;
  vout: number;
  satoshis: bigint;
  /** Locking bytecode of the address that owns the coin, hex. */
  lockingBytecode: string;
  token?: { category: string; amount: bigint; hasNft: boolean };
}

export interface PlannedInput {
  kind: 'pool' | 'wallet';
  txid: string;
  vout: number;
  satoshis: bigint;
  lockingBytecode: string;
  token?: { category: string; amount: bigint };
}

export type OutputRole = 'pool' | 'receive' | 'payout' | 'change' | 'tokenChange' | 'allocation';

export interface PlannedOutput {
  role: OutputRole;
  lockingBytecode: string;
  satoshis: bigint;
  token?: { category: string; amount: bigint };
}

export interface GuanacoSwapSummary {
  direction: SwapDirection;
  /** BCH sats (buy) or token units (sell) leaving the wallet toward the trade, before the network fee. */
  supplyRaw: bigint;
  /** Token units (buy) or BCH sats (sell) arriving, before the network fee. */
  demandRaw: bigint;
  minerFeeSats: bigint;
  allocationSats: bigint;
  poolFeeSats: bigint;
  /** BCH the wallet is down once everything settles; negative means it gains BCH. Includes the network fee. */
  walletBchNetSats: bigint;
}

export interface GuanacoSwapPlan {
  version: 2;
  locktime: 0;
  inputs: PlannedInput[];
  outputs: PlannedOutput[];
  summary: GuanacoSwapSummary;
}

export type PlanResult = { kind: 'ok'; plan: GuanacoSwapPlan } | { kind: 'unavailable'; message: string };

export interface PlanOptions {
  direction: SwapDirection;
  supplyRaw: bigint;
  pool: PlanPoolUtxo;
  fee: GuanacoFee;
  walletUtxos: readonly PlanWalletUtxo[];
  /** Locking bytecode (hex) that receives tokens, BCH payouts and change. */
  walletLockingBytecode: string;
  feePerByte: bigint;
  /** Length of the pool's redeem script, for sizing the pool input. */
  redeemScriptBytes: number;
  /** Refuse when the fresh quote would deliver less than this. */
  minDemandRaw?: bigint;
}

function hexLength(hex: string): bigint {
  return BigInt(hex.length / 2);
}

function varintBytes(value: bigint): bigint {
  return value < 253n ? 1n : value <= 0xffffn ? 3n : 5n;
}

function outputBytes(output: PlannedOutput): bigint {
  const script = hexLength(output.lockingBytecode) + (output.token ? OUTPUT_TOKEN_PREFIX_BYTES : 0n);
  return 8n + varintBytes(script) + script;
}

/** A safe over-estimate of the transaction size in bytes. */
export function estimateSizeBytes(inputs: readonly PlannedInput[], outputs: readonly PlannedOutput[], redeemScriptBytes: number): bigint {
  const redeem = BigInt(redeemScriptBytes);
  // Pool input: outpoint (36) + length (1) + OP_PUSHDATA1 + length byte + script + sequence (4).
  const poolInput = 36n + 1n + 2n + redeem + 4n;
  const inputBytes = inputs.reduce((sum, input) => sum + (input.kind === 'pool' ? poolInput : WALLET_INPUT_BYTES), 0n);
  const outputTotal = outputs.reduce((sum, output) => sum + outputBytes(output), 0n);
  return TX_OVERHEAD_BYTES + inputBytes + outputTotal + SIZE_SAFETY_BYTES;
}

function sum(values: Iterable<bigint>): bigint {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

const treasury = GUANACO_ALLOCATION_P2PKH;

function sameCategory(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function poolInputFrom(pool: PlanPoolUtxo): PlannedInput {
  return {
    kind: 'pool', txid: pool.txid, vout: pool.vout, satoshis: pool.satoshis, lockingBytecode: pool.lockingBytecode,
    token: { category: pool.category, amount: pool.tokenRaw },
  };
}

function walletInputFrom(utxo: PlanWalletUtxo): PlannedInput {
  return {
    kind: 'wallet', txid: utxo.txid, vout: utxo.vout, satoshis: utxo.satoshis, lockingBytecode: utxo.lockingBytecode,
    token: utxo.token ? { category: utxo.token.category, amount: utxo.token.amount } : undefined,
  };
}

export function planGuanacoSwap(options: PlanOptions): PlanResult {
  const { direction, supplyRaw, pool, fee, walletUtxos, walletLockingBytecode, feePerByte, redeemScriptBytes } = options;
  const unavailable = (message: string): PlanResult => ({ kind: 'unavailable', message });
  if (supplyRaw <= 0n) return unavailable('Nothing to swap');
  if (feePerByte < 1n) return unavailable('Invalid network fee rate');
  const state = { bchSats: pool.satoshis, tokenRaw: pool.tokenRaw };

  const quote = direction === 'buy' ? quoteGuanacoBuy(state, fee, supplyRaw) : quoteGuanacoSell(state, fee, supplyRaw);
  if (!quote) return unavailable('This pool cannot take that amount');
  if (options.minDemandRaw !== undefined && quote.demandRaw < options.minDemandRaw) {
    return unavailable('The Guanaco rate moved past your tolerance');
  }

  const poolOutput: PlannedOutput = {
    role: 'pool', lockingBytecode: pool.lockingBytecode, satoshis: quote.poolBchAfterSats,
    token: { category: pool.category, amount: quote.poolTokensAfterRaw },
  };
  const allocation: PlannedOutput = { role: 'allocation', lockingBytecode: treasury, satoshis: quote.allocationSats };

  const bchOnly = walletUtxos
    .filter((utxo) => utxo.token === undefined)
    .sort((a, b) => (a.satoshis > b.satoshis ? -1 : a.satoshis < b.satoshis ? 1 : 0));

  if (direction === 'buy') {
    const receive: PlannedOutput = {
      role: 'receive', lockingBytecode: walletLockingBytecode, satoshis: TOKEN_OUTPUT_DUST_SATS,
      token: { category: pool.category, amount: quote.demandRaw },
    };
    // BCH leaving the wallet: the pool deposit plus the allocation (= supply) and the receive output's dust, which
    // comes straight back in the token output, plus the network fee.
    const fixedNeed = quote.supplyRaw + TOKEN_OUTPUT_DUST_SATS;
    const chosen: PlanWalletUtxo[] = [];
    let total = 0n;
    for (const utxo of bchOnly) {
      chosen.push(utxo);
      total += utxo.satoshis;
      const withChange = finishBuy(chosen, total, fixedNeed, poolOutput, receive, allocation, pool, feePerByte, walletLockingBytecode, redeemScriptBytes, quote);
      if (withChange) return { kind: 'ok', plan: withChange };
    }
    return unavailable('Not enough BCH in the wallet for this swap and the network fee');
  }

  // Sell: spend token coins of this category (never ones that hold an NFT).
  const tokenCoins = walletUtxos
    .filter((utxo) => utxo.token !== undefined && sameCategory(utxo.token.category, pool.category) && !utxo.token.hasNft)
    .sort((a, b) => (a.token!.amount > b.token!.amount ? -1 : a.token!.amount < b.token!.amount ? 1 : 0));
  const picked: PlanWalletUtxo[] = [];
  let tokenTotal = 0n;
  for (const coin of tokenCoins) {
    if (tokenTotal >= supplyRaw) break;
    picked.push(coin);
    tokenTotal += coin.token!.amount;
  }
  if (tokenTotal < supplyRaw) return unavailable('Not enough of this token in the wallet');
  const extra = [...bchOnly];
  for (let added = 0; added <= extra.length; added += 1) {
    const result = finishSell([...picked, ...extra.slice(0, added)], tokenTotal, supplyRaw, poolOutput, allocation, pool, feePerByte, walletLockingBytecode, redeemScriptBytes, quote);
    if (result) return { kind: 'ok', plan: result };
  }
  return unavailable('The BCH you would receive does not cover the network fee');
}

type Quote = NonNullable<ReturnType<typeof quoteGuanacoBuy>>;

function finishBuy(
  chosen: PlanWalletUtxo[], total: bigint, fixedNeed: bigint, poolOutput: PlannedOutput, receive: PlannedOutput, allocation: PlannedOutput,
  pool: PlanPoolUtxo, feePerByte: bigint, walletLockingBytecode: string, redeemScriptBytes: number, quote: Quote,
): GuanacoSwapPlan | null {
  const inputs = [poolInputFrom(pool), ...chosen.map(walletInputFrom)];
  const build = (withChange: boolean, minerFee: bigint): PlannedOutput[] => {
    const outputs: PlannedOutput[] = [poolOutput, receive];
    if (withChange) outputs.push({ role: 'change', lockingBytecode: walletLockingBytecode, satoshis: total - fixedNeed - minerFee });
    outputs.push(allocation);
    return outputs;
  };
  // Try with a change output first; if the change would be dust, drop it and let the network fee absorb it.
  const feeWithChange = estimateSizeBytes(inputs, build(true, 0n), redeemScriptBytes) * feePerByte;
  if (total - fixedNeed - feeWithChange >= BCH_OUTPUT_DUST_SATS) {
    return makePlan('buy', inputs, build(true, feeWithChange), feeWithChange, quote);
  }
  const feeNoChange = estimateSizeBytes(inputs, build(false, 0n), redeemScriptBytes) * feePerByte;
  if (total - fixedNeed >= feeNoChange) {
    const minerFee = total - fixedNeed; // everything left over goes to the network
    if (minerFee > MAX_MINER_FEE_SATS) return null;
    return makePlan('buy', inputs, build(false, minerFee), minerFee, quote);
  }
  return null;
}

function finishSell(
  chosen: PlanWalletUtxo[], tokenTotal: bigint, tokensIn: bigint, poolOutput: PlannedOutput, allocation: PlannedOutput,
  pool: PlanPoolUtxo, feePerByte: bigint, walletLockingBytecode: string, redeemScriptBytes: number, quote: Quote,
): GuanacoSwapPlan | null {
  const inputs = [poolInputFrom(pool), ...chosen.map(walletInputFrom)];
  const walletIn = sum(chosen.map((utxo) => utxo.satoshis));
  const tokenLeft = tokenTotal - tokensIn;
  const tokenChange: PlannedOutput | null = tokenLeft > 0n
    ? { role: 'tokenChange', lockingBytecode: walletLockingBytecode, satoshis: TOKEN_OUTPUT_DUST_SATS, token: { category: pool.category, amount: tokenLeft } }
    : null;
  const released = quote.demandRaw + quote.allocationSats; // BCH the pool lets go of
  const build = (payout: bigint): PlannedOutput[] => [
    poolOutput,
    { role: 'payout', lockingBytecode: walletLockingBytecode, satoshis: payout },
    ...(tokenChange ? [tokenChange] : []),
    allocation,
  ];
  const minerFee = estimateSizeBytes(inputs, build(0n), redeemScriptBytes) * feePerByte;
  const payout = walletIn + released - allocation.satoshis - (tokenChange?.satoshis ?? 0n) - minerFee;
  if (payout < BCH_OUTPUT_DUST_SATS || minerFee > MAX_MINER_FEE_SATS) return null;
  // Whole-wallet accounting: the wallet receives `released - allocation` in total, before the network fee.
  return makePlan('sell', inputs, build(payout), minerFee, quote);
}

function makePlan(direction: SwapDirection, inputs: PlannedInput[], outputs: PlannedOutput[], minerFee: bigint, quote: Quote): GuanacoSwapPlan {
  const wallet = (list: ReadonlyArray<{ lockingBytecode: string; satoshis: bigint; kind?: string; role?: string }>, isInput: boolean) =>
    sum(list.filter((item) => (isInput ? item.kind === 'wallet' : item.role !== 'pool' && item.role !== 'allocation')).map((item) => item.satoshis));
  const walletBchNet = wallet(inputs, true) - wallet(outputs, false);
  return {
    version: 2,
    locktime: 0,
    inputs,
    outputs,
    summary: {
      direction,
      supplyRaw: quote.supplyRaw,
      demandRaw: quote.demandRaw,
      minerFeeSats: minerFee,
      allocationSats: quote.allocationSats,
      poolFeeSats: quote.feeSats,
      walletBchNetSats: walletBchNet,
    },
  };
}

/**
 * Independent check of a plan. Returns a description of the first problem, or null when the plan is sound.
 * It re-derives everything from the inputs and outputs and does not trust the plan's own summary.
 */
export function checkGuanacoPlan(plan: GuanacoSwapPlan, fee: GuanacoFee, walletLockingBytecode: string): string | null {
  if (plan.version !== 2 || plan.locktime !== 0) return 'Transaction version must be 2';
  const [poolIn, ...rest] = plan.inputs;
  if (!poolIn || poolIn.kind !== 'pool' || !poolIn.token) return 'Input 0 must be the pool';
  if (rest.length === 0 || rest.some((input) => input.kind !== 'wallet')) return 'Wallet coins must follow the pool input';
  const poolOut = plan.outputs[0];
  const last = plan.outputs[plan.outputs.length - 1];
  if (!poolOut || poolOut.role !== 'pool' || !poolOut.token) return 'Output 0 must be the pool';
  if (poolOut.lockingBytecode !== poolIn.lockingBytecode) return 'The pool must keep its locking bytecode';
  if (!sameCategory(poolOut.token.category, poolIn.token.category)) return 'The pool must keep its token category';
  if (!last || last.role !== 'allocation' || plan.outputs.filter((output) => output.role === 'allocation').length !== 1) return 'The allocation output must be last and unique';
  if (last.lockingBytecode !== treasury) return 'The allocation must go to the Guanaco buyback address';
  if (plan.outputs.length - 1 - 0 !== plan.outputs.indexOf(last)) return 'Allocation output is not at the required index';
  if (poolOut.satoshis < GUANACO_POOL_MIN_BCH_SATS) return 'The pool would be left below dust';

  if (!covenantAccepts(
    { bchSats: poolIn.satoshis, tokenRaw: poolIn.token.amount },
    { bchSats: poolOut.satoshis, tokenRaw: poolOut.token.amount },
    fee,
    last.satoshis,
  )) return 'The pool rules would reject this trade';
  if (last.satoshis < GUANACO_ALLOCATION_DUST_SATS) return 'The allocation output is below dust';

  const inputSats = sum(plan.inputs.map((input) => input.satoshis));
  const outputSats = sum(plan.outputs.map((output) => output.satoshis));
  const minerFee = inputSats - outputSats;
  if (minerFee < 0n) return 'Outputs exceed inputs';
  if (minerFee > MAX_MINER_FEE_SATS) return 'Network fee is unreasonably high';

  // Tokens: nothing created, nothing burned, and only this category is involved.
  const category = poolIn.token.category.toLowerCase();
  const tokensIn = sum(plan.inputs.map((input) => (input.token ? (input.token.category.toLowerCase() === category ? input.token.amount : -(10n ** 30n)) : 0n)));
  const tokensOut = sum(plan.outputs.map((output) => (output.token ? (output.token.category.toLowerCase() === category ? output.token.amount : -(10n ** 30n)) : 0n)));
  if (tokensIn < 0n || tokensOut < 0n) return 'Unexpected token category in the transaction';
  if (tokensIn !== tokensOut) return 'Tokens would be created or burned';

  // Everything that is not the pool or the allocation must belong to the wallet and be relayable.
  for (const output of plan.outputs) {
    if (output.role === 'pool' || output.role === 'allocation') continue;
    if (output.lockingBytecode !== walletLockingBytecode) return 'A wallet output points somewhere else';
    if (output.token ? output.satoshis < TOKEN_OUTPUT_DUST_SATS : output.satoshis < BCH_OUTPUT_DUST_SATS) return 'A wallet output is below dust';
    if (output.token && !sameCategory(output.token.category, category)) return 'Unexpected token output';
  }

  // The wallet's own books must match what the plan says it costs.
  const walletIn = sum(plan.inputs.filter((input) => input.kind === 'wallet').map((input) => input.satoshis));
  const walletOut = sum(plan.outputs.filter((output) => output.role !== 'pool' && output.role !== 'allocation').map((output) => output.satoshis));
  if (walletIn - walletOut !== plan.summary.walletBchNetSats) return 'Wallet accounting does not match the plan summary';
  if (plan.summary.minerFeeSats !== minerFee) return 'Network fee does not match the plan summary';
  const poolDelta = poolOut.satoshis - poolIn.satoshis; // positive when the pool takes BCH
  if (plan.summary.direction === 'buy') {
    if (plan.summary.walletBchNetSats !== plan.summary.supplyRaw + minerFee) return 'A buy must cost exactly its supply plus the network fee';
    if (poolDelta + last.satoshis !== plan.summary.supplyRaw) return 'Pool deposit and allocation do not add up to the supply';
    const received = sum(plan.outputs.filter((o) => o.role === 'receive').map((o) => o.token?.amount ?? 0n));
    if (received !== plan.summary.demandRaw) return 'Tokens received do not match the quote';
  } else {
    if (-poolDelta - last.satoshis !== plan.summary.demandRaw) return 'BCH released does not match the quote';
    if (plan.summary.walletBchNetSats !== -(plan.summary.demandRaw - minerFee)) return 'A sell must pay out exactly its quote minus the network fee';
    const sent = sum(plan.inputs.filter((i) => i.kind === 'wallet').map((i) => i.token?.amount ?? 0n))
      - sum(plan.outputs.filter((o) => o.role === 'tokenChange').map((o) => o.token?.amount ?? 0n));
    if (sent !== plan.summary.supplyRaw) return 'Tokens sent do not match the quote';
  }
  return null;
}
