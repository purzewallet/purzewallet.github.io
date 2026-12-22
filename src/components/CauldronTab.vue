<script setup lang="ts">
// "Cauldron" tab body: lists the wallet's Cauldron liquidity positions, deep-links to Cauldron and
// asks to withdraw one. Purely presentational. Detection lives in composables/useCauldron.ts, the
// WalletConnect check / redirect and the withdrawal live in App.vue + lib/defi/cauldronWithdraw.ts,
// so this component never connects, signs or broadcasts.
import { computed, ref } from 'vue';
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

export type CauldronGroup = {
  tokenId: string;
  symbol: string;
  name: string;
  iconUri?: string;
  tokenAmountRaw: bigint;
  bchSatsRaw: bigint;
  valueSatsRaw: bigint;
  tokenAmountText: string;
  bchAmountText: string;
  valueBchText: string;
  valueUsdText: string;
  rows: CauldronRow[];
};

const props = defineProps<{
  groups: CauldronGroup[];
  status: CauldronStatus;
  errorMessage: string;
  totalBchText: string;
  totalUsdText: string;
  positionCount: number;
  lastCheckedAt: number | null;
  showDisclaimer: boolean;
  isConnected: boolean;
}>();

const emit = defineEmits<{
  (event: 'open'): void;
  (event: 'retry'): void;
  (event: 'refresh'): void;
  (event: 'copy', address: string): void;
  (event: 'withdraw', rowKey: string): void;
  (event: 'add-liquidity', rowKey: string): void;
  (event: 'create-pool'): void;
  (event: 'dismiss-disclaimer'): void;
}>();

const failedIcons = ref<Record<string, boolean>>({});
const expanded = ref<Record<string, boolean>>({});
const sortMode = ref<'value' | 'pair'>('value');
const displayedGroups = computed(() => [...props.groups].sort((a, b) =>
  sortMode.value === 'pair'
    ? a.symbol.localeCompare(b.symbol)
    : a.valueSatsRaw === b.valueSatsRaw ? a.symbol.localeCompare(b.symbol) : a.valueSatsRaw > b.valueSatsRaw ? -1 : 1,
));
const updatedText = computed(() => {
  if (!props.lastCheckedAt) return 'Not checked yet';
  const elapsed = Math.max(0, Date.now() - props.lastCheckedAt);
  if (elapsed < 60_000) return 'Updated just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `Updated ${minutes}m ago`;
  return `Updated ${Math.floor(minutes / 60)}h ago`;
});
</script>

