// Putting liquidity INTO a Cauldron pool: adding to a pool the wallet owns, or opening a new one.
//
// Opening a new pool is just a payment: send BCH and tokens to the pool contract address that
// belongs to one of the wallet's own keys (the "owner key"). The ratio you send IS the pool's starting
// price, so the helpers here make mistakes in that ratio loud.
//
// Adding to an existing pool needs a spend: the owner key unlocks the pool output and the transaction
// re-creates it with more BCH and more tokens. Wallet funds cannot be signed by this module (it only
// holds the owner key), so the flow is two steps:
//   1. The wallet pays exactly the BCH + tokens to add (plus a small miner-fee buffer) to the owner
//      key's own address. This is an ordinary wallet payment.
//   2. buildAddLiquidityTx() spends the pool and that one funding output together. Both inputs belong
//      to the owner key, so it can sign them, and the VM checks the result before anything is sent.
// Nothing here touches the network. The caller broadcasts the returned bytes.
import {
  binToHex,
  createVirtualMachineBch2025,
  encodeDataPush,
  encodeLockingBytecodeP2pkh,
  encodeTransaction,
  flattenBinArray,
  generateSigningSerializationBch,
  hash160,
  hash256,
  hexToBin,
  lockingBytecodeToCashAddress,
  secp256k1,
  SigningSerializationFlag,
  type Output,
  type Transaction,
} from '@bitauth/libauth';
import {
  CAULDRON_MIN_POOL_SATS,
  CauldronWithdrawError,
  cauldronPoolLockingBytecode,
  cauldronRedeemScript,
  WITHDRAW_FEE_PER_BYTE,
  WITHDRAW_MIN_BCH_OUTPUT_SATS,
  type OwnerKey,
  type WithdrawablePool,
} from './cauldronWithdraw';

/** BCH sent along with a deposit to pay the miner fee of step 2 (the leftover comes back as change). */
export const DEPOSIT_FUNDING_BUFFER_SATS = 1_500n;
/** A new pool must start with at least this much BCH: Cauldron does not list smaller pools (0.05 BCH). */
export const MIN_NEW_POOL_SATS = CAULDRON_MIN_POOL_SATS;
/** Adding liquidity must not move the pool price by more than this (basis points). */
export const DEPOSIT_MAX_PRICE_MOVE_BPS = 100n;
/** Safety ceiling for the miner fee of the deposit transaction, in sats. */
export const DEPOSIT_MAX_FEE_SATS = 5_000n;
/** A new pool priced further than this from the market (basis points) needs an explicit confirmation. */
export const NEW_POOL_PRICE_WARN_BPS = 300n;

export type DepositPool = Pick<WithdrawablePool, 'ownerPkh' | 'txid' | 'vout' | 'satoshis' | 'tokenId' | 'tokenAmount'>;

/** The funding output made in step 1, as read back from the network. */
export interface FundingUtxo {
  txid: string;
  vout: number;
  satoshis: bigint;
  tokenId: string;
  tokenAmount: bigint;
}

export interface AddLiquidityPreview {
  addSats: bigint;
  addTokens: bigint;
  newSats: bigint;
  newTokens: bigint;
  /** How far the price moves because of rounding, in basis points. Should be 0 or tiny. */
  priceMoveBps: bigint;
  /** The new total of the pool as a share of what it holds after the deposit, in basis points. */
  addedShareBps: bigint;
}

