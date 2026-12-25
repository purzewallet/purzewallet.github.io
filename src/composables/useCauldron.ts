// Read-only detection of the active wallet's Cauldron liquidity positions.
//
// Purze has no store layer (state lives in App.vue and composables), so this is the equivalent of
// the `cauldronStore.ts` in the spec. It only looks things up: it never signs, connects or broadcasts.
//
// - Runs in the background; callers never await it on the wallet-load path.
// - Cached in memory for 60s per wallet. Nothing is written to localStorage, so no LP data outlives
//   the page (spec: "do not store LP data beyond cache TTL").
// - Debounced, and concurrent refreshes for the same wallet share one in-flight request.
import { computed, ref } from 'vue';
import { fetchCauldronPools, toPositions, type CauldronPosition, type UtxoLookup } from '../lib/defi/cauldronPools';

export const CAULDRON_CACHE_TTL_MS = 60_000;
export const CAULDRON_REFRESH_DEBOUNCE_MS = 400;

export type CauldronStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unsupported' | 'disabled';

export interface CauldronContext {
  /** Identifies the wallet + derivation (cache key). Changing it invalidates the cache. */
  walletKey: string;
  isMainnet: boolean;
  /** Owner public key hashes to look up (wallet addresses plus the HD dapp chain). */
  ownerPkhs: string[];
  lookup: UtxoLookup;
}

const positions = ref<CauldronPosition[]>([]);
const status = ref<CauldronStatus>('idle');
const errorMessage = ref('');
const lastCheckedAt = ref<number | null>(null);
// The wallet the visible positions belong to, so a wallet switch never shows the previous wallet's pools.
const positionsWalletKey = ref('');

type CacheEntry = { at: number; positions: CauldronPosition[] };
const cache = new Map<string, CacheEntry>();
let inFlight: { key: string; promise: Promise<void> } | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let requestId = 0;

function reset(nextStatus: CauldronStatus) {
  requestId += 1;
  positions.value = [];
  positionsWalletKey.value = '';
  errorMessage.value = '';
  lastCheckedAt.value = null;
  status.value = nextStatus;
}

async function runCheck(ctx: CauldronContext, force: boolean): Promise<void> {
  const cached = cache.get(ctx.walletKey);
  if (!force && cached && Date.now() - cached.at < CAULDRON_CACHE_TTL_MS) {
    positions.value = cached.positions;
    positionsWalletKey.value = ctx.walletKey;
    lastCheckedAt.value = cached.at;
    status.value = 'ready';
    return;
  }
  if (inFlight && inFlight.key === ctx.walletKey) return inFlight.promise;

  const myRequest = ++requestId;
  // Keep showing the previous result for the same wallet while refreshing; clear it for a different wallet.
  if (positionsWalletKey.value !== ctx.walletKey) {
    positions.value = [];
    positionsWalletKey.value = ctx.walletKey;
  }
  status.value = 'loading';
  errorMessage.value = '';

  let promise!: Promise<void>; // assigned below; only read after an await
  promise = (async () => {
    try {
      const prefix = ctx.isMainnet ? 'bitcoincash' : 'bchtest';
      const { pools, failedOwners } = await fetchCauldronPools(ctx.lookup, ctx.ownerPkhs, prefix);
      if (myRequest !== requestId) return; // a newer request (wallet switch) owns the state now
      const total = new Set(ctx.ownerPkhs.map((p) => p.toLowerCase())).size;
      if (total > 0 && failedOwners.length === total) {
        status.value = 'error';
        errorMessage.value = 'Unable to check Cauldron - check connection';
        return;
      }
      const next = toPositions(pools, prefix).sort((a, b) => (b.satoshis > a.satoshis ? 1 : b.satoshis < a.satoshis ? -1 : 0));
      positions.value = next;
      positionsWalletKey.value = ctx.walletKey;
      lastCheckedAt.value = Date.now();
      // A partial failure is not cached, so the next refresh retries instead of hiding pools for 60s.
      if (failedOwners.length === 0) cache.set(ctx.walletKey, { at: lastCheckedAt.value, positions: next });
      status.value = 'ready';
      if (failedOwners.length > 0) errorMessage.value = 'Some addresses could not be checked';
    } catch (error) {
      if (myRequest !== requestId) return;
      console.error('Cauldron check failed:', error);
      status.value = 'error';
      errorMessage.value = 'Unable to check Cauldron - check connection';
    } finally {
      if (inFlight?.promise === promise) inFlight = null;
    }
  })();
  inFlight = { key: ctx.walletKey, promise };
  return promise;
}

export function useCauldron() {
  /** Debounced background refresh. Returns immediately; never rejects. */
  function refresh(getContext: () => CauldronContext | null, options: { force?: boolean; immediate?: boolean } = {}) {
    if (debounceTimer) clearTimeout(debounceTimer);
    const run = () => {
      debounceTimer = null;
      const ctx = getContext();
      if (!ctx) return;
      if (!ctx.isMainnet) {
        reset('unsupported');
        return;
      }
      void runCheck(ctx, !!options.force).catch(() => undefined);
    };
    if (options.immediate) run();
    else debounceTimer = setTimeout(run, CAULDRON_REFRESH_DEBOUNCE_MS);
  }

  /** Drop everything (wallet locked/removed, or the feature was switched off). */
  function clear(nextStatus: CauldronStatus = 'idle') {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = null;
    inFlight = null;
    cache.clear();
    reset(nextStatus);
  }

  /** Invalidate the cache without clearing what is on screen (new UTXO / new block). */
  function invalidate() {
    cache.clear();
  }

  return {
    positions,
    status,
    errorMessage,
    lastCheckedAt,
    hasCauldronLiquidity: computed(() => positions.value.length > 0),
    positionCount: computed(() => positions.value.length),
    refresh,
    clear,
    invalidate,
  };
}
