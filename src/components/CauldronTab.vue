<script setup lang="ts">
// "Cauldron" tab body: lists the wallet's Cauldron liquidity positions and deep-links to Cauldron.
// Purely presentational. Detection lives in composables/useCauldron.ts and the WalletConnect
// check / redirect lives in App.vue, so this component never connects, signs or broadcasts.
import { ref } from 'vue';
import AssetIcon from './AssetIcon.vue';
import type { CauldronStatus } from '../composables/useCauldron';

export type CauldronRow = {
  key: string;
  tokenId: string;
  symbol: string;
  name: string;
  iconUri?: string;
  tokenAmountText: string;
  bchAmountText: string;
  valueBchText: string;
  valueUsdText: string;
  poolAddress: string;
  poolAddressShort: string;
  poolTxId: string;
};

defineProps<{
  rows: CauldronRow[];
  status: CauldronStatus;
  errorMessage: string;
  totalBchText: string;
  totalUsdText: string;
  showDisclaimer: boolean;
  isConnected: boolean;
}>();

const emit = defineEmits<{
  (event: 'open'): void;
  (event: 'retry'): void;
  (event: 'refresh'): void;
  (event: 'copy', address: string): void;
  (event: 'dismiss-disclaimer'): void;
}>();

const failedIcons = ref<Record<string, boolean>>({});
</script>

<template>
  <section class="cauldron-tab" aria-label="Cauldron liquidity">
    <div class="cauldron-head">
      <h2 class="cauldron-title">Your Cauldron Liquidity</h2>
      <div class="cauldron-actions">
        <button type="button" class="cauldron-icon-btn" :disabled="status === 'loading' || status === 'unsupported'" aria-label="Refresh Cauldron positions" title="Refresh" @click="emit('refresh')">
          <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': status === 'loading' }" />
        </button>
        <button type="button" class="cauldron-btn cauldron-btn-primary" @click="emit('open')">
          <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" /> Open in Cauldron
        </button>
      </div>
    </div>

    <div v-if="showDisclaimer" class="notice cauldron-disclaimer" role="note">
      <FontAwesomeIcon :icon="['fas', 'circle-info']" />
      <span>
        Purze only detects your pools. Cauldron is a third-party DEX. Always verify the URL:
        <strong>https://app.cauldron.quest</strong>
      </span>
      <button type="button" class="cauldron-btn cauldron-btn-outline cauldron-btn-sm" @click="emit('dismiss-disclaimer')">Got it</button>
    </div>

    <p v-if="status === 'unsupported'" class="card hint cauldron-state">Not available on this network.</p>

    <template v-else-if="status === 'loading' && rows.length === 0">
      <p class="hint cauldron-state" aria-live="polite">Checking Cauldron...</p>
      <div v-for="n in 2" :key="`sk-${n}`" class="card cauldron-card cauldron-skeleton" aria-hidden="true">
        <span class="cauldron-skel-block"></span>
        <span class="cauldron-skel-stack"><span class="cauldron-skel-line"></span><span class="cauldron-skel-line short"></span></span>
      </div>
    </template>

    <div v-else-if="status === 'error' && rows.length === 0" class="card cauldron-empty" role="alert">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" class="empty-icon" />
      <strong>{{ errorMessage || 'Unable to check Cauldron - check connection' }}</strong>
      <button type="button" class="cauldron-btn cauldron-btn-outline" @click="emit('retry')">
        <FontAwesomeIcon :icon="['fas', 'rotate']" /> Retry
      </button>
    </div>

    <div v-else-if="rows.length === 0" class="card cauldron-empty">
      <FontAwesomeIcon :icon="['fas', 'coins']" class="empty-icon" />
      <strong>No Cauldron pools found for this wallet</strong>
      <button type="button" class="cauldron-btn cauldron-btn-primary" @click="emit('open')">Provide Liquidity on Cauldron</button>
    </div>

    <template v-else>
      <article v-for="row in rows" :key="row.key" class="card cauldron-card">
        <div class="cauldron-card-top">
          <AssetIcon :uri="row.iconUri" :alt="`${row.symbol} icon`" :visible="!failedIcons[row.key]" @icon-error="failedIcons[row.key] = true" />
          <div class="cauldron-pair">
            <span class="cauldron-pair-name">{{ row.symbol }} / BCH</span>
            <span class="cauldron-pair-sub">{{ row.tokenAmountText }}</span>
            <span class="cauldron-pair-sub">+ {{ row.bchAmountText }} BCH</span>
          </div>
          <div class="cauldron-value">
            <span class="cauldron-value-usd">~{{ row.valueUsdText }}</span>
            <span class="cauldron-value-bch">{{ row.valueBchText }} BCH</span>
          </div>
        </div>
        <div class="cauldron-pool">
          <span class="cauldron-pool-label">Pool</span>
          <span class="mono cauldron-pool-addr" :title="row.poolAddress">{{ row.poolAddressShort }}</span>
          <button type="button" class="cauldron-icon-btn cauldron-icon-btn-sm" aria-label="Copy pool address" title="Copy pool address" @click="emit('copy', row.poolAddress)">
            <FontAwesomeIcon :icon="['fas', 'copy']" />
          </button>
        </div>
        <button type="button" class="cauldron-btn cauldron-btn-outline cauldron-btn-block" @click="emit('open')">
          Manage on Cauldron <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" />
        </button>
      </article>

      <div class="card cauldron-total">
        <span class="cauldron-total-label">Total value locked by you</span>
        <span class="cauldron-total-values"><strong>{{ totalBchText }} BCH</strong><span>~{{ totalUsdText }}</span></span>
      </div>
      <p class="hint cauldron-note">Estimated from each pool's own reserves (both sides of a pool are worth the same at its price).</p>
      <p v-if="status === 'error'" class="hint cauldron-note" role="alert">{{ errorMessage }}</p>
    </template>

    <p v-if="!isConnected && status !== 'unsupported'" class="hint cauldron-note">
      Not connected to Cauldron yet. "Open in Cauldron" will also open the WalletConnect pairing field in Purze.
    </p>
  </section>
