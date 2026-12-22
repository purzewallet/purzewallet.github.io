<script setup lang="ts">
// One scanned derivation path: a header, a three-tile summary (BCH / tokens / collectibles) and, on
// tap, a tidy list behind the token and collectible tiles - instead of one long run-on line.
import { computed, ref } from 'vue';

export interface ScanCardToken {
  key: string;
  name: string;
  amountText: string;
}

export interface ScanCardNft {
  key: string;
  name: string;
  count: number;
  mintingCount: number;
  mutableCount: number;
}

const props = defineProps<{
  label: string;
  address?: string;
  hasFunds: boolean;
  bchText: string;
  bchTicker: string;
  tokens: ScanCardToken[];
  nfts: ScanCardNft[];
  detectOnly?: boolean;
  isActiveAddress?: boolean;
  error?: string;
}>();

type Panel = 'tokens' | 'nfts';
const open = ref<Panel | null>(null);
const nftTotal = computed(() => props.nfts.reduce((sum, group) => sum + group.count, 0));
const hasMinting = computed(() => props.nfts.some((group) => group.mintingCount > 0));

function toggle(panel: Panel) {
  open.value = open.value === panel ? null : panel;
}
</script>

<template>
  <article class="sfc" :class="{ 'has-funds': hasFunds, 'is-empty': !hasFunds }">
    <header class="sfc-head">
      <h4 class="sfc-title">
        <FontAwesomeIcon :icon="['fas', 'code-branch']" aria-hidden="true" />
        <span>{{ label }}</span>
      </h4>
      <div class="sfc-flags">
        <span v-if="isActiveAddress" class="chip chip-accent">Active address</span>
        <span v-if="detectOnly" class="chip" title="Single detection-only key - not a switchable receive chain">Detect-only</span>
      </div>
    </header>
    <p class="sfc-address mono" :title="address">
      <FontAwesomeIcon :icon="['fas', 'key']" aria-hidden="true" />
      <span>{{ address || 'Unable to derive' }}</span>
    </p>

    <p v-if="error" class="sfc-error">{{ error }}</p>

    <div class="sfc-stats">
      <div class="sfc-stat" :class="{ 'is-zero': bchText === '0' }">
        <span class="sfc-stat-value">{{ bchText }}</span>
        <span class="sfc-stat-label"><FontAwesomeIcon :icon="['fas', 'wallet']" aria-hidden="true" />{{ bchTicker }}</span>
      </div>
      <button
        type="button"
        class="sfc-stat sfc-stat-btn"
        :class="{ 'is-zero': tokens.length === 0, 'is-open': open === 'tokens' }"
        :disabled="tokens.length === 0"
        :aria-expanded="open === 'tokens'"
        @click="toggle('tokens')"
      >
        <span class="sfc-stat-value">{{ tokens.length }}</span>
        <span class="sfc-stat-label"><FontAwesomeIcon :icon="['fas', 'coins']" aria-hidden="true" />{{ tokens.length === 1 ? 'Token' : 'Tokens' }}</span>
      </button>
      <button
        type="button"
        class="sfc-stat sfc-stat-btn"
        :class="{ 'is-zero': nfts.length === 0, 'is-open': open === 'nfts' }"
        :disabled="nfts.length === 0"
        :aria-expanded="open === 'nfts'"
        @click="toggle('nfts')"
      >
        <span class="sfc-stat-value">{{ nftTotal }}</span>
        <span class="sfc-stat-label"><FontAwesomeIcon :icon="['fas', 'cube']" aria-hidden="true" />{{ nftTotal === 1 ? 'Collectible' : 'Collectibles' }}</span>
      </button>
    </div>

    <ul v-if="open === 'tokens'" class="sfc-rows" aria-label="Tokens on this path">
      <li v-for="token in tokens" :key="token.key" class="sfc-row">
        <span class="sfc-row-name">{{ token.name }}</span>
        <span class="sfc-row-value mono">{{ token.amountText }}</span>
      </li>
    </ul>

    <ul v-if="open === 'nfts'" class="sfc-rows" aria-label="Collectibles on this path">
      <li v-for="group in nfts" :key="group.key" class="sfc-row">
        <span class="sfc-row-name">
          {{ group.name }}
          <span v-if="group.mintingCount > 0" class="chip chip-warn" title="Can create more NFTs of this collection">{{ group.mintingCount > 1 ? `${group.mintingCount} ` : '' }}minting</span>
          <span v-if="group.mutableCount > 0" class="chip">{{ group.mutableCount > 1 ? `${group.mutableCount} ` : '' }}mutable</span>
        </span>
        <span class="sfc-row-value mono">× {{ group.count }}</span>
      </li>
    </ul>

    <p v-if="hasMinting && open !== 'nfts'" class="sfc-note">Includes minting NFTs</p>

    <div v-if="$slots.actions" class="sfc-actions">
      <slot name="actions" />
    </div>
  </article>
</template>
