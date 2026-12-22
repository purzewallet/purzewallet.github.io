<script setup lang="ts">
// Read-only market view for an open Autopilot round: a price chart with the round's entry, sell target and
// exit levels drawn on it, plus those levels as an order-book style ladder around the live price.
// Display only. It never places, changes or cancels anything and nothing in the runner reads from it.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { AutoscaleInfo, IChartApi, IPriceLine, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import { fetchCauldronCandles } from '../lib/defi/cauldronTokenList';

const props = defineProps<{
  category: string;
  indexerUrl: string;
  entry: number;
  target: number;
  stop: number;
  market: number;
  format: (value: number) => string;
  changeText: string;
  tone: string;
}>();

type Point = { t: number; v: number };
// Every range reads Cauldron's candlestick history; `step` is the bar size in seconds (about 60-84 bars per range).
const RANGES = [
  { id: '1m', label: '1m', minutes: 1, step: 1 },
  { id: '3m', label: '3m', minutes: 3, step: 3 },
  { id: '5m', label: '5m', minutes: 5, step: 5 },
  { id: '30m', label: '30m', minutes: 30, step: 30 },
  { id: '1h', label: '1h', minutes: 60, step: 60 },
  { id: '2h', label: '2h', minutes: 120, step: 120 },
  { id: '6h', label: '6h', minutes: 360, step: 300 },
  { id: '24h', label: '24h', minutes: 1440, step: 1200 },
  { id: '7d', label: '7D', minutes: 10080, step: 7200 },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

const HISTORY_CACHE_MAX = 24;
const REFRESH_MS = 15_000;

// Module-level so reopening the round or flipping ranges reuses recent history instead of refetching it.
type HistoryEntry = { at: number; points: Point[]; latest: number };
const historyCache = new Map<string, HistoryEntry>();

// A cached range stays fresh for about one bar, so its newest bar keeps up with the market.
function cacheTtlMs(range: (typeof RANGES)[number]) {
  return Math.max(REFRESH_MS, range.step * 1000);
}

function rememberHistory(key: string, entry: HistoryEntry) {
  historyCache.delete(key);
  historyCache.set(key, entry);
  while (historyCache.size > HISTORY_CACHE_MAX) {
    const oldest = historyCache.keys().next().value;
    if (oldest === undefined) break;
    historyCache.delete(oldest);
  }
}

const rangeId = ref<RangeId>('24h');
const chartOpen = ref(true);
const tabsOpen = ref(true);
const visibleRanges = computed(() => (tabsOpen.value ? RANGES : [activeRange.value]));
// Snapshots are only ever replaced, never mutated, so shallow refs avoid deep reactive proxies on every point.
const rawHistory = shallowRef<{ key: string; points: Point[]; latest: number } | null>(null);
const loading = ref(false);
const failed = ref(false);
let requestId = 0;
let controller: AbortController | null = null;

const activeRange = computed(() => RANGES.find((range) => range.id === rangeId.value) ?? RANGES[0]);

async function loadHistory() {
  const id = ++requestId;
  controller?.abort();
  const range = activeRange.value;
  const key = `${props.category}:${range.id}`;
  const cached = historyCache.get(key);
  if (cached && Date.now() - cached.at < cacheTtlMs(range)) {
    loading.value = false;
    failed.value = false;
    rawHistory.value = { key, points: cached.points, latest: cached.latest };
    return;
  }
  const ctrl = new AbortController();
  controller = ctrl;
  // A background refresh of the same range keeps the chart on screen instead of blanking it.
  const sameRange = rawHistory.value?.key === key;
  if (!sameRange) rawHistory.value = null;
  loading.value = !sameRange;
  failed.value = false;
  try {
    const endSeconds = Math.floor(Date.now() / 1000);
    const points = await fetchCauldronCandles(props.indexerUrl, props.category, endSeconds - range.minutes * 60, endSeconds, range.step, ctrl.signal);
    if (id !== requestId) return;
    const latest = points.length ? points[points.length - 1].v : Number.NaN;
    if (points.length < 2 || !Number.isFinite(latest)) throw new Error('no history');
    rememberHistory(key, { at: Date.now(), points, latest });
    rawHistory.value = { key, points, latest };
  } catch {
    if (id !== requestId) return;
    failed.value = true;
    if (!sameRange) rawHistory.value = null;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

function selectRange(id: RangeId) {
  if (rangeId.value === id) return;
  rangeId.value = id;
}

watch(() => [props.category, rangeId.value], () => void loadHistory(), { immediate: true });

// Re-checks the open range; the cache decides whether a request is actually needed. Skipped while the chart is collapsed.
let refreshTimer: ReturnType<typeof setInterval> | null = null;
watch(chartOpen, (open) => {
  if (open) void loadHistory();
});

const series = computed<Point[]>(() => {
  const data = rawHistory.value;
  const factor = data && Number.isFinite(props.market) && props.market > 0 ? props.market / data.latest : Number.NaN;
  if (!data || !Number.isFinite(factor)) return [];
  return data.points.map((point) => ({ t: point.t, v: point.v * factor }));
});


const levels = computed(() => [
  { id: 'target', tag: 'TARGET', value: props.target },
  { id: 'entry', tag: 'ENTRY', value: props.entry },
  { id: 'stop', tag: 'EXIT', value: props.stop },
].filter((level) => Number.isFinite(level.value) && level.value > 0));

const hasPoints = computed(() => series.value.length >= 2);

// The chart library is loaded on first open, so it stays out of the startup bundle.
const chartEl = ref<HTMLElement | null>(null);
let lw: typeof import('lightweight-charts') | null = null;
let chartApi: IChartApi | null = null;
let areaSeries: ISeriesApi<'Area'> | null = null;
let priceLines: IPriceLine[] = [];
let disposed = false;
let palette = { up: '#00e5a0', down: '#ff5c7a', text: '#a9a2c1', grid: 'rgba(255, 255, 255, 0.08)', accent: '#a855f7' };

function cssColor(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function withAlpha(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (!hex) return color;
  const value = parseInt(hex[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function readPalette() {
  const up = cssColor('--ap-mint', cssColor('--success', '#5ad48f'));
  const down = cssColor('--ap-danger', cssColor('--danger', '#f4757e'));
  palette = {
    up,
    down,
    text: cssColor('--text-muted', '#a9a2c1'),
    grid: cssColor('--border-soft', 'rgba(255, 255, 255, 0.08)'),
    accent: cssColor('--accent', '#a855f7'),
  };
}

function levelColor(id: string) {
  if (id === 'target') return palette.up;
  if (id === 'stop') return palette.down;
  return palette.accent;
}

// Level prices are included in the vertical range, so TARGET and EXIT stay on screen even when the line is far away.
function autoscale(base: () => AutoscaleInfo | null): AutoscaleInfo | null {
  const info = base();
  const prices = levels.value.map((level) => level.value);
  if (!info?.priceRange || prices.length === 0) return info;
  return {
    ...info,
    priceRange: {
      minValue: Math.min(info.priceRange.minValue, ...prices),
      maxValue: Math.max(info.priceRange.maxValue, ...prices),
    },
  };
}

// Library time is in whole seconds and must strictly increase, so points landing in the same second keep the latest.
function toBars(points: Point[]) {
  const bars: { time: UTCTimestamp; value: number }[] = [];
  for (const point of points) {
    const time = Math.floor(point.t / 1000) as UTCTimestamp;
    const last = bars[bars.length - 1];
    if (last && last.time === time) last.value = point.v;
    else if (!last || time > last.time) bars.push({ time, value: point.v });
  }
  return bars;
}

function drawSeries(points: Point[]) {
  if (!areaSeries) return;
  const bars = toBars(points);
  if (bars.length < 2) {
    areaSeries.setData([]);
    return;
  }
  const up = bars[bars.length - 1].value >= bars[0].value;
  const color = up ? palette.up : palette.down;
  areaSeries.applyOptions({
    lineColor: color,
    topColor: withAlpha(color, 0.28),
    bottomColor: withAlpha(color, 0.02),
  });
  areaSeries.setData(bars);
  chartApi?.timeScale().fitContent();
}

function drawLevels() {
  if (!areaSeries || !lw) return;
  for (const line of priceLines) areaSeries.removePriceLine(line);
  priceLines = levels.value.map((level) => areaSeries!.createPriceLine({
    price: level.value,
    color: levelColor(level.id),
    lineWidth: 1,
    lineStyle: lw!.LineStyle.Dashed,
    axisLabelVisible: true,
    title: level.tag,
  }));
  areaSeries.applyOptions({ autoscaleInfoProvider: autoscale });
}

onMounted(async () => {
  refreshTimer = setInterval(() => {
    if (chartOpen.value) void loadHistory();
  }, REFRESH_MS);
  const lib = await import('lightweight-charts');
  if (disposed || !chartEl.value) return;
  lw = lib;
  readPalette();
  chartApi = lib.createChart(chartEl.value, {
    autoSize: true,
    layout: { background: { type: lib.ColorType.Solid, color: 'transparent' }, textColor: palette.text, fontSize: 10 },
    grid: { vertLines: { visible: false }, horzLines: { color: palette.grid } },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.12 } },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
    handleScroll: false,
    handleScale: false,
  });
  areaSeries = chartApi.addSeries(lib.AreaSeries, {
    lineWidth: 2,
    priceLineVisible: false,
    priceFormat: { type: 'custom', formatter: (price: number) => props.format(price), minMove: 1e-8 },
  });
  drawSeries(series.value);
  drawLevels();
});

watch(series, (points) => drawSeries(points));
watch(levels, () => drawLevels());

onBeforeUnmount(() => {
  disposed = true;
  requestId++;
  controller?.abort();
  if (refreshTimer) clearInterval(refreshTimer);
  chartApi?.remove();
  chartApi = null;
  areaSeries = null;
  priceLines = [];
});

const book = computed(() => {
  const market = props.market;
  const hasMarket = Number.isFinite(market) && market > 0;
  const rows = levels.value.map((level) => ({
    kind: 'level' as const,
    id: level.id,
    tag: level.tag,
    value: level.value,
    text: props.format(level.value),
    dist: hasMarket ? (level.value / market - 1) * 100 : null,
  }));
  const maxDist = Math.max(0.0001, ...rows.map((row) => Math.abs(row.dist ?? 0)));
  const sorted = rows
    .sort((a, b) => b.value - a.value)
    .map((row) => ({ ...row, bar: row.dist === null ? 0 : Math.max(4, (Math.abs(row.dist) / maxDist) * 100), distText: row.dist === null ? '--' : `${row.dist >= 0 ? '+' : ''}${row.dist.toFixed(2)}%` }));
  const above = sorted.filter((row) => !hasMarket || row.value >= market);
  const below = sorted.filter((row) => hasMarket && row.value < market);
  return { above, below, marketText: hasMarket ? props.format(market) : '--' };
});
</script>

<template>
  <section class="apm" aria-label="Round market">
    <div class="apm-head">
      <span class="apm-title">MARKET</span>
      <template v-if="chartOpen">
        <div class="apm-tabs" role="tablist" aria-label="Chart range">
          <button v-for="range in visibleRanges" :key="range.id" type="button" role="tab" class="apm-tab" :class="{ active: rangeId === range.id }" :aria-selected="rangeId === range.id" @click="selectRange(range.id)">{{ range.label }}</button>
        </div>
        <button type="button" class="apm-toggle" :class="{ 'is-open': tabsOpen }" :aria-expanded="tabsOpen" :aria-label="tabsOpen ? 'Hide other ranges' : 'Show all ranges'" :title="tabsOpen ? 'Hide other ranges' : 'Show all ranges'" @click="tabsOpen = !tabsOpen">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        </button>
      </template>
      <button type="button" class="apm-chart-toggle" :class="{ 'is-open': chartOpen }" :aria-expanded="chartOpen" :aria-label="chartOpen ? 'Hide chart' : 'Show chart'" :title="chartOpen ? 'Hide chart' : 'Show chart'" @click="chartOpen = !chartOpen">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </button>
    </div>

    <div v-show="chartOpen" class="apm-body">
      <div class="apm-chart" :class="{ 'is-loading': loading }">
        <div ref="chartEl" class="apm-canvas"></div>
        <p v-if="!hasPoints" class="apm-empty">{{ loading ? 'Loading prices…' : failed ? 'Price history unavailable right now.' : 'No price history yet.' }}</p>
      </div>
      <p v-if="failed && hasPoints" class="apm-note">Couldn't refresh prices. Showing the last update.</p>
    </div>

    <div class="apm-book" role="table" aria-label="Round levels around the live price">
      <div class="apm-book-head" role="row"><span>Level</span><span>Price (USD)</span><span>vs now</span></div>
      <div v-for="row in book.above" :key="row.id" class="apm-row" :class="`is-${row.id}`" role="row">
        <span class="apm-bar" :style="{ width: `${row.bar}%` }"></span>
        <span class="apm-row-tag">{{ row.tag }}</span><span class="apm-row-price">{{ row.text }}</span><span class="apm-row-dist">{{ row.distText }}</span>
      </div>
      <div class="apm-mid" role="row">
        <strong :class="tone">{{ book.marketText }}</strong>
        <span v-if="changeText" :class="tone">{{ changeText }}</span>
      </div>
      <div v-for="row in book.below" :key="row.id" class="apm-row" :class="`is-${row.id}`" role="row">
        <span class="apm-bar" :style="{ width: `${row.bar}%` }"></span>
        <span class="apm-row-tag">{{ row.tag }}</span><span class="apm-row-price">{{ row.text }}</span><span class="apm-row-dist">{{ row.distText }}</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.apm {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius);
  background: var(--surface);
}

.apm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.apm-head .apm-chart-toggle {
  box-sizing: border-box;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  min-width: 26px;
  min-height: 26px;
  max-height: 26px;
  margin: 0 0 0 auto;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-muted);
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease, transform 0.2s ease;
}

.apm-head .apm-chart-toggle:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.apm-head .apm-chart-toggle.is-open {
  transform: rotate(180deg);
}

.apm-body {
  display: grid;
  gap: 8px;
}

.apm-title {
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.1em;
}

.apm-tabs {
  display: inline-flex;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}

.apm-tabs::-webkit-scrollbar {
  display: none;
}

.apm-head .apm-toggle,
.apm-head .apm-tab {
  box-sizing: border-box;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  min-width: 26px;
  min-height: 26px;
  max-height: 26px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease, transform 0.2s ease;
}

.apm-head .apm-toggle:hover,
.apm-head .apm-tab:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.apm-head .apm-toggle:not(.is-open) {
  transform: rotate(180deg);
}

.apm-head .apm-tab.active {
  background: var(--surface-hover);
  color: var(--text);
}

.apm-chart {
  position: relative;
  height: 168px;
  overflow: hidden;
  border-radius: var(--radius-sm);
  transition: opacity 0.2s ease;
}

.apm-chart.is-loading {
  opacity: 0.6;
}

.apm-canvas {
  position: absolute;
  inset: 0;
}

.apm-empty,
.apm-note {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
}

.apm-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
}

.apm-book {
  display: grid;
  gap: 2px;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.apm-book-head,
.apm-row {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto auto;
  gap: 12px;
  align-items: center;
  padding: 4px 6px;
}

.apm-book-head {
  color: var(--text-muted);
  font-size: 11px;
}

.apm-row {
  overflow: hidden;
  border-radius: 4px;
  font-weight: 700;
}

.apm-bar {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  opacity: 0.16;
  transition: width 0.4s ease;
}

.apm-row.is-target .apm-bar { background: var(--ap-mint, var(--success)); }
.apm-row.is-entry .apm-bar { background: var(--accent); }
.apm-row.is-stop .apm-bar { background: var(--ap-danger, var(--danger)); }

.apm-row.is-target .apm-row-price { color: var(--ap-mint, var(--success)); }
.apm-row.is-stop .apm-row-price { color: var(--ap-danger, var(--danger)); }

.apm-row > span:not(.apm-bar) {
  position: relative;
}

.apm-row-tag {
  font-size: 11px;
  letter-spacing: 0.06em;
}

.apm-row-dist {
  min-width: 56px;
  color: var(--text-muted);
  text-align: right;
}

.apm-mid {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px;
  border-block: 1px solid var(--border-soft);
}

.apm-mid strong {
  font-size: 18px;
  font-weight: 800;
}

.apm-mid span {
  font-size: 12px;
  font-weight: 700;
}

.apm-mid .positive { color: var(--ap-mint, var(--success)); }
.apm-mid .negative { color: var(--ap-danger, var(--danger)); }
</style>
