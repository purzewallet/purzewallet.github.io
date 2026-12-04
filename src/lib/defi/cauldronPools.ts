// Discovery of Cauldron liquidity pools owned by the wallet.
//
// Ported from Cashonize (src/utils/defi/cauldronPools.ts) and adapted to Purze's types.
//
// A Cauldron pool is a contract written in raw BCH Script, not CashScript, and the only variable
// part of it is the 20-byte public key hash of the pool owner. All pools of one owner therefore
// sit at the same p2sh32 address, so listing an owner's pools is a UTXO lookup on that address.
// Deriving it needs the script template below and nothing else.
//
// Differences from Cashonize, on purpose:
//  - The UTXO lookup is injected (`UtxoLookup`) instead of taking an ElectrumNetworkProvider,
//    because Purze has no @cashonize/bch-wallet-lib. App.vue supplies one built on mainnet-js.
//  - `mapConcurrent` lives here (Cashonize imports it from src/utils/concurrency).
//  - Everything below is read-only: nothing here signs or broadcasts.
import {
  binToHex,
  decodeCashAddress,
  deriveHdPath,
  deriveHdPrivateNodeFromSeed,
  deriveHdPublicNode,
  deriveHdPublicNodeChild,
  deriveSeedFromBip39Mnemonic,
  encodeLockingBytecodeP2sh32,
  hash160,
  hash256,
  hexToBin,
  lockingBytecodeToCashAddress,
} from '@bitauth/libauth';

// Pool lookups in flight at once
export const LOOKUP_CONCURRENCY = 5;

// OP_DEPTH OP_IF OP_DUP OP_HASH160 OP_PUSHBYTES_20
export const CAULDRON_SCRIPT_PREFIX = '746376a914';

// OP_EQUALVERIFY OP_CHECKSIG OP_ELSE <the constant-product swap conditions> OP_ENDIF
export const CAULDRON_SCRIPT_SUFFIX = '88ac67c0d1c0ce88c25288c0cdc0c788c0c6c0d095c0c6c0cc9490539502e80396c0cc7c94c0d3957ca268';

// Chain index of the HD wallet's dapp chain, shared with dapps over WizardConnect as 'defi'.
// A dapp creating a pool owns it with a key on this chain.
export const CAULDRON_CHAIN_INDEX = 7;

export type CauldronNetworkPrefix = 'bitcoincash' | 'bchtest' | 'bchreg';

/** The slice of a mainnet-js UTXO this module reads. */
export interface CauldronUtxo {
  txid: string;
  vout: number;
  satoshis: bigint | number;
  token?: { category: string; amount: bigint | number | string; nft?: unknown };
}

/** Returns the UTXOs locked to a cashaddr. Must throw / reject when the server cannot be reached. */
export type UtxoLookup = (address: string) => Promise<CauldronUtxo[]>;

export interface CauldronPool {
  ownerPkh: string;
  txid: string;
  vout: number;
  satoshis: bigint;
  tokenId: string;
  tokenAmount: bigint;
}

export interface CauldronPosition extends CauldronPool {
  /** Token-aware address of the pool contract (all pools of one owner share it). */
  poolAddress: string;
}

export interface CauldronFetchResult {
  pools: CauldronPool[];
  /** Owner hashes whose lookup failed. If every lookup failed the caller should show an error, not "no pools". */
  failedOwners: string[];
}

function deriveAddress(ownerPkh: string, networkPrefix: string, tokenSupport: boolean): string {
  if (!/^[0-9a-f]{40}$/i.test(ownerPkh)) throw new Error('Owner public key hash must be 20 bytes of hex');
  const contractScript = hexToBin(CAULDRON_SCRIPT_PREFIX + ownerPkh.toLowerCase() + CAULDRON_SCRIPT_SUFFIX);
  const lockingBytecode = encodeLockingBytecodeP2sh32(hash256(contractScript));
  const result = lockingBytecodeToCashAddress({
    bytecode: lockingBytecode,
    prefix: networkPrefix as CauldronNetworkPrefix,
    tokenSupport,
  });
  if (typeof result === 'string') throw new Error(`Failed to derive Cauldron pool address: ${result}`);
  return result.address;
}

/** The token-aware address of the contract holding all Cauldron pools of one owner. */
export function cauldronPoolAddress(ownerPkh: string, networkPrefix: string): string {
  return deriveAddress(ownerPkh, networkPrefix, true);
}

/** Same contract, plain (non token-aware) encoding. Used for the Electrum lookup. */
export function cauldronPoolLookupAddress(ownerPkh: string, networkPrefix: string): string {
  return deriveAddress(ownerPkh, networkPrefix, false);
}

