<script setup lang="ts">
const props = defineProps<{
  dappName: string;
  url: string;
  walletNames: string[];
  activeWalletName: string;
}>();
const emit = defineEmits<{ (e: 'switch-wallet', name: string): void }>();

function onChange(event: Event) {
  const select = event.target as HTMLSelectElement;
  const name = select.value;
  // Keep showing the real active wallet until the switch actually happens.
  select.value = props.activeWalletName;
  if (name !== props.activeWalletName) emit('switch-wallet', name);
}
</script>

<template>
  <span class="wc-recent-actions">
    <label class="wc-recent-wallet">
      <span class="wc-recent-label">Wallet</span>
      <select class="wc-recent-select" :value="activeWalletName" :aria-label="`Switch wallet for ${dappName}`" @change="onChange">
        <option v-for="name in walletNames" :key="name" :value="name">{{ name }}{{ name === activeWalletName ? ' (active)' : '' }}</option>
      </select>
    </label>
    <a v-if="url" class="btn btn-ghost wc-recent-open" :href="url" target="_blank" rel="noopener noreferrer">Open</a>
  </span>
</template>
