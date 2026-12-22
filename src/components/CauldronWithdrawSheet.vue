<script setup lang="ts">
// Withdraw part or all of one Cauldron pool the wallet owns.
// The sheet only collects the share and shows the exact amounts. Finding the owner key, building,
// verifying and broadcasting the transaction stay in App.vue + lib/defi/cauldronWithdraw.ts.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

export type CauldronWithdrawPreview = {
  /** Non-empty when this share cannot be withdrawn (too small, would leave the pool too small...). */
  error: string;
  /** A heads-up that does not block the withdrawal (for example: the pool will fall below Cauldron's minimum). */
  warning?: string;
  closesPool: boolean;
  toYouTokenText: string;
  toYouBchText: string;
  toYouUsdText: string;
  staysTokenText: string;
  staysBchText: string;
  staysUsdText: string;
  feeText: string;
};

/** What the Fees tab shows. Built in App.vue from the pool's replayed history. */
export type CauldronFeesView = {
  status: 'loading' | 'error' | 'ready';
  /** Why the history could not be read (status 'error'). */
  error: string;
  /** e.g. "Fees since the pool opened on Jan 26, 2025." */
  openedText: string;
  /** True when the pool's history was too long or incomplete, so the number is a floor. */
  partial: boolean;
  /** Nothing earned yet. */
  noFees: boolean;
  /** Non-empty when the fees cannot be withdrawn right now (for example below the network fee). */
  problem: string;
  feesUsdText: string;
  toYouBchText: string;
  toYouTokenText: string;
  staysUsdText: string;
  staysBchText: string;
  staysTokenText: string;
  /** Per-side amounts earned, for the Amounts details. */
  earnedBchText: string;
  earnedTokenText: string;
  feeText: string;
  /** Width of the "to you" part of the bar, 0 to 100. */
  barPercent: number;
};

const PERCENT_CHIPS = [10, 25, 50, 75] as const;

const props = defineProps<{
  /** e.g. "MartinB / BCH" */
  title: string;
  /** e.g. "Pool 1 of 12" */
  subtitle: string;
  walletName: string;
  applying: boolean;
  applyError: string;
  /** Set once the transaction has been broadcast. */
  resultTxId: string;
  resultText: string;
  preview: (bps: bigint) => CauldronWithdrawPreview;
  feesView: () => CauldronFeesView;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'submit', bps: bigint): void;
  (event: 'submit-fees'): void;
}>();

const tab = ref<'liquidity' | 'fees'>('liquidity');
const fees = computed(() => props.feesView());
const canSubmitFees = computed(() => !props.applying && !isDone.value && fees.value.status === 'ready' && !fees.value.noFees && !fees.value.problem);
const feesSubmitLabel = computed(() => (props.applying ? 'Withdrawing…' : 'Withdraw fees'));

function submitFees() {
  if (!canSubmitFees.value) return;
  emit('submit-fees');
}

// Whole percents only: simple to read, and 100 is exactly "everything".
const percent = ref(10);
const percentText = ref('10');

const bps = computed(() => BigInt(percent.value) * 100n);
const result = computed(() => props.preview(bps.value));
const isDone = computed(() => !!props.resultTxId);
const canSubmit = computed(() => !props.applying && !isDone.value && !result.value.error);

function setPercent(value: number) {
  if (props.applying) return;
  const clamped = Math.max(1, Math.min(100, Math.round(value)));
  percent.value = clamped;
  percentText.value = String(clamped);
}

function onPercentInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value.replace(/[^0-9]/g, '').slice(0, 3);
  percentText.value = raw;
  (event.target as HTMLInputElement).value = raw;
  const value = Number(raw);
  if (raw !== '' && value >= 1 && value <= 100) percent.value = value;
}

function onPercentBlur() {
  setPercent(Number(percentText.value) || percent.value);
}

const submitLabel = computed(() => {
  if (props.applying) return 'Withdrawing…';
  if (result.value.error) return 'Can’t withdraw this share';
  return result.value.closesPool ? 'Withdraw all & close pool' : `Withdraw ${percent.value}%`;
});

function submit() {
  if (!canSubmit.value) return;
  emit('submit', bps.value);
}

