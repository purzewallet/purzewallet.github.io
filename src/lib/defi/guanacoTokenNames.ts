import { forEachWithLimit } from '../walletList';

/** Name, symbol and decimals for a token, from the Paytaca BCMR registry the rest of the app already uses. */
export interface BcmrTokenInfo {
  category: string;
  name: string;
  symbol?: string;
  decimals?: number;
}

const cache = new Map<string, BcmrTokenInfo | null>();

function parse(category: string, data: unknown): BcmrTokenInfo | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as { error?: unknown; name?: unknown; token?: { symbol?: unknown; decimals?: unknown } };
  if (record.error || typeof record.name !== 'string' || !record.name.trim()) return null;
  const symbol = typeof record.token?.symbol === 'string' && record.token.symbol.trim() ? record.token.symbol.trim() : undefined;
  const decimals = typeof record.token?.decimals === 'number' && Number.isInteger(record.token.decimals) && record.token.decimals >= 0 && record.token.decimals <= 18
    ? record.token.decimals
    : undefined;
  return { category, name: record.name.trim().slice(0, 64), symbol, decimals };
}

/** Looks up names for the given tokens, a few at a time. Failures are remembered so they are not retried. */
export async function fetchBcmrTokenInfo(categories: readonly string[], signal?: AbortSignal): Promise<BcmrTokenInfo[]> {
  const wanted = [...new Set(categories.filter((id) => /^[0-9a-f]{64}$/.test(id)))].filter((id) => !cache.has(id));
  await forEachWithLimit(wanted, 5, async (category) => {
    try {
      const response = await fetch(`https://bcmr.paytaca.com/api/tokens/${category}/`, { signal });
      cache.set(category, response.ok ? parse(category, await response.json()) : null);
    } catch {
      if (!signal?.aborted) cache.set(category, null);
    }
  });
  return categories.flatMap((id) => {
    const found = cache.get(id);
    return found ? [found] : [];
  });
}
