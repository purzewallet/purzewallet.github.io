import { binToHex, decodeTransaction, hexToBin, lockingBytecodeToCashAddress, secp256k1 } from '@bitauth/libauth';
import type { WcSignTransactionRequest } from '@bch-wc2/interfaces';
import type { HDWallet, Wallet } from 'mainnet-js';
import { createSignedWcTransactionWithKeys } from '../wcSigning';
import { keyForAddress, lockingBytecodeForAddress, TRANSACTION_FEE_PER_BYTE } from './cauldronLimitOrders';
import type { GuanacoPool } from './guanaco';
import { guanacoRedeemScript, p2sh32LockingBytecode } from './guanacoScript';
import { checkGuanacoPlan, planGuanacoSwap, type GuanacoSwapPlan, type PlanWalletUtxo, type SwapDirection } from './guanacoSwapPlan';
import { buildUnsignedTransaction, transactionDiffersFromPlan, type UnsignedTransaction } from './guanacoTx';

/**
 * Builds and signs a Guanaco swap for the active wallet. It reuses Purze's existing signer and touches nothing of
 * the Cauldron swap. `prepareGuanacoSwap` only prepares: it signs but never sends. Sending is a separate call.
 *
 * Safety, in order: the pool's script is rebuilt and matched to its own address; the pool coin is read fresh from the
 * chain, not from the indexer; the plan is re-checked from scratch against the pool rules and the wallet's own books;
 * and the signed transaction is decoded and compared with the plan before it is returned.
 */

interface ChainUtxo {
  txid: string;
  vout: number;
  satoshis: bigint | number;
  address?: string;
  token?: { category: string; amount: bigint | number | string; nft?: unknown };
}

export interface PreparedGuanacoSwap {
  txBin: Uint8Array;
  txHex: string;
  plan: GuanacoSwapPlan;
}

export interface PrepareGuanacoSwapArgs {
  wallet: Wallet | HDWallet;
  walletAddress: string;
  pool: GuanacoPool;
  direction: SwapDirection;
  supplyRaw: bigint;
  minDemandRaw?: bigint;
}

function sameOutpoint(utxo: { txid: string; vout: number }, pool: GuanacoPool): boolean {
  return pool.txid !== null && pool.vout !== null && utxo.txid.toLowerCase() === pool.txid && utxo.vout === pool.vout;
}

