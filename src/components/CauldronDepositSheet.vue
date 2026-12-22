<script setup lang="ts">
// Add liquidity to a Cauldron pool the wallet owns, or open a new pool for a token.
// The sheet only collects amounts and shows what the numbers mean. All maths, checks, signing and
// sending stay in App.vue + lib/defi/cauldronDeposit.ts.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

export type DepositInput = {
  /** Token category. Fixed for "add"; chosen from the picker for "create". */
  tokenId: string;
  bchText: string;
  tokenText: string;
  /** Which field the person typed last. In "add" mode the other one is filled in to keep the pool price. */
  edited: 'bch' | 'token';
  /** The person ticked "I understand" for a starting price that is not clearly the market price. */
  confirmed: boolean;
};

export type DepositChip = { label: string; edited: 'bch' | 'token'; text: string };

export type DepositView = {
  /** Value to show in the field that is NOT being edited ("add" mode). Empty when unknown. */
  autoBchText: string;
  autoTokenText: string;
  /** Non-empty when this cannot be submitted (not enough funds, amounts do not match...). */
  error: string;
  /** A warning that does not block, or that blocks until confirmed (needsConfirm). */
  warn: string;
  needsConfirm: boolean;
  /** Lines such as "Pool after: 1.1 BCH + 4.4B TOKEN". */
  afterText: string;
  priceText: string;
  marketText: string;
  /** For "create": the token amount that matches the market price for the BCH typed. Empty when unknown. */
  marketTokenText: string;
  availableBchText: string;
  availableTokenText: string;
  chips: DepositChip[];
  canSubmit: boolean;
  symbol: string;
};

export type DepositTokenOption = { category: string; label: string; balanceText: string };

const props = defineProps<{
  mode: 'add' | 'create';
  title: string;
  subtitle: string;
  walletName: string;
  /** Only for "add": the pool's token. */
  fixedTokenId: string;
  tokens: DepositTokenOption[];
  applying: boolean;
  applyError: string;
  /** Plain-words progress while sending ("Step 1 of 2…"). */
  progressText: string;
  resultTxId: string;
  resultText: string;
  view: (input: DepositInput) => DepositView;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'submit', input: DepositInput): void;
  (event: 'token', category: string): void;
}>();

const tokenId = ref(props.fixedTokenId || '');
const bchText = ref('');
const tokenText = ref('');
const edited = ref<'bch' | 'token'>('bch');
const confirmed = ref(false);

const input = computed<DepositInput>(() => ({
  tokenId: tokenId.value,
  bchText: bchText.value,
  tokenText: tokenText.value,
  edited: edited.value,
  confirmed: confirmed.value,
}));
const view = computed(() => props.view(input.value));
const isDone = computed(() => !!props.resultTxId);
const isAdd = computed(() => props.mode === 'add');

// In "add" mode the field that was not typed in follows the pool's price.
const shownBch = computed(() => (isAdd.value && edited.value === 'token' ? view.value.autoBchText : bchText.value));
const shownToken = computed(() => (isAdd.value && edited.value === 'bch' ? view.value.autoTokenText : tokenText.value));

function cleanDecimal(raw: string): string {
  const cleaned = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const firstDot = cleaned.indexOf('.');
  return firstDot === -1 ? cleaned : cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
}

function onBchInput(event: Event) {
  const value = cleanDecimal((event.target as HTMLInputElement).value);
  (event.target as HTMLInputElement).value = value;
  bchText.value = value;
  edited.value = 'bch';
  confirmed.value = false;
}

function onTokenInput(event: Event) {
  const value = cleanDecimal((event.target as HTMLInputElement).value);
  (event.target as HTMLInputElement).value = value;
  tokenText.value = value;
  edited.value = 'token';
  confirmed.value = false;
}

function applyChip(chip: DepositChip) {
  if (props.applying) return;
  edited.value = chip.edited;
  if (chip.edited === 'bch') bchText.value = chip.text;
  else tokenText.value = chip.text;
  confirmed.value = false;
}

function pickToken(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  tokenId.value = value;
  bchText.value = '';
  tokenText.value = '';
  confirmed.value = false;
  if (value) emit('token', value);
}

function useMarketPrice() {
  if (!view.value.marketTokenText) return;
  tokenText.value = view.value.marketTokenText;
  edited.value = 'bch';
  confirmed.value = false;
}

const submitLabel = computed(() => {
  if (props.applying) return props.progressText || 'Working…';
  return isAdd.value ? 'Add liquidity' : 'Open pool';
});

