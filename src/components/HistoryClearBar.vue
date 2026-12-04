<script setup lang="ts">
// Slim "clear history" row for Limit orders & grids. It only offers what there is to delete: cancelled,
// finished (filled orders / completed grids) and, when both exist, everything. The parent asks for
// confirmation and does the deleting; running orders and grids are never part of this.
export type HistoryClearScope = 'cancelled' | 'finished' | 'all';

defineProps<{ cancelled: number; finished: number }>();
defineEmits<{ clear: [scope: HistoryClearScope] }>();
</script>

<template>
  <div v-if="cancelled + finished > 0" class="history-clear-bar">
    <span class="history-clear-label">Clear history</span>
    <div class="history-clear-actions">
      <button v-if="cancelled > 0" type="button" class="history-clear-btn" @click="$emit('clear', 'cancelled')">Cancelled <b>{{ cancelled }}</b></button>
      <button v-if="finished > 0" type="button" class="history-clear-btn" @click="$emit('clear', 'finished')">Finished <b>{{ finished }}</b></button>
      <button v-if="cancelled > 0 && finished > 0" type="button" class="history-clear-btn history-clear-all" @click="$emit('clear', 'all')">All <b>{{ cancelled + finished }}</b></button>
    </div>
  </div>
</template>
