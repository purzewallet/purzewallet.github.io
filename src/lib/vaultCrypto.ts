// Encryption, decryption and validation of the wallet vault.
//
// This file intentionally has no Nostr or wallet dependency: it only uses the browser's
// WebCrypto API (standardised primitives, no custom cryptography) so it can be reviewed and
// tested on its own.
//
//   vault JSON --PBKDF2-HMAC-SHA-256 (passphrase)--> AES-256-GCM --> envelope JSON
//
// The envelope is then wrapped a second time with NIP-44 (see nostrVault.ts), which needs the
// Nostr key. Recovering a seed phrase therefore takes BOTH the Nostr key and the passphrase.

import {
  MAX_ENVELOPE_BYTES,
  MIN_PASSPHRASE_LENGTH,
  PBKDF2_ITERATIONS,
  PBKDF2_MAX_ITERATIONS,
  PBKDF2_MIN_ITERATIONS,
  VAULT_FORMAT,
  VAULT_VERSION,
} from './nostrConfig';

// ---------------------------------------------------------------------------
// Errors: fixed, user-safe messages. They never contain keys, phrases or vault contents.
// ---------------------------------------------------------------------------

export type NostrVaultErrorCode =
  | 'invalid-nsec'
  | 'weak-passphrase'
  | 'no-webcrypto'
  | 'no-relays'
  | 'not-found'
  | 'decrypt-failed'
  | 'corrupted'
  | 'too-large'
  | 'publish-failed'
  | 'no-wallets'
  | 'unsupported-version';

const SAFE_MESSAGES: Record<NostrVaultErrorCode, string> = {
  'invalid-nsec': 'Invalid Nostr private key.',
  'weak-passphrase': `Choose a vault passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`,
  'no-webcrypto': 'This browser cannot encrypt securely here. Open the wallet over HTTPS and try again.',
  'no-relays': 'Unable to connect to the configured Nostr relays.\nPlease try again later.',
  'not-found': 'No wallet backup was found for this Nostr account.',
  'decrypt-failed': 'Unable to decrypt the wallet backup.\nThe backup may be corrupted or the credentials may be incorrect.',
  corrupted: 'The Nostr wallet backup is invalid or corrupted.',
  'too-large': 'The wallet backup is too large to store on Nostr.',
  'publish-failed': 'The backup could not be published to any Nostr relay. Please try again later.',
  'no-wallets': 'There are no wallets in this browser to back up.',
  'unsupported-version': 'This backup was created by a newer version of the wallet. Update the app and try again.',
};

export class NostrVaultError extends Error {
  readonly code: NostrVaultErrorCode;

  constructor(code: NostrVaultErrorCode) {
    super(SAFE_MESSAGES[code]);
    this.name = 'NostrVaultError';
    this.code = code;
  }
}

/** Anything unexpected is shown as a generic message; the original error is never surfaced. */
export function toSafeMessage(error: unknown): string {
  if (error instanceof NostrVaultError) return error.message;
  return 'Something went wrong. Please try again.';
}

// ---------------------------------------------------------------------------
// Vault document
// ---------------------------------------------------------------------------

export type VaultWalletRecord = {
  /** Wallet name as used by the existing app (wallets are identified by name). */
  name: string;
  type: 'single' | 'hd';
  source?: 'created' | 'imported';
  /**
   * The wallet's storage id as produced by the existing wallet library (toDbString()):
   *   hd:mainnet:<recovery phrase>:<account path>
   *   seed:mainnet:<recovery phrase>:<full path>
   *   wif:mainnet:<private key>
   * It carries the recovery phrase / key, the network and the derivation path.
   */
  walletId: string;
  /** First receive address at backup time. Only used to sanity-check a restore. */
  address?: string;
};

export type VaultPayload = {
  format: typeof VAULT_FORMAT;
  version: number;
  createdAt: string;
  updatedAt: string;
  activeWalletName?: string;
  wallets: VaultWalletRecord[];
};

const MAX_WALLETS = 200;
const MAX_NAME_LENGTH = 100;
const MAX_WALLET_ID_LENGTH = 2000;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function isValidWalletName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= MAX_NAME_LENGTH && !CONTROL_CHARS.test(name);
}

