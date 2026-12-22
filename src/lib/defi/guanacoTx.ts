import { bytesToHex, fromHex } from './guanacoScript';
import type { GuanacoSwapPlan } from './guanacoSwapPlan';

/**
 * Turns a checked swap plan into a transaction object in the shape libauth uses, and checks any such object
 * against the plan again. Pure data in and out: no signing, no network, no libauth import, so it is testable
 * on its own. The wallet-facing code lives in guanacoSwap.ts.
 */

export interface TxToken {
  amount: bigint;
  category: Uint8Array;
}

export interface TxInput {
  outpointTransactionHash: Uint8Array;
  outpointIndex: number;
  sequenceNumber: number;
  unlockingBytecode: Uint8Array;
}

export interface TxOutput {
  lockingBytecode: Uint8Array;
  valueSatoshis: bigint;
  token?: TxToken;
}

export interface UnsignedTransaction {
  version: number;
  locktime: number;
  inputs: TxInput[];
  outputs: TxOutput[];
}

/** The unlocking bytecode that spends a P2SH pool on its trade path: just a data push of the redeem script. */
export function pushData(data: Uint8Array): Uint8Array {
  const length = data.length;
  if (length === 0 || length > 0xffff) throw new Error('Cannot push this script');
  if (length <= 75) return Uint8Array.from([length, ...data]);
  if (length <= 0xff) return Uint8Array.from([0x4c, length, ...data]);
  return Uint8Array.from([0x4d, length & 0xff, length >> 8, ...data]);
}

export function buildUnsignedTransaction(plan: GuanacoSwapPlan, redeemScript: Uint8Array): UnsignedTransaction {
  return {
    version: plan.version,
    locktime: plan.locktime,
    inputs: plan.inputs.map((input) => ({
      outpointTransactionHash: fromHex(input.txid),
      outpointIndex: input.vout,
      sequenceNumber: 0xffffffff,
      unlockingBytecode: input.kind === 'pool' ? pushData(redeemScript) : new Uint8Array(),
    })),
    outputs: plan.outputs.map((output) => ({
      lockingBytecode: fromHex(output.lockingBytecode),
      valueSatoshis: output.satoshis,
      ...(output.token ? { token: { amount: output.token.amount, category: fromHex(output.token.category) } } : {}),
    })),
  };
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  return bytesToHex(a) === bytesToHex(b);
}

/**
 * Compares a finished transaction (for example the signed one, decoded) with the plan it came from.
 * Returns the first difference, or null when every input outpoint, output script, amount and token matches
 * and each input is unlocked the way the plan expects.
 */
export function transactionDiffersFromPlan(tx: UnsignedTransaction, plan: GuanacoSwapPlan, redeemScript: Uint8Array): string | null {
  if (tx.version !== 2 || tx.locktime !== 0) return 'Transaction version or locktime changed';
  if (tx.inputs.length !== plan.inputs.length) return 'Input count changed';
  if (tx.outputs.length !== plan.outputs.length) return 'Output count changed';
  for (const [index, planned] of plan.inputs.entries()) {
    const input = tx.inputs[index];
    if (!same(input.outpointTransactionHash, fromHex(planned.txid)) || input.outpointIndex !== planned.vout) return `Input ${index} spends a different coin`;
    if (planned.kind === 'pool') {
      if (!same(input.unlockingBytecode, pushData(redeemScript))) return 'The pool input is not unlocked with its own script';
    } else if (input.unlockingBytecode.length === 0) {
      return `Wallet input ${index} is not signed`;
    }
  }
  for (const [index, planned] of plan.outputs.entries()) {
    const output = tx.outputs[index];
    if (!same(output.lockingBytecode, fromHex(planned.lockingBytecode))) return `Output ${index} pays a different script`;
    if (output.valueSatoshis !== planned.satoshis) return `Output ${index} has a different amount`;
    if (planned.token) {
      if (!output.token || output.token.amount !== planned.token.amount || !same(output.token.category, fromHex(planned.token.category))) return `Output ${index} carries different tokens`;
    } else if (output.token) {
      return `Output ${index} carries unexpected tokens`;
    }
  }
  return null;
}
