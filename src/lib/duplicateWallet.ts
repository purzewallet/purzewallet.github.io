// Duplicate-wallet prevention: the part that needs libauth / mainnet-js.
// The decision logic itself is in walletIdentity.ts (pure, unit-testable).

import { base58AddressToLockingBytecode, binToHex, cashAddressToLockingBytecode } from '@bitauth/libauth';
import type { VaultWalletRecord } from './vaultCrypto';
import {
  DEFAULT_DERIVATION_PATH,
  checkDuplicate,
  fingerprintFromImport,
  fingerprintFromWalletId,
  normalizeMnemonic,
  normalizePrivateKey,
  splitPath,
  type DuplicateVerdict,
  type WalletFingerprint,
} from './walletIdentity';

export { DEFAULT_DERIVATION_PATH, duplicateToast, samePathWarning, truncateAddress } from './walletIdentity';
export type { DuplicateVerdict, WalletFingerprint } from './walletIdentity';

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

/**
 * Canonical comparison key for an address: the P2PKH locking bytecode as hex. Because it is
 * derived from the decoded address, all of these give the same key:
 *   legacy (1...), cashaddr with/without prefix, UPPERCASE cashaddr, token-aware (z...).
 * Returns null when the input isn't a decodable address.
 */
export function normalizeAddress(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // CashAddr is case-insensitive (but not mixed-case on the wire); the prefix may be omitted.
  const lower = trimmed.toLowerCase();
  const candidates = lower.includes(':') ? [lower] : [`bitcoincash:${lower}`, `bchtest:${lower}`];
  for (const candidate of candidates) {
    const decoded = cashAddressToLockingBytecode(candidate);
    if (typeof decoded !== 'string') return binToHex(decoded.bytecode);
  }

  // Legacy Base58 is case-SENSITIVE, so it is decoded from the untouched input.
  const legacy = base58AddressToLockingBytecode(trimmed);
  if (typeof legacy !== 'string') return binToHex(legacy.bytecode);
  return null;
}

/**
 * The spec'd entry point: is this address already held by a wallet in `existing`?
 * `existing` may be fingerprints (from buildWalletIndex) or plain address strings in any format.
 */
export function isDuplicateWallet(newAddress: string, existing: readonly (WalletFingerprint | string)[]): boolean {
  const key = normalizeAddress(newAddress);
  if (!key) return false;
  return existing.some((item) => {
    const other = typeof item === 'string' ? normalizeAddress(item) : (item.addressKey ?? (item.address ? normalizeAddress(item.address) : null));
    return other === key;
  });
}

// ---------------------------------------------------------------------------
// Derivation
// ---------------------------------------------------------------------------

async function stopQuietly(wallet: unknown): Promise<void> {
  try {
    await (wallet as { stop?: () => Promise<void> }).stop?.();
  } catch {
    // Nothing to clean up.
  }
}

/**
 * First address of a recovery phrase at `path` (default m/44'/145'/0'). An account-level path
 * yields its /0/0 address; a full path (.../0/N) yields exactly that address.
 *
 * It derives through the same wallet id the import flow stores (`seed:mainnet:<phrase>:<full path>`),
 * so the address compared here is byte-for-byte the address the wallet will actually have.
 * Throws for an invalid phrase or path. Nothing is stored and no network call is needed.
 */
export async function getAddressFromSeed(mnemonic: string, path: string = DEFAULT_DERIVATION_PATH): Promise<string> {
  const phrase = normalizeMnemonic(mnemonic);
  if (!phrase) throw new Error('Seed phrase is required');
  const split = splitPath(path);
  if (!split) throw new Error('Invalid derivation path');
  const { Wallet } = await import('mainnet-js');
  const wallet = await Wallet.fromId(`seed:mainnet:${phrase}:${split.fullPath}`);
  try {
    return wallet.getDepositAddress();
  } finally {
    await stopQuietly(wallet);
  }
}

/** Address of a WIF private key. (The import form only accepts WIF; raw hex is normalised but not derived.) */
export async function getAddressFromWif(rawWif: string): Promise<string> {
  const key = normalizePrivateKey(rawWif);
  if (key.kind !== 'wif') throw new Error('Raw hex private keys are not supported here. Use the WIF format.');
  const { Wallet } = await import('mainnet-js');
  const wallet = await Wallet.fromId(`wif:mainnet:${key.value}`);
  try {
    return wallet.getDepositAddress();
  } finally {
    await stopQuietly(wallet);
  }
}

// ---------------------------------------------------------------------------
// Building the index of what is already on the device
// ---------------------------------------------------------------------------

export type WalletRecordLike = Pick<VaultWalletRecord, 'name' | 'walletId' | 'address'>;

/**
 * Fingerprints for stored wallets. Feed it the output of readLocalWalletRecords() (existing
 * wallets) or the records inside a backup. Wallets that can't be read are simply left out.
 */
export async function buildWalletIndex(records: readonly WalletRecordLike[]): Promise<WalletFingerprint[]> {
  const index: WalletFingerprint[] = [];
  for (const record of records) {
    const fingerprint = await fingerprintFromWalletId(record.name, record.walletId, record.address, normalizeAddress);
    if (fingerprint) index.push(fingerprint);
  }
  return index;
}

