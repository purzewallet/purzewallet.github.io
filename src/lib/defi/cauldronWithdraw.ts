// Withdrawing liquidity from a Cauldron pool the wallet owns.
//
// A Cauldron pool (PoolV0) has two spending paths. Traders use the "exchange" path, which
// enforces the constant-product rule. The owner uses the "withdraw" path: the unlocking bytecode
// carries <signature> <public key>, the contract checks that the key hashes to the owner hash and
// that the signature is valid, and then it enforces NOTHING about the outputs. That is what makes
// a withdrawal possible, and also why this module must be careful: the contract will happily let
// a badly built transaction burn the pool's tokens.
//
// What this module does:
//  - previewWithdraw(): pure maths for the "To you / Stays" preview.
//  - findCauldronOwnerKey(): finds the wallet key whose hash is the pool's owner hash.
//  - buildCauldronWithdrawTx(): builds, signs and VM-verifies the transaction. It never broadcasts.
//
// Withdrawing a share x of the pool takes x of BOTH reserves and re-creates the pool at the same
// address with the rest, so the pool keeps its price. Withdrawing everything closes the pool.
// Nothing here touches the network; the caller broadcasts the returned bytes.
import {
  binToHex,
  cashAddressToLockingBytecode,
  createVirtualMachineBch2025,
  deriveHdPath,
  deriveHdPrivateNodeChild,
  deriveHdPrivateNodeFromSeed,
  deriveSeedFromBip39Mnemonic,
  encodeDataPush,
  encodeLockingBytecodeP2sh32,
  encodeTransaction,
  flattenBinArray,
  generateSigningSerializationBch,
  hash160,
  hash256,
  hexToBin,
  secp256k1,
  SigningSerializationFlag,
  type Output,
  type Transaction,
} from '@bitauth/libauth';
import { CAULDRON_CHAIN_INDEX, CAULDRON_SCRIPT_PREFIX, CAULDRON_SCRIPT_SUFFIX, type CauldronPool } from './cauldronPools';

/** Withdrawal share is expressed in basis points: 10_000 = the whole pool. */
export const WITHDRAW_BPS_FULL = 10_000n;
/** Smallest BCH amount for a plain output. */
export const WITHDRAW_MIN_BCH_OUTPUT_SATS = 546n;
/** BCH carried by an output that holds tokens (matches what Cauldron/cashlab use for token outputs). */
export const WITHDRAW_TOKEN_OUTPUT_SATS = 1_000n;
/** A pool that stays open must keep at least this much BCH, or it could not be spent by traders. */
export const WITHDRAW_MIN_REMAINING_POOL_SATS = 2_000n;
/**
 * Cauldron only lists and routes trades to pools holding at least this much BCH (0.05 BCH). A pool below it
 * still belongs to you and can always be withdrawn, but traders will not find it.
 */
export const CAULDRON_MIN_POOL_SATS = 5_000_000n;
/** Safety ceiling for the miner fee of a withdrawal (a ~300 byte transaction), in sats. */
export const WITHDRAW_MAX_FEE_SATS = 5_000n;

/**
 * Upper bound of the miner fee at 1 sat/byte (the real transaction is about 400 bytes). The preview
 * uses it so it never promises a share the real build would refuse.
 */
export const WITHDRAW_FEE_ESTIMATE_SATS = 450n;

/** Miner fee rate for withdrawals, in sats per byte (same as swaps and limit orders). */
export const WITHDRAW_FEE_PER_BYTE = 1n;

export class CauldronWithdrawError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CauldronWithdrawError';
  }
}

/** The slice of a pool this module needs. */
export type WithdrawablePool = Pick<CauldronPool, 'ownerPkh' | 'txid' | 'vout' | 'satoshis' | 'tokenId' | 'tokenAmount'>;

