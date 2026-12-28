<script setup lang="ts">
import ExplorerLink from './ExplorerLink.vue';
// Quick in-app swap between BCH and any Cauldron token. Rates are Cauldron's pool rates and Purze
// adds no fee. Pools are refreshed every few seconds and the quote is recomputed locally while typing.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { HDWallet, Wallet } from 'mainnet-js';
import AssetIcon from './AssetIcon.vue';
import InfoHint from './InfoHint.vue';
import { fetchCauldronTokenMarket, fetchCauldronTokens, fetchCauldronTokensByIds, type CauldronListedToken } from '../lib/defi/cauldronTokenList';
import { formatFixedDecimal, LIMIT_PRICE_DECIMALS, parseFixedDecimal } from '../lib/defi/limitOrderMath';
import { compactDecimalText, groupThousands } from '../lib/format/compactNumber';
import { forEachWithLimit } from '../lib/walletList';
import type { CauldronPoolFeed, PoolSnapshot, SwapDirection, SwapEditedSide, SwapQuote, SwapGuard } from '../lib/defi/cauldronSwap';

export type SwapToken = {
  category: string;
  name: string;
  symbol?: string;
  decimals: number;
  /** Spendable balance: what is held minus whatever open orders and grids have locked. */
  balanceRaw: bigint;
  /** Amount locked by open limit orders and Auto Spot Grids (not included in balanceRaw). */
  lockedRaw?: bigint;
  iconUri?: string;
};

import { toknCapEmbedUrl, toknCapTokenUrl } from '../lib/tokncap';

const props = defineProps<{
  wallet: Wallet | HDWallet;
  walletAddress: string;
  theme: 'dark' | 'light';
  /** Spendable BCH: the wallet balance minus whatever open orders and grids have locked. */
  bchBalanceSats: bigint;
  lockedBchSats?: bigint;
  /** Experimental Guanaco swaps (Settings, Advanced mode). Off: no Guanaco request is made and nothing Guanaco shows. */
  guanacoEnabled?: boolean;
  bchUsdRate: number | null;
  tokens: SwapToken[];
  initialCategory?: string;
  indexerUrl: string;
  loadTokenMeta: (category: string) => Promise<{ name: string; symbol?: string; decimals?: number }>;
  tokenIcon: (category: string) => string | undefined;
  tokenIconError: (event: Event, category: string) => void;
  resolveToken: (listed: { category: string; name: string; symbol?: string; decimals?: number }) => Promise<SwapToken | null>;
  txUrl: (txid: string) => string;
  canBroadcast: () => boolean;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'done'): void;
  /** Ask the app for a fresh BCH/USD rate; `force` skips its short cache (manual refresh). */
  (event: 'refresh-rate', force: boolean): void;
}>();

/** Pool refresh pacing: fast while the person is working, slower when idle, stopped when away. */
const ACTIVE_POLL_MS = 10_000;
const IDLE_POLL_MS = 15_000;
/** Rates are shown with as many digits as Cauldron's own swap page (e.g. 0.004903128 BCH, $1.001954). */
const RATE_SIGNIFICANT_DIGITS = 7;
const IDLE_AFTER_MS = 30_000;
const PAUSE_AFTER_MS = 3 * 60_000;
const HIDDEN_DISCONNECT_MS = 30_000;
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 60_000;
/** BCH kept back by "Max" so the network fee and a dust-safe change output are always covered. */
const BCH_FEE_RESERVE_SATS = 2_000n;
const SLIPPAGE_OPTIONS = [
  { bps: 50n, label: '0.5%' },
  { bps: 100n, label: '1%' },
  { bps: 300n, label: '3%' },
];
const HIGH_IMPACT_BPS = 500n;

type View = 'swap' | 'picker' | 'confirm' | 'done';

const chartOpen = ref(false);
type Frozen = {
  direction: SwapDirection;
  edited: SwapEditedSide;
  amountRaw: bigint;
  quote: SwapQuote;
  guard: SwapGuard;
  slippageBps: bigint;
  token: SwapToken;
};

const view = ref<View>('swap');
const token = ref<SwapToken | null>(null);
const direction = ref<SwapDirection>('buy');
const edited = ref<SwapEditedSide>('pay');
const payText = ref('');
const receiveText = ref('');
const slippageBps = ref<bigint>(100n);

const snapshot = shallowRef<PoolSnapshot | null>(null);
const isLoadingPools = ref(false);
const poolError = ref('');
const lastUpdatedAt = ref<number | null>(null);

const frozen = shallowRef<Frozen | null>(null);
const isSwapping = ref(false);
const swapError = ref('');
const swapNotice = ref('');
const resultTxIds = ref<string[]>([]);
const resultText = ref('');
const resultNote = ref('');

let swapModule: typeof import('../lib/defi/cauldronSwap') | null = null;

// Guanaco pools, shown as an indicative price only. Swaps still run on Cauldron. Any failure just hides the row.
type GuanacoLib = typeof import('../lib/defi/guanaco');
const guanacoLib = shallowRef<GuanacoLib | null>(null);
const guanacoOnlyLib = shallowRef<typeof import('../lib/defi/guanacoOnlyQuote') | null>(null);
const guanacoPools = shallowRef<Awaited<ReturnType<GuanacoLib['fetchGuanacoPools']>> | null>(null);
const guanacoLoadState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle');
const guanacoLoadError = ref('');
let guanacoLoadRequest: Promise<void> | null = null;
let guanacoRetryAfter = 0;

async function ensureGuanaco(force = false): Promise<void> {
  if (!props.guanacoEnabled || unmounted) return;
  if (guanacoLoadRequest) return guanacoLoadRequest;
  if (!force && guanacoLoadState.value === 'ready' && guanacoPools.value) return;
  if (!force && guanacoLoadState.value === 'error' && Date.now() < guanacoRetryAfter) return;

  guanacoLoadState.value = 'loading';
  guanacoLoadError.value = '';
  let request!: Promise<void>;
  request = (async () => {
    try {
      const lib = await import('../lib/defi/guanaco');
      if (force) lib.resetGuanacoCache();
      const pools = await lib.fetchGuanacoPools();
      const onlyLib = await import('../lib/defi/guanacoOnlyQuote');
      if (unmounted) return;
      guanacoOnlyLib.value = onlyLib;
      guanacoLib.value = lib;
      guanacoPools.value = pools;
      guanacoLoadState.value = 'ready';
      guanacoRetryAfter = 0;
    } catch {
      if (unmounted) return;
      guanacoPools.value = null;
      guanacoLoadState.value = 'error';
      guanacoLoadError.value = 'Guanaco data is temporarily unavailable. Cauldron rates and swaps are unaffected.';
      guanacoRetryAfter = Date.now() + 30_000;
    } finally {
      if (guanacoLoadRequest === request) guanacoLoadRequest = null;
    }
  })();
  guanacoLoadRequest = request;
  return request;
}

watch(
  () => [props.guanacoEnabled, token.value?.category] as const,
  ([enabled, category]) => {
    if (enabled && category) void ensureGuanaco();
  },
  { immediate: true },
);

function retryGuanaco() {
  void ensureGuanaco(true);
}
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
let feed: CauldronPoolFeed | null = null;
let failureCount = 0;
let lastInteractionAt = Date.now();
let unmounted = false;
const isPaused = ref(false);

async function getSwapModule() {
  swapModule ??= await import('../lib/defi/cauldronSwap');
  return swapModule;
}

const tokenLabel = computed(() => token.value?.symbol || token.value?.name || 'token');
const heldBalanceRaw = computed(() => {
  const category = token.value?.category;
  if (!category) return 0n;
  return props.tokens.find((item) => item.category === category)?.balanceRaw ?? 0n;
});

const payDecimals = computed(() => (direction.value === 'buy' ? 8 : token.value?.decimals ?? 0));
const receiveDecimals = computed(() => (direction.value === 'buy' ? token.value?.decimals ?? 0 : 8));
const payLabel = computed(() => (direction.value === 'buy' ? 'BCH' : tokenLabel.value));
const receiveLabel = computed(() => (direction.value === 'buy' ? tokenLabel.value : 'BCH'));

const typedText = computed(() => (edited.value === 'pay' ? payText.value : receiveText.value));
const typedDecimals = computed(() => (edited.value === 'pay' ? payDecimals.value : receiveDecimals.value));

