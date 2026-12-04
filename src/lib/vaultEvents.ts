// Pure rules for recognising and choosing vault events. No network, no Nostr library: the
// signature check is passed in, which keeps these rules easy to test.

import { NOSTR_VAULT_D_TAG, NOSTR_VAULT_KIND } from './nostrConfig';
import type { NostrEvent } from './nostrRelays';

const MAX_CONTENT_CHARS = 200_000;

export function isVaultEvent(event: unknown, pubkey: string, verify: (event: NostrEvent) => boolean): event is NostrEvent {
  if (typeof event !== 'object' || event === null) return false;
  const candidate = event as NostrEvent;
  if (candidate.kind !== NOSTR_VAULT_KIND || candidate.pubkey !== pubkey) return false;
  if (typeof candidate.id !== 'string' || typeof candidate.content !== 'string' || candidate.content.length === 0 || candidate.content.length > MAX_CONTENT_CHARS) return false;
  if (typeof candidate.created_at !== 'number' || !Number.isInteger(candidate.created_at) || candidate.created_at <= 0) return false;
  if (!Array.isArray(candidate.tags) || !candidate.tags.some((tag) => Array.isArray(tag) && tag[0] === 'd' && tag[1] === NOSTR_VAULT_D_TAG)) return false;
  try {
    // Checks the event id (hash of the content) and the signature by the vault owner.
    return verify(candidate) === true;
  } catch {
    return false;
  }
}

/**
 * Deterministic choice across relays: the newest valid event wins (highest created_at); on a
 * tie the lexicographically smallest id wins, which is also what relays do for replaceable
 * events. The first relay to answer gets no preference.
 */
export function pickLatestVaultEvent(events: unknown[], pubkey: string, verify: (event: NostrEvent) => boolean): NostrEvent | null {
  const valid = new Map<string, NostrEvent>();
  for (const event of events) {
    if (isVaultEvent(event, pubkey, verify)) valid.set(event.id, event);
  }
  const sorted = [...valid.values()].sort((a, b) => (b.created_at - a.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return sorted[0] ?? null;
}

/** A replaceable event only replaces an older one, so never publish with an older timestamp. */
export function nextCreatedAt(latestCreatedAt: number | undefined, nowSeconds = Math.floor(Date.now() / 1000)): number {
  return latestCreatedAt !== undefined && latestCreatedAt >= nowSeconds ? latestCreatedAt + 1 : nowSeconds;
}
