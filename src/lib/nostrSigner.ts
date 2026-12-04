// Nostr signer abstraction.
//
// The vault code only ever talks to a NostrSigner. Today the only implementation takes an
// nsec typed in by the user; a NIP-07 browser extension (window.nostr) or a NIP-46 remote
// signer can later be added by implementing the same interface, with no change to the vault.

import { getPublicKey, finalizeEvent } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import * as nip44 from 'nostr-tools/nip44';
import { NostrVaultError } from './vaultCrypto';
import type { NostrEvent } from './nostrRelays';

export type EventTemplate = {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
};

export interface NostrSigner {
  /** Hex (x-only) public key of the Nostr identity. */
  getPublicKey(): Promise<string>;
  signEvent(template: EventTemplate): Promise<NostrEvent>;
  /** NIP-44 encrypt to `pubkey` (the vault uses the signer's own key). */
  nip44Encrypt(pubkey: string, plaintext: string): Promise<string>;
  nip44Decrypt(pubkey: string, payload: string): Promise<string>;
  /** Drops the key material. The signer must not be used afterwards. */
  dispose(): void;
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('bad key');
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/**
 * Signer for a directly supplied nsec. The decoded key lives only inside this closure (as raw
 * bytes, never as a string) and is zeroed by dispose(). The nsec is never stored or logged.
 */
export function createNsecSigner(nsec: string): NostrSigner {
  let secretKey: Uint8Array | null;
  let publicKey: string;
  try {
    const decoded = nip19.decode(nsec.trim());
    if (decoded.type !== 'nsec') throw new Error('not an nsec');
    const data = decoded.data as unknown;
    secretKey = typeof data === 'string' ? hexToBytes(data) : (data as Uint8Array);
    publicKey = getPublicKey(secretKey);
  } catch {
    // Deliberately generic: never echo anything derived from the input.
    throw new NostrVaultError('invalid-nsec');
  }

  const key = (): Uint8Array => {
    if (!secretKey) throw new NostrVaultError('invalid-nsec');
    return secretKey;
  };

  return {
    async getPublicKey() {
      return publicKey;
    },
    async signEvent(template) {
      return finalizeEvent(template, key()) as unknown as NostrEvent;
    },
    async nip44Encrypt(pubkey, plaintext) {
      return nip44.encrypt(plaintext, nip44.getConversationKey(key(), pubkey));
    },
    async nip44Decrypt(pubkey, payload) {
      return nip44.decrypt(payload, nip44.getConversationKey(key(), pubkey));
    },
    dispose() {
      secretKey?.fill(0);
      secretKey = null;
    },
  };
}