export interface AddLiquidityTxResult {
  txbin: Uint8Array;
  txid: string;
  feeSats: bigint;
  /** BCH that comes back to the wallet as change. */
  changeSats: bigint;
  newSats: bigint;
  newTokens: bigint;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** Tokens that must go in with `sats` so the pool keeps its price. Rounds up, so the pool never gets less. */
export function matchingTokensForSats(pool: Pick<DepositPool, 'satoshis' | 'tokenAmount'>, sats: bigint): bigint {
  if (pool.satoshis <= 0n) throw new CauldronWithdrawError('The pool has no BCH');
  return ceilDiv(sats * pool.tokenAmount, pool.satoshis);
}

/** BCH that must go in with `tokens` so the pool keeps its price. Rounds up. */
export function matchingSatsForTokens(pool: Pick<DepositPool, 'satoshis' | 'tokenAmount'>, tokens: bigint): bigint {
  if (pool.tokenAmount <= 0n) throw new CauldronWithdrawError('The pool has no tokens');
  return ceilDiv(tokens * pool.satoshis, pool.tokenAmount);
}

/** Price move (basis points) when `addSats` + `addTokens` join a pool. 0 means the price is unchanged. */
export function depositPriceMoveBps(pool: Pick<DepositPool, 'satoshis' | 'tokenAmount'>, addSats: bigint, addTokens: bigint): bigint {
  // price = sats / tokens. Compare (S + a) / (T + b) with S / T without dividing.
  const before = pool.satoshis * (pool.tokenAmount + addTokens);
  const after = (pool.satoshis + addSats) * pool.tokenAmount;
  const diff = before > after ? before - after : after - before;
  return (diff * 10_000n) / before;
}

/** Why this deposit cannot be made, or '' when it can. */
export function addLiquidityProblem(pool: Pick<DepositPool, 'satoshis' | 'tokenAmount'>, addSats: bigint, addTokens: bigint): string {
  if (addSats <= 0n || addTokens <= 0n) return 'Enter an amount to add.';
  if (addSats < WITHDRAW_MIN_BCH_OUTPUT_SATS) return 'This amount is too small to add. Add a little more.';
  if (depositPriceMoveBps(pool, addSats, addTokens) > DEPOSIT_MAX_PRICE_MOVE_BPS) {
    return 'The BCH and token amounts do not match the pool’s price. Change one amount and the other follows.';
  }
  return '';
}

export function previewAddLiquidity(pool: Pick<DepositPool, 'satoshis' | 'tokenAmount'>, addSats: bigint, addTokens: bigint): AddLiquidityPreview {
  const newSats = pool.satoshis + addSats;
  return {
    addSats,
    addTokens,
    newSats,
    newTokens: pool.tokenAmount + addTokens,
    priceMoveBps: depositPriceMoveBps(pool, addSats, addTokens),
    addedShareBps: newSats > 0n ? (addSats * 10_000n) / newSats : 0n,
  };
}

/** Why a new pool cannot be opened with these amounts, or '' when it can. */
export function newPoolProblem(sats: bigint, tokens: bigint): string {
  if (tokens <= 0n) return 'Enter how many tokens to add.';
  if (sats < MIN_NEW_POOL_SATS) return 'Cauldron only lists pools with at least 0.05 BCH, so a smaller pool could not be traded. Add more BCH.';
  return '';
}

/**
 * How far a new pool's starting price is from the market, in basis points, or undefined when there
 * is no market price. `marketSatsPerUnit` is the price of ONE smallest token unit in sats.
 */
export function newPoolPriceGapBps(sats: bigint, tokens: bigint, marketSatsPerUnit: number | null | undefined): bigint | undefined {
  if (tokens <= 0n || !marketSatsPerUnit || !Number.isFinite(marketSatsPerUnit) || marketSatsPerUnit <= 0) return undefined;
  const poolPrice = Number(sats) / Number(tokens);
  return BigInt(Math.round((Math.abs(poolPrice - marketSatsPerUnit) / marketSatsPerUnit) * 10_000));
}

/**
 * The token-aware address of the pool contract owned by `ownerPkh`. A payment here (BCH plus tokens in
 * one output) is what opens a pool. Token-aware, so wallets will put tokens on it.
 */
export function cauldronPoolTokenAddress(ownerPkh: string): string {
  const address = lockingBytecodeToCashAddress({ bytecode: cauldronPoolLockingBytecode(ownerPkh), prefix: 'bitcoincash', tokenSupport: true });
  if (typeof address === 'string') throw new CauldronWithdrawError(`Could not derive the pool address: ${address}`);
  return address.address;
}

/** The owner key's own token-aware P2PKH address: where step 1 of a deposit pays to. */
export function ownerFundingAddress(ownerKey: OwnerKey): string {
  const address = lockingBytecodeToCashAddress({
    bytecode: encodeLockingBytecodeP2pkh(hash160(ownerKey.publicKey)),
    prefix: 'bitcoincash',
    tokenSupport: true,
  });
  if (typeof address === 'string') throw new CauldronWithdrawError(`Could not derive the funding address: ${address}`);
  return address.address;
}

/** Reads a UTXO from whatever shape the wallet / Electrum provider returns. Undefined when it is not a usable output. */
export function normalizeFundingUtxo(raw: unknown): FundingUtxo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const utxo = raw as Record<string, unknown>;
  const txid = String(utxo.txid ?? utxo.tx_hash ?? '');
  const vout = Number(utxo.vout ?? utxo.tx_pos ?? utxo.outpointIndex);
  const satoshis = utxo.satoshis ?? utxo.value;
  if (!/^[0-9a-f]{64}$/i.test(txid) || !Number.isSafeInteger(vout) || vout < 0) return undefined;
  if (typeof satoshis !== 'number' && typeof satoshis !== 'bigint' && typeof satoshis !== 'string') return undefined;
  const token = utxo.token as Record<string, unknown> | undefined;
  const category = token?.category ?? token?.tokenId;
  const amount = token?.amount;
  if (typeof category !== 'string' || !/^[0-9a-f]{64}$/i.test(category)) return undefined;
  if (token?.nft) return undefined; // never treat an NFT-carrying output as a plain funding output
  return {
    txid: txid.toLowerCase(),
    vout,
    satoshis: BigInt(satoshis),
    tokenId: category.toLowerCase(),
    tokenAmount: typeof amount === 'bigint' ? amount : BigInt((amount as number | string | undefined) ?? 0),
  };
}

