<script setup lang="ts">
// Add or withdraw BCH on a running Auto Spot Grid or Autopilot.
// The sheet only collects the amount and shows a live preview. Reading balances, the safety checks
// (planGridFundChange / planAutopilotFundChange) and the actual update stay in App.vue, so every rule
// that applied to the old prompt still applies here.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatFixedDecimal, parseFixedDecimal } from '../lib/defi/limitOrderMath';
import { groupThousands } from '../lib/format/compactNumber';

export type FundPreviewLine = { label: string; from: string; to: string };
export type FundPreview = { error: string; lines: FundPreviewLine[] };

const BCH_DECIMALS = 8;
const SATS_PER_BCH = 100_000_000n;
const PERCENT_CHIPS = [10, 25, 50, 75] as const;
/** The − and + buttons nudge the amount by 0.001 BCH. */
const STEP_SATS = 100_000n;

const props = defineProps<{
  /** 1 = add, -1 = withdraw. The amount typed here is always positive. */
  direction: 1 | -1;
  title: string;
  subtitle: string;
  walletName: string;
  ticker: string;
  loading: boolean;
  loadError: string;
  /** The most that can be added (wallet BCH not already reserved) or withdrawn (unused BCH). */
  availableSats: bigint;
  bchUsdRate: number | null;
  applying: boolean;
  applyError: string;
  /** What the fund would look like after this change, or why it cannot be done. */
  preview: (amountSats: bigint) => FundPreview;
  /** One line about what the change does, shown under the preview. */
  note: string;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'retry'): void;
  (event: 'submit', amountSats: bigint): void;
}>();

const amountText = ref('');
const inputEl = ref<HTMLInputElement | null>(null);

const isAdd = computed(() => props.direction > 0);
const availableText = computed(() => groupThousands(formatFixedDecimal(props.availableSats, BCH_DECIMALS)));

const parsed = computed<{ sats: bigint | null; error: string }>(() => {
  const text = amountText.value.trim();
  if (!text) return { sats: null, error: '' };
  try {
    return { sats: parseFixedDecimal(text, BCH_DECIMALS), error: '' };
  } catch (error) {
    return { sats: null, error: error instanceof Error ? error.message : 'Enter a valid amount' };
  }
});

const noFunds = computed(() => props.availableSats <= 0n);

const overLimit = computed(() => parsed.value.sats !== null && parsed.value.sats > props.availableSats);

const previewResult = computed<FundPreview | null>(() => {
  const sats = parsed.value.sats;
  if (sats === null || overLimit.value) return null;
  return props.preview(sats);
});

const fieldError = computed(() => {
  if (parsed.value.error) return parsed.value.error;
  if (overLimit.value) {
    return isAdd.value
      ? `Only ${availableText.value} ${props.ticker} is free in this wallet`
      : `Only ${availableText.value} ${props.ticker} is unused and can be withdrawn`;
  }
  return previewResult.value?.error ?? '';
});

const canSubmit = computed(() =>
  !props.loading && !props.loadError && !props.applying
  && parsed.value.sats !== null && !fieldError.value && props.availableSats > 0n,
);