const typedParse = computed<{ raw: bigint | null; error: string }>(() => {
  const text = typedText.value.trim();
  if (!text) return { raw: null, error: '' };
  try {
    return { raw: parseFixedDecimal(text, typedDecimals.value), error: '' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // A bare "0" or "0." is just a step on the way to a real amount.
    return { raw: null, error: message.startsWith('Use no more') ? message : '' };
  }
});

// A token with Guanaco pools but no Cauldron pool is quoted by the separate Guanaco-only function.
const guanacoOnly = computed(() => {
  const snap = snapshot.value;
  const tok = token.value;
  const pools = guanacoPools.value;
  return Boolean(tok && snap && snap.category === tok.category && snap.pools.length === 0 && pools?.some((pool) => pool.verified && pool.category === tok.category));
});

const quoteResult = computed(() => {
  if (guanacoOnly.value) {
    const lib = guanacoOnlyLib.value;
    const tok = token.value;
    const raw = typedParse.value.raw;
    const pools = guanacoPools.value;
    if (!lib || !tok || raw === null || !pools) return null;
    return lib.quoteGuanacoOnly({ pools, category: tok.category, decimals: tok.decimals, direction: direction.value, edited: edited.value, amountRaw: raw });
  }
  const snap = snapshot.value;
  const tok = token.value;
  const raw = typedParse.value.raw;
  if (!snap || !tok || raw === null || !swapModule || snap.category !== tok.category) return null;
  return swapModule.quoteFromSnapshot(snap, direction.value, edited.value, raw, tok.decimals);
});
const quote = computed(() => (quoteResult.value?.kind === 'ok' ? quoteResult.value.quote : null));

const payDisplay = computed(() => {
  if (edited.value === 'pay') return payText.value;
  return quote.value ? formatFixedDecimal(quote.value.supplyRaw, payDecimals.value) : '';
});
const receiveDisplay = computed(() => {
  if (edited.value === 'receive') return receiveText.value;
  return quote.value ? formatFixedDecimal(quote.value.demandRaw, receiveDecimals.value) : '';
});

const payBalanceRaw = computed(() => (direction.value === 'buy' ? props.bchBalanceSats : heldBalanceRaw.value));
const payBalanceText = computed(() => groupThousands(formatFixedDecimal(payBalanceRaw.value, payDecimals.value)));
const payLockedRaw = computed(() => (direction.value === 'buy'
  ? props.lockedBchSats ?? 0n
  : props.tokens.find((item) => item.category === token.value?.category)?.lockedRaw ?? 0n));
const payLockedText = computed(() => groupThousands(formatFixedDecimal(payLockedRaw.value, payDecimals.value)));

// A typed sell amount can be larger than what the pools can take in one trade. The quote then covers less,
// and the rest would stay in the wallet, so say so before the person confirms.
const partialSellNote = computed(() => {
  const q = quote.value;
  const typed = typedParse.value.raw;
  if (!q || typed === null || edited.value !== 'pay' || direction.value !== 'sell') return '';
  if (q.supplyRaw >= typed) return '';
  const left = typed - q.supplyRaw;
  return `This swap sells ${groupThousands(formatFixedDecimal(q.supplyRaw, payDecimals.value))} ${tokenLabel.value}. ${groupThousands(formatFixedDecimal(left, payDecimals.value))} ${tokenLabel.value} would stay in your wallet.`;
});

const blocker = computed(() => {
  if (!token.value) return 'Choose a token';
  if (typedParse.value.error) return typedParse.value.error;
  if (typedParse.value.raw === null) return 'Enter an amount';
  if (!snapshot.value) return isLoadingPools.value ? 'Loading live rates…' : 'Rates unavailable';
  if (guanacoOnly.value && !guanacoOnlyLib.value) {
    return guanacoLoadState.value === 'error' ? 'Guanaco data unavailable' : 'Loading Guanaco rates…';
  }
  if (quoteResult.value?.kind === 'unavailable') return quoteResult.value.message;
  const q = quote.value;
  if (!q) return 'Getting quote…';
  const needed = direction.value === 'buy' ? q.supplyRaw + BCH_FEE_RESERVE_SATS : q.supplyRaw;
  if (needed > payBalanceRaw.value) {
    if (payLockedRaw.value > 0n) return `Not enough unlocked ${payLabel.value} (${payLockedText.value} is locked in orders & grids)`;
    return direction.value === 'buy' ? 'Not enough BCH (a little is kept for the network fee)' : `Not enough ${tokenLabel.value}`;
  }
  return '';
});

const rateText = computed(() => {
  const q = quote.value;
  if (!q) return '';
  return `1 ${tokenLabel.value} = ${compactDecimalText(formatFixedDecimal(q.averagePriceBchScaled, LIMIT_PRICE_DECIMALS), RATE_SIGNIFICANT_DIGITS)} BCH`;
});

// Cauldron's own swap page shows the pool's spot price as "the rate" and values the token side at that
// spot price (reserves only: no pool fee, no price impact). The average rate is shown separately, as what the
// whole amount actually trades at: spot minus the pools' ~0.3% fee minus price impact.
const spotRateText = computed(() => {
  const q = quote.value;
  if (!q || q.spotPriceBchScaled === null) return rateText.value;
  const bchText = formatFixedDecimal(q.spotPriceBchScaled, LIMIT_PRICE_DECIMALS);
  const rate = props.bchUsdRate;
  const usd = rate === null ? null : Number(bchText) * rate;
  const usdPart = usd !== null && Number.isFinite(usd) && usd > 0 ? ` ($${compactDecimalText(usd.toFixed(LIMIT_PRICE_DECIMALS), RATE_SIGNIFICANT_DIGITS)})` : '';
  return `1 ${tokenLabel.value} = ${compactDecimalText(bchText, RATE_SIGNIFICANT_DIGITS)} BCH${usdPart}`;
});

// What Guanaco's best pool would pay for this same amount, from its published pool rules.
const guanacoRouteInfo = computed(() => {
  const tok = token.value;
  const q = quote.value;
  const lib = guanacoLib.value;
  const pools = guanacoPools.value;
  if (guanacoOnly.value && tok && q && lib && pools && q.demandRaw > 0n) {
    const only = lib.bestGuanacoQuote(pools, tok.category, direction.value, q.supplyRaw);
    return only ? { route: only, diffBps: 0 } : null;
  }
  if (!tok || !q || q.spotPriceBchScaled === null || !lib || !pools || q.demandRaw <= 0n) return null;
  if (!lib.compareGuanacoSpot(pools, tok.category, tok.decimals, q.spotPriceBchScaled)) return null;
  const route = lib.bestGuanacoQuote(pools, tok.category, direction.value, q.supplyRaw);
  if (!route) return null;
  return { route, diffBps: Number(((route.demandRaw - q.demandRaw) * 10_000n) / q.demandRaw) };
});

const guanacoText = computed(() => {
  const tok = token.value;
  const q = quote.value;
  const lib = guanacoLib.value;
  const pools = guanacoPools.value;
  if (guanacoOnly.value || !tok || !q || q.spotPriceBchScaled === null || !lib || !pools) return '';
  const found = lib.compareGuanacoSpot(pools, tok.category, tok.decimals, q.spotPriceBchScaled);
  if (!found) return '';
  const info = guanacoRouteInfo.value;
  if (info) {
    const receiveText = groupThousands(formatFixedDecimal(info.route.demandRaw, receiveDecimals.value));
    const receiveLabel = direction.value === 'buy' ? tokenLabel.value : 'BCH';
    const routeGap = Math.abs(info.diffBps) / 100;
    const routeVersus = routeGap < 0.05 ? 'same as Cauldron' : `${routeGap.toFixed(routeGap < 10 ? 1 : 0)}% ${info.diffBps > 0 ? 'more' : 'less'}`;
    return `${receiveText} ${receiveLabel} · ${routeVersus}`;
  }
  const price = compactDecimalText(formatFixedDecimal(found.priceBchScaled, LIMIT_PRICE_DECIMALS), RATE_SIGNIFICANT_DIGITS);
  const gap = Math.abs(found.diffBps) / 100;
  const versus = found.diffBps === 0 || gap < 0.05 ? 'same as Cauldron' : `${gap.toFixed(gap < 10 ? 1 : 0)}% ${found.diffBps < 0 ? 'lower' : 'higher'}`;
  return `${price} BCH · ${versus}`;
});

// Preview only: builds and signs the Guanaco transaction and checks it, but never sends it.
const guanacoPreviewBusy = ref(false);
const guanacoPreviewError = ref('');
const guanacoPreviewLines = ref<string[]>([]);
type PreparedGuanaco = Awaited<ReturnType<(typeof import('../lib/defi/guanacoSwap'))['prepareGuanacoSwap']>>;
const guanacoPrepared = shallowRef<PreparedGuanaco | null>(null);
const guanacoArmed = ref(false);
const guanacoSending = ref(false);
const guanacoSentTxid = ref('');
let guanacoArmTimer: ReturnType<typeof setTimeout> | null = null;

const swapVenue = ref<'cauldron' | 'guanaco'>('cauldron');
const guanacoSelected = computed(() => (swapVenue.value === 'guanaco' || guanacoOnly.value) && guanacoRouteInfo.value !== null);
const guanacoGainText = computed(() => {
  const info = guanacoRouteInfo.value;
  return info && info.diffBps > 0 ? `+${(info.diffBps / 100).toFixed(info.diffBps >= 1000 ? 0 : 1)}%` : '';
});
const guanacoBusy = computed(() => guanacoPreviewBusy.value || guanacoSending.value || isSwapping.value);
const guanacoPrimaryLabel = computed(() => {
  if (guanacoSending.value) return 'Sending…';
  if (guanacoPreviewBusy.value) return 'Checking…';
  if (guanacoArmed.value) return 'Tap again to confirm';
  return guanacoPrepared.value ? 'Send on Guanaco' : 'Review on Guanaco';
});
watch(
  () => guanacoRouteInfo.value?.diffBps,
  (diff) => {
    if (diff === undefined || diff <= 0) swapVenue.value = 'cauldron';
  },
);
function guanacoPrimary() {
  if (guanacoPrepared.value) void sendGuanaco();
  else void previewGuanaco();
}

function disarmGuanaco() {
  guanacoArmed.value = false;
  if (guanacoArmTimer) clearTimeout(guanacoArmTimer);
  guanacoArmTimer = null;
}

watch(
  () => [token.value?.category, quote.value?.supplyRaw, direction.value, swapVenue.value] as const,
  () => {
    guanacoPreviewLines.value = [];
    guanacoPreviewError.value = '';
    guanacoPrepared.value = null;
    guanacoSentTxid.value = '';
    disarmGuanaco();
  },
);

/** Two taps: the first arms the button, the second sends. The swap is rebuilt from fresh chain data right before sending. */
async function sendGuanaco() {
  const prepared = guanacoPrepared.value;
  const info = guanacoRouteInfo.value;
  if (!prepared || !info || guanacoSending.value || isSwapping.value) return;
  if (!guanacoArmed.value) {
    guanacoArmed.value = true;
    guanacoArmTimer = setTimeout(disarmGuanaco, 6000);
    return;
  }
  disarmGuanaco();
  guanacoSending.value = true;
  guanacoPreviewError.value = '';
  const walletAtStart = props.wallet;
  try {
    const mod = await import('../lib/defi/guanacoSwap');
    const shown = prepared.plan.summary;
    const minDemandRaw = (shown.demandRaw * (10_000n - slippageBps.value)) / 10_000n;
    const fresh = await mod.prepareGuanacoSwap({
      wallet: props.wallet,
      walletAddress: props.walletAddress,
      pool: info.route.pool,
      direction: direction.value,
      supplyRaw: shown.supplyRaw,
      minDemandRaw,
    });
    if (unmounted || props.wallet !== walletAtStart || !props.canBroadcast()) {
      throw new Error('This wallet or tab is no longer active. Nothing was sent.');
    }
    const txid = await mod.submitGuanacoSwap(props.wallet, fresh);
    guanacoSentTxid.value = txid;
    guanacoPrepared.value = null;
    guanacoPreviewLines.value = [];
    guanacoLib.value?.resetGuanacoCache();
    emit('done');
  } catch (error) {
    if (!unmounted) guanacoPreviewError.value = error instanceof Error ? error.message : 'The Guanaco swap could not be sent';
  } finally {
    guanacoSending.value = false;
  }
}

async function previewGuanaco() {
  const info = guanacoRouteInfo.value;
  const q = quote.value;
  if (!info || !q || isSwapping.value || guanacoPreviewBusy.value || guanacoSending.value) return;
  guanacoPreviewBusy.value = true;
  guanacoPreviewError.value = '';
  guanacoPreviewLines.value = [];
  guanacoPrepared.value = null;
  guanacoSentTxid.value = '';
  disarmGuanaco();
  try {
    const mod = await import('../lib/defi/guanacoSwap');
    const prepared = await mod.prepareGuanacoSwap({
      wallet: props.wallet,
      walletAddress: props.walletAddress,
      pool: info.route.pool,
      direction: direction.value,
      supplyRaw: q.supplyRaw,
    });
    if (unmounted) return;
    guanacoPrepared.value = prepared;
    const summary = prepared.plan.summary;
    const payLabel = direction.value === 'buy' ? 'BCH' : tokenLabel.value;
    const getLabel = direction.value === 'buy' ? tokenLabel.value : 'BCH';
    guanacoPreviewLines.value = [
      `Pay ${groupThousands(formatFixedDecimal(summary.supplyRaw, payDecimals.value))} ${payLabel}`,
      `Receive ${groupThousands(formatFixedDecimal(summary.demandRaw, receiveDecimals.value))} ${getLabel}`,
      `Network fee ${summary.minerFeeSats.toString()} sats · pool fee ${info.route.feeLabel}`,
      `Rate protection ${(Number(slippageBps.value) / 100).toString()}%. Not sent yet.`,
    ];
  } catch (error) {
    if (!unmounted) guanacoPreviewError.value = error instanceof Error ? error.message : 'Could not prepare the Guanaco swap';
  } finally {
    guanacoPreviewBusy.value = false;
  }
}

/** Gap between the pool price (Rate) and the average price you get (Avg. rate), as a percentage. Includes the pool fee. */
function gapPercentText(q: SwapQuote, dir: SwapDirection): string {
  const spot = q.spotPriceBchScaled;
  if (spot === null || spot <= 0n) return `${(Number(q.impactBps) / 100).toFixed(2)}%`;
  const worse = dir === 'buy' ? q.averagePriceBchScaled - spot : spot - q.averagePriceBchScaled;
  if (worse <= 0n) return '0.00%';
  return `${((Number(worse) / Number(spot)) * 100).toFixed(2)}%`;
}

const impactPercentText = computed(() => {
  const q = quote.value;
  return q ? gapPercentText(q, direction.value) : '';
});

// Worked example shown behind the (i) next to the rates, using the numbers currently on screen.
const rateExplanation = computed(() => {
  const q = quote.value;
  if (!q || q.spotPriceBchScaled === null) return '';
  const label = tokenLabel.value;
  const spot = compactDecimalText(formatFixedDecimal(q.spotPriceBchScaled, LIMIT_PRICE_DECIMALS), RATE_SIGNIFICANT_DIGITS);
  const avg = compactDecimalText(formatFixedDecimal(q.averagePriceBchScaled, LIMIT_PRICE_DECIMALS), RATE_SIGNIFICANT_DIGITS);
  const gap = gapPercentText(q, direction.value);
  return direction.value === 'sell'
    ? `At the pool price, 1 ${label} = ${spot} BCH. For this swap you get ${avg} BCH per ${label}, which is ${gap} less.`
    : `At the pool price, 1 ${label} costs ${spot} BCH. For this swap you pay ${avg} BCH per ${label}, which is ${gap} more.`;
});
const isHighImpact = computed(() => (quote.value?.impactBps ?? 0n) >= HIGH_IMPACT_BPS);

const updatedClock = computed(() => (lastUpdatedAt.value ? new Date(lastUpdatedAt.value).toLocaleTimeString() : ''));

const updatedText = computed(() => {
  if (isPaused.value) return 'Rates paused';
  if (poolError.value) return 'Service busy, retrying…';
  if (isLoadingPools.value && !snapshot.value) return 'Loading live rates…';
  return lastUpdatedAt.value ? 'Live rates' : '';
});

/**
 * "≈ $…" text. Under $10 it keeps 4 decimals so both sides of a swap stay comparable: at 2 decimals a
 * 0.3% gap (spot $0.9975 vs received $0.9946) rounds to $1.00 vs $0.99 and looks like a 1% loss.
 */
function formatUsdApprox(usd: number): string {
  if (usd > 0 && usd < 0.0001) return '≈ <$0.0001';
  const small = usd < 10;
  return `≈ ${usd.toLocaleString(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: small ? 4 : 2, maximumFractionDigits: small ? 4 : 2 })}`;
}

function usdText(sats: bigint): string {
  const rate = props.bchUsdRate;
  if (rate === null) return '';
  const usd = (Number(sats) / 1e8) * rate;
  if (!Number.isFinite(usd)) return '';
  return formatUsdApprox(usd);
}
// The token side is valued at the pool's spot price (as on Cauldron); the BCH side at the BCH amount.
const tokenSideUsd = computed(() => {
  const q = quote.value;
  const tok = token.value;
  const rate = props.bchUsdRate;
  if (!q || !tok) return '';
  const bchSats = direction.value === 'buy' ? q.supplyRaw : q.demandRaw;
  if (q.spotPriceBchScaled === null || rate === null) return usdText(bchSats);
  const tokenRaw = direction.value === 'buy' ? q.demandRaw : q.supplyRaw;
  const usd = (Number(tokenRaw) / 10 ** tok.decimals) * Number(formatFixedDecimal(q.spotPriceBchScaled, LIMIT_PRICE_DECIMALS)) * rate;
  if (!Number.isFinite(usd)) return usdText(bchSats);
  return formatUsdApprox(usd);
});
const payUsd = computed(() => (!quote.value ? '' : direction.value === 'buy' ? usdText(quote.value.supplyRaw) : tokenSideUsd.value));
const receiveUsd = computed(() => (!quote.value ? '' : direction.value === 'sell' ? usdText(quote.value.demandRaw) : tokenSideUsd.value));

function sanitizeAmount(value: string): string {
  return value.replace(/,/g, '.').replace(/[^0-9.]/g, '');
}

function onPayInput(event: Event) {
  payText.value = sanitizeAmount((event.target as HTMLInputElement).value);
  edited.value = 'pay';
  clearMessages();
  touch();
}

function onReceiveInput(event: Event) {
  receiveText.value = sanitizeAmount((event.target as HTMLInputElement).value);
  edited.value = 'receive';
  clearMessages();
  touch();
}

function clearMessages() {
  swapError.value = '';
  swapNotice.value = '';
}

function flipDirection() {
  // Carry the amount the person would receive over as the new amount to pay.
  const carry = receiveDisplay.value;
  direction.value = direction.value === 'buy' ? 'sell' : 'buy';
  edited.value = 'pay';
  payText.value = carry;
  receiveText.value = '';
  clearMessages();
  touch();
}

function setMax() {
  edited.value = 'pay';
  receiveText.value = '';
  if (direction.value === 'buy') {
    const max = props.bchBalanceSats > BCH_FEE_RESERVE_SATS ? props.bchBalanceSats - BCH_FEE_RESERVE_SATS : 0n;
    payText.value = max > 0n ? formatFixedDecimal(max, 8) : '';
  } else {
    payText.value = heldBalanceRaw.value > 0n ? formatFixedDecimal(heldBalanceRaw.value, payDecimals.value) : '';
  }
  clearMessages();
  touch();
}

// --- live pools ------------------------------------------------------------
// One connection per open sheet (see cauldronPoolFeed). Pace: every few seconds while the person is
// active, slower when idle, stopped after a few minutes without interaction or while the tab is hidden,
// and exponential backoff with jitter after errors.

function closeFeed() {
  feed?.close();
  feed = null;
}

async function startFeed(category: string) {
  closeFeed();
  const mod = await getSwapModule();
  if (unmounted || token.value?.category !== category) return;
  const created = mod.openCauldronPoolFeed(category, {
    onPools: (pools, exlab) => {
      if (unmounted || feed !== created || token.value?.category !== category) return;
      snapshot.value = { exlab, pools, category, fetchedAt: Date.now() };
      lastUpdatedAt.value = Date.now();
      poolError.value = '';
      failureCount = 0;
    },
    onError: (message) => {
      if (unmounted || feed !== created) return;
      failureCount += 1;
      poolError.value = message;
    },
  });
  feed = created;
  await refreshFeed();
  scheduleNextRefresh();
}

async function refreshFeed() {
  const active = feed;
  if (!active) return;
  isLoadingPools.value = true;
  emit('refresh-rate', false);
  try {
    await active.refresh();
  } finally {
    if (feed === active) isLoadingPools.value = false;
  }
  if (guanacoOnly.value) void ensureGuanaco();
}

function nextRefreshDelay(): number | null {
  const idleFor = Date.now() - lastInteractionAt;
  if (idleFor > PAUSE_AFTER_MS) return null;
  const base = idleFor > IDLE_AFTER_MS ? IDLE_POLL_MS : ACTIVE_POLL_MS;
  if (failureCount === 0) return base;
  const backoff = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (failureCount - 1));
  return Math.max(base, backoff) * (0.8 + Math.random() * 0.4);
}

