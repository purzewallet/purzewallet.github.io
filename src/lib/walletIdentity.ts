// Duplicate-wallet detection: the pure part.
//
// Everything here is deterministic and has no dependency on mainnet-js or libauth, so it can be
// unit-tested in plain Node. The pieces that need those libraries (address decoding and address
// derivation) live in duplicateWallet.ts and are passed in where needed.
//
// Nothing in this file writes anything anywhere. In particular no seed hash is ever persisted:
// hashes are recomputed from the wallet ids that already exist in storage, so existing wallets
// need no migration and no new secret-derived data is left lying around.

import { DERIVATION_PATHS, parseDerivationPath } from './derivation';

/** The default derivation path for every check and derivation (BCH, SLIP-44 coin type 145). */
export const DEFAULT_DERIVATION_PATH: string = DERIVATION_PATHS.standard.parent; // m/44'/145'/0'

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/**
 * Trim, lowercase, collapse whitespace to single spaces. NFKD matches how BIP39 treats phrases,
 * so visually identical phrases typed with different unicode forms still compare equal.
 */
export function normalizeMnemonic(raw: string): string {
  return raw.normalize('NFKD').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Normalises a private key for comparison.
 *  - WIF is base58, which is CASE-SENSITIVE: it is only trimmed, never lower-cased (lower-casing
 *    would silently turn it into a different, invalid key).
 *  - A raw 32-byte hex key may come with a 0x prefix and in any case: it is stripped of 0x and
 *    lower-cased.
 */
export function normalizePrivateKey(raw: string): { kind: 'wif' | 'hex'; value: string } {
  const compact = raw.trim().replace(/\s+/g, '');
  const withoutPrefix = compact.replace(/^0x/i, '');
  if (/^[0-9a-fA-F]{64}$/.test(withoutPrefix)) return { kind: 'hex', value: withoutPrefix.toLowerCase() };
  return { kind: 'wif', value: compact };
}

/** SHA-256 (hex) of the normalised phrase. Same phrase in any spacing/case gives the same hash. */
export async function hashMnemonic(mnemonic: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Secure hashing is not available in this browser context.');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(normalizeMnemonic(mnemonic)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Paths and wallet ids
// ---------------------------------------------------------------------------

export type SplitPath = { accountPath: string; fullPath: string; chain: number; index: number };

/** Accepts an account path (m/44'/145'/0') or a full path (.../0/0). Returns null if invalid. */
export function splitPath(path: string): SplitPath | null {
  const parsed = parseDerivationPath(path);
  if (!parsed.ok) return null;
  const { purpose, coinType, account, chain, index, isFull } = parsed.value;
  const accountPath = `m/${purpose}'/${coinType}'/${account}'`;
  const c = isFull ? (chain ?? 0) : 0;
  const i = isFull ? (index ?? 0) : 0;
  return { accountPath, fullPath: `${accountPath}/${c}/${i}`, chain: c, index: i };
}

export type ParsedWalletId =
  | { kind: 'seed' | 'hd'; mnemonic: string; path: string }
  | { kind: 'wif'; wif: string };

/**
 * Reads the ids the app already stores:
 *   hd:mainnet:<phrase>:<account path>   seed:mainnet:<phrase>:<full path>   wif:mainnet:<key>
 * Returns null for anything else (e.g. watch-only), which is simply not compared.
 */
export function parseWalletId(walletId: string): ParsedWalletId | null {
  const match = /^(hd|seed|wif):(mainnet|testnet):(.+)$/.exec(walletId);
  if (!match) return null;
  const [, kind, , rest] = match;
  if (kind === 'wif') return { kind: 'wif', wif: rest };
  const cut = rest.lastIndexOf(':');
  const hasPath = cut !== -1 && rest.slice(cut + 1).startsWith('m/');
  return {
    kind: kind as 'seed' | 'hd',
    mnemonic: hasPath ? rest.slice(0, cut) : rest,
    path: hasPath ? rest.slice(cut + 1) : DEFAULT_DERIVATION_PATH,
  };
}

// ---------------------------------------------------------------------------
// Fingerprints
// ---------------------------------------------------------------------------

export type WalletFingerprint = {
  name: string;
  kind: 'seed' | 'hd' | 'wif';
  /** The wallet's first address as displayed (cashaddr). */
  address: string;
  /** Canonical form of `address` (same for legacy / cashaddr / token-aware / any case). */
  addressKey: string | null;
  /** SHA-256 of the normalised recovery phrase; null for WIF wallets. */
  seedHash: string | null;
  /** m/44'/145'/0'-style account path; null for WIF wallets. */
  accountPath: string | null;
  /** Full path of the single address (seed wallets) or index 0 of the chain (HD). */
  fullPath: string | null;
  walletId?: string;
};

export type AddressNormalizer = (address: string) => string | null;

/** Fingerprint of a wallet that already exists in storage (or is inside a backup). */
export async function fingerprintFromWalletId(
  name: string,
  walletId: string,
  address: string | null | undefined,
  normalizeAddress: AddressNormalizer,
): Promise<WalletFingerprint | null> {
  const parsed = parseWalletId(walletId);
  if (!parsed) return null;
  const shownAddress = address ?? '';
  const addressKey = shownAddress ? normalizeAddress(shownAddress) : null;
  if (parsed.kind === 'wif') {
    return { name, kind: 'wif', address: shownAddress, addressKey, seedHash: null, accountPath: null, fullPath: null, walletId };
  }
  const split = splitPath(parsed.path);
  return {
    name,
    kind: parsed.kind,
    address: shownAddress,
    addressKey,
    seedHash: await hashMnemonic(parsed.mnemonic),
    accountPath: split?.accountPath ?? null,
    fullPath: split?.fullPath ?? null,
    walletId,
  };
}

/** Fingerprint of a wallet the user is about to import. `address` is the derived first address. */
export async function fingerprintFromImport(
  input: { name: string; kind: 'seed' | 'hd' | 'wif'; address: string; mnemonic?: string; path?: string },
  normalizeAddress: AddressNormalizer,
): Promise<WalletFingerprint> {
  const addressKey = normalizeAddress(input.address);
  if (input.kind === 'wif' || !input.mnemonic) {
    return { name: input.name, kind: 'wif', address: input.address, addressKey, seedHash: null, accountPath: null, fullPath: null };
  }
  const split = splitPath(input.path ?? DEFAULT_DERIVATION_PATH);
  return {
    name: input.name,
    kind: input.kind,
    address: input.address,
    addressKey,
    seedHash: await hashMnemonic(input.mnemonic),
    accountPath: split?.accountPath ?? null,
    fullPath: split?.fullPath ?? null,
  };
}

// ---------------------------------------------------------------------------
// The decision
// ---------------------------------------------------------------------------

export type DuplicateVerdict =
  | { status: 'unique' }
  | { status: 'duplicate'; reason: 'identical' | 'address' | 'account-overlap'; match: WalletFingerprint }
  | { status: 'same-seed-other-path'; match: WalletFingerprint };

/**
 * BLOCK when:
 *   - the wallet id is identical, or
 *   - the first address is the same (any address format), or
 *   - the same phrase is used at the same account path and either side is an HD wallet
 *     (an HD wallet already covers every address of that account, so balances would be
 *     counted twice even when the two first addresses differ).
 * WARN (ask) when the same phrase already exists at a different path.
 * Otherwise unique.
 */
export function checkDuplicate(candidate: WalletFingerprint, existing: readonly WalletFingerprint[]): DuplicateVerdict {
  for (const other of existing) {
    if (candidate.walletId && other.walletId && candidate.walletId === other.walletId) {
      return { status: 'duplicate', reason: 'identical', match: other };
    }
    if (candidate.addressKey && other.addressKey && candidate.addressKey === other.addressKey) {
      return { status: 'duplicate', reason: 'address', match: other };
    }
    if (
      candidate.seedHash &&
      candidate.seedHash === other.seedHash &&
      candidate.accountPath &&
      candidate.accountPath === other.accountPath &&
      (candidate.kind === 'hd' || other.kind === 'hd')
    ) {
      return { status: 'duplicate', reason: 'account-overlap', match: other };
    }
  }
  const sameSeed = existing.find((other) => candidate.seedHash && candidate.seedHash === other.seedHash);
  if (sameSeed) return { status: 'same-seed-other-path', match: sameSeed };
  return { status: 'unique' };
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** "bitcoincash:qp3wjpa3tjlj042z2wv7hahsldgwhwy0rq9sywjpyy" -> "qp3wjpa3...9sywjpyy" style. */
export function truncateAddress(address: string): string {
  const bare = address.includes(':') ? address.slice(address.indexOf(':') + 1) : address;
  return bare.length <= 18 ? bare : `${bare.slice(0, 10)}...${bare.slice(-6)}`;
}

export function duplicateToast(address: string): string {
  return `Wallet already imported: ${truncateAddress(address)}`;
}

/** The path shown to the user: the account path, or the full path when it isn't the /0/0 default. */
export function displayPath(fp: WalletFingerprint): string {
  if (!fp.accountPath) return '';
  if (fp.kind === 'seed' && fp.fullPath && fp.fullPath !== `${fp.accountPath}/0/0`) return fp.fullPath;
  return fp.accountPath;
}

export function samePathWarning(match: WalletFingerprint): string {
  return `This seed is already imported with path ${displayPath(match)} as ${match.name}. Import as separate path?`;
}