/**
 * Picks the output made by the step-1 payment out of the owner address's UTXOs: the right transaction,
 * the right token, and exactly the token amount that was sent. Undefined until it shows up.
 */
export function findFundingUtxo(utxos: unknown[], expected: { txid: string; tokenId: string; tokenAmount: bigint; minSats: bigint }): FundingUtxo | undefined {
  for (const raw of utxos) {
    const utxo = normalizeFundingUtxo(raw);
    if (!utxo) continue;
    if (utxo.txid !== expected.txid.toLowerCase()) continue;
    if (utxo.tokenId !== expected.tokenId.toLowerCase()) continue;
    if (utxo.tokenAmount !== expected.tokenAmount) continue;
    if (utxo.satoshis < expected.minSats) continue;
    return utxo;
  }
  return undefined;
}

const SIGHASH = SigningSerializationFlag.allOutputs | SigningSerializationFlag.utxos | SigningSerializationFlag.forkId;

/**
 * Step 2: spend the pool and the funding output together and re-create the pool with the extra BCH and
 * tokens. Throws CauldronWithdrawError for anything the person can fix, and a plain Error if the built
 * transaction fails the script VM (nothing must be broadcast then).
 */
export function buildAddLiquidityTx(params: {
  pool: DepositPool;
  ownerKey: OwnerKey;
  funding: FundingUtxo;
  addSats: bigint;
  addTokens: bigint;
  /** Where leftover BCH goes (the wallet's own address). */
  changeLockingBytecode: Uint8Array;
  feePerByte?: bigint;
}): AddLiquidityTxResult {
  const { pool, ownerKey, funding, addSats, addTokens, changeLockingBytecode } = params;
  const feePerByte = params.feePerByte ?? WITHDRAW_FEE_PER_BYTE;
  if (feePerByte < 1n || feePerByte > 10n) throw new CauldronWithdrawError('Fee rate is out of range');
  if (!/^[0-9a-f]{64}$/i.test(pool.txid) || !Number.isSafeInteger(pool.vout) || pool.vout < 0) throw new CauldronWithdrawError('Pool outpoint is invalid');
  if (!/^[0-9a-f]{64}$/i.test(pool.tokenId)) throw new CauldronWithdrawError('Pool token category is invalid');

  const ownerHash = hash160(ownerKey.publicKey);
  if (binToHex(ownerHash) !== pool.ownerPkh.toLowerCase()) {
    throw new CauldronWithdrawError('This wallet does not hold the key that owns this pool');
  }
  const problem = addLiquidityProblem(pool, addSats, addTokens);
  if (problem) throw new CauldronWithdrawError(problem);
  if (funding.tokenId.toLowerCase() !== pool.tokenId.toLowerCase()) throw new CauldronWithdrawError('The funding output holds a different token');
  if (funding.tokenAmount !== addTokens) throw new CauldronWithdrawError('The funding output does not hold the tokens to add');
  if (funding.satoshis <= addSats) throw new CauldronWithdrawError('The funding output is too small to cover the miner fee');

  const category = hexToBin(pool.tokenId);
  const redeemScript = cauldronRedeemScript(pool.ownerPkh);
  const poolLocking = cauldronPoolLockingBytecode(pool.ownerPkh);
  const fundingLocking = encodeLockingBytecodeP2pkh(ownerHash);
  const sourceOutputs: Output[] = [
    { lockingBytecode: poolLocking, valueSatoshis: pool.satoshis, token: { amount: pool.tokenAmount, category } },
    { lockingBytecode: fundingLocking, valueSatoshis: funding.satoshis, token: { amount: funding.tokenAmount, category } },
  ];
  const newSats = pool.satoshis + addSats;
  const newTokens = pool.tokenAmount + addTokens;

  const assemble = (feeSats: bigint): { transaction: Transaction; changeSats: bigint } => {
    const spare = funding.satoshis - addSats - feeSats;
    if (spare < 0n) throw new CauldronWithdrawError('The funding output is too small to cover the miner fee');
    const outputs: Output[] = [{ lockingBytecode: poolLocking, valueSatoshis: newSats, token: { amount: newTokens, category } }];
    let changeSats = 0n;
    if (spare >= WITHDRAW_MIN_BCH_OUTPUT_SATS) {
      changeSats = spare;
      outputs.push({ lockingBytecode: changeLockingBytecode, valueSatoshis: changeSats });
    }
    // A leftover under the dust limit cannot be an output; it simply goes to the miners.
    const unsigned: Transaction = {
      version: 2,
      locktime: 0,
      inputs: [
        { outpointTransactionHash: hexToBin(pool.txid), outpointIndex: pool.vout, sequenceNumber: 0, unlockingBytecode: new Uint8Array() },
        { outpointTransactionHash: hexToBin(funding.txid), outpointIndex: funding.vout, sequenceNumber: 0, unlockingBytecode: new Uint8Array() },
      ],
      outputs,
    };
    const sign = (inputIndex: number, coveredBytecode: Uint8Array): Uint8Array => {
      const preimage = generateSigningSerializationBch(
        { inputIndex, sourceOutputs, transaction: unsigned },
        { coveredBytecode, signingSerializationType: new Uint8Array([SIGHASH]) },
      );
      const signature = secp256k1.signMessageHashSchnorr(ownerKey.privateKey, hash256(preimage));
      if (typeof signature === 'string') throw new Error(`Could not sign the deposit: ${signature}`);
      return flattenBinArray([signature, new Uint8Array([SIGHASH])]);
    };
    const poolSignature = sign(0, redeemScript);
    const fundingSignature = sign(1, fundingLocking);
    const transaction: Transaction = {
      ...unsigned,
      inputs: [
        { ...unsigned.inputs[0], unlockingBytecode: flattenBinArray([encodeDataPush(poolSignature), encodeDataPush(ownerKey.publicKey), encodeDataPush(redeemScript)]) },
        { ...unsigned.inputs[1], unlockingBytecode: flattenBinArray([encodeDataPush(fundingSignature), encodeDataPush(ownerKey.publicKey)]) },
      ],
    };
    return { transaction, changeSats };
  };

  // The size depends on the output layout (with or without change), which depends on the fee. Iterate.
  let feeSats = 0n;
  let built = assemble(feeSats);
  let txbin = encodeTransaction(built.transaction);
  for (let attempt = 0; attempt < 4 && BigInt(txbin.length) * feePerByte > feeSats; attempt++) {
    feeSats = BigInt(txbin.length) * feePerByte;
    if (feeSats > DEPOSIT_MAX_FEE_SATS) throw new CauldronWithdrawError('Miner fee is unexpectedly high. Nothing was built.');
    built = assemble(feeSats);
    txbin = encodeTransaction(built.transaction);
  }
  if (BigInt(txbin.length) * feePerByte > feeSats) throw new Error('Could not settle on a miner fee for the deposit');
  const { transaction, changeSats } = built;

  // The BCH that did not go into the pool or back as change is the fee; never let it be large.
  const outSats = transaction.outputs.reduce((sum, o) => sum + o.valueSatoshis, 0n);
  const outTokens = transaction.outputs.reduce((sum, o) => sum + (o.token?.amount ?? 0n), 0n);
  const inSats = pool.satoshis + funding.satoshis;
  const paidToMiners = inSats - outSats;
  if (paidToMiners < feeSats || paidToMiners > feeSats + WITHDRAW_MIN_BCH_OUTPUT_SATS) throw new Error('Deposit does not balance BCH');
  if (outTokens !== pool.tokenAmount + funding.tokenAmount) throw new Error('Deposit does not balance tokens');

  const vm = createVirtualMachineBch2025();
  const verdict = vm.verify({ sourceOutputs, transaction });
  if (typeof verdict === 'string') throw new Error(`Deposit transaction failed verification: ${verdict}`);

  return { txbin, txid: binToHex(hash256(txbin).reverse()), feeSats: paidToMiners, changeSats, newSats, newTokens };
}