function stopPolling() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
}

function scheduleNextRefresh() {
  stopPolling();
  if (unmounted || !feed || document.visibilityState !== 'visible') return;
  const delay = nextRefreshDelay();
  if (delay === null) {
    isPaused.value = true;
    return;
  }
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    if (!isSwapping.value) await refreshFeed();
    scheduleNextRefresh();
  }, delay);
}

/** Call on any person-driven action: wakes paused or idle polling so the rate is fresh while they work. */
function touch() {
  const wasIdle = Date.now() - lastInteractionAt > IDLE_AFTER_MS;
  lastInteractionAt = Date.now();
  if (isPaused.value || wasIdle) {
    isPaused.value = false;
    stopPolling();
    void refreshFeed().then(scheduleNextRefresh);
  }
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    stopPolling();
    if (hiddenTimer) clearTimeout(hiddenTimer);
    // Give the server its connection back if the person stays away.
    hiddenTimer = setTimeout(() => {
      closeFeed();
    }, HIDDEN_DISCONNECT_MS);
    return;
  }
  if (hiddenTimer) clearTimeout(hiddenTimer);
  hiddenTimer = null;
  const category = token.value?.category;
  if (!category) return;
  isPaused.value = false;
  if (!feed) {
    void startFeed(category);
    return;
  }
  void refreshFeed().then(scheduleNextRefresh);
}