const usdText = computed(() => {
  const sats = parsed.value.sats;
  if (sats === null || props.bchUsdRate === null || !Number.isFinite(props.bchUsdRate)) return '';
  const usd = (Number(sats) / Number(SATS_PER_BCH)) * props.bchUsdRate;
  return `≈ $${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
});

function satsForPercent(percent: number): bigint {
  if (percent >= 100) return props.availableSats;
  return (props.availableSats * BigInt(percent)) / 100n;
}

/** Which quick button the current amount matches exactly, so it can light up. */
const activePercent = computed<number | null>(() => {
  const sats = parsed.value.sats;
  if (sats === null || props.availableSats <= 0n) return null;
  for (const percent of [...PERCENT_CHIPS, 100]) {
    if (satsForPercent(percent) === sats) return percent;
  }
  return null;
});

const sliderValue = computed(() => {
  const sats = parsed.value.sats;
  if (sats === null || props.availableSats <= 0n) return 0;
  const ratio = Number((sats * 10_000n) / props.availableSats) / 100;
  return Math.max(0, Math.min(100, Math.round(ratio)));
});

function setPercent(percent: number) {
  if (props.availableSats <= 0n || props.applying) return;
  const sats = satsForPercent(percent);
  amountText.value = sats > 0n ? formatFixedDecimal(sats, BCH_DECIMALS) : '';
}

function onSlider(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  if (value <= 0) amountText.value = '';
  else setPercent(value);
}

function onAmountInput(event: Event) {
  // Keep only digits and one dot, and no more than 8 decimals, so the field cannot hold a bad value.
  const raw = (event.target as HTMLInputElement).value.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const firstDot = raw.indexOf('.');
  let cleaned = firstDot === -1 ? raw : raw.slice(0, firstDot + 1) + raw.slice(firstDot + 1).replace(/\./g, '');
  const dot = cleaned.indexOf('.');
  if (dot !== -1) cleaned = cleaned.slice(0, dot + 1 + BCH_DECIMALS);
  amountText.value = cleaned;
  (event.target as HTMLInputElement).value = cleaned;
}

const canStepDown = computed(() => !props.applying && (parsed.value.sats ?? 0n) > 0n);

function stepAmount(direction: 1 | -1) {
  const current = parsed.value.sats ?? 0n;
  const next = current + STEP_SATS * BigInt(direction);
  if (next <= 0n) amountText.value = '';
  else amountText.value = formatFixedDecimal(next > props.availableSats ? props.availableSats : next, BCH_DECIMALS);
}

function submit() {
  if (!canSubmit.value || parsed.value.sats === null) return;
  emit('submit', parsed.value.sats);
}

function requestClose() {
  if (props.applying) return;
  emit('close');
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') requestClose();
}

const submitLabel = computed(() => {
  if (props.applying) return isAdd.value ? 'Adding…' : 'Withdrawing…';
  if (props.loading) return 'Loading…';
  if (props.availableSats <= 0n) return isAdd.value ? 'No free BCH to add' : 'Nothing unused to withdraw';
  const sats = parsed.value.sats;
  if (sats === null) return 'Enter an amount';
  if (fieldError.value) return isAdd.value ? 'Can’t add this amount' : 'Can’t withdraw this amount';
  return `${isAdd.value ? 'Add' : 'Withdraw'} ${groupThousands(formatFixedDecimal(sats, BCH_DECIMALS))} ${props.ticker}`;
});

watch(() => props.loading, async (isLoading) => {
  if (isLoading) return;
  await nextTick();
  inputEl.value?.focus({ preventScroll: true });
});

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div class="sheet-overlay sheet-overlay-top" @click.self="requestClose">
    <div class="sheet fund-sheet" role="dialog" aria-modal="true" :aria-label="title">
      <div class="sheet-head">
        <div>
          <h2 class="sheet-title">
            <FontAwesomeIcon :icon="['fas', isAdd ? 'plus' : 'minus']" class="fund-title-icon" :class="isAdd ? 'is-add' : 'is-out'" />
            {{ title }}
          </h2>
          <p class="sheet-sub">{{ subtitle }}</p>
        </div>
        <button type="button" class="sheet-close" aria-label="Close" :disabled="applying" @click="requestClose">
          <FontAwesomeIcon :icon="['fas', 'xmark']" />
        </button>
      </div>

      <div class="sheet-body">
        <!-- Loading / could not load -->
        <p v-if="loading" class="hint fund-status" role="status">
          <span class="fund-spinner" aria-hidden="true"></span> Checking wallet “{{ walletName }}”…
        </p>
        <template v-else-if="loadError">
          <p class="hint fund-error" role="alert">{{ loadError }}</p>
          <div class="fund-actions">
            <button type="button" class="btn btn-ghost" @click="requestClose">Close</button>
            <button type="button" class="btn btn-primary" @click="emit('retry')">Try again</button>
          </div>
        </template>

        <template v-else>
          <!-- Where the money comes from / goes to -->
          <div class="fund-source">
            <span class="fund-source-label">
              <FontAwesomeIcon :icon="['fas', 'wallet']" />
              {{ isAdd ? 'From wallet' : 'Back to wallet' }}
            </span>
            <strong class="fund-source-name">{{ walletName }}</strong>
          </div>

          <!-- Amount -->
          <div class="fund-box" :class="{ 'has-error': !!fieldError }">
            <div class="fund-row">
              <label class="fund-muted" for="fund-amount">Amount</label>
              <span class="fund-muted">
                {{ isAdd ? 'Free' : 'Unused' }}:
                <button type="button" class="link-btn fund-avail" :disabled="noFunds || applying" @click="setPercent(100)">
                  {{ availableText }} {{ ticker }}
                </button>
              </span>
            </div>

            <div class="fund-amount-row">
              <button type="button" class="mini-btn" aria-label="Decrease by 0.001" :disabled="!canStepDown" @click="stepAmount(-1)">
                <FontAwesomeIcon :icon="['fas', 'minus']" />
              </button>
              <input
                id="fund-amount"
                ref="inputEl"
                class="fund-input"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                placeholder="0.00"
                enterkeyhint="done"
                :value="amountText"
                :disabled="applying || noFunds"
                @input="onAmountInput"
                @keydown.enter.prevent="submit"
              />
              <button type="button" class="mini-btn" aria-label="Increase by 0.001" :disabled="applying || noFunds" @click="stepAmount(1)">
                <FontAwesomeIcon :icon="['fas', 'plus']" />
              </button>
            </div>
            <div class="fund-row">
              <span class="fund-unit">{{ ticker }}</span>
              <span class="fund-muted">{{ usdText }}</span>
            </div>

            <!-- Quick amounts -->
            <input
              class="fund-slider"
              type="range"
              min="0"
              max="100"
              step="1"
              :value="sliderValue"
              :disabled="noFunds || applying"
              :aria-label="`Percent of available ${ticker}`"
              @input="onSlider"
            />
            <div class="fund-chips" role="group" aria-label="Quick amounts">
              <button
                v-for="percent in PERCENT_CHIPS"
                :key="percent"
                type="button"
                class="fund-chip"
                :class="{ 'is-on': activePercent === percent }"
                :disabled="noFunds || applying"
                @click="setPercent(percent)"
              >{{ percent }}%</button>
              <button
                type="button"
                class="fund-chip fund-chip-max"
                :class="{ 'is-on': activePercent === 100 }"
                :disabled="noFunds || applying"
                @click="setPercent(100)"
              >Max</button>
            </div>
          </div>

          <p v-if="fieldError" class="hint fund-error" role="alert">{{ fieldError }}</p>

          <!-- Live result -->
          <div v-if="previewResult && !previewResult.error && previewResult.lines.length" class="fund-preview" aria-live="polite">
            <div v-for="line in previewResult.lines" :key="line.label" class="fund-preview-row">
              <span class="fund-muted">{{ line.label }}</span>
              <span class="fund-preview-values">
                <span class="fund-from">{{ line.from }}</span>
                <span class="fund-arrow" aria-hidden="true">→</span>
                <strong>{{ line.to }}</strong>
              </span>
            </div>
          </div>
          <p v-if="note" class="hint">{{ note }}</p>

          <p v-if="applyError" class="hint fund-error" role="alert">{{ applyError }}</p>

          <div class="fund-actions">
            <button type="button" class="btn btn-ghost" :disabled="applying" @click="requestClose">Cancel</button>
            <button type="button" class="btn btn-primary fund-submit" :disabled="!canSubmit" @click="submit">{{ submitLabel }}</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fund-title-icon {
  margin-right: 6px;
  font-size: 0.8em;
}

.fund-title-icon.is-add {
  color: var(--success);
}

.fund-title-icon.is-out {
  color: var(--accent-text);
}

.fund-status {
  display: flex;
  align-items: center;
  gap: 10px;
}

.fund-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--border-soft);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: fund-spin 0.8s linear infinite;
}

@keyframes fund-spin {
  to {
    transform: rotate(360deg);
  }
}

.fund-source {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
}

.fund-source-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--accent-text);
  font-size: 0.85rem;
  font-weight: 600;
}

.fund-source-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fund-box {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.fund-box:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.fund-box.has-error {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px var(--danger-bg);
}

.fund-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}

.fund-muted {
  color: var(--text-muted);
  font-size: 0.85rem;
}

.fund-avail {
  font-size: 0.85rem;
  padding: 0;
}

.fund-unit {
  font-weight: 700;
  letter-spacing: 0.02em;
}

.fund-amount-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.fund-input {
  flex: 1;
  min-width: 0;
  padding: 6px 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  color: var(--text);
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.1;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.fund-input:focus {
  outline: none;
  box-shadow: none;
}

.fund-input::placeholder {
  color: var(--text-muted);
  opacity: 0.45;
}

.fund-slider {
  width: 100%;
  margin: 4px 0 0;
  accent-color: var(--accent);
}

.fund-chips {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}

.fund-chip {
  min-height: 38px;
  padding: 0 4px;
  border: 1px solid var(--border-soft);
  border-radius: 999px;
  background: var(--surface-hover);
  color: var(--text);
  font-size: 0.9rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.fund-chip:hover:not(:disabled) {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.fund-chip.is-on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-text);
  box-shadow: 0 0 12px var(--accent-glow);
}

.fund-chip:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.fund-error {
  color: var(--danger);
}

.fund-preview {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--success-bg);
}

.fund-preview-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}

.fund-preview-values {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.fund-from {
  color: var(--text-muted);
}

.fund-arrow {
  color: var(--accent-text);
}

.fund-actions {
  display: flex;
  gap: 10px;
}

.fund-actions .fund-submit {
  flex: 1;
}
</style>
