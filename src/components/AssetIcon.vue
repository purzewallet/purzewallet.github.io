<script setup lang="ts">
// Round token / BCH icon with a coin fallback. The parent owns the "did this image
// fail" bookkeeping (IPFS gateway rotation etc.), so this only reports the error event.
defineProps<{
  uri?: string;
  alt: string;
  visible: boolean;
  size?: 'sm' | 'md' | 'lg';
}>();

const emit = defineEmits<{
  (event: 'icon-error', payload: Event): void;
}>();
</script>

<template>
  <span class="asset-icon" :class="`asset-icon-${size ?? 'md'}`" aria-hidden="true">
    <img
      v-if="visible && uri"
      :src="uri"
      :alt="alt"
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      @error="emit('icon-error', $event)"
    />
    <FontAwesomeIcon v-else :icon="['fas', 'coins']" />
  </span>
</template>

<style scoped>
.asset-icon {
  --size: 36px;
  width: var(--size);
  height: var(--size);
  flex: 0 0 var(--size);
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  overflow: hidden;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--border);
  font-size: calc(var(--size) * 0.42);
}

.asset-icon-sm {
  --size: 28px;
}

.asset-icon-lg {
  --size: 76px;
  border-width: 2px;
  box-shadow: 0 0 0 6px var(--accent-soft), 0 0 34px var(--accent-glow);
}

.asset-icon img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
</style>
