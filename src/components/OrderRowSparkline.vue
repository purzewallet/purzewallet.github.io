<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fetchCauldronCandles } from '../lib/defi/cauldronTokenList';

type Point = { t: number; v: number };
type HistoryEntry = { at: number; points: Point[]; failed?: boolean };

const props = defineProps<{
  category: string;
  indexerUrl: string;
  label: string;
  variant?: 'row' | 'hero';
  /** Plot only the last 24 hours and print that change beside the chart. */
  dayChange?: boolean;
}>();

const CACHE_TTL_MS = 5 * 60_000;
const FAILURE_CACHE_TTL_MS = 60_000;
const LOOKBACK_SECONDS = 7 * 24 * 60 * 60;
const STEP_SECONDS = 2 * 60 * 60;
const historyCache = new Map<string, HistoryEntry>();
const pendingRequests = new Map<string, Promise<Point[]>>();

function rememberHistory(key: string, entry: HistoryEntry) {
  historyCache.set(key, entry);
  while (historyCache.size > 40) {
    const oldest = historyCache.keys().next().value;
    if (oldest === undefined) break;
    historyCache.delete(oldest);
  }
}

async function getHistory(indexerUrl: string, category: string): Promise<Point[]> {
  const key = `${indexerUrl}:${category}`;
  const cached = historyCache.get(key);
  if (cached && Date.now() - cached.at < (cached.failed ? FAILURE_CACHE_TTL_MS : CACHE_TTL_MS)) {
    if (cached.failed) throw new Error('Price history is temporarily unavailable');
    return cached.points;
  }

  let request = pendingRequests.get(key);
  if (!request) {
    const endSeconds = Math.floor(Date.now() / 1000);
    request = fetchCauldronCandles(indexerUrl, category, endSeconds - LOOKBACK_SECONDS, endSeconds, STEP_SECONDS)
      .then((points) => {
        rememberHistory(key, { at: Date.now(), points });
        return points;
      })
      .catch((error: unknown) => {
        rememberHistory(key, { at: Date.now(), points: [], failed: true });
        throw error;
      })
      .finally(() => pendingRequests.delete(key));
    pendingRequests.set(key, request);
  }
  return request;
}

const points = ref<Point[]>([]);
const historyState = ref<'loading' | 'ready' | 'error'>('loading');
let requestId = 0;
let refreshTimer: ReturnType<typeof setInterval> | null = null;

async function loadHistory() {
  const id = ++requestId;
  historyState.value = 'loading';
  try {
    const history = await getHistory(props.indexerUrl, props.category);
    const since = Date.now() - 24 * 60 * 60_000;
    if (id === requestId) {
      points.value = props.dayChange ? history.filter((point) => point.t >= since) : history;
      historyState.value = 'ready';
    }
  } catch {
    if (id === requestId) {
      points.value = [];
      historyState.value = 'error';
    }
  }
}

watch(() => [props.indexerUrl, props.category], () => void loadHistory(), { immediate: true });

const hoverIndex = ref<number | null>(null);
const hoverPoint = computed(() => hoverIndex.value === null ? null : points.value[hoverIndex.value] ?? null);
const hoverX = computed(() => {
  if (hoverIndex.value === null || points.value.length < 2) return 0;
  return 2 + (hoverIndex.value / (points.value.length - 1)) * 96;
});

function onChartPointer(event: PointerEvent) {
  if (points.value.length < 2) return;
  const target = event.currentTarget as SVGSVGElement;
  const rect = target.getBoundingClientRect();
  const relative = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  hoverIndex.value = Math.round(relative * (points.value.length - 1));
}

function onChartPointerLeave() {
  hoverIndex.value = null;
}

const changeText = computed(() => {
  if (historyState.value === 'loading') return '24h loading';
  if (historyState.value === 'error') return '24h unavailable';
  const first = points.value[0]?.v;
  const last = points.value.at(-1)?.v;
  if (points.value.length < 2 || !first || !last) return '24h —';
  const percent = (last / first - 1) * 100;
  return `24h ${percent > 0 ? '+' : ''}${percent.toFixed(2)}%`;
});
const historyStatusText = computed(() => {
  if (historyState.value === 'loading') return 'Loading Riften price history';
  if (historyState.value === 'error') return 'Riften price history is unavailable';
  return points.value.length < 2 ? 'No recent Riften price history' : 'Riften price history';
});

