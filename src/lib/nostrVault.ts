// Nostr side of the wallet vault: find, seal, open and publish.
//
//   local wallets --> vault JSON --PBKDF2+AES-GCM (passphrase)--> envelope
//                 --NIP-44 to the user's own key--> kind 30078 event --> relays
//
// Relays only ever see the NIP-44 ciphertext. The recovery phrases stay in the browser.

import { verifyEvent } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import {
  NOSTR_PUBLISH_TIMEOUT_MS,
  NOSTR_QUERY_TIMEOUT_MS,
  NOSTR_RELAYS,
  NOSTR_VAULT_D_TAG,
  NOSTR_VAULT_KIND,
} from './nostrConfig';
import { publishToRelay, queryRelay, relayHost, usableRelays, type NostrEvent } from './nostrRelays';
import type { NostrSigner } from './nostrSigner';
import { nextCreatedAt, pickLatestVaultEvent } from './vaultEvents';
import { decryptVaultWithPassphrase, encryptVaultWithPassphrase, NostrVaultError, type VaultPayload } from './vaultCrypto';

export type VaultLookup = {
  pubkey: string;
  relaysQueried: number;
  relaysAnswered: number;
  /** Newest valid vault event across all relays, or null when none exists. */
  latest: NostrEvent | null;
};

export type PublishSummary = {
  accepted: string[];
  rejected: { host: string; reason: string }[];
};

/** Asks every configured relay for the vault of this Nostr identity. */
export async function lookupVault(signer: NostrSigner): Promise<VaultLookup> {
  const pubkey = await signer.getPublicKey();
  const relays = usableRelays(NOSTR_RELAYS);
  if (relays.length === 0) throw new NostrVaultError('no-relays');

  const filter = { kinds: [NOSTR_VAULT_KIND], authors: [pubkey], '#d': [NOSTR_VAULT_D_TAG], limit: 10 };
  const results = await Promise.all(relays.map((url) => queryRelay(url, filter, NOSTR_QUERY_TIMEOUT_MS)));
  const answered = results.filter((result) => result.ok);
  if (answered.length === 0) throw new NostrVaultError('no-relays');

  const latest = pickLatestVaultEvent(
    answered.flatMap((result) => result.events),
    pubkey,
    (event) => verifyEvent(event as Parameters<typeof verifyEvent>[0]),
  );
  return { pubkey, relaysQueried: relays.length, relaysAnswered: answered.length, latest };
}

/** Encrypts the vault (passphrase envelope, then NIP-44) and returns the event content. */
export async function sealVault(vault: VaultPayload, passphrase: string, signer: NostrSigner): Promise<string> {
  const pubkey = await signer.getPublicKey();
  const envelope = await encryptVaultWithPassphrase(vault, passphrase, pubkey);
  return signer.nip44Encrypt(pubkey, envelope);
}

/** Reverses sealVault(). Wrong passphrase or damaged data throws a generic error. */
export async function openVault(event: NostrEvent, passphrase: string, signer: NostrSigner): Promise<VaultPayload> {
  const pubkey = await signer.getPublicKey();
  let envelope: string;
  try {
    envelope = await signer.nip44Decrypt(pubkey, event.content);
  } catch {
    throw new NostrVaultError('decrypt-failed');
  }
  return decryptVaultWithPassphrase(envelope, passphrase, pubkey);
}

/** Signs the vault event and sends it to every relay. Succeeds if at least one accepts it. */
export async function publishVault(content: string, signer: NostrSigner, previous: NostrEvent | null): Promise<PublishSummary> {
  const relays = usableRelays(NOSTR_RELAYS);
  if (relays.length === 0) throw new NostrVaultError('no-relays');

  const event = await signer.signEvent({
    kind: NOSTR_VAULT_KIND,
    created_at: nextCreatedAt(previous?.created_at),
    // The "d" tag makes the event replaceable. Nothing about the wallets goes into tags.
    tags: [['d', NOSTR_VAULT_D_TAG]],
    content,
  });

  const results = await Promise.all(relays.map((url) => publishToRelay(url, event, NOSTR_PUBLISH_TIMEOUT_MS)));
  const summary: PublishSummary = {
    accepted: results.filter((result) => result.ok).map((result) => relayHost(result.url)),
    rejected: results.filter((result) => !result.ok).map((result) => ({ host: relayHost(result.url), reason: result.reason ?? 'rejected' })),
  };
  if (summary.accepted.length === 0) throw new NostrVaultError('publish-failed');
  return summary;
}

/** Public identity label such as "npub1abcd...wxyz". Only the PUBLIC key is ever displayed. */
export function formatNpub(pubkey: string): string {
  const npub = nip19.npubEncode(pubkey);
  return `${npub.slice(0, 10)}...${npub.slice(-6)}`;
}