export interface WithdrawPreview {
  bps: bigint;
  /** BCH taken out of the pool, before the miner fee. */
  withdrawSats: bigint;
  withdrawTokens: bigint;
  /** What stays in the pool. Both are zero when the pool is closed. */
  remainSats: bigint;
  remainTokens: bigint;
  closesPool: boolean;
}

export interface OwnerKey {
  privateKey: Uint8Array;
  publicKey: Uint8Array;
  /** Where it was found, e.g. "chain 7 / index 3". For display and debugging only. */
  source: string;
}

export interface WithdrawTxResult {
  txbin: Uint8Array;
  txid: string;
  feeSats: bigint;
  /** What reaches the payout address: BCH (all outputs together) and tokens. */
  payoutSats: bigint;
  payoutTokens: bigint;
  remainSats: bigint;
  remainTokens: bigint;
  closesPool: boolean;
}

function assertValidBps(bps: bigint): void {
  if (bps < 1n || bps > WITHDRAW_BPS_FULL) throw new CauldronWithdrawError('Withdrawal share must be between 0.01% and 100%');
}

/** A share of the pool as a fraction (num / den), for amounts finer than whole basis points (fees). */
export interface WithdrawShare {
  num: bigint;
  den: bigint;
}

/** Denominator used for fee withdrawals: one part in a billion. */
export const WITHDRAW_SHARE_DENOMINATOR = 1_000_000_000n;

/** Pure maths for the preview. Amounts round down, so the pool keeps any rounding dust. */
export function previewWithdraw(pool: Pick<WithdrawablePool, 'satoshis' | 'tokenAmount'>, bps: bigint): WithdrawPreview {
  assertValidBps(bps);
  return previewWithdrawShare(pool, { num: bps, den: WITHDRAW_BPS_FULL });
}

/** Same maths for any fraction of the pool. `num` must be above 0 and not above `den`. */
export function previewWithdrawShare(pool: Pick<WithdrawablePool, 'satoshis' | 'tokenAmount'>, share: WithdrawShare): WithdrawPreview {
  const { num, den } = share;
  if (den <= 0n || num < 1n || num > den) throw new CauldronWithdrawError('Withdrawal share is out of range');
  const bps = (num * WITHDRAW_BPS_FULL) / den;
  if (num === den) {
    return {
      bps,
      withdrawSats: pool.satoshis,
      withdrawTokens: pool.tokenAmount,
      remainSats: 0n,
      remainTokens: 0n,
      closesPool: true,
    };
  }
  const withdrawSats = (pool.satoshis * num) / den;
  const withdrawTokens = (pool.tokenAmount * num) / den;
  return {
    bps,
    withdrawSats,
    withdrawTokens,
    remainSats: pool.satoshis - withdrawSats,
    remainTokens: pool.tokenAmount - withdrawTokens,
    closesPool: false,
  };
}

/**
 * Why this share cannot be withdrawn, or '' when it can. Shared by the preview and the build so the
 * sheet and the transaction always agree. `feeSats` is the miner fee to plan for.
 */
export function withdrawShareProblem(preview: WithdrawPreview, feeSats: bigint): string {
  if (!preview.closesPool) {
    if (preview.withdrawSats <= 0n || preview.withdrawTokens <= 0n) return 'This share is too small to withdraw. Choose a larger share.';
    if (preview.remainSats < WITHDRAW_MIN_REMAINING_POOL_SATS || preview.remainTokens <= 0n) {
      return 'The pool would be left too small to trade. Withdraw all instead.';
    }
  }
  const bchAfterFee = preview.withdrawSats - feeSats;
  const needed = preview.withdrawTokens > 0n ? WITHDRAW_TOKEN_OUTPUT_SATS : WITHDRAW_MIN_BCH_OUTPUT_SATS;
  if (bchAfterFee < needed) return 'This share is too small to cover the miner fee. Withdraw a larger share.';
  return '';
}

