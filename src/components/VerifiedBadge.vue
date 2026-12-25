<script setup lang="ts">
import { useVerifiedTokens } from '../lib/verified';
defineProps<{ category: string }>();
const ids = useVerifiedTokens();
</script>

<template>
  <span v-if="ids && category" class="vbadge" :class="{ warn: !ids.has(category) }"
    :title="ids.has(category) ? 'Listed in the token registry. Not a safety review.' : 'Unverified - known only via BCMR'">
    {{ ids.has(category) ? '✓ Verified' : '⚠️ Unverified' }}
  </span>
</template>

<style scoped>
.vbadge { display: block; font-size: 12px; font-weight: 600; color: #a855f7; }
.vbadge.warn { color: #d97706; }
</style>