/** Structural check of a wallet storage id. It never returns or logs the id itself. */
export function isValidWalletId(walletId: unknown, type: 'single' | 'hd'): walletId is string {
  if (typeof walletId !== 'string' || walletId.length === 0 || walletId.length > MAX_WALLET_ID_LENGTH) return false;
  if (CONTROL_CHARS.test(walletId)) return false;
  const match = /^(hd|seed|wif):mainnet:(.+)$/.exec(walletId);
  if (!match) return false;
  const kind = match[1];
  if (type === 'hd' && kind !== 'hd') return false;
  if (type === 'single' && kind === 'hd') return false;
  if (kind === 'hd' || kind === 'seed') {
    const words = match[2].split(':')[0].trim().split(/\s+/);
    if (![12, 15, 18, 21, 24].includes(words.length)) return false;
  }
  return true;
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

/** Validates decrypted JSON and returns a clean copy. Throws 'corrupted' on any problem. */
export function parseVaultPayload(value: unknown): VaultPayload {
  if (typeof value !== 'object' || value === null) throw new NostrVaultError('corrupted');
  const doc = value as Record<string, unknown>;
  if (doc.format !== VAULT_FORMAT) throw new NostrVaultError('corrupted');
  if (typeof doc.version !== 'number' || !Number.isInteger(doc.version) || doc.version < 1) throw new NostrVaultError('corrupted');
  if (doc.version > VAULT_VERSION) throw new NostrVaultError('unsupported-version');
  if (!isIsoDate(doc.createdAt) || !isIsoDate(doc.updatedAt)) throw new NostrVaultError('corrupted');
  if (!Array.isArray(doc.wallets) || doc.wallets.length === 0 || doc.wallets.length > MAX_WALLETS) throw new NostrVaultError('corrupted');

  const seenNames = new Set<string>();
  const wallets: VaultWalletRecord[] = [];
  for (const raw of doc.wallets) {
    if (typeof raw !== 'object' || raw === null) throw new NostrVaultError('corrupted');
    const item = raw as Record<string, unknown>;
    if (item.type !== 'single' && item.type !== 'hd') throw new NostrVaultError('corrupted');
    if (!isValidWalletName(item.name) || seenNames.has(item.name)) throw new NostrVaultError('corrupted');
    if (!isValidWalletId(item.walletId, item.type)) throw new NostrVaultError('corrupted');
    if (item.source !== undefined && item.source !== 'created' && item.source !== 'imported') throw new NostrVaultError('corrupted');
    if (item.address !== undefined && (typeof item.address !== 'string' || item.address.length > 120)) throw new NostrVaultError('corrupted');
    seenNames.add(item.name);
    wallets.push({
      name: item.name,
      type: item.type,
      ...(item.source ? { source: item.source } : {}),
      walletId: item.walletId,
      ...(typeof item.address === 'string' ? { address: item.address } : {}),
    });
  }

  const activeWalletName = typeof doc.activeWalletName === 'string' && seenNames.has(doc.activeWalletName) ? doc.activeWalletName : undefined;
  return {
    format: VAULT_FORMAT,
    version: doc.version,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(activeWalletName ? { activeWalletName } : {}),
    wallets,
  };
}

export function buildVaultPayload(wallets: VaultWalletRecord[], activeWalletName: string | undefined, previousCreatedAt?: string): VaultPayload {
  const now = new Date().toISOString();
  return {
    format: VAULT_FORMAT,
    version: VAULT_VERSION,
    createdAt: previousCreatedAt && isIsoDate(previousCreatedAt) ? previousCreatedAt : now,
    updatedAt: now,
    ...(activeWalletName && wallets.some((wallet) => wallet.name === activeWalletName) ? { activeWalletName } : {}),
    wallets,
  };
}

// ---------------------------------------------------------------------------
// Passphrase envelope (WebCrypto: PBKDF2-HMAC-SHA-256 -> AES-256-GCM)
// ---------------------------------------------------------------------------

type Envelope = {
  v: 1;
  kdf: 'PBKDF2-HMAC-SHA256';
  iter: number;
  salt: string;
  alg: 'AES-256-GCM';
  iv: string;
  ct: string;
};

const SALT_BYTES = 16;
const IV_BYTES = 12;

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new NostrVaultError('no-webcrypto');
  return subtle;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtle();
  // NFKC so the same passphrase typed on different devices/keyboards derives the same key.
  const material = await subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Binds the ciphertext to this app/format/version AND to the Nostr identity that owns it. */
function additionalData(pubkey: string): Uint8Array {
  return new TextEncoder().encode(`${VAULT_FORMAT}:v${VAULT_VERSION}:${pubkey}`);
}

export function assertStrongEnoughPassphrase(passphrase: string) {
  if (passphrase.normalize('NFKC').length < MIN_PASSPHRASE_LENGTH) throw new NostrVaultError('weak-passphrase');
}

/** Encrypts the vault with the passphrase. Returns the envelope as a JSON string. */
export async function encryptVaultWithPassphrase(vault: VaultPayload, passphrase: string, pubkey: string): Promise<string> {
  assertStrongEnoughPassphrase(passphrase);
  const subtle = getSubtle();
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(vault));
  const ciphertext = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(pubkey) }, key, plaintext));
  plaintext.fill(0);

  const envelope: Envelope = {
    v: 1,
    kdf: 'PBKDF2-HMAC-SHA256',
    iter: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    alg: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(ciphertext),
  };
  const serialized = JSON.stringify(envelope);
  if (new TextEncoder().encode(serialized).length > MAX_ENVELOPE_BYTES) throw new NostrVaultError('too-large');
  return serialized;
}

