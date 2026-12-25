<script setup lang="ts">
import { ref } from 'vue';
import { useVerifiedTokens } from '../lib/verified';
defineProps<{ category: string; compact?: boolean }>();
const expanded = ref(false);
const ids = useVerifiedTokens();
</script>

<template>
  <span v-if="compact && ids && category" class="vmark" :class="{ warn: !ids.has(category) }" role="img"
    :aria-label="ids.has(category) ? 'Verified' : 'Unverified'"
    :title="ids.has(category) ? 'Verified: listed in the token registry. Not a safety review.' : 'Unverified - known only via BCMR'"
    @click.stop="expanded = !expanded">
    {{ ids.has(category) ? '✓' : '⚠️' }}<template v-if="expanded"> {{ ids.has(category) ? 'Verified' : 'Unverified' }}</template>
  </span>
  <span v-else-if="ids && category" class="vbadge" :class="{ warn: !ids.has(category) }"
    :title="ids.has(category) ? 'Listed in the token registry. Not a safety review.' : 'Unverified - known only via BCMR'">
    {{ ids.has(category) ? '✓ Verified' : '⚠️ Unverified' }}
  </span>
</template>

<style scoped>
.vbadge { display: block; font-size: 12px; font-weight: 600; color: #a855f7; }
.vbadge.warn { color: #d97706; }
.vmark { flex: 0 0 auto; font-size: 12px; line-height: 1; padding: 2px; font-weight: 700; color: #a855f7; }
.vmark.warn { color: #f59e0b; }
</style>