/**
 * Public key hashes of the first `count` addresses on the wallet's dapp chain. Derived through the
 * chain's public node, so no private keys for these addresses are created along the way.
 * The libauth derivation functions throw on invalid input rather than returning an error.
 */
export function cauldronChainPublicKeyHashes(mnemonic: string, parentDerivation: string, count: number): string[] {
  const seed = deriveSeedFromBip39Mnemonic(mnemonic);
  const chainNode = deriveHdPath(deriveHdPrivateNodeFromSeed(seed), `${parentDerivation}/${CAULDRON_CHAIN_INDEX}`);
  if (typeof chainNode === 'string') throw new Error(`Cannot derive Cauldron chain: ${chainNode}`);
  const chainPublicNode = deriveHdPublicNode(chainNode);
  const publicKeyHashes: string[] = [];
  for (let index = 0; index < count; index++) {
    const addressNode = deriveHdPublicNodeChild(chainPublicNode, index);
    if (typeof addressNode === 'string') throw new Error(`Cannot derive Cauldron address ${index}: ${addressNode}`);
    publicKeyHashes.push(binToHex(hash160(addressNode.publicKey)));
  }
  return publicKeyHashes;
}

/** 20-byte hash of a P2PKH cashaddr (any prefix form), or undefined for anything else. */
export function publicKeyHashFromAddress(address: string): string | undefined {
  const trimmed = address.trim().replace(/^bch:/, '');
  const withPrefix = trimmed.includes(':') ? trimmed : `bitcoincash:${trimmed}`;
  let decoded = decodeCashAddress(withPrefix);
  if (typeof decoded === 'string') {
    decoded = decodeCashAddress(trimmed.includes(':') ? trimmed : `bchtest:${trimmed}`);
    if (typeof decoded === 'string') return undefined;
  }
  if (decoded.payload.length !== 20 || !String(decoded.type).startsWith('p2pkh')) return undefined;
  return binToHex(decoded.payload);
}

/** Runs `worker` over `items` with at most `limit` in flight; the next starts as one finishes. */
export async function mapConcurrent<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, run));
  return results;
}

/**
 * Look up the pools owned by each of the given public key hashes. A lookup that fails is recorded
 * and skipped, so one unreachable request does not hide the pools found for the other addresses.
 * Duplicate owner hashes are looked up once.
 */
export async function fetchCauldronPools(
  lookup: UtxoLookup,
  ownerPkhs: string[],
  networkPrefix: string,
): Promise<CauldronFetchResult> {
  const owners = [...new Set(ownerPkhs.map((pkh) => pkh.toLowerCase()))];
  const failedOwners: string[] = [];

  async function lookupPools(ownerPkh: string): Promise<CauldronPool[]> {
    try {
      const utxos = await lookup(cauldronPoolLookupAddress(ownerPkh, networkPrefix));
      // a pool always holds a fungible token amount, anything else at the address is not one
      return utxos
        .filter((utxo) => utxo.token && BigInt(utxo.token.amount) > 0n && !utxo.token.nft)
        .map((utxo) => ({
          ownerPkh,
          txid: utxo.txid,
          vout: utxo.vout,
          satoshis: BigInt(utxo.satoshis),
          tokenId: utxo.token!.category,
          tokenAmount: BigInt(utxo.token!.amount),
        }));
    } catch (error) {
      console.error(`Failed to fetch Cauldron pools for ${ownerPkh}:`, error);
      failedOwners.push(ownerPkh);
      return [];
    }
  }

  const pools = (await mapConcurrent(owners, LOOKUP_CONCURRENCY, lookupPools)).flat();
  return { pools, failedOwners };
}

/** Attach the (token-aware) pool contract address to each pool. */
export function toPositions(pools: CauldronPool[], networkPrefix: string): CauldronPosition[] {
  return pools.map((pool) => ({ ...pool, poolAddress: cauldronPoolAddress(pool.ownerPkh, networkPrefix) }));
}

/**
 * Value of a position in satoshis. A Cauldron pool is a constant-product market maker, so at the
 * pool's own price both sides are worth the same: the owner's stake is twice the BCH reserve.
 * This is derived from the pool itself, so it needs no price feed and stays consistent with what
 * Cauldron would pay out at the pool's current price. Rounding is toward zero.
 */
export function positionValueSats(position: Pick<CauldronPool, 'satoshis'>): bigint {
  return position.satoshis * 2n;
}

export function totalValueSats(positions: Pick<CauldronPool, 'satoshis'>[]): bigint {
  return positions.reduce((sum, p) => sum + positionValueSats(p), 0n);
}