function requestClose() {
  if (props.applying) return;
  emit('close');
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') requestClose();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div class="sheet-overlay sheet-overlay-top" @click.self="requestClose">
    <div class="sheet cwd-sheet" role="dialog" aria-modal="true" :aria-label="`Withdraw from ${title}`">
      <div class="sheet-head">
        <div>
          <h2 class="sheet-title">Withdraw from {{ title }}</h2>
          <p class="sheet-sub">{{ subtitle }}</p>
        </div>
        <button type="button" class="sheet-close" aria-label="Close" :disabled="applying" @click="requestClose">
          <FontAwesomeIcon :icon="['fas', 'xmark']" />
        </button>
      </div>

      <div class="sheet-body">
        <template v-if="isDone">
          <div class="cwd-done" role="status">
            <FontAwesomeIcon :icon="['fas', 'circle-check']" class="cwd-done-icon" />
            <strong>{{ resultText }}</strong>
            <span class="mono cwd-txid" :title="resultTxId">{{ resultTxId }}</span>
          </div>
          <p class="hint">It can take a moment to show in your balance. The Cauldron tab refreshes on its own.</p>
          <div class="cwd-actions">
            <button type="button" class="btn btn-primary cwd-submit" @click="emit('close')">Done</button>
          </div>
        </template>

        <template v-else>
          <div class="cwd-tabs" role="tablist" aria-label="What to withdraw">
            <button type="button" role="tab" class="cwd-tab" :class="{ 'is-on': tab === 'fees' }" :aria-selected="tab === 'fees'" :disabled="applying" @click="tab = 'fees'">Fees</button>
            <button type="button" role="tab" class="cwd-tab" :class="{ 'is-on': tab === 'liquidity' }" :aria-selected="tab === 'liquidity'" :disabled="applying" @click="tab = 'liquidity'">Liquidity</button>
          </div>

          <template v-if="tab === 'liquidity'">
          <div class="cwd-box" :class="{ 'has-error': !!result.error }">
            <div class="cwd-row">
              <label class="cwd-muted" for="cwd-percent">Share of this pool</label>
              <span class="cwd-muted">Back to “{{ walletName }}”</span>
            </div>
            <div class="cwd-percent-row">
              <input
                id="cwd-percent"
                class="cwd-input"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                spellcheck="false"
                enterkeyhint="done"
                :value="percentText"
                :disabled="applying"
                @input="onPercentInput"
                @blur="onPercentBlur"
                @keydown.enter.prevent="submit"
              />
              <span class="cwd-unit">%</span>
            </div>
            <input
              class="cwd-slider"
              type="range"
              min="1"
              max="100"
              step="1"
              :value="percent"
              :disabled="applying"
              aria-label="Share of the pool to withdraw"
              @input="setPercent(Number(($event.target as HTMLInputElement).value))"
            />
            <div class="cwd-chips" role="group" aria-label="Quick shares">
              <button
                v-for="chip in PERCENT_CHIPS"
                :key="chip"
                type="button"
                class="cwd-chip"
                :class="{ 'is-on': percent === chip }"
                :disabled="applying"
                @click="setPercent(chip)"
              >{{ chip }}%</button>
              <button type="button" class="cwd-chip" :class="{ 'is-on': percent === 100 }" :disabled="applying" @click="setPercent(100)">All</button>
            </div>
          </div>

          <p v-if="result.error" class="hint cwd-error" role="alert">{{ result.error }}</p>
          <p v-else-if="result.warning" class="hint" role="status">{{ result.warning }}</p>

          <div v-else class="cwd-preview" aria-live="polite">
            <div class="cwd-split">
              <div>
                <span class="cwd-label"><span class="cwd-dot is-you"></span> To you</span>
                <strong class="cwd-usd">{{ result.toYouUsdText }}</strong>
                <span class="cwd-amount">{{ result.toYouBchText }} BCH</span>
                <span class="cwd-amount">+ {{ result.toYouTokenText }}</span>
              </div>
              <div class="cwd-right">
                <span class="cwd-label">Stays <span class="cwd-dot is-stays"></span></span>
                <strong class="cwd-usd">{{ result.closesPool ? '—' : result.staysUsdText }}</strong>
                <span class="cwd-amount">{{ result.closesPool ? 'Pool closes' : `${result.staysBchText} BCH` }}</span>
                <span v-if="!result.closesPool" class="cwd-amount">+ {{ result.staysTokenText }}</span>
              </div>
            </div>
            <div class="cwd-bar" aria-hidden="true">
              <span class="cwd-bar-you" :style="{ width: `${percent}%` }"></span>
            </div>
            <p class="cwd-fee">Network fee {{ result.feeText }}, taken from the BCH you withdraw.</p>
          </div>

          <p class="hint">
            Takes your share of both sides of the pool and keeps the pool’s price. Pool fees you earned are part of
            the pool’s value and come out with it.
          </p>

          <p v-if="applyError" class="hint cwd-error" role="alert">{{ applyError }}</p>

          <div class="cwd-actions">
            <button type="button" class="btn btn-ghost" :disabled="applying" @click="requestClose">Cancel</button>
            <button type="button" class="btn btn-primary cwd-submit" :disabled="!canSubmit" @click="submit">{{ submitLabel }}</button>
          </div>
          </template>

          <template v-else>
            <p v-if="fees.status === 'loading'" class="hint" role="status">Reading this pool’s trading history…</p>
            <p v-else-if="fees.status === 'error'" class="hint cwd-error" role="alert">{{ fees.error }}</p>
            <template v-else>
              <p class="hint">{{ fees.openedText }} Price and history stay.</p>
              <p v-if="fees.noFees" class="hint">No fees to withdraw yet. They build up as people trade in this pool.</p>
              <template v-else>
                <div class="cwd-preview" aria-live="polite">
                  <div class="cwd-split">
                    <div>
                      <span class="cwd-label"><span class="cwd-dot is-you"></span> Fees, worth now</span>
                      <strong class="cwd-usd">{{ fees.feesUsdText }}</strong>
                      <span class="cwd-amount">{{ fees.toYouBchText }} BCH</span>
                      <span class="cwd-amount">+ {{ fees.toYouTokenText }}</span>
                    </div>
                    <div class="cwd-right">
                      <span class="cwd-label">Stays <span class="cwd-dot is-stays"></span></span>
                      <strong class="cwd-usd">{{ fees.staysUsdText }}</strong>
                      <span class="cwd-amount">{{ fees.staysBchText }} BCH</span>
                      <span class="cwd-amount">+ {{ fees.staysTokenText }}</span>
                    </div>
                  </div>
                  <div class="cwd-bar" aria-hidden="true">
                    <span class="cwd-bar-you" :style="{ width: `${Math.max(2, fees.barPercent)}%` }"></span>
                  </div>
                  <p class="cwd-fee">Network fee {{ fees.feeText }}, taken from the BCH you withdraw.</p>
                </div>
                <details class="cwd-details">
                  <summary>Amounts</summary>
                  <div class="cwd-details-rows">
                    <span>Earned in BCH</span><span class="mono">{{ fees.earnedBchText }}</span>
                    <span>Earned in tokens</span><span class="mono">{{ fees.earnedTokenText }}</span>
                  </div>
                  <p class="hint">Fees are worth the same on both sides at the pool’s price, so Purze takes an equal-value slice of each side. That keeps the pool’s price where it is.</p>
                </details>
                <p v-if="fees.problem" class="hint cwd-error" role="alert">{{ fees.problem }}</p>
                <p v-if="fees.partial" class="hint">This pool has a long history, so Purze could not count every trade. The real fees are at least this much.</p>
              </template>
            </template>

            <p v-if="applyError" class="hint cwd-error" role="alert">{{ applyError }}</p>

            <div class="cwd-actions">
              <button type="button" class="btn btn-ghost" :disabled="applying" @click="requestClose">Cancel</button>
              <button type="button" class="btn btn-primary cwd-submit" :disabled="!canSubmitFees" @click="submitFees">{{ feesSubmitLabel }}</button>
            </div>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cwd-box {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}
.cwd-box.has-error {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px var(--danger-bg);
}
.cwd-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}
.cwd-muted {
  color: var(--text-muted);
  font-size: 0.85rem;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cwd-percent-row {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 4px;
}
.cwd-input {
  width: 4ch;
  padding: 6px 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  color: var(--text);
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.1;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.cwd-input:focus {
  outline: none;
  box-shadow: none;
}
.cwd-unit {
  font-size: 1.4rem;
  font-weight: 700;
  color: var(--text-muted);
}
.cwd-slider {
  width: 100%;
  margin: 4px 0 0;
  accent-color: var(--accent);
}
.cwd-chips {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}
.cwd-chip {
  min-height: 38px;
  padding: 0 4px;
  border: 1px solid var(--border-soft);
  border-radius: 999px;
  background: var(--surface-hover);
  color: var(--text);
  font-size: 0.9rem;
  font-weight: 700;
  cursor: pointer;
}
.cwd-chip.is-on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.cwd-chip:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.cwd-error {
  color: var(--danger);
}
.cwd-preview {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--success-bg);
}
.cwd-split {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.cwd-split > div {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.cwd-right {
  text-align: right;
}
.cwd-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: 0.85rem;
}
.cwd-right .cwd-label {
  justify-content: flex-end;
}
.cwd-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}
.cwd-dot.is-you {
  background: var(--accent);
}
.cwd-dot.is-stays {
  background: var(--text-faint);
}
.cwd-usd {
  font-size: 1.35rem;
  font-variant-numeric: tabular-nums;
}
.cwd-amount {
  color: var(--text-muted);
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.cwd-bar {
  height: 8px;
  border-radius: 999px;
  background: var(--border-soft);
  overflow: hidden;
}
.cwd-bar-you {
  display: block;
  height: 100%;
  background: var(--accent);
}
.cwd-fee {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.8rem;
}
.cwd-done {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 16px 8px;
  text-align: center;
}
.cwd-done-icon {
  color: var(--success);
  font-size: 2rem;
}
.cwd-txid {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
  font-size: 0.75rem;
}
.cwd-actions {
  display: flex;
  gap: 10px;
}
.cwd-actions .cwd-submit {
  flex: 1;
}
.cwd-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}
.cwd-tab {
  min-height: 40px;
  border: 1px solid transparent;
  border-radius: calc(var(--radius-sm) - 2px);
  background: transparent;
  color: var(--text-muted);
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
}
.cwd-tab.is-on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.cwd-tab:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cwd-details {
  padding: 10px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
}
.cwd-details summary {
  cursor: pointer;
  color: var(--accent-text);
  font-weight: 700;
}
.cwd-details-rows {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 12px;
  margin-top: 10px;
  color: var(--text-muted);
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
}
.cwd-details-rows .mono {
  text-align: right;
  overflow-wrap: anywhere;
}
</style>
