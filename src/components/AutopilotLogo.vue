<script setup lang="ts">
// Purze Autopilot mark (paper plane inside an orbit ring, purple to mint). Display only.
// `engaged` adds a slow orbit and a soft pulse; both are plain CSS transform/opacity so they stay cheap on phones.
import { computed, useId } from 'vue';

const props = withDefaults(defineProps<{ size?: number; engaged?: boolean }>(), { size: 32, engaged: false });
const uid = useId();
const gradId = computed(() => `apl-grad-${uid}`);
// The dashed inner ring turns to mush under ~28px, so small sizes drop it and keep the mark crisp.
const showDetail = computed(() => props.size >= 28);
</script>

<template>
  <svg
    class="apl-logo"
    :class="{ 'is-engaged': engaged }"
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    role="img"
    aria-label="Purze Autopilot"
    focusable="false"
  >
    <defs>
      <linearGradient :id="gradId" gradientUnits="userSpaceOnUse" x1="6" y1="0" x2="58" y2="0">
        <stop offset="0" stop-color="#7c3aed" />
        <stop offset="1" stop-color="#00e5a0" />
      </linearGradient>
    </defs>
    <g :stroke="`url(#${gradId})`" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <rect x="6.5" y="6.5" width="51" height="51" rx="10" stroke-width="3" />
      <g class="apl-orbit">
        <path d="M48 23 A18.6 18.6 0 1 1 42 16.6" stroke-width="2.4" />
        <circle v-if="showDetail" cx="32" cy="32.2" r="14.2" stroke-width="1.1" stroke-dasharray="6 5" opacity="0.8" />
      </g>
    </g>
    <g class="apl-plane" :fill="`url(#${gradId})`" :stroke="`url(#${gradId})`" stroke-width="1" stroke-linejoin="round" stroke-linecap="round">
      <polygon points="18.4,29.6 47.8,16.6 43.8,20.7 26.7,33.5" />
      <polygon points="47.8,16.6 38.8,43.1 30.4,35.8 43.8,20.7" />
      <polygon points="30.4,35.8 33.1,38.6 27.6,43.6" />
      <line x1="26.2" y1="33.5" x2="27.4" y2="43.6" fill="none" />
    </g>
  </svg>
</template>

<style scoped>
.apl-logo {
  display: block;
  flex: none;
}

.apl-orbit {
  transform-box: fill-box;
  transform-origin: center;
}

.apl-logo.is-engaged .apl-orbit {
  animation: apl-orbit 9s linear infinite;
}

.apl-logo.is-engaged .apl-plane {
  animation: apl-pulse 2.6s ease-in-out infinite;
}

@keyframes apl-orbit {
  to { transform: rotate(360deg); }
}

@keyframes apl-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.72; }
}
</style>