/** Locking bytecode of a P2PKH cashaddr the withdrawn funds are sent to. */
export function payoutLockingBytecodeFromAddress(address: string): Uint8Array {
  const decoded = cashAddressToLockingBytecode(address);
  if (typeof decoded === 'string') throw new CauldronWithdrawError(`Could not read the wallet address: ${decoded}`);
  return decoded.bytecode;
}

/** The pool contract's redeem script for an owner hash. */
export function cauldronRedeemScript(ownerPkh: string): Uint8Array {
  if (!/^[0-9a-f]{40}$/i.test(ownerPkh)) throw new CauldronWithdrawError('Owner public key hash must be 20 bytes of hex');
  return hexToBin(CAULDRON_SCRIPT_PREFIX + ownerPkh.toLowerCase() + CAULDRON_SCRIPT_SUFFIX);
}

/** The pool contract's locking bytecode (p2sh32 of the redeem script). */
export function cauldronPoolLockingBytecode(ownerPkh: string): Uint8Array {
  return encodeLockingBytecodeP2sh32(hash256(cauldronRedeemScript(ownerPkh)));
}

/**
 * Finds the private key whose public key hashes to `ownerPkh`. Pools are owned either by a key of
 * the wallet's dapp chain (pools created through Cauldron over WizardConnect) or by one of its
 * ordinary receive/change keys. Returns undefined when this wallet does not hold the key, so a
 * pool that merely shows up in a scan is never "withdrawn" with a wrong key.
 */
export function findCauldronOwnerKey(
  mnemonic: string,
  parentDerivation: string,
  ownerPkh: string,
  scanCount: number,
): OwnerKey | undefined {
  if (!parentDerivation.startsWith('m/')) return undefined;
  const wanted = ownerPkh.toLowerCase();
  const master = deriveHdPrivateNodeFromSeed(deriveSeedFromBip39Mnemonic(mnemonic));
  const chains: Array<{ index: number; label: string }> = [
    { index: CAULDRON_CHAIN_INDEX, label: 'dapp chain' },
    { index: 0, label: 'receive chain' },
    { index: 1, label: 'change chain' },
  ];
  for (const chain of chains) {
    const chainNode = deriveHdPath(master, `${parentDerivation}/${chain.index}`);
    if (typeof chainNode === 'string') continue;
    for (let index = 0; index < scanCount; index++) {
      const child = deriveHdPrivateNodeChild(chainNode, index);
      if (typeof child === 'string') continue;
      const publicKey = secp256k1.derivePublicKeyCompressed(child.privateKey);
      if (typeof publicKey === 'string') continue;
      if (binToHex(hash160(publicKey)) === wanted) {
        return { privateKey: child.privateKey, publicKey, source: `${chain.label} / index ${index}` };
      }
    }
  }
  return undefined;
}

/** Owner key for a single-key (non-HD) wallet. */
export function ownerKeyFromPrivateKey(privateKey: Uint8Array, ownerPkh: string): OwnerKey | undefined {
  const publicKey = secp256k1.derivePublicKeyCompressed(privateKey);
  if (typeof publicKey === 'string') return undefined;
  if (binToHex(hash160(publicKey)) !== ownerPkh.toLowerCase()) return undefined;
  return { privateKey, publicKey, source: 'wallet key' };
}

const SIGHASH = SigningSerializationFlag.allOutputs | SigningSerializationFlag.utxos | SigningSerializationFlag.forkId;

interface Layout {
  /** Outputs in order: pool (if it stays open), token payout, BCH payout. */
  outputs: Output[];
  payoutSats: bigint;
}