function selectToken(next: SwapToken) {
  token.value = next;
  snapshot.value = null;
  lastUpdatedAt.value = null;
  poolError.value = '';
  failureCount = 0;
  isPaused.value = false;
  lastInteractionAt = Date.now();
  payText.value = '';
  receiveText.value = '';
  edited.value = 'pay';
  clearMessages();
  view.value = 'swap';
  void startFeed(next.category);
}

/** Small refresh button: fresh pools and a fresh BCH/USD rate right now. */
function manualRefresh() {
  emit('refresh-rate', true);
  retryPools();
}

function retryPools() {
  failureCount = 0;
  lastInteractionAt = Date.now();
  isPaused.value = false;
  stopPolling();
  void refreshFeed().then(scheduleNextRefresh);
}

// --- token picker ----------------------------------------------------------

const pickerQuery = ref('');
const pickerResults = ref<CauldronListedToken[]>([]);
const pickerError = ref('');
const isLoadingPicker = ref(false);
const pickerPreparing = ref<string | null>(null);
let pickerTimer: ReturnType<typeof setTimeout> | null = null;
let pickerAbort: AbortController | null = null;
let pickerRequestId = 0;

const pickerQueryNormalized = computed(() => pickerQuery.value.trim().toLowerCase());
const pickerHeldRows = computed(() => {
  const query = pickerQueryNormalized.value;
  return props.tokens
    .filter((item) => item.balanceRaw > 0n)
    .filter((item) => !query
      || item.name.toLowerCase().includes(query)
      || (item.symbol ?? '').toLowerCase().includes(query)
      || item.category.startsWith(query))
    .sort((a, b) => a.name.localeCompare(b.name));
});
const pickerMarketRows = computed(() => {
  const held = new Set(props.tokens.map((item) => item.category));
  return pickerResults.value.filter((item) => !held.has(item.category));
});