<template>
  <section class="cauldron-tab" aria-label="Cauldron liquidity">
    <div class="cauldron-head">
      <div class="cauldron-heading">
        <div>
          <h2 class="cauldron-title">Your Cauldron Liquidity</h2>
          <span class="cauldron-updated" :class="{ 'is-checked': lastCheckedAt }">{{ updatedText }}</span>
        </div>
        <button type="button" class="cauldron-icon-btn" :disabled="status === 'loading' || status === 'unsupported'" aria-label="Refresh Cauldron positions" title="Refresh" @click="emit('refresh')">
          <FontAwesomeIcon :icon="['fas', 'rotate']" :class="{ 'icon-spin': status === 'loading' }" />
        </button>
      </div>
      <div class="cauldron-actions">
        <button type="button" class="cauldron-btn cauldron-btn-outline" @click="emit('create-pool')">
          <FontAwesomeIcon :icon="['fas', 'plus']" /> New pool
        </button>
        <button type="button" class="cauldron-btn cauldron-btn-primary" @click="emit('open')">
          <FontAwesomeIcon :icon="['fas', 'arrow-up-right-from-square']" /> Open Cauldron
        </button>
      </div>
    </div>

    <div v-if="showDisclaimer" class="notice cauldron-disclaimer" role="note">
      <FontAwesomeIcon :icon="['fas', 'circle-info']" />
      <span>
        Purze detects your pools and can add to, open and withdraw from them. Cauldron is a third-party DEX. Always verify the URL:
        <strong>https://app.cauldron.quest</strong>
      </span>
      <button type="button" class="cauldron-btn cauldron-btn-outline cauldron-btn-sm" @click="emit('dismiss-disclaimer')">Got it</button>
    </div>

    <p v-if="status === 'unsupported'" class="card hint cauldron-state">Not available on this network.</p>

    <template v-else-if="status === 'loading' && groups.length === 0">
      <p class="hint cauldron-state" aria-live="polite">Checking Cauldron...</p>
      <div v-for="n in 2" :key="`sk-${n}`" class="card cauldron-card cauldron-skeleton" aria-hidden="true">
        <span class="cauldron-skel-block"></span>
        <span class="cauldron-skel-stack"><span class="cauldron-skel-line"></span><span class="cauldron-skel-line short"></span></span>
      </div>
    </template>

    <div v-else-if="status === 'error' && groups.length === 0" class="card cauldron-empty" role="alert">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" class="empty-icon" />
      <strong>{{ errorMessage || 'Unable to check Cauldron - check connection' }}</strong>
      <button type="button" class="cauldron-btn cauldron-btn-outline" @click="emit('retry')">
        <FontAwesomeIcon :icon="['fas', 'rotate']" /> Retry
      </button>
    </div>

    <div v-else-if="groups.length === 0" class="card cauldron-empty">
      <FontAwesomeIcon :icon="['fas', 'coins']" class="empty-icon" />
      <strong>No Cauldron pools found for this wallet</strong>
      <button type="button" class="cauldron-btn cauldron-btn-primary" @click="emit('create-pool')">Open a pool</button>
      <button type="button" class="cauldron-btn cauldron-btn-outline" @click="emit('open')">Open Cauldron</button>
    </div>

    <template v-else>
      <section class="card cauldron-summary" aria-label="Liquidity summary">
        <div class="cauldron-summary-primary">
          <span class="cauldron-summary-label">Total liquidity</span>
          <strong>{{ totalBchText }} <span>BCH</span></strong>
          <span class="cauldron-summary-usd">~{{ totalUsdText }}</span>
        </div>
        <div class="cauldron-summary-secondary">
          <span class="cauldron-summary-label">Active pairs</span>
          <strong>{{ groups.length }}</strong>
          <span>{{ positionCount }} position{{ positionCount === 1 ? '' : 's' }}</span>
        </div>
      </section>

      <div class="cauldron-list-head">
        <span>{{ groups.length }} pair{{ groups.length === 1 ? '' : 's' }}</span>
        <div class="seg" role="group" aria-label="Sort liquidity pairs">
          <button type="button" class="seg-btn" :class="{ active: sortMode === 'value' }" :aria-pressed="sortMode === 'value'" @click="sortMode = 'value'">Value</button>
          <button type="button" class="seg-btn" :class="{ active: sortMode === 'pair' }" :aria-pressed="sortMode === 'pair'" @click="sortMode = 'pair'">Pair</button>
        </div>
      </div>

      <article v-for="group in displayedGroups" :key="group.tokenId" class="card cauldron-card">
        <button type="button" class="cauldron-card-top" :aria-expanded="!!expanded[group.tokenId]" @click="expanded[group.tokenId] = !expanded[group.tokenId]">
          <AssetIcon :uri="group.iconUri" :alt="`${group.symbol} icon`" :visible="!failedIcons[group.tokenId]" @icon-error="failedIcons[group.tokenId] = true" />
          <span class="cauldron-pair">
            <span class="cauldron-pair-name">{{ group.symbol }} / BCH</span>
            <span class="cauldron-position-count">{{ group.rows.length }} position{{ group.rows.length === 1 ? '' : 's' }}</span>
          </span>
          <span class="cauldron-value">
            <span class="cauldron-value-usd">~{{ group.valueUsdText }}</span>
            <span class="cauldron-value-bch">{{ group.valueBchText }} BCH</span>
          </span>
          <FontAwesomeIcon v-if="group.rows.length > 1" :icon="['fas', 'chevron-down']" class="cauldron-chevron" :class="{ 'is-open': expanded[group.tokenId] }" aria-hidden="true" />
        </button>

        <div v-if="!expanded[group.tokenId]" class="cauldron-card-bottom">
          <span class="cauldron-pair-reserves">
            <span>{{ group.tokenAmountText }} / {{ group.bchAmountText }} BCH</span>
          </span>
          <div v-if="group.rows.length === 1" class="cauldron-card-actions">
            <button type="button" class="cauldron-action-icon cauldron-copy-icon" aria-label="Copy pool address" :title="group.rows[0].poolAddress" @click="emit('copy', group.rows[0].poolAddress)">
              <FontAwesomeIcon :icon="['fas', 'copy']" />
            </button>
            <button type="button" class="cauldron-action-icon cauldron-action-icon-primary" :aria-label="`Add liquidity to ${group.symbol} / BCH`" :title="`Add liquidity to ${group.symbol} / BCH`" @click="emit('add-liquidity', group.rows[0].key)">
              <FontAwesomeIcon :icon="['fas', 'plus']" />
            </button>
            <button type="button" class="cauldron-action-icon" :aria-label="`Withdraw ${group.symbol} liquidity`" :title="`Withdraw ${group.symbol} liquidity`" @click="emit('withdraw', group.rows[0].key)">
              <FontAwesomeIcon :icon="['fas', 'arrow-down']" />
            </button>
          </div>
        </div>

        <div v-if="expanded[group.tokenId] && group.rows.length > 1" class="cauldron-position-list">
          <div v-for="row in group.rows" :key="row.key" class="cauldron-pool-detail">
            <div class="cauldron-pool-detail-main">
              <span class="cauldron-pool-detail-value">
                <span>{{ row.tokenAmountText }}</span>
                <span>{{ row.bchAmountText }} BCH</span>
              </span>
            </div>
            <div class="cauldron-pool-detail-actions">
              <button type="button" class="cauldron-action-icon cauldron-copy-icon" aria-label="Copy pool address" :title="row.poolAddress" @click="emit('copy', row.poolAddress)">
                <FontAwesomeIcon :icon="['fas', 'copy']" />
              </button>
              <button type="button" class="cauldron-action-icon cauldron-action-icon-primary" :aria-label="`Add liquidity to this ${group.symbol} pool`" :title="`Add liquidity to this ${group.symbol} pool`" @click="emit('add-liquidity', row.key)">
                <FontAwesomeIcon :icon="['fas', 'plus']" />
              </button>
              <button type="button" class="cauldron-action-icon" :aria-label="`Withdraw from this ${group.symbol} pool`" :title="`Withdraw from this ${group.symbol} pool`" @click="emit('withdraw', row.key)">
                <FontAwesomeIcon :icon="['fas', 'arrow-down']" />
              </button>
            </div>
          </div>
        </div>

      </article>

      <p class="hint cauldron-note">Values estimate both sides of each constant-product pool from its current reserves.</p>
      <p v-if="status === 'error'" class="hint cauldron-note" role="alert">{{ errorMessage }}</p>
    </template>

    <p v-if="!isConnected && status !== 'unsupported'" class="hint cauldron-note">
      Purze detects positions, adds to them, opens new pools and withdraws liquidity.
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
  gap: 8px;
}
.cauldron-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}
.cauldron-heading > div {
  display: grid;
  min-width: 0;
  gap: 2px;
}
.cauldron-heading .cauldron-icon-btn {
  width: 36px;
  height: 36px;
}
.cauldron-title {
  min-width: 0;
  margin: 0;
  font-size: 19px;
  line-height: 1.1;
  font-weight: 800;
  color: var(--text);
}
.cauldron-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cauldron-actions .cauldron-btn {
  width: 100%;
  min-width: 0;
  padding-inline: 10px;
}
.cauldron-updated {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  color: var(--text-faint);
  font-size: 10.5px;
  font-weight: 600;
}
.cauldron-updated::before {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-faint);
  content: '';
}
.cauldron-updated.is-checked::before {
  background: var(--success);
  box-shadow: 0 0 7px var(--success);
}
.cauldron-summary {
  align-items: stretch;
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.65fr);
  gap: 0;
  padding: 0;
  overflow: hidden;
}
.cauldron-summary > div {
  display: grid;
  align-content: center;
  gap: 2px;
  min-height: 82px;
  padding: 11px 13px;
}
.cauldron-summary-secondary {
  background: rgba(255, 255, 255, 0.018);
  border-left: 1px solid var(--border-soft);
}
.cauldron-summary-primary {
  border-left: 3px solid var(--accent);
}
.cauldron-summary-label {
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 700;
}
.cauldron-summary strong {
  color: var(--text);
  font-size: 18px;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}