export async function prepareGuanacoSwap(args: PrepareGuanacoSwapArgs): Promise<PreparedGuanacoSwap> {
  const { wallet, walletAddress, pool, direction, supplyRaw } = args;
  if (!pool.verified || !pool.owner || !pool.fee || !pool.lockingBytecode) throw new Error('This Guanaco pool could not be verified');

  // 1. The pool's script must hash to the pool's own address.
  const redeemScript = guanacoRedeemScript(pool.owner, pool.fee);
  if ((await p2sh32LockingBytecode(redeemScript)) !== pool.lockingBytecode) throw new Error('Pool script does not match its address');

  // 2. Read the pool coin from the chain, not from the indexer.
  const poolAddress = lockingBytecodeToCashAddress({ bytecode: hexToBin(pool.lockingBytecode), prefix: 'bitcoincash', tokenSupport: true });
  if (typeof poolAddress === 'string') throw new Error(`Could not derive the pool address: ${poolAddress}`);
  const provider = (wallet as unknown as { provider?: { getUtxos?: (address: string) => Promise<ChainUtxo[]> } }).provider;
  if (!provider || typeof provider.getUtxos !== 'function') throw new Error('The wallet connection is not available');
  const onChain = (await provider.getUtxos(poolAddress.address)).filter(
    (utxo) => utxo.token && !utxo.token.nft && utxo.token.category.toLowerCase() === pool.category,
  );
  if (onChain.length === 0) throw new Error('This pool no longer holds the token');
  const live = onChain.find((utxo) => sameOutpoint(utxo, pool))
    ?? onChain.reduce((best, utxo) => (BigInt(utxo.satoshis) > BigInt(best.satoshis) ? utxo : best));

  // 3. The wallet's own coins.
  const walletCoins = await wallet.getUtxos();
  const keyed = new Map<string, { address: string; privateKey: Uint8Array }>();
  const walletUtxos: PlanWalletUtxo[] = walletCoins.map((utxo) => {
    const key = keyForAddress(wallet, utxo.address);
    if (key) keyed.set(`${utxo.txid}:${utxo.vout}`, { address: utxo.address, privateKey: key });
    return {
      txid: utxo.txid.toLowerCase(),
      vout: utxo.vout,
      satoshis: BigInt(utxo.satoshis),
      lockingBytecode: binToHex(lockingBytecodeForAddress(utxo.address)),
      token: utxo.token ? { category: utxo.token.category.toLowerCase(), amount: BigInt(utxo.token.amount), hasNft: Boolean(utxo.token.nft) } : undefined,
    };
  }).filter((utxo) => keyed.has(`${utxo.txid}:${utxo.vout}`));
  const walletLockingBytecode = binToHex(lockingBytecodeForAddress(walletAddress));

  // 4. Plan, then check the plan from scratch.
  const planned = planGuanacoSwap({
    direction,
    supplyRaw,
    pool: {
      txid: live.txid.toLowerCase(), vout: live.vout, satoshis: BigInt(live.satoshis), tokenRaw: BigInt(live.token!.amount),
      category: pool.category, lockingBytecode: pool.lockingBytecode,
    },
    fee: pool.fee,
    walletUtxos,
    walletLockingBytecode,
    feePerByte: TRANSACTION_FEE_PER_BYTE,
    redeemScriptBytes: redeemScript.length,
    minDemandRaw: args.minDemandRaw,
  });
  if (planned.kind === 'unavailable') throw new Error(planned.message);
  const plan = planned.plan;
  const problem = checkGuanacoPlan(plan, pool.fee, walletLockingBytecode);
  if (problem) throw new Error(`Swap plan rejected: ${problem}`);

  // 5. Sign the wallet's inputs with the existing signer; the pool input is already complete.
  const unsigned = buildUnsignedTransaction(plan, redeemScript);
  const sourceOutputs = plan.inputs.map((input, index) => ({
    outpointIndex: unsigned.inputs[index].outpointIndex,
    outpointTransactionHash: unsigned.inputs[index].outpointTransactionHash,
    sequenceNumber: unsigned.inputs[index].sequenceNumber,
    unlockingBytecode: unsigned.inputs[index].unlockingBytecode,
    lockingBytecode: hexToBin(input.lockingBytecode),
    valueSatoshis: input.satoshis,
    ...(input.token ? { token: { amount: input.token.amount, category: hexToBin(input.token.category) } } : {}),
  }));
  const keyForInput = (index: number) => {
    const input = plan.inputs[index];
    if (input.kind !== 'wallet') return undefined;
    const key = keyed.get(`${input.txid}:${input.vout}`);
    if (!key) throw new Error('A signing key is missing for one of the wallet coins');
    const publicKey = secp256k1.derivePublicKeyCompressed(key.privateKey);
    if (typeof publicKey === 'string') throw new Error(`Could not derive the public key: ${publicKey}`);
    return { privateKey: key.privateKey, pubkeyCompressed: publicKey, lockingBytecodeHex: input.lockingBytecode };
  };
  const txBin = createSignedWcTransactionWithKeys(
    { transaction: unsigned, sourceOutputs } as unknown as WcSignTransactionRequest,
    keyForInput,
  );

  // 6. Decode what was signed and compare it with the plan; then make sure the network fee rate is met.
  const decoded = decodeTransaction(txBin);
  if (typeof decoded === 'string') throw new Error(`The signed transaction could not be read: ${decoded}`);
  const differs = transactionDiffersFromPlan(decoded as unknown as UnsignedTransaction, plan, redeemScript);
  if (differs) throw new Error(`The signed transaction does not match the plan: ${differs}`);
  if (plan.summary.minerFeeSats < BigInt(txBin.length) * TRANSACTION_FEE_PER_BYTE) throw new Error('The network fee would be too low for this transaction');

  return { txBin, txHex: binToHex(txBin), plan };
}

/** Sends a prepared swap. Separate from preparing so a swap can be previewed without ever being broadcast. */
export async function submitGuanacoSwap(wallet: Wallet | HDWallet, prepared: PreparedGuanacoSwap): Promise<string> {
  return wallet.submitTransaction(prepared.txBin);
}