function buildOutputs(
  pool: WithdrawablePool,
  preview: WithdrawPreview,
  payoutLockingBytecode: Uint8Array,
  feeSats: bigint,
): Layout {
  const outputs: Output[] = [];
  const category = hexToBin(pool.tokenId);

  if (!preview.closesPool) {
    outputs.push({
      lockingBytecode: cauldronPoolLockingBytecode(pool.ownerPkh),
      valueSatoshis: preview.remainSats,
      token: { amount: preview.remainTokens, category },
    });
  }

  // The miner fee comes out of the withdrawn BCH: the transaction has no other input.
  const bchAvailable = preview.withdrawSats - feeSats;
  if (preview.withdrawTokens > 0n) {
    const bchAfterTokenOutput = bchAvailable - WITHDRAW_TOKEN_OUTPUT_SATS;
    if (bchAfterTokenOutput >= WITHDRAW_MIN_BCH_OUTPUT_SATS) {
      outputs.push({
        lockingBytecode: payoutLockingBytecode,
        valueSatoshis: WITHDRAW_TOKEN_OUTPUT_SATS,
        token: { amount: preview.withdrawTokens, category },
      });
      outputs.push({ lockingBytecode: payoutLockingBytecode, valueSatoshis: bchAfterTokenOutput });
    } else {
      // Too little BCH to split: one output carries the tokens and whatever BCH is left.
      if (bchAvailable < WITHDRAW_TOKEN_OUTPUT_SATS) {
        throw new CauldronWithdrawError('This share is too small to cover the miner fee. Withdraw a larger share.');
      }
      outputs.push({
        lockingBytecode: payoutLockingBytecode,
        valueSatoshis: bchAvailable,
        token: { amount: preview.withdrawTokens, category },
      });
    }
  } else {
    if (bchAvailable < WITHDRAW_MIN_BCH_OUTPUT_SATS) {
      throw new CauldronWithdrawError('This share is too small to cover the miner fee. Withdraw a larger share.');
    }
    outputs.push({ lockingBytecode: payoutLockingBytecode, valueSatoshis: bchAvailable });
  }

  return { outputs, payoutSats: outputs.filter((_, i) => preview.closesPool || i > 0).reduce((s, o) => s + o.valueSatoshis, 0n) };
}

function unlockingBytecodeFor(signature: Uint8Array, publicKey: Uint8Array, redeemScript: Uint8Array): Uint8Array {
  return flattenBinArray([
    encodeDataPush(flattenBinArray([signature, new Uint8Array([SIGHASH])])),
    encodeDataPush(publicKey),
    encodeDataPush(redeemScript),
  ]);
}

/**
 * Build, sign and verify a transaction withdrawing `bps` basis points of `pool` to
 * `payoutLockingBytecode`. Throws CauldronWithdrawError for anything the person can fix
 * (share too small, remainder too small) and a plain Error if the built transaction fails the
 * script VM, in which case nothing must be broadcast.
 */