function parseEnvelope(serialized: string): { iter: number; salt: Uint8Array; iv: Uint8Array; ct: Uint8Array } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new NostrVaultError('corrupted');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new NostrVaultError('corrupted');
  const env = parsed as Record<string, unknown>;
  if (env.v !== 1 || env.kdf !== 'PBKDF2-HMAC-SHA256' || env.alg !== 'AES-256-GCM') throw new NostrVaultError('corrupted');
  if (typeof env.iter !== 'number' || !Number.isInteger(env.iter) || env.iter < PBKDF2_MIN_ITERATIONS || env.iter > PBKDF2_MAX_ITERATIONS) {
    throw new NostrVaultError('corrupted');
  }
  if (typeof env.salt !== 'string' || typeof env.iv !== 'string' || typeof env.ct !== 'string') throw new NostrVaultError('corrupted');
  try {
    const salt = base64ToBytes(env.salt);
    const iv = base64ToBytes(env.iv);
    const ct = base64ToBytes(env.ct);
    if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES || ct.length < 17) throw new Error('shape');
    return { iter: env.iter, salt, iv, ct };
  } catch {
    throw new NostrVaultError('corrupted');
  }
}

/** Decrypts an envelope produced by encryptVaultWithPassphrase(). */
export async function decryptVaultWithPassphrase(serializedEnvelope: string, passphrase: string, pubkey: string): Promise<VaultPayload> {
  const { iter, salt, iv, ct } = parseEnvelope(serializedEnvelope);
  const subtle = getSubtle();
  let plaintext: Uint8Array;
  try {
    const key = await deriveAesKey(passphrase, salt, iter);
    plaintext = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: additionalData(pubkey) }, key, ct));
  } catch {
    // Wrong passphrase, wrong identity or tampered data: AES-GCM authentication failed.
    throw new NostrVaultError('decrypt-failed');
  }
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new NostrVaultError('corrupted');
  } finally {
    plaintext.fill(0);
  }
  return parseVaultPayload(document);
}

// ---------------------------------------------------------------------------
// Restore helpers (pure, so they can be tested without a browser)
// ---------------------------------------------------------------------------

/**
 * Merge naming: returns a name that isn't in `taken`, e.g. "Main (restored)", "Main (restored 2)".
 * Existing wallets are never overwritten by a merge.
 */
export function uniqueRestoredName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const base = `${name} (restored`;
  let candidate = `${base})`;
  let counter = 2;
  while (taken.has(candidate)) {
    candidate = `${base} ${counter})`;
    counter += 1;
  }
  return candidate.length <= MAX_NAME_LENGTH ? candidate : `${name.slice(0, MAX_NAME_LENGTH - 20)} (restored ${counter})`;
}
