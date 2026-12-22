// How many tokens sit in a token's Cauldron pools (smallest units), read from the same live pool data
// the swap quote and grid engine trade against. Autopilot compares it with the token's total supply to
// spot tokens whose pool holds only a sliver of the supply.

const DEPTH_CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; tokens: bigint | null }>();
const inFlight = new Map<string, Promise<bigint | null>>();

/** Sum of the token side of every active pool, or null when the token has no active pool. Throws if pools cannot load. */
export async function fetchPoolTokenReserveRaw(category: string): Promise<bigint | null> {
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');
  const key = category.toLowerCase();
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < DEPTH_CACHE_TTL_MS) return cached.tokens;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = (async () => {
    const [{ default: ExchangeLab }, { fetchCurrentPools }] = await Promise.all([
      import('@cashlab/cauldron/exchange-lab.js'),
      import('./cauldronLimitOrders'),
    ]);
    const pools = await fetchCurrentPools(key, new ExchangeLab());
    let tokens = 0n;
    for (const pool of pools) tokens += pool.output.token?.amount ?? 0n;
    const result = tokens > 0n ? tokens : null;
    cache.set(key, { at: Date.now(), tokens: result });
    return result;
  })().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}

/** Forget cached reserves, so a manual rescan really re-reads the pools. */
export function clearPoolTokenReserveCache() {
  cache.clear();
}
