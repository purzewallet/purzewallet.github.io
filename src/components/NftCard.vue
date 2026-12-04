<script setup lang="ts">
// One NFT tile. Its metadata (and therefore its image) is only requested once the tile scrolls near
// the screen, so a collapsed or off-screen collection costs no data.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import NftImage from './NftImage.vue';
import { CAPABILITY_INFO, fallbackNftName, imageUriCandidates, type NftHolding, type NftMetadata } from '../lib/nft/nftUtils';

const props = defineProps<{
  holding: NftHolding;
  load: (holding: NftHolding) => Promise<NftMetadata | null>;
  fallbackImage?: string;
}>();

const emit = defineEmits<{ (event: 'open', holding: NftHolding): void }>();

const root = ref<HTMLElement | null>(null);
const meta = ref<NftMetadata | null>(null);
const isLoading = ref(true);
let observer: IntersectionObserver | null = null;
let gone = false;

async function fetchMeta() {
  try {
    const result = await props.load(props.holding);
    if (!gone) meta.value = result;
  } finally {
    if (!gone) isLoading.value = false;
  }
}

onMounted(() => {
  if (!root.value || typeof IntersectionObserver === 'undefined') {
    void fetchMeta();
    return;
  }
  observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer?.disconnect();
    observer = null;
    void fetchMeta();
  }, { rootMargin: '200px' });
  observer.observe(root.value);
});

onBeforeUnmount(() => {
  gone = true;
  observer?.disconnect();
});

const sources = computed(() => imageUriCandidates(meta.value?.imageUri, meta.value?.collection?.imageUri, props.fallbackImage));
const displayName = computed(() => meta.value?.name ?? fallbackNftName(props.holding));
const hasAttached = computed(() => props.holding.tokenAmount > 0n);
</script>

<template>
  <button ref="root" type="button" class="nft-card" :aria-label="`Open ${displayName}`" @click="emit('open', holding)">
    <span class="nft-card-art">
      <NftImage :sources="sources" :label="displayName" :seed="holding.category" :pending="isLoading" />
    </span>
    <span class="nft-card-name" :title="displayName">{{ displayName }}</span>
    <span class="nft-card-tags">
      <span class="nft-pill" :class="`cap-${holding.capability}`">{{ CAPABILITY_INFO[holding.capability].label }}</span>
      <span v-if="hasAttached" class="nft-pill cap-attached" title="Carries fungible tokens of the same collection">+ tokens</span>
    </span>
  </button>
</template>

<style scoped>
.nft-card {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.nft-card-art {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: calc(var(--radius-sm) - 2px);
  background: var(--field-bg);
}

.nft-card-art > * {
  width: 100%;
  height: 100%;
}

.nft-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.nft-pill.cap-attached {
  background: var(--success-bg);
  color: var(--success);
}

.nft-card-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 700;
}

.nft-pill {
  justify-self: start;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
}

.nft-pill.cap-minting {
  background: var(--warning-bg);
  color: var(--warning);
}
</style>