</template>

<style scoped>
.cauldron-tab {
  display: grid;
  gap: 10px;
  margin-top: 4px;
}
.cauldron-head {
  display: grid;
  gap: 10px;
}
.cauldron-title {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.01em;
  color: var(--text);
}
.cauldron-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Buttons: same radius, weight and accent gradient as .btn, with the app font */
.cauldron-btn,
.cauldron-icon-btn {
  font-family: inherit;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.cauldron-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 16px;
  border-radius: 14px;
  border: 1px solid transparent;
  font-size: 13.5px;
  font-weight: 700;
  line-height: 1;
}
.cauldron-btn-sm {
  min-height: 32px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 12.5px;
}
.cauldron-btn-block {
  width: 100%;
}
.cauldron-btn-primary {
  color: #fff;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  box-shadow: 0 6px 22px var(--accent-glow);
}
.cauldron-btn-outline {
  color: var(--accent-text);
  background: var(--accent-soft);
  border-color: var(--border);
}
.cauldron-btn-outline:hover:not(:disabled) {
  border-color: var(--accent);
  box-shadow: 0 0 14px var(--accent-glow);
}
.cauldron-btn:active:not(:disabled),
.cauldron-icon-btn:active:not(:disabled) {
  transform: translateY(1px);
}
.cauldron-btn:disabled,
.cauldron-icon-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cauldron-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 14px;
}
.cauldron-icon-btn-sm {
  width: 30px;
  height: 30px;
  font-size: 12px;
}
.cauldron-icon-btn:hover:not(:disabled) {
  border-color: var(--accent);
  box-shadow: 0 0 12px var(--accent-glow);
}

/* Position cards */
.cauldron-card {
  display: grid;
  gap: 10px;
  padding: 12px;
}
.cauldron-card-top {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.cauldron-pair {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 1px;
}
.cauldron-pair-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cauldron-pair-sub {
  font-size: 12.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.cauldron-value {
  display: grid;
  justify-items: end;
  gap: 1px;
  flex: 0 0 auto;
  text-align: right;
}
.cauldron-value-usd {
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.cauldron-value-bch {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
.cauldron-pool {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 6px 10px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border-soft);
  font-size: 12.5px;
}
.cauldron-pool-label {
  color: var(--text-faint);
  font-weight: 700;
}
.cauldron-pool-addr {
  flex: 1;
  min-width: 0;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Total, empty, states */
.cauldron-total {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
}
.cauldron-total-label {
  font-size: 13px;
  color: var(--text-muted);
}
.cauldron-total-values {
  display: grid;
  justify-items: end;
  font-size: 12.5px;
  color: var(--text-muted);
}
.cauldron-total-values strong {
  font-size: 15px;
  color: var(--text);
}
.cauldron-note {
  margin: 0;
  padding: 0 4px;
}
.cauldron-state {
  margin: 0;
  padding: 14px;
  text-align: center;
}
.cauldron-empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 22px 14px;
  text-align: center;
}
.cauldron-disclaimer {
  margin: 0;
}

/* Skeleton */
.cauldron-skeleton {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  pointer-events: none;
}
.cauldron-skel-stack {
  display: grid;
  flex: 1;
}
.cauldron-skel-block,
.cauldron-skel-line {
  background: var(--accent-soft);
  animation: cauldron-pulse 1.2s ease-in-out infinite;
}
.cauldron-skel-block {
  width: 36px;
  height: 36px;
  border-radius: 50%;
}
.cauldron-skel-line {
  display: block;
  height: 10px;
  width: 60%;
  border-radius: 6px;
  margin: 4px 0;
}
.cauldron-skel-line.short {
  width: 35%;
}
@keyframes cauldron-pulse {
  50% { opacity: 0.45; }
}
</style>