.cauldron-summary-primary strong {
  font-size: 20px;
}
.cauldron-summary-primary strong > span {
  font-size: 13px;
}
.cauldron-summary-usd,
.cauldron-summary-secondary > span:last-child {
  color: var(--text-muted);
  font-size: 10.5px;
}
.cauldron-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 700;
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
  gap: 8px;
  padding: 10px 12px 12px;
}
.cauldron-card-top {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) max-content 12px;
  align-items: center;
  gap: 5px 10px;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.cauldron-chevron {
  grid-column: 4;
  grid-row: 1;
  color: var(--text-faint);
  transition: transform 0.2s ease;
}
.cauldron-chevron.is-open {
  transform: rotate(180deg);
}
.cauldron-pair {
  display: grid;
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  gap: 2px;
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
.cauldron-card-bottom {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding-top: 7px;
  border-top: 1px solid var(--border-soft);
}
.cauldron-pair-reserves {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
}
.cauldron-pair-reserves > span {
  min-width: 0;
  color: var(--text);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cauldron-position-count {
  color: var(--text-muted);
  font-size: 11px;
}
.cauldron-value {
  display: grid;
  grid-column: 3;
  grid-row: 1;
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
.cauldron-card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 5px;
  align-self: end;
}
.cauldron-action-icon {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.15s ease, border-color 0.15s ease;
}
.cauldron-action-icon-primary {
  border-color: transparent;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  color: #fff;
}
.cauldron-action-icon:hover {
  border-color: var(--accent);
  box-shadow: 0 0 12px var(--accent-glow);
}
.cauldron-action-icon:active {
  transform: translateY(1px);
}
.cauldron-position-list {
  display: grid;
  gap: 0;
  padding-top: 2px;
}
.cauldron-pool-detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(3, 34px);
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 5px 0;
  border-bottom: 1px solid var(--border-soft);
  background: transparent;
}
.cauldron-pool-detail:last-child {
  border-bottom: 0;
}
.cauldron-pool-detail-main {
  display: block;
  min-width: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.cauldron-pool-detail-value {
  display: grid;
  gap: 1px;
  overflow: hidden;
  color: var(--text);
  font-size: 10px;
  line-height: 1.15;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
}
.cauldron-pool-detail-value > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cauldron-pool-detail-actions {
  display: contents;
}
.cauldron-pool-detail-actions .cauldron-action-icon {
  width: 34px;
  height: 34px;
  flex-basis: 34px;
}
.cauldron-pool-detail-actions .cauldron-action-icon:first-of-type {
  grid-column: 2;
}
.cauldron-pool-detail-actions .cauldron-action-icon:nth-of-type(2) {
  grid-column: 3;
}
.cauldron-pool-detail-actions .cauldron-action-icon:nth-of-type(3) {
  grid-column: 4;
}
.cauldron-pool-detail-main {
  grid-column: 1;
  grid-row: 1;
}
.cauldron-pool-detail-actions .cauldron-action-icon {
  align-items: center;
  grid-row: 1;
}
.cauldron-copy-icon {
  background: transparent;
}

/* Total, empty, states */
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

@media (min-width: 560px) {
  .cauldron-head {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }
  .cauldron-actions {
    width: 320px;
  }
}

@media (max-width: 380px) {
  .cauldron-title {
    font-size: 16px;
  }
  .cauldron-updated {
    font-size: 9.5px;
  }
  .cauldron-summary {
    gap: 0;
    padding: 0;
  }
  .cauldron-summary > div {
    padding-inline: 10px;
  }
  .cauldron-summary-primary strong {
    font-size: 17px;
  }
  .cauldron-actions {
    gap: 6px;
  }
  .cauldron-actions .cauldron-btn {
    min-width: 0;
    padding: 0 7px;
    font-size: 11.5px;
  }
  .cauldron-card-top {
    grid-template-columns: 32px minmax(0, 1fr) max-content 10px;
    column-gap: 7px;
  }
  .cauldron-pair-reserves > span {
    font-size: 11px;
  }
  .cauldron-pool-detail {
    grid-template-columns: minmax(0, 1fr) repeat(3, 32px);
    gap: 4px;
  }
  .cauldron-pool-detail-actions .cauldron-action-icon {
    width: 32px;
    height: 32px;
    flex-basis: 32px;
  }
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
