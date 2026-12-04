<script setup lang="ts">
// Explanatory text that stays hidden behind a small "i" button until the person taps it. Used the same way in
// Simple and Advanced mode so screens stay clean. Tap, not hover, so it works on phones. Tapping again closes it.
import { ref } from 'vue';

defineOptions({ inheritAttrs: false });
defineProps<{ title?: string }>();
const open = ref(false);
</script>

<template>
  <span class="info-hint">
    <button type="button" class="info-hint-btn" :aria-expanded="open" :aria-label="title || 'More info'" @click="open = !open">
      <span class="info-hint-icon" aria-hidden="true">i</span>
      <span v-if="title" class="info-hint-title">{{ title }}</span>
    </button>
    <span v-if="open" class="info-hint-text" role="note"><slot /></span>
  </span>
</template>
