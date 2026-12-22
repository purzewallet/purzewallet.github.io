// The one Cauldron token price used everywhere in Purze: swap "Rate", limit order and grid "Market",
// order/grid triggers and the create-form reference price.
//
// It is the pools' reserve price: total BCH sats in the token's active pools divided by total tokens in
// them. That is the same pool data the swap quote and order execution trade against, so the price you
// see, the price that triggers an order and the price a trade starts from can never disagree.
// It is the marginal price before the pools' trading fee and before your own trade's price impact;
// what a trade really gets (Avg. rate) is always a little worse, and is quoted separately.
//
// Unit: BCH sats per smallest token unit, as exact decimal text (same unit the old indexer price used).

const SPOT_FRACTION_DIGITS = 24n;
const SPOT_SCALE = 10n ** SPOT_FRACTION_DIGITS;

export interface PoolSpotPriceUpdate {
  category: string;
  price: string | null;
  updatedAt: number;
}

type PoolSpotPriceListener = (update: PoolSpotPriceUpdate) => void;

type LivePoolMonitor = {
  category: string;
  listeners: Set<PoolSpotPriceListener>;
  feed: import('./cauldronPoolFeed').CauldronPoolFeed | null;
  start: Promise<void>;
  hasSnapshot: boolean;
  price: string | null;
  updatedAt: number;
  poolSnapshot: {
    pools: import('@cashlab/cauldron').PoolV0[];
    exlab: import('@cashlab/cauldron/exchange-lab.js').default;
  } | null;
};

export interface ReservePool {
  output: { amount: bigint; token?: { amount: bigint } | undefined };
}

/** Reserve-weighted price of all pools in sats per smallest token unit, or null with no usable reserves. */
export function reserveSpotSatsPerUnit(pools: ReservePool[]): string | null {
  let sats = 0n;
  let tokens = 0n;
  for (const pool of pools) {
    sats += pool.output.amount;
    tokens += pool.output.token?.amount ?? 0n;
  }
  if (sats <= 0n || tokens <= 0n) return null;
  const scaled = (sats * SPOT_SCALE) / tokens;
  if (scaled <= 0n) return null;
  const digits = scaled.toString().padStart(Number(SPOT_FRACTION_DIGITS) + 1, '0');
  const whole = digits.slice(0, digits.length - Number(SPOT_FRACTION_DIGITS));
  const fraction = digits.slice(digits.length - Number(SPOT_FRACTION_DIGITS)).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

// Orders, grids and the create form all ask for the price, often for the same token in the same moment.
// One pool lookup per token is shared for a few seconds so Cauldron's server is not hit once per order.
const PRICE_CACHE_TTL_MS = 5_000;
const cache = new Map<string, { at: number; price: string | null }>();
const inFlight = new Map<string, Promise<string | null>>();
const liveMonitors = new Map<string, LivePoolMonitor>();

function reportMonitorError(monitor: LivePoolMonitor, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Cauldron pool monitor failed for ${monitor.category}:`, message);
}

function startLiveMonitor(category: string): LivePoolMonitor {
  const monitor: LivePoolMonitor = {
    category,
    listeners: new Set(),
    feed: null,
    start: Promise.resolve(),
    hasSnapshot: false,
    price: null,
    updatedAt: 0,
    poolSnapshot: null,
  };
  monitor.start = (async () => {
    const { openCauldronPoolFeed } = await import('./cauldronPoolFeed');
    if (monitor.listeners.size === 0 || liveMonitors.get(category) !== monitor) return;
    const feed = openCauldronPoolFeed(category, {
      onPools: (pools) => {
        if (liveMonitors.get(category) !== monitor || monitor.listeners.size === 0) return;
        const price = reserveSpotSatsPerUnit(pools);
        const updatedAt = Date.now();
        monitor.hasSnapshot = true;
        monitor.price = price;
        monitor.updatedAt = updatedAt;
        monitor.poolSnapshot = { pools, exlab: monitor.feed!.exlab };
        cache.set(category, { at: updatedAt, price });
        const update = { category, price, updatedAt };
        for (const listener of monitor.listeners) listener(update);
      },
      onError: (message) => {
        reportMonitorError(monitor, new Error(message));
      },
    });
    monitor.feed = feed;
    await feed.refresh();
  })().catch((error) => {
    reportMonitorError(monitor, error);
  });
  liveMonitors.set(category, monitor);
  return monitor;
}

/**
 * Keeps one shared push feed for a token while any caller is interested. Pool changes update the
 * spot-price cache and notify consumers immediately; the existing price cache remains the fallback
 * for callers without an active subscription.
 */
export function subscribePoolSpotPrice(category: string, listener: PoolSpotPriceListener): () => void {
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');
  const key = category.toLowerCase();
  const monitor = liveMonitors.get(key) ?? startLiveMonitor(key);
  monitor.listeners.add(listener);

  if (monitor.hasSnapshot) {
    listener({ category: key, price: monitor.price, updatedAt: monitor.updatedAt });
  }

  return () => {
    monitor.listeners.delete(listener);
    if (monitor.listeners.size > 0) return;
    liveMonitors.delete(key);
    monitor.feed?.close();
  };
}

export function getLivePoolSnapshot(category: string, maxAgeMs = 2_000): {
  pools: import('@cashlab/cauldron').PoolV0[];
  exlab: import('@cashlab/cauldron/exchange-lab.js').default;
} | null {
  const monitor = liveMonitors.get(category.toLowerCase());
  if (!monitor?.poolSnapshot || !monitor.feed?.connected || Date.now() - monitor.updatedAt > maxAgeMs) return null;
  return monitor.poolSnapshot;
}

async function fetchFreshPoolSpotPrice(category: string): Promise<string | null> {
  const [{ default: ExchangeLab }, { fetchCurrentPools }] = await Promise.all([
    import('@cashlab/cauldron/exchange-lab.js'),
    import('./cauldronLimitOrders'),
  ]);
  const pools = await fetchCurrentPools(category, new ExchangeLab());
  return reserveSpotSatsPerUnit(pools);
}

/**
 * Current pool reserve price for a token (sats per smallest unit), or null when it has no active pool.
 * Throws when the pools cannot be loaded: callers must not trigger anything on a missing price.
 */
export async function fetchPoolSpotPriceText(category: string): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/i.test(category)) throw new Error('Invalid CashToken category');
  const key = category.toLowerCase();
  const live = liveMonitors.get(key);
  if (live) {
    await live.start;
    if (live.hasSnapshot && live.feed?.connected && Date.now() - live.updatedAt < PRICE_CACHE_TTL_MS) {
      return live.price;
    }
    if (live.feed && await live.feed.refresh()) {
      if (live.hasSnapshot) return live.price;
    }
  }
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < PRICE_CACHE_TTL_MS) return cached.price;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = (async () => {
    const price = await fetchFreshPoolSpotPrice(category);
    cache.set(key, { at: Date.now(), price });
    return price;
  })().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}
