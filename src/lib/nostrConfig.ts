// Central configuration for the optional Nostr wallet backup.
// Nothing else in the app hard-codes relays, the event kind or the vault identifier.

/**
 * Relays that are queried when looking for a backup and written to when creating one.
 * Every entry must be a wss:// URL. One relay being down never fails an operation as long
 * as another one answers. Add or remove entries here.
 */
export const NOSTR_RELAYS: readonly string[] = [
  'wss://nos.lol',
  'wss://relay.bchnostr.com',
];

/** NIP-78 "arbitrary custom app data": a parameterized replaceable event (kind 30078). */
export const NOSTR_VAULT_KIND = 30078;

/**
 * Value of the event's "d" tag. Namespaced so it can't collide with other apps that also
 * store NIP-78 data under the same Nostr identity.
 */
export const NOSTR_VAULT_D_TAG = 'purze-wallet-vault';

/** Identifies the plaintext (decrypted) backup document. */
export const VAULT_FORMAT = 'nostr-wallet-vault';
export const VAULT_VERSION = 1;

/** Network timeouts, in milliseconds. */
export const NOSTR_QUERY_TIMEOUT_MS = 8000;
export const NOSTR_PUBLISH_TIMEOUT_MS = 10000;

/**
 * Passphrase key derivation (WebCrypto PBKDF2-HMAC-SHA-256). The values used for a backup are
 * stored in its envelope, so this number can be raised later without breaking old backups.
 */
export const PBKDF2_ITERATIONS = 1_000_000;
export const PBKDF2_MIN_ITERATIONS = 100_000;
export const PBKDF2_MAX_ITERATIONS = 5_000_000;

/** New backups need a passphrase of at least this many characters. */
export const MIN_PASSPHRASE_LENGTH = 12;

/** NIP-44 limits a plaintext to 65535 bytes; stay safely below it. */
export const MAX_ENVELOPE_BYTES = 60_000;