// Tokens that have a Guanaco pool, for the picker. Names come from the Cauldron indexer when it knows the token.
const guanacoMeta = shallowRef<Map<string, { listed: CauldronListedToken; onCauldron: boolean }>>(new Map());
const guanacoPickerRows = computed(() => {
  const pools = guanacoPools.value;
  if (!pools || view.value !== 'picker') return [];
  const query = pickerQueryNormalized.value;
  const skip = new Set([...props.tokens.map((item) => item.category), ...pickerResults.value.map((item) => item.category)]);
  const depth = new Map<string, bigint>();
  for (const pool of pools) {
    if (pool.verified && !skip.has(pool.category)) depth.set(pool.category, (depth.get(pool.category) ?? 0n) + pool.bchSats);
  }
  return [...depth.entries()]
    .map(([category, sats]) => {
      const meta = guanacoMeta.value.get(category);
      const listed: CauldronListedToken = meta?.listed ?? { category, name: `Token ${category.slice(0, 8)}` };
      return { listed, known: meta?.onCauldron === true, depthText: groupThousands(formatFixedDecimal(sats, 8)), sats };
    })
    .filter((row) => !query
      || row.listed.name.toLowerCase().includes(query)
      || (row.listed.symbol ?? '').toLowerCase().includes(query)
      || row.listed.category.startsWith(query))
    .sort((a, b) => (a.sats > b.sats ? -1 : a.sats < b.sats ? 1 : 0))
    .slice(0, query ? 60 : 30);
});

watch(
  () => [view.value, guanacoPools.value] as const,
  async ([currentView, pools]) => {
    if (currentView !== 'picker' || !pools) return;
    const byDepth = new Map<string, bigint>();
    for (const pool of pools) if (pool.verified) byDepth.set(pool.category, (byDepth.get(pool.category) ?? 0n) + pool.bchSats);
    const wanted = [...byDepth.entries()]
      .sort((x, y) => (x[1] > y[1] ? -1 : x[1] < y[1] ? 1 : 0))
      .map(([category]) => category)
      .filter((id) => !guanacoMeta.value.has(id))
      .slice(0, 120);
    if (wanted.length === 0) return;
    try {
      const next = new Map(guanacoMeta.value);
      for (const item of await fetchCauldronTokensByIds(props.indexerUrl, wanted)) next.set(item.category, { listed: item, onCauldron: true });
      if (unmounted) return;
      guanacoMeta.value = new Map(next);
      // Tokens only on Guanaco: take names from the same registry the wallet uses for held tokens.
      const unnamed = wanted.filter((id) => !next.has(id));
      if (unnamed.length === 0) return;
      const { fetchBcmrTokenInfo } = await import('../lib/defi/guanacoTokenNames');
      for (const info of await fetchBcmrTokenInfo(unnamed)) next.set(info.category, { listed: info, onCauldron: false });
      if (!unmounted) guanacoMeta.value = new Map(next);
    } catch {
      // names are optional; rows fall back to the token id
    }
  },
);

// Price (sats per smallest unit) and BCH locked for picker rows. The list itself can lack both.
const pickerPrices = shallowRef<Map<string, number>>(new Map());
const pickerPriceStates = shallowRef<Map<string, 'loading' | 'unavailable'>>(new Map());
const pickerLocked = shallowRef<Map<string, number>>(new Map());

const PICKER_PAGE_SIZE = 50;
const pickerOffset = ref(0);
const pickerHasMore = ref(false);
const isLoadingMore = ref(false);

/** Adds icons, names, prices and BCH locked. Each part is optional, so a failure just leaves it blank. */
async function enrichPickerResults(page: CauldronListedToken[], requestId: number, signal: AbortSignal) {
  const stale = () => unmounted || requestId !== pickerRequestId || signal.aborted;

  // Icons and names, in parallel with prices so neither waits for the other.
  const details = forEachWithLimit(page, 5, async (item) => {
    if (stale()) return;
    const meta = await props.loadTokenMeta(item.category);
    // The placeholder name means the lookup failed, and its decimals are not real.
    if (stale() || meta.name === `Token ${item.category.slice(0, 8)}`) return;
    pickerResults.value = pickerResults.value.map((row) => (row.category !== item.category ? row : {
      ...row,
      name: row.name.startsWith('Token ') ? meta.name : row.name,
      symbol: row.symbol ?? meta.symbol,
      decimals: row.decimals ?? meta.decimals,
    }));
  });

  const prices = forEachWithLimit(page, 4, async (item) => {
    if (stale()) return;
    pickerPriceStates.value = new Map(pickerPriceStates.value).set(item.category, 'loading');
    try {
      const { priceSats } = await fetchCauldronTokenMarket(props.indexerUrl, item.category, Date.now() / 1000, signal);
      if (stale()) return;
      if (priceSats === null) {
        pickerPriceStates.value = new Map(pickerPriceStates.value).set(item.category, 'unavailable');
      } else {
        pickerPrices.value = new Map(pickerPrices.value).set(item.category, priceSats);
        const next = new Map(pickerPriceStates.value);
        next.delete(item.category);
        pickerPriceStates.value = next;
      }
    } catch {
      if (!stale()) pickerPriceStates.value = new Map(pickerPriceStates.value).set(item.category, 'unavailable');
    }
    if (item.tvlSats === undefined && !stale()) {
      try {
        const response = await fetch(`${props.indexerUrl}/valuelocked/${item.category}`, { signal });
        const sats = response.ok ? Number(((await response.json()) as { satoshis?: unknown }).satoshis) : NaN;
        if (Number.isFinite(sats) && !stale()) pickerLocked.value = new Map(pickerLocked.value).set(item.category, sats);
      } catch {
        // TVL is optional; the token row remains usable without it.
      }
    }
  });

  await Promise.all([details, prices]);
}

async function loadMorePickerResults() {
  const controller = pickerAbort;
  if (!controller || isLoadingMore.value) return;
  const requestId = pickerRequestId;
  isLoadingMore.value = true;
  pickerError.value = '';
  try {
    const page = await fetchCauldronTokens(props.indexerUrl, {
      query: pickerQuery.value,
      limit: PICKER_PAGE_SIZE,
      offset: pickerOffset.value,
      signal: controller.signal,
    });
    if (requestId !== pickerRequestId) return;
    const have = new Set(pickerResults.value.map((row) => row.category));
    const added = page.filter((row) => !have.has(row.category));
    pickerResults.value = [...pickerResults.value, ...added];
    pickerOffset.value += PICKER_PAGE_SIZE;
    // Stop on a short page, or one that brought nothing new.
    pickerHasMore.value = added.length > 0 && page.length >= PICKER_PAGE_SIZE;
    void enrichPickerResults(added, requestId, controller.signal).catch(() => undefined);
  } catch (error) {
    if (requestId === pickerRequestId) pickerError.value = `Could not load more tokens: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    isLoadingMore.value = false;
  }
}

/** BCH per whole token. Blank until the decimals are known, so a price is never off by powers of ten. */
function pickerPriceText(item: CauldronListedToken): string {
  const state = pickerPriceStates.value.get(item.category);
  if (state === 'loading') return 'Loading price…';
  if (state === 'unavailable') return 'Price unavailable';
  const sats = pickerPrices.value.get(item.category);
  if (sats === undefined || item.decimals === undefined) return '';
  const bch = (sats * 10 ** item.decimals) / 1e8;
  const text = bch.toFixed(12).replace(/\.?0+$/, '');
  return text === '0' ? '' : `${compactDecimalText(text)} BCH`;
}

function pickerLiquidityText(item: CauldronListedToken): string {
  const sats = item.tvlSats ?? pickerLocked.value.get(item.category);
  if (sats === undefined) return '';
  const bch = (sats / 1e8).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return item.tvlSats !== undefined ? `TVL ${bch} BCH` : `${bch} BCH locked`;
}

async function loadPickerResults() {
  const requestId = ++pickerRequestId;
  pickerAbort?.abort();
  const controller = new AbortController();
  pickerAbort = controller;
  const timeout = setTimeout(() => controller.abort(), 10_000);
  isLoadingPicker.value = true;
  pickerHasMore.value = false;
  pickerError.value = '';
  pickerPriceStates.value = new Map();
  try {
    const results = await fetchCauldronTokens(props.indexerUrl, {
      query: pickerQuery.value,
      limit: PICKER_PAGE_SIZE,
      signal: controller.signal,
    });
    if (requestId !== pickerRequestId) return;
    pickerResults.value = results;
    pickerOffset.value = PICKER_PAGE_SIZE;
    pickerHasMore.value = results.length >= PICKER_PAGE_SIZE;
    // Not awaited: the list shows at once and the details arrive row by row.
    void enrichPickerResults(results, requestId, controller.signal).catch(() => undefined);
  } catch (error) {
    if (requestId !== pickerRequestId) return;
    pickerResults.value = [];
    pickerError.value = controller.signal.aborted
      ? 'Cauldron took too long to respond. Try again.'
      : `Could not load Cauldron tokens: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    clearTimeout(timeout);
    if (requestId === pickerRequestId) isLoadingPicker.value = false;
  }
}

