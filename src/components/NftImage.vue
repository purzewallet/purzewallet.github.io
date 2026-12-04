<script setup lang="ts">
// A picture that never ends up broken. It tries each address in `sources` in turn (a failed load, an
// image that decodes to nothing, or one that takes too long all count as a failure), and when every
// address has failed it shows a generated placeholder with the NFT's initials instead of a broken-image icon.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { nameInitials, seedHue } from '../lib/nft/nftUtils';

const props = defineProps<{
  sources: string[];
  /** Used for the placeholder's initials and the image's accessible name. */
  label: string;
  /** Any stable string; gives each collection its own placeholder colour. */
  seed: string;
  fit?: 'cover' | 'contain';
  round?: boolean;
  lazy?: boolean;
  /** True while the address list is still being looked up: shows the loading shimmer, not the placeholder. */
  pending?: boolean;
}>();

const emit = defineEmits<{ (event: 'resolved', uri: string | null): void }>();

const LOAD_TIMEOUT_MS = 12_000;
const index = ref(0);
const loaded = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

const current = computed(() => props.sources[index.value]);
const failed = computed(() => !current.value && !props.pending);
const hue = computed(() => seedHue(props.seed));
const initials = computed(() => nameInitials(props.label));

function clearTimer() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

function arm() {
  clearTimer();
  if (!current.value || loaded.value) return;
  timer = setTimeout(next, LOAD_TIMEOUT_MS);
}

function next() {
  clearTimer();
  loaded.value = false;
  index.value += 1;
  if (!current.value) emit('resolved', null);
  else arm();
}

function onLoad(event: Event) {
  const img = event.target as HTMLImageElement;
  // Some broken files "load" but have no picture in them.
  if (img.naturalWidth === 0 && !current.value?.startsWith('data:image/svg')) {
    next();
    return;
  }
  clearTimer();
  loaded.value = true;
  emit('resolved', current.value ?? null);
}

watch(() => props.sources.join('\n'), () => {
  index.value = 0;
  loaded.value = false;
  arm();
}, { immediate: true });

onBeforeUnmount(clearTimer);
</script>

<template>
  <span class="nft-img" :class="{ 'is-round': round, 'is-loading': props.pending || (!failed && !loaded) }" role="img" :aria-label="label">
    <img
      v-if="current"
      :key="current"
      :src="current"
      alt=""
      :loading="lazy === false ? 'eager' : 'lazy'"
      decoding="async"
      referrerpolicy="no-referrer"
      :style="{ objectFit: fit ?? 'cover', opacity: loaded ? 1 : 0 }"
      @load="onLoad"
      @error="next"
    />
    <span v-if="failed" class="nft-img-fallback" :style="{ '--hue': hue }" aria-hidden="true">
      <svg viewBox="0 0 24 24" class="nft-img-glyph"><path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 2v7.6l3.5-3.6 3 3 4-5 3.5 4.4V7H5Zm11.5 2.2a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z" fill="currentColor" /></svg>
      <span class="nft-img-initials">{{ initials }}</span>
    </span>
  </span>
</template>

<style scoped>
.nft-img {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--field-bg);
}

.nft-img.is-round {
  border-radius: 50%;
}

.nft-img img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transition: opacity 0.2s ease;
}

.nft-img.is-loading::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 20%, var(--surface-hover) 50%, transparent 80%);
  background-size: 200% 100%;
  animation: nft-img-shimmer 1.4s linear infinite;
}

.nft-img-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 2px;
  background: linear-gradient(145deg, hsl(var(--hue) 45% 30%), hsl(calc(var(--hue) + 40) 50% 20%));
  color: hsl(var(--hue) 80% 88%);
}

.nft-img-glyph {
  width: 34%;
  max-width: 44px;
  opacity: 0.55;
}

.nft-img-initials {
  font-size: clamp(10px, 22%, 22px);
  font-weight: 800;
  letter-spacing: 0.06em;
}

@keyframes nft-img-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .nft-img.is-loading::before { animation: none; }
}
</style>