function submit() {
  if (props.applying || isDone.value || !view.value.canSubmit) return;
  // In "add" mode send the amounts as they are shown, so what the person sees is what is used.
  emit('submit', { ...input.value, bchText: shownBch.value, tokenText: shownToken.value });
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
    <div class="sheet cad-sheet" role="dialog" aria-modal="true" :aria-label="title">
      <div class="sheet-head">
        <div>
          <h2 class="sheet-title">{{ title }}</h2>
          <p class="sheet-sub">{{ subtitle }}</p>
        </div>
        <button type="button" class="sheet-close" aria-label="Close" :disabled="applying" @click="requestClose">
          <FontAwesomeIcon :icon="['fas', 'xmark']" />
        </button>
      </div>

      <div class="sheet-body">
        <template v-if="isDone">
          <div class="cad-done" role="status">
            <FontAwesomeIcon :icon="['fas', 'circle-check']" class="cad-done-icon" />
            <strong>{{ resultText }}</strong>
            <span class="mono cad-txid" :title="resultTxId">{{ resultTxId }}</span>
          </div>
          <p class="hint">It can take a moment to show up. The Cauldron tab refreshes on its own.</p>
          <div class="cad-actions">
            <button type="button" class="btn btn-primary cad-submit" @click="emit('close')">Done</button>
          </div>
        </template>

        <template v-else>
          <label v-if="!isAdd" class="cad-field">
            <span class="cad-muted">Token</span>
            <select class="cad-select" :value="tokenId" :disabled="applying" @change="pickToken">
              <option value="" disabled>Choose a token you hold</option>
              <option v-for="token in tokens" :key="token.category" :value="token.category">{{ token.label }} · {{ token.balanceText }}</option>
            </select>
          </label>

          <template v-if="isAdd || tokenId">
            <div class="cad-box" :class="{ 'has-error': !!view.error }">
              <label class="cad-field">
                <span class="cad-row"><span class="cad-muted">BCH to add</span><span class="cad-muted">Have {{ view.availableBchText }}</span></span>
                <input class="cad-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="0" :value="shownBch" :disabled="applying" @input="onBchInput" />
              </label>
              <label class="cad-field">
                <span class="cad-row"><span class="cad-muted">{{ view.symbol }} to add</span><span class="cad-muted">Have {{ view.availableTokenText }}</span></span>
                <input class="cad-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="0" :value="shownToken" :disabled="applying" @input="onTokenInput" />
              </label>
              <div v-if="view.chips.length" class="cad-chips" role="group" aria-label="Quick amounts">
                <button v-for="chip in view.chips" :key="chip.label" type="button" class="cad-chip" :disabled="applying" @click="applyChip(chip)">{{ chip.label }}</button>
              </div>
              <button v-if="!isAdd && view.marketTokenText" type="button" class="cad-link" :disabled="applying" @click="useMarketPrice">Match the market price</button>
            </div>

            <p v-if="view.error" class="hint cad-error" role="alert">{{ view.error }}</p>

            <div v-else-if="view.afterText" class="cad-preview" aria-live="polite">
              <span class="cad-label">{{ isAdd ? 'Pool after' : 'New pool' }}</span>
              <strong class="cad-after">{{ view.afterText }}</strong>
              <span class="cad-amount">{{ view.priceText }}</span>
              <span v-if="view.marketText" class="cad-amount">{{ view.marketText }}</span>
            </div>

            <p v-if="view.warn" class="hint" :class="{ 'cad-error': view.needsConfirm }" role="status">{{ view.warn }}</p>
            <label v-if="view.needsConfirm" class="cad-confirm">
              <input v-model="confirmed" type="checkbox" :disabled="applying" />
              <span>I understand traders can take advantage of a wrong starting price.</span>
            </label>
          </template>

          <p class="hint">
            <template v-if="isAdd">Adds both sides at the pool’s current price, so the price does not move. You can take it out again any time from the Withdraw screen.</template>
            <template v-else>The BCH and tokens you enter become the pool, and their ratio is its starting price. You can take them out again any time from the Withdraw screen.</template>
          </p>
          <p v-if="isAdd" class="hint">Adding is done in two quick steps: your funds move to the pool’s own key, then the pool is topped up. Both happen automatically.</p>

          <p v-if="applyError" class="hint cad-error" role="alert">{{ applyError }}</p>

          <div class="cad-actions">
            <button type="button" class="btn btn-ghost" :disabled="applying" @click="requestClose">Cancel</button>
            <button type="button" class="btn btn-primary cad-submit" :disabled="applying || !view.canSubmit" @click="submit">{{ submitLabel }}</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cad-box {
  display: grid;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--field-bg);
}
.cad-box.has-error {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px var(--danger-bg);
}
.cad-field {
  display: grid;
  gap: 6px;
}
.cad-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}
.cad-muted {
  color: var(--text-muted);
  font-size: 0.85rem;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cad-input,
.cad-select {
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font-size: 1.15rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.cad-select {
  font-size: 0.95rem;
  font-weight: 600;
}
.cad-chips {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.cad-chip {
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
.cad-chip:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.cad-link {
  justify-self: start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-text);
  font-weight: 700;
  cursor: pointer;
}
.cad-error {
  color: var(--danger);
}
.cad-preview {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--success-bg);
}
.cad-label {
  color: var(--text-muted);
  font-size: 0.85rem;
}
.cad-after {
  font-size: 1.05rem;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.cad-amount {
  color: var(--text-muted);
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.cad-confirm {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 0.9rem;
}
.cad-done {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 16px 8px;
  text-align: center;
}
.cad-done-icon {
  color: var(--success);
  font-size: 2rem;
}
.cad-txid {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
  font-size: 0.75rem;
}
.cad-actions {
  display: flex;
  gap: 10px;
}
.cad-actions .cad-submit {
  flex: 1;
}
</style>