function onPickerInput() {
  if (pickerTimer) clearTimeout(pickerTimer);
  pickerTimer = setTimeout(() => void loadPickerResults(), 300);
}

function openPicker() {
  if (isSwapping.value) return;
  pickerQuery.value = '';
  pickerError.value = '';
  view.value = 'picker';
  void loadPickerResults();
  if (!guanacoPools.value) void ensureGuanaco();
}

function closePicker() {
  if (pickerTimer) clearTimeout(pickerTimer);
  pickerAbort?.abort();
  pickerRequestId++;
  isLoadingPicker.value = false;
  pickerPreparing.value = null;
  view.value = 'swap';
}

async function pickMarketToken(listed: CauldronListedToken) {
  if (pickerPreparing.value) return;
  pickerPreparing.value = listed.category;
  try {
    const resolved = await props.resolveToken(listed);
    if (unmounted || view.value !== 'picker') return;
    if (!resolved) {
      pickerError.value = `Cannot swap ${listed.name}: its decimals could not be confirmed. Check your connection and try again.`;
      return;
    }
    selectToken(resolved);
  } finally {
    pickerPreparing.value = null;
  }
}

// --- confirm and execute ---------------------------------------------------

function reviewSwap() {
  const q = quote.value;
  const raw = typedParse.value.raw;
  const tok = token.value;
  if (!q || raw === null || !tok || blocker.value || !swapModule) return;
  frozen.value = {
    direction: direction.value,
    edited: edited.value,
    amountRaw: raw,
    quote: q,
    guard: swapModule.guardFromQuote(edited.value, q, slippageBps.value),
    slippageBps: slippageBps.value,
    token: tok,
  };
  clearMessages();
  view.value = 'confirm';
}

const frozenPayText = computed(() => {
  const f = frozen.value;
  return f ? groupThousands(formatFixedDecimal(f.quote.supplyRaw, f.direction === 'buy' ? 8 : f.token.decimals)) : '';
});
const frozenReceiveText = computed(() => {
  const f = frozen.value;
  return f ? groupThousands(formatFixedDecimal(f.quote.demandRaw, f.direction === 'buy' ? f.token.decimals : 8)) : '';
});
const frozenWorstCaseText = computed(() => {
  const f = frozen.value;
  if (!f) return '';
  if (f.guard.minDemandRaw !== undefined) {
    return `Receive at least ${groupThousands(formatFixedDecimal(f.guard.minDemandRaw, f.direction === 'buy' ? f.token.decimals : 8))} ${f.direction === 'buy' ? (f.token.symbol || f.token.name) : 'BCH'}`;
  }
  if (f.guard.maxSupplyRaw !== undefined) {
    return `Pay at most ${groupThousands(formatFixedDecimal(f.guard.maxSupplyRaw, f.direction === 'buy' ? 8 : f.token.decimals))} ${f.direction === 'buy' ? 'BCH' : (f.token.symbol || f.token.name)}`;
  }
  return '';
});

function backToSwap() {
  if (isSwapping.value) return;
  frozen.value = null;
  view.value = 'swap';
}

async function confirmSwap() {
  const f = frozen.value;
  if (!f || isSwapping.value) return;
  isSwapping.value = true;
  clearMessages();
  const walletAtStart = props.wallet;
  let mod: typeof import('../lib/defi/cauldronSwap') | null = null;
  try {
    mod = await getSwapModule();
    const result = await mod.executeCauldronSwap(
      props.wallet,
      props.walletAddress,
      f.token.category,
      f.direction,
      f.edited,
      f.amountRaw,
      f.guard,
      () => props.wallet === walletAtStart && props.canBroadcast(),
    );
    if (result.kind === 'moved') {
      swapNotice.value = result.message;
      frozen.value = null;
      view.value = 'swap';
      touch();
      void refreshFeed();
      return;
    }
    const spent = BigInt(result.supplyRaw);
    const got = BigInt(result.demandRaw);
    const payDec = f.direction === 'buy' ? 8 : f.token.decimals;
    const getDec = f.direction === 'buy' ? f.token.decimals : 8;
    const tokenName = f.token.symbol || f.token.name;
    resultText.value = `Swapped ${groupThousands(formatFixedDecimal(spent, payDec))} ${f.direction === 'buy' ? 'BCH' : tokenName} for ${groupThousands(formatFixedDecimal(got, getDec))} ${f.direction === 'buy' ? tokenName : 'BCH'}`;
    resultTxIds.value = result.transactionIds;
    resultNote.value = f.direction === 'sell' && f.edited === 'pay' && spent < f.amountRaw
      ? `${groupThousands(formatFixedDecimal(f.amountRaw - spent, f.token.decimals))} ${tokenName} was not sold because the pools could not take it in this trade. Swap again to sell the rest.`
      : '';
    frozen.value = null;
    payText.value = '';
    receiveText.value = '';
    view.value = 'done';
    emit('done');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof Error && 'transactionIds' in error && Array.isArray((error as { transactionIds?: unknown }).transactionIds)) {
      resultTxIds.value = (error as { transactionIds: string[] }).transactionIds;
      swapError.value = `${message}. Check your wallet activity before trying again.`;
      emit('done');
    } else {
      swapError.value = message;
    }
    frozen.value = null;
    view.value = 'swap';
  } finally {
    isSwapping.value = false;
  }
}

function newSwap() {
  resultTxIds.value = [];
  resultText.value = '';
  resultNote.value = '';
  clearMessages();
  view.value = 'swap';
  touch();
  void refreshFeed();
}

function requestClose() {
  if (isSwapping.value) return;
  emit('close');
}

onMounted(async () => {
  document.addEventListener('visibilitychange', onVisibilityChange);
  const wanted = props.initialCategory;
  if (wanted) {
    const held = props.tokens.find((item) => item.category === wanted);
    if (held) {
      selectToken(held);
      return;
    }
    try {
      const resolved = await props.resolveToken({ category: wanted, name: `Token ${wanted.slice(0, 8)}` });
      if (!unmounted && resolved) {
        selectToken(resolved);
        return;
      }
    } catch {
      // fall through to the picker
    }
  }
  if (!unmounted) openPicker();
});

onBeforeUnmount(() => {
  unmounted = true;
  document.removeEventListener('visibilitychange', onVisibilityChange);
  stopPolling();
  if (hiddenTimer) clearTimeout(hiddenTimer);
  closeFeed();
  if (pickerTimer) clearTimeout(pickerTimer);
  pickerAbort?.abort();
});

</script>

