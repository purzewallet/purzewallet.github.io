<script setup lang="ts">
// The transactions of ONE trade or order. Never pass a whole grid's list here.
import { computed, ref } from 'vue';
import ExplorerLink from './ExplorerLink.vue';

const props = defineProps<{ txids: string[]; txUrl: (txid: string) => string; pending?: boolean }>();
const showAll = ref(false);
const unique = computed(() => [...new Set(props.txids)]);
const shown = computed(() => (showAll.value ? unique.value : unique.value.slice(0, 2)));
</script>

<template>
  <span v-if="!unique.length" class="tx-none">{{ pending ? '— Pending' : '— None' }}</span>
  <span v-else class="tx-list-col">
    <span v-for="(txid, index) in shown" :key="txid">
      <span v-if="unique.length > 1" class="tx-none">Transaction {{ index + 1 }}: </span>
      <ExplorerLink :txid="txid" :href="txUrl(txid)" />
    </span>
    <button v-if="unique.length > 2" type="button" class="tx-more" :aria-expanded="showAll" @click="showAll = !showAll">
      {{ showAll ? 'Show less' : `Show +${unique.length - 2} more` }}
    </button>
  </span>
</template>

<style scoped>
.tx-list-col { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; }
.tx-none { color: #9ca3af; }
.tx-more { min-height: 32px; padding: 0; border: 0; background: none; color: #c084fc; font: inherit; font-size: 12px; cursor: pointer; }
</style>
