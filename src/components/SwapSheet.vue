<script setup lang="ts">
// Quick in-app swap between BCH and any Cauldron token. Rates are Cauldron's pool rates and Purze
// adds no fee. Pools are refreshed every few seconds and the quote is recomputed locally while typing.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { HDWallet, Wallet } from 'mainnet-js';
import AssetIcon from './AssetIcon.vue';
import InfoHint from './InfoHint.vue';
import { fetchCauldronTokens, type CauldronListedToken } from '../lib/defi/cauldronTokenList';
import { formatFixedDecimal, LIMIT_PRICE_DECIMALS, parseFixedDecimal } from '../lib/defi/limitOrderMath';
import { compactDecimalText } from '../lib/format/compactNumber';
import type { CauldronPoolFeed, PoolSnapshot, SwapDirection, SwapEditedSide, SwapQuote, SwapGuard } from '../lib/defi/cauldronSwap';

export type SwapToken = {
  category: string;
  name: string;
  symbol?: string;
  decimals: number;
  balanceRaw: bigint;
  iconUri?: string;
};

const props = defineProps<{
  wallet: Wallet | HDWallet;
  walletAddress: string;
  bchBalanceSats: bigint;
  bchUsdRate: number | null;
  tokens: SwapToken[];
  initialCategory?: string;
  indexerUrl: string;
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

let swapModule: typeof import('../lib/defi/cauldronSwap') | null = null;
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

const quoteResult = computed(() => {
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
const payBalanceText = computed(() => formatFixedDecimal(payBalanceRaw.value, payDecimals.value));

const blocker = computed(() => {
  if (!token.value) return 'Choose a token';
  if (typedParse.value.error) return typedParse.value.error;
  if (typedParse.value.raw === null) return 'Enter an amount';
  if (!snapshot.value) return isLoadingPools.value ? 'Loading live rates…' : 'Rates unavailable';
  if (quoteResult.value?.kind === 'unavailable') return quoteResult.value.message;
  const q = quote.value;
  if (!q) return 'Getting quote…';
  const needed = direction.value === 'buy' ? q.supplyRaw + BCH_FEE_RESERVE_SATS : q.supplyRaw;
  if (needed > payBalanceRaw.value) {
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

async function loadPickerResults() {
  const requestId = ++pickerRequestId;
  pickerAbort?.abort();
  const controller = new AbortController();
  pickerAbort = controller;
  const timeout = setTimeout(() => controller.abort(), 10_000);
  isLoadingPicker.value = true;
  pickerError.value = '';
  try {
    const results = await fetchCauldronTokens(props.indexerUrl, {
      query: pickerQuery.value,
      limit: pickerQuery.value.trim() ? undefined : 30,
      signal: controller.signal,
    });
    if (requestId !== pickerRequestId) return;
    pickerResults.value = results;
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
  return f ? formatFixedDecimal(f.quote.supplyRaw, f.direction === 'buy' ? 8 : f.token.decimals) : '';
});
const frozenReceiveText = computed(() => {
  const f = frozen.value;
  return f ? formatFixedDecimal(f.quote.demandRaw, f.direction === 'buy' ? f.token.decimals : 8) : '';
});
const frozenWorstCaseText = computed(() => {
  const f = frozen.value;
  if (!f) return '';
  if (f.guard.minDemandRaw !== undefined) {
    return `Receive at least ${formatFixedDecimal(f.guard.minDemandRaw, f.direction === 'buy' ? f.token.decimals : 8)} ${f.direction === 'buy' ? (f.token.symbol || f.token.name) : 'BCH'}`;
  }
  if (f.guard.maxSupplyRaw !== undefined) {
    return `Pay at most ${formatFixedDecimal(f.guard.maxSupplyRaw, f.direction === 'buy' ? 8 : f.token.decimals)} ${f.direction === 'buy' ? 'BCH' : (f.token.symbol || f.token.name)}`;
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
    resultText.value = `Swapped ${formatFixedDecimal(spent, payDec)} ${f.direction === 'buy' ? 'BCH' : tokenName} for ${formatFixedDecimal(got, getDec)} ${f.direction === 'buy' ? tokenName : 'BCH'}`;
    resultTxIds.value = result.transactionIds;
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
          <p class="sheet-sub">Live Cauldron rates. Purze adds no fee.</p>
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
                    <span class="asset-sub">{{ item.symbol || `${item.category.slice(0, 8)}…` }} · {{ formatFixedDecimal(item.balanceRaw, item.decimals) }}</span>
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
                <AssetIcon :alt="`${item.name} icon`" :visible="false" />
                <span class="asset-main">
                  <span class="asset-name">{{ item.name }}</span>
                  <span class="asset-sub">{{ pickerPreparing === item.category ? 'Checking token details…' : (item.symbol || `${item.category.slice(0, 8)}…`) }}</span>
                </span>
              </button>
            </li>
          </ul>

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
            <span class="hint">Broadcast to the network. Your balance updates as soon as it is seen.</span>
            <span class="swap-links">
              <a v-for="txid in resultTxIds" :key="txid" class="cex-link" :href="txUrl(txid)" target="_blank" rel="noopener noreferrer">{{ txid.slice(0, 8) }}…{{ txid.slice(-6) }}</a>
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
          </div>
          <InfoHint v-if="quote" class="swap-rate-note" title="Why Rate and Avg. rate differ">
            {{ rateExplanation }}
            Rate is the pools' price before your trade, with no fee applied. Avg. rate is what your whole amount actually trades at, so it is always a little worse. The gap has two parts: the pools' trading fee (about 0.3% of the amount you send, charged on every swap, and kept by the pools, not Purze) and price impact (your trade shifts the pool's balance; tiny for small amounts, bigger for large ones). The amount you receive above already includes both.
          </InfoHint>
          <p v-if="isHighImpact" class="hint swap-warn" role="alert">High price impact: this trade moves the pool price a lot. Consider a smaller amount.</p>

          <div class="swap-slippage" role="group" aria-label="Rate protection">
            <span class="swap-muted">Rate protection</span>
            <button v-for="option in SLIPPAGE_OPTIONS" :key="option.label" type="button" class="picker-chip" :class="{ active: slippageBps === option.bps }" :aria-pressed="slippageBps === option.bps" @click="slippageBps = option.bps">{{ option.label }}</button>
          </div>

          <p v-if="poolError" class="hint swap-warn" role="alert">
            {{ poolError }}
            <button type="button" class="link-btn" @click="retryPools">Retry</button>
          </p>
          <p v-if="swapNotice" class="hint" role="status">{{ swapNotice }}</p>
          <p v-if="swapError" class="hint swap-warn" role="alert">{{ swapError }}</p>
          <p v-if="swapError && resultTxIds.length" class="hint">
            <a v-for="txid in resultTxIds" :key="txid" class="cex-link" :href="txUrl(txid)" target="_blank" rel="noopener noreferrer">{{ txid.slice(0, 8) }}…{{ txid.slice(-6) }}</a>
          </p>

          <button type="button" class="btn btn-primary" :disabled="!!blocker || isSwapping" @click="reviewSwap">
            {{ blocker || 'Review swap' }}
          </button>
          <p class="hint">Rates come straight from Cauldron's liquidity pools and update live. They include the pools' own trading fee; Purze charges nothing extra.</p>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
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
</style>