<template>
  <div class="sheet-overlay" @click.self="requestClose">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Swap">
      <div class="sheet-head">
        <div>
          <h2 class="sheet-title">Swap</h2>
          <p class="sheet-sub">{{ guanacoOnly ? 'Live Guanaco rates. Purze adds no fee.' : 'Live Cauldron rates. Purze adds no fee.' }}</p>
        </div>
        <button type="button" class="sheet-close" aria-label="Close swap" :disabled="isSwapping" @click="requestClose">
          <FontAwesomeIcon :icon="['fas', 'xmark']" />
        </button>
      </div>

      <div class="sheet-body">
        <!-- Token picker -->
        <template v-if="view === 'picker'">
          <div class="field">
            <label for="swap-picker-search">Search tokens</label>
            <input id="swap-picker-search" v-model="pickerQuery" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Name or symbol" @input="onPickerInput" />
          </div>

          <template v-if="pickerHeldRows.length">
            <h3 class="section-heading">In your wallet</h3>
            <ul class="manage-list">
              <li v-for="item in pickerHeldRows" :key="`swap-held-${item.category}`" class="manage-row">
                <button type="button" class="manage-row-main" @click="selectToken(item)">
                  <AssetIcon :uri="item.iconUri" :alt="`${item.name} icon`" :visible="true" />
                  <span class="asset-main">
                    <span class="asset-name">{{ item.name }}</span>
                    <span class="asset-sub">{{ item.symbol || `${item.category.slice(0, 8)}…` }} · {{ groupThousands(formatFixedDecimal(item.balanceRaw, item.decimals)) }}</span>
                  </span>
                </button>
              </li>
            </ul>
          </template>

          <h3 class="section-heading">On Cauldron</h3>
          <p v-if="isLoadingPicker && pickerMarketRows.length === 0" class="hint" role="status">Loading Cauldron tokens…</p>
          <p v-else-if="pickerError" class="hint" role="alert">
            {{ pickerError }}
            <button type="button" class="link-btn" @click="loadPickerResults">Retry</button>
          </p>
          <p v-else-if="pickerMarketRows.length === 0" class="hint">No other Cauldron tokens match.</p>
          <ul v-else class="manage-list">
            <li v-for="item in pickerMarketRows" :key="`swap-market-${item.category}`" class="manage-row">
              <button type="button" class="manage-row-main" :disabled="!!pickerPreparing" @click="pickMarketToken(item)">
                <AssetIcon :alt="`${item.name} icon`" :uri="tokenIcon(item.category)" :visible="!!tokenIcon(item.category)" @icon-error="tokenIconError($event, item.category)" />
                <span class="asset-main">
                  <span class="asset-name">{{ item.name }}</span>
                  <span class="asset-sub">{{ pickerPreparing === item.category ? 'Checking token details…' : (item.symbol || `${item.category.slice(0, 8)}…`) }}</span>
                </span>
                <span class="picker-market">
                  <span>{{ pickerPriceText(item) }}</span>
                  <span class="asset-sub">{{ pickerLiquidityText(item) }}</span>
                </span>
              </button>
            </li>
          </ul>
          <button v-if="pickerHasMore" type="button" class="btn btn-ghost btn-block" :disabled="isLoadingMore" @click="loadMorePickerResults">
            {{ isLoadingMore ? 'Loading…' : 'Load more tokens' }}
          </button>

          <h3 v-if="props.guanacoEnabled" class="section-heading">On Guanaco</h3>
          <p v-if="props.guanacoEnabled && guanacoLoadState === 'loading'" class="hint" role="status">Loading Guanaco pools…</p>
          <p v-else-if="props.guanacoEnabled && guanacoLoadState === 'error'" class="hint swap-warn" role="alert">
            {{ guanacoLoadError }}
            <button type="button" class="link-btn" @click="retryGuanaco">Retry</button>
          </p>
          <p v-else-if="props.guanacoEnabled && guanacoLoadState === 'ready' && guanacoPickerRows.length === 0" class="hint">No verified Guanaco pools found.</p>
          <template v-if="guanacoPickerRows.length">
            <ul class="manage-list">
              <li v-for="row in guanacoPickerRows" :key="`swap-guanaco-${row.listed.category}`" class="manage-row">
                <button type="button" class="manage-row-main" :disabled="!!pickerPreparing" @click="pickMarketToken(row.listed)">
                  <AssetIcon :alt="`${row.listed.name} icon`" :uri="tokenIcon(row.listed.category)" :visible="!!tokenIcon(row.listed.category)" @icon-error="tokenIconError($event, row.listed.category)" />
                  <span class="asset-main">
                    <span class="asset-name">{{ row.listed.name }}</span>
                    <span class="asset-sub">{{ pickerPreparing === row.listed.category ? 'Checking token details…' : `${row.listed.symbol || `${row.listed.category.slice(0, 8)}…`} · ${row.depthText} BCH${row.known ? '' : ' · Guanaco only'}` }}</span>
                  </span>
                </button>
              </li>
            </ul>
          </template>

          <button v-if="token" type="button" class="btn btn-ghost" @click="closePicker">Back</button>
        </template>

        <!-- Review -->
        <template v-else-if="view === 'confirm' && frozen">
          <div class="swap-summary">
            <div class="swap-summary-row">
              <span class="swap-muted">You pay</span>
              <strong>{{ frozenPayText }} {{ frozen.direction === 'buy' ? 'BCH' : (frozen.token.symbol || frozen.token.name) }}</strong>
            </div>
            <div class="swap-summary-row">
              <span class="swap-muted">You receive</span>
              <strong>{{ frozenReceiveText }} {{ frozen.direction === 'buy' ? (frozen.token.symbol || frozen.token.name) : 'BCH' }}</strong>
            </div>
            <div class="swap-summary-row">
              <span class="swap-muted" title="Average price for your whole amount, after the pool fee and price impact. The Rate shown on the swap screen is the pool price before both.">Avg. rate</span>
              <span>1 {{ frozen.token.symbol || frozen.token.name }} = {{ compactDecimalText(formatFixedDecimal(frozen.quote.averagePriceBchScaled, LIMIT_PRICE_DECIMALS)) }} BCH</span>
            </div>
            <div class="swap-summary-row">
              <span class="swap-muted">Price impact + fee</span>
              <span :class="{ 'swap-warn': frozen.quote.impactBps >= HIGH_IMPACT_BPS }">{{ gapPercentText(frozen.quote, frozen.direction) }}</span>
            </div>
            <div class="swap-summary-row">
              <span class="swap-muted">Protection ({{ (Number(frozen.slippageBps) / 100).toString() }}%)</span>
              <span>{{ frozenWorstCaseText }}</span>
            </div>
          </div>
          <p class="hint">The rate includes Cauldron's pool trading fee. Purze takes nothing on top; you also pay the normal network fee. If the rate moves past your protection before sending, nothing is sent.</p>
          <p v-if="isSwapping" class="hint" role="status">Fetching a fresh quote and broadcasting…</p>
          <div class="swap-actions">
            <button type="button" class="btn btn-ghost" :disabled="isSwapping" @click="backToSwap">Back</button>
            <button type="button" class="btn btn-primary" :disabled="isSwapping" @click="confirmSwap">{{ isSwapping ? 'Swapping…' : 'Confirm swap' }}</button>
          </div>
        </template>

        <!-- Done -->
        <template v-else-if="view === 'done'">
          <div class="swap-done" role="status">
            <FontAwesomeIcon :icon="['fas', 'circle-check']" class="swap-done-icon" />
            <strong>{{ resultText }}</strong>
            <span v-if="resultNote" class="hint">{{ resultNote }}</span>
            <span class="hint">Broadcast to the network. Your balance updates as soon as it is seen.</span>
            <span class="swap-links">
              <ExplorerLink v-for="txid in resultTxIds" :key="txid" :txid="txid" :href="txUrl(txid)" />
            </span>
          </div>
          <div class="swap-actions">
            <button type="button" class="btn btn-ghost" @click="emit('close')">Close</button>
            <button type="button" class="btn btn-primary" @click="newSwap">New swap</button>
          </div>
        </template>

        <!-- Swap form -->
        <template v-else>
          <div class="swap-box">
            <div class="swap-box-head">
              <label for="swap-pay">You pay</label>
              <span class="swap-muted">
                Balance {{ payBalanceText }}
                <button type="button" class="link-btn" @click="setMax">Max</button>
              </span>
            </div>
 <div v-if="partialSellNote" class="swap-muted">{{ partialSellNote }}</div>
            <div v-if="payLockedRaw > 0n" class="swap-muted" :title="'Locked by open limit orders and Auto Spot Grids. Cancel or stop them to use it here.'">
              {{ payLockedText }} {{ payLabel }} locked in orders &amp; grids
            </div>
            <div class="swap-box-main">
              <input id="swap-pay" class="swap-amount" :value="payDisplay" inputmode="decimal" autocomplete="off" placeholder="0" :disabled="!token || isSwapping" @input="onPayInput" />
              <button v-if="direction === 'sell'" type="button" class="swap-token-btn" @click="openPicker">
                <AssetIcon :uri="token?.iconUri" :alt="`${tokenLabel} icon`" :visible="true" size="sm" />
                <span>{{ tokenLabel }}</span>
                <FontAwesomeIcon :icon="['fas', 'chevron-down']" />
              </button>
              <span v-else class="swap-token-fixed">BCH</span>
            </div>
            <span class="swap-muted swap-usd">{{ payUsd }}</span>
          </div>

          <div class="swap-flip-wrap">
            <button type="button" class="swap-flip" aria-label="Switch direction" :disabled="!token || isSwapping" @click="flipDirection">
              <FontAwesomeIcon :icon="['fas', 'arrow-down']" />
            </button>
          </div>

          <div class="swap-box">
            <div class="swap-box-head">
              <label for="swap-receive">You receive</label>
              <span class="swap-muted">
                {{ updatedText }}<template v-if="updatedClock && !isPaused"> · {{ updatedClock }}</template>
                <button type="button" class="mini-btn swap-refresh-btn" :disabled="isLoadingPools || !token" :aria-busy="isLoadingPools ? 'true' : 'false'" aria-label="Refresh rates" title="Refresh rates" @click="manualRefresh">
                  <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': isLoadingPools }" />
                </button>
              </span>
            </div>
            <div class="swap-box-main">
              <input id="swap-receive" class="swap-amount" :value="receiveDisplay" inputmode="decimal" autocomplete="off" placeholder="0" :disabled="!token || isSwapping" @input="onReceiveInput" />
              <button v-if="direction === 'buy'" type="button" class="swap-token-btn" @click="openPicker">
                <AssetIcon :uri="token?.iconUri" :alt="`${tokenLabel} icon`" :visible="true" size="sm" />
                <span>{{ token ? tokenLabel : 'Select' }}</span>
                <FontAwesomeIcon :icon="['fas', 'chevron-down']" />
              </button>
              <span v-else class="swap-token-fixed">BCH</span>
            </div>
            <span class="swap-muted swap-usd">{{ receiveUsd }}</span>
          </div>

          <div v-if="token" class="swap-chart">
            <button type="button" class="swap-chart-toggle" :aria-expanded="chartOpen" @click="chartOpen = !chartOpen">
              <span>{{ chartOpen ? 'Hide chart' : 'Show chart' }}</span>
              <span aria-hidden="true">{{ chartOpen ? '▴' : '▾' }}</span>
            </button>
            <!-- Loaded only while open, so a closed chart makes no request to ToknCap. -->
            <template v-if="chartOpen">
              <iframe
                :key="token.category"
                :src="toknCapEmbedUrl(token.category, theme)"
                class="swap-chart-frame"
                title="ToknCap price chart"
                referrerpolicy="no-referrer"
                sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              ></iframe>
              <a class="cex-link" :href="toknCapTokenUrl(token.category)" target="_blank" rel="noopener noreferrer">Open on ToknCap</a>
            </template>
          </div>

          <div v-if="quote" class="swap-details" aria-live="polite">
            <div class="swap-summary-row">
              <span class="swap-muted" title="The pool price before your trade moves it, as shown on Cauldron.">Rate</span>
              <span>{{ spotRateText }}</span>
            </div>
            <div class="swap-summary-row">
              <span class="swap-muted" title="Average price for your whole amount, after the pool fee and price impact.">Avg. rate</span>
              <span>{{ rateText }}</span>
            </div>
            <div class="swap-summary-row">
              <span class="swap-muted">Price impact + fee</span>
              <span :class="{ 'swap-warn': isHighImpact }">{{ impactPercentText }}</span>
            </div>
            <div v-if="guanacoText" class="swap-summary-row">
              <span class="swap-muted" title="What this same amount would get from Guanaco's best pool for this token, using Guanaco's published pool rules, before network fees. For comparison only: your swap still runs on Cauldron.">On Guanaco</span>
              <span>{{ guanacoText }}</span>
            </div>
            <p v-for="line in guanacoPreviewLines" :key="line" class="swap-muted guanaco-preview-line">{{ line }}</p>
            <p v-if="guanacoPreviewError" class="swap-warn guanaco-preview-line" role="alert">{{ guanacoPreviewError }}</p>
            <p v-if="guanacoSentTxid" class="swap-muted guanaco-preview-line">Sent. <ExplorerLink :txid="guanacoSentTxid" :href="txUrl(guanacoSentTxid)" /></p>
          </div>
          <InfoHint v-if="quote && !guanacoOnly" class="swap-rate-note" title="Why Rate and Avg. rate differ">
            {{ rateExplanation }}
            Rate is the pools' price before your trade, with no fee applied. Avg. rate is what your whole amount actually trades at, so it is always a little worse. The gap has two parts: the pools' trading fee (about 0.3% of the amount you send, charged on every swap, and kept by the pools, not Purze) and price impact (your trade shifts the pool's balance; tiny for small amounts, bigger for large ones). The amount you receive above already includes both.
          </InfoHint>
          <p v-if="isHighImpact" class="hint swap-warn" role="alert">High price impact: this trade moves the pool price a lot. Consider a smaller amount.</p>

          <div v-if="guanacoRouteInfo && guanacoRouteInfo.diffBps > 0" class="swap-slippage" role="group" aria-label="Swap via">
            <span class="swap-muted">Swap via</span>
            <button type="button" class="picker-chip" :class="{ active: swapVenue === 'cauldron' }" :aria-pressed="swapVenue === 'cauldron'" @click="swapVenue = 'cauldron'">Cauldron</button>
            <button type="button" class="picker-chip" :class="{ active: swapVenue === 'guanaco' }" :aria-pressed="swapVenue === 'guanaco'" @click="swapVenue = 'guanaco'">Guanaco {{ guanacoGainText }}</button>
          </div>

          <div class="swap-slippage" role="group" aria-label="Rate protection">
            <span class="swap-muted">Rate protection</span>
            <button v-for="option in SLIPPAGE_OPTIONS" :key="option.label" type="button" class="picker-chip" :class="{ active: slippageBps === option.bps }" :aria-pressed="slippageBps === option.bps" @click="slippageBps = option.bps">{{ option.label }}</button>
          </div>

          <p v-if="poolError" class="hint swap-warn" role="alert">
            {{ poolError }}
            <button type="button" class="link-btn" @click="retryPools">Retry</button>
          </p>
          <p v-if="props.guanacoEnabled && guanacoLoadState === 'loading'" class="hint" role="status">Loading optional Guanaco pool data…</p>
          <p v-else-if="props.guanacoEnabled && guanacoLoadState === 'error'" class="hint swap-warn" role="alert">
            {{ guanacoLoadError }}
            <button type="button" class="link-btn" @click="retryGuanaco">Retry Guanaco</button>
          </p>
          <p v-if="swapNotice" class="hint" role="status">{{ swapNotice }}</p>
          <p v-if="swapError" class="hint swap-warn" role="alert">{{ swapError }}</p>
          <p v-if="swapError && resultTxIds.length" class="hint">
            <ExplorerLink v-for="txid in resultTxIds" :key="txid" :txid="txid" :href="txUrl(txid)" />
          </p>

          <button type="button" class="btn btn-primary" :disabled="!!blocker || (guanacoSelected ? guanacoBusy : isSwapping)" @click="guanacoSelected ? guanacoPrimary() : reviewSwap()">
            {{ blocker || (guanacoSelected ? guanacoPrimaryLabel : 'Review swap') }}
          </button>
          <p v-if="guanacoSelected" class="hint">This swap goes through Guanaco's liquidity pool, checked against its on-chain rules first. Purze charges nothing extra.</p>
          <p v-else class="hint">Rates come straight from Cauldron's liquidity pools and update live. They include the pools' own trading fee; Purze charges nothing extra.</p>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.swap-chart {
  display: grid;
  gap: 8px;
}
.swap-chart-toggle {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid rgba(127, 127, 127, 0.3);
  border-radius: 12px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.swap-chart-frame {
  width: 100%;
  height: 420px;
  border: 0;
  border-radius: 12px;
}
.swap-box {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}

.swap-box:focus-within {
  border-color: var(--border);
}

.swap-box-head,
.swap-summary-row,
.swap-slippage {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}

.swap-refresh-btn {
  margin-left: 6px;
  vertical-align: middle;
}

.swap-box-head label {
  font-weight: 600;
  color: var(--text-muted);
}

.swap-box-main {
  display: flex;
  align-items: center;
  gap: 10px;
}

.swap-amount {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: 22px;
  font-weight: 700;
  outline: none;
}

.swap-token-btn,
.swap-token-fixed {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 0 12px;
  border: 1px solid var(--border-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font-size: 14px;
  font-weight: 700;
  max-width: 45%;
}

.swap-token-btn {
  cursor: pointer;
}

.swap-token-btn span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.swap-muted {
  color: var(--text-muted);
}

.swap-usd {
  min-height: 16px;
  font-size: 12px;
}

.swap-flip-wrap {
  display: flex;
  justify-content: center;
  margin: -14px 0;
  position: relative;
  z-index: 1;
}

.swap-flip {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--sheet-bg);
  color: var(--accent-text);
  cursor: pointer;
}

.swap-flip:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.swap-details,
.swap-summary {
  display: grid;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.swap-summary-row span:last-child,
.swap-summary-row strong {
  text-align: right;
  overflow-wrap: anywhere;
}

.swap-slippage {
  flex-wrap: wrap;
  justify-content: flex-start;
}

.swap-warn {
  color: var(--danger);
}

.swap-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.swap-done {
  display: grid;
  gap: 8px;
  justify-items: center;
  text-align: center;
  padding: 16px 8px;
}

.swap-done-icon {
  font-size: 34px;
  color: var(--success);
}

.swap-links {
  display: grid;
  gap: 4px;
}

.picker-market {
  display: grid;
  justify-items: end;
  flex: 0 0 auto;
  margin-left: auto;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