/**
 * Fingerprints of the wallets that are on this device, read the same way the app itself loads
 * them (named(), as in loadActiveWallet). Nothing is skipped silently: a wallet that can't be
 * read or understood is returned in `unreadable`, so the caller can refuse to guess.
 * Falls back to the wallet object's own mnemonic/derivationPath if its storage id is unusual.
 */
export async function readExistingFingerprints(
  metas: readonly { name: string; type: 'single' | 'hd' }[],
): Promise<{ index: WalletFingerprint[]; unreadable: string[] }> {
  const { HDWallet, Wallet } = await import('mainnet-js');
  const index: WalletFingerprint[] = [];
  const unreadable: string[] = [];
  for (const meta of metas) {
    try {
      const cls = (meta.type === 'hd' ? HDWallet : Wallet) as unknown as { named(name: string): Promise<any> };
      const wallet = await cls.named(meta.name);
      let address = '';
      try {
        address = meta.type === 'hd' ? wallet.getDepositAddress(0) : wallet.getDepositAddress();
      } catch {
        address = '';
      }
      const walletId = typeof wallet.toDbString === 'function' ? String(wallet.toDbString()) : '';
      let fingerprint = walletId ? await fingerprintFromWalletId(meta.name, walletId, address, normalizeAddress) : null;
      if (!fingerprint && typeof wallet.mnemonic === 'string' && wallet.mnemonic) {
        fingerprint = await fingerprintFromImport(
          {
            name: meta.name,
            kind: meta.type === 'hd' ? 'hd' : 'seed',
            address,
            mnemonic: wallet.mnemonic,
            path: typeof wallet.derivationPath === 'string' ? wallet.derivationPath : DEFAULT_DERIVATION_PATH,
          },
          normalizeAddress,
        );
      }
      if (fingerprint) index.push(fingerprint);
      else unreadable.push(meta.name);
    } catch {
      unreadable.push(meta.name);
    }
  }
  return { index, unreadable };
}

// ---------------------------------------------------------------------------
// Single import
// ---------------------------------------------------------------------------

export type ImportCandidate =
  | { name: string; source: 'seed'; mnemonic: string; walletType: 'single' | 'hd'; path: string }
  | { name: string; source: 'wif'; wif: string };

/**
 * Derives the candidate's address and decides. Call this BEFORE anything is written.
 * `address` is returned so the caller can show it in the toast.
 */
export async function checkImportCandidate(
  candidate: ImportCandidate,
  existing: readonly WalletFingerprint[],
): Promise<{ verdict: DuplicateVerdict; address: string }> {
  if (candidate.source === 'wif') {
    const address = await getAddressFromWif(candidate.wif);
    const fingerprint = await fingerprintFromImport({ name: candidate.name, kind: 'wif', address }, normalizeAddress);
    return { verdict: checkDuplicate(fingerprint, existing), address };
  }
  const address = await getAddressFromSeed(candidate.mnemonic, candidate.path);
  const fingerprint = await fingerprintFromImport(
    {
      name: candidate.name,
      kind: candidate.walletType === 'hd' ? 'hd' : 'seed',
      address,
      mnemonic: candidate.mnemonic,
      path: candidate.path,
    },
    normalizeAddress,
  );
  return { verdict: checkDuplicate(fingerprint, existing), address };
}

// ---------------------------------------------------------------------------
// Bulk import / restore from backup
// ---------------------------------------------------------------------------

export type PartitionResult<T extends WalletRecordLike> = {
  accepted: T[];
  /** Blocked as duplicates: of something already on the device, or of an earlier record in the same batch. */
  skipped: { record: T; matchName: string; address: string }[];
  /** Same phrase, different path: accepted, but worth telling the user about. */
  warnings: { record: T; matchName: string }[];
};

/**
 * Filters a batch of incoming records (a backup, or any bulk import) against `existing`
 * and against each other, so the same wallet can't slip in twice inside one batch.
 * Records are checked in order; an accepted record becomes part of the index for the next one.
 */
export async function partitionIncomingWallets<T extends WalletRecordLike>(
  incoming: readonly T[],
  existing: readonly WalletFingerprint[],
): Promise<PartitionResult<T>> {
  const index = [...existing];
  const result: PartitionResult<T> = { accepted: [], skipped: [], warnings: [] };
  for (const record of incoming) {
    const fingerprint = await fingerprintFromWalletId(record.name, record.walletId, record.address, normalizeAddress);
    if (!fingerprint) {
      // Not a kind of wallet this check understands: don't second-guess it.
      result.accepted.push(record);
      continue;
    }
    const verdict = checkDuplicate(fingerprint, index);
    if (verdict.status === 'duplicate') {
      result.skipped.push({ record, matchName: verdict.match.name, address: fingerprint.address || verdict.match.address });
      continue;
    }
    if (verdict.status === 'same-seed-other-path') result.warnings.push({ record, matchName: verdict.match.name });
    result.accepted.push(record);
    index.push(fingerprint);
  }
  return result;
}