export function buildCauldronWithdrawTx(params: {
  pool: WithdrawablePool;
  /** Whole basis points of the pool. Ignored when `share` is given. */
  bps: bigint;
  /** Exact fraction of the pool (used for "withdraw fees"). Takes the place of `bps`. */
  share?: WithdrawShare;
  ownerKey: OwnerKey;
  payoutLockingBytecode: Uint8Array;
  feePerByte: bigint;
}): WithdrawTxResult {
  const { pool, bps, share, ownerKey, payoutLockingBytecode, feePerByte } = params;
  if (!/^[0-9a-f]{64}$/i.test(pool.txid) || !Number.isSafeInteger(pool.vout) || pool.vout < 0) {
    throw new CauldronWithdrawError('Pool outpoint is invalid');
  }
  if (!/^[0-9a-f]{64}$/i.test(pool.tokenId)) throw new CauldronWithdrawError('Pool token category is invalid');
  if (feePerByte < 1n || feePerByte > 10n) throw new CauldronWithdrawError('Fee rate is out of range');

  // The key must really own the pool, or the contract would reject the spend at broadcast.
  if (binToHex(hash160(ownerKey.publicKey)) !== pool.ownerPkh.toLowerCase()) {
    throw new CauldronWithdrawError('This wallet does not hold the key that owns this pool');
  }

  const preview = share ? previewWithdrawShare(pool, share) : previewWithdraw(pool, bps);
  // Pool-size rules only here; the fee rules are checked against the real fee while building.
  const poolProblem = withdrawShareProblem(preview, 0n);
  if (poolProblem) throw new CauldronWithdrawError(poolProblem);

  const redeemScript = cauldronRedeemScript(pool.ownerPkh);
  const poolLockingBytecode = cauldronPoolLockingBytecode(pool.ownerPkh);
  const sourceOutputs: Output[] = [
    {
      lockingBytecode: poolLockingBytecode,
      valueSatoshis: pool.satoshis,
      token: { amount: pool.tokenAmount, category: hexToBin(pool.tokenId) },
    },
  ];

  const assemble = (feeSats: bigint): { transaction: Transaction; layout: Layout } => {
    const layout = buildOutputs(pool, preview, payoutLockingBytecode, feeSats);
    const unsigned: Transaction = {
      version: 2,
      locktime: 0,
      inputs: [
        {
          outpointTransactionHash: hexToBin(pool.txid),
          outpointIndex: pool.vout,
          sequenceNumber: 0,
          unlockingBytecode: new Uint8Array(),
        },
      ],
      outputs: layout.outputs,
    };
    const preimage = generateSigningSerializationBch(
      { inputIndex: 0, sourceOutputs, transaction: unsigned },
      { coveredBytecode: redeemScript, signingSerializationType: new Uint8Array([SIGHASH]) },
    );
    const signature = secp256k1.signMessageHashSchnorr(ownerKey.privateKey, hash256(preimage));
    if (typeof signature === 'string') throw new Error(`Could not sign the withdrawal: ${signature}`);
    const transaction: Transaction = {
      ...unsigned,
      inputs: [{ ...unsigned.inputs[0], unlockingBytecode: unlockingBytecodeFor(signature, ownerKey.publicKey, redeemScript) }],
    };
    return { transaction, layout };
  };

  // Output amounts are fixed-width, so the size depends only on the output layout (one or two payout
  // outputs), which in turn depends on the fee. Iterate until the fee covers the final size.
  let feeSats = 0n;
  let built = assemble(feeSats);
  let txbin = encodeTransaction(built.transaction);
  for (let attempt = 0; attempt < 4 && BigInt(txbin.length) * feePerByte > feeSats; attempt++) {
    feeSats = BigInt(txbin.length) * feePerByte;
    if (feeSats > WITHDRAW_MAX_FEE_SATS) throw new CauldronWithdrawError('Miner fee is unexpectedly high. Nothing was built.');
    built = assemble(feeSats);
    txbin = encodeTransaction(built.transaction);
  }
  if (BigInt(txbin.length) * feePerByte > feeSats) throw new Error('Could not settle on a miner fee for the withdrawal');
  const { transaction, layout } = built;

  // Conservation checks: never trust the builder with tokens.
  const outSats = transaction.outputs.reduce((s, o) => s + o.valueSatoshis, 0n);
  const outTokens = transaction.outputs.reduce((s, o) => s + (o.token?.amount ?? 0n), 0n);
  if (outSats + feeSats !== pool.satoshis) throw new Error('Withdrawal does not balance BCH');
  if (outTokens !== pool.tokenAmount) throw new Error('Withdrawal does not balance tokens');

  const vm = createVirtualMachineBch2025();
  const verdict = vm.verify({ sourceOutputs, transaction });
  if (typeof verdict === 'string') throw new Error(`Withdrawal transaction failed verification: ${verdict}`);

  const payoutTokens = preview.withdrawTokens;
  return {
    txbin,
    txid: binToHex(hash256(txbin).reverse()),
    feeSats,
    payoutSats: layout.payoutSats,
    payoutTokens,
    remainSats: preview.remainSats,
    remainTokens: preview.remainTokens,
    closesPool: preview.closesPool,
  };
}