const isRising = computed(() => (points.value.at(-1)?.v as number) >= (points.value[0]?.v ?? Infinity));
const path = computed(() => {
  const values = points.value.map((point) => point.v).filter((value) => Number.isFinite(value) && value > 0);
  if (values.length < 2) return '';
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const spread = maximum - minimum || Math.max(maximum * 0.0001, Number.EPSILON);
  return values.map((value, index) => {
    const x = 2 + (index / (values.length - 1)) * 96;
    const y = 3 + (1 - (value - minimum) / spread) * 10;
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
});
const areaPath = computed(() => path.value ? `${path.value} L98,16 L2,16 Z` : '');

function pointY(index: number | null): number {
  if (index === null || points.value.length < 2) return 8;
  const values = points.value.map((point) => point.v).filter((value) => Number.isFinite(value) && value > 0);
  if (!values.length) return 8;
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const spread = maximum - minimum || Math.max(maximum * 0.0001, Number.EPSILON);
  const value = points.value[index]?.v ?? minimum;
  return 3 + (1 - (value - minimum) / spread) * 10;
}

onMounted(() => {
  refreshTimer = setInterval(() => void loadHistory(), CACHE_TTL_MS);
});
onBeforeUnmount(() => {
  requestId += 1;
  if (refreshTimer) clearInterval(refreshTimer);
});
</script>

<template>
  <div v-if="dayChange" class="spark-day">
    <svg v-if="path" class="order-row-sparkline" viewBox="0 0 100 18" preserveAspectRatio="none" role="img" :aria-label="`Last 24 hours price trend for ${label}`">
      <path class="order-row-sparkline-area" :class="isRising ? 'is-rising' : 'is-falling'" :d="areaPath" />
      <path class="order-row-sparkline-line" :class="isRising ? 'is-rising' : 'is-falling'" :d="path" />
    </svg>
    <span v-else class="order-row-sparkline-empty" aria-hidden="true" :title="historyStatusText"></span>
    <span class="spark-day-label" :title="historyStatusText">{{ changeText }}</span>
  </div>
  <svg
    v-else-if="path"
    class="order-row-sparkline"
    :class="{ 'is-hero': variant === 'hero' }"
    viewBox="0 0 100 18"
    preserveAspectRatio="none"
    role="img"
    :aria-label="`Recent price trend for ${label}`"
    @pointermove="onChartPointer"
    @pointerleave="onChartPointerLeave"
  >
    <path class="order-row-sparkline-area" :class="isRising ? 'is-rising' : 'is-falling'" :d="areaPath" />
    <path class="order-row-sparkline-line" :class="isRising ? 'is-rising' : 'is-falling'" :d="path" />
    <line v-if="hoverPoint" class="order-row-sparkline-crosshair" :x1="hoverX" :x2="hoverX" y1="1" y2="17" />
    <circle v-if="hoverPoint" class="order-row-sparkline-dot" :cx="hoverX" :cy="pointY(hoverIndex)" r="0.9" />
  </svg>
  <span v-else class="order-row-sparkline-empty" aria-hidden="true" :title="historyStatusText"></span>
</template>

<style scoped>
.order-row-sparkline,
.order-row-sparkline-empty {
  display: block;
  width: 100%;
  height: 12px;
}

.spark-day { display: flex; align-items: center; gap: 8px; }
.spark-day > svg, .spark-day > .order-row-sparkline-empty { flex: 1 1 0; min-width: 0; height: 28px; }
.spark-day-label { flex: 0 0 auto; font-size: 11px; color: #9ca3af; font-variant-numeric: tabular-nums; }

.order-row-sparkline-line {
  fill: none;
  stroke-width: 1.7;
  vector-effect: non-scaling-stroke;
}

.order-row-sparkline-area {
  opacity: 0.16;
}

.order-row-sparkline-line.is-rising { stroke: var(--success); }
.order-row-sparkline-line.is-falling { stroke: var(--danger); }
.order-row-sparkline-area.is-rising { fill: var(--success); }
.order-row-sparkline-area.is-falling { fill: var(--danger); }

.order-row-sparkline-crosshair {
  stroke: var(--text-muted);
  stroke-width: 0.5;
  stroke-dasharray: 1.2 1.2;
  vector-effect: non-scaling-stroke;
  opacity: 0.7;
}

.order-row-sparkline-dot {
  fill: var(--card);
  stroke: var(--accent);
  stroke-width: 0.7;
  vector-effect: non-scaling-stroke;
}
.order-row-sparkline-empty {
  border-top: 1px solid var(--border-soft);
  opacity: 0.55;
}
</style>
