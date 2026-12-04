<script setup lang="ts">
const emit = defineEmits<{ (e: 'close'): void }>();
</script>

<template>
  <div class="sheet-overlay sheet-overlay-high" @click.self="emit('close')">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="What is WizardConnect?">
      <div class="sheet-head">
        <div><h2 class="sheet-title">What is WizardConnect?</h2></div>
        <button type="button" class="sheet-close" aria-label="Close" @click="emit('close')"><FontAwesomeIcon :icon="['fas', 'xmark']" /></button>
      </div>
      <div class="sheet-body">
        <ul class="scan-list">
          <li class="scan-item"><div class="scan-item-line"><strong>BCH-native and HD-aware.</strong> The dApp gets extended public keys for your receive, change and DeFi paths, so it can find all your addresses, balances and contracts.</div></li>
          <li class="scan-item"><div class="scan-item-line"><strong>WalletConnect shares one address.</strong> That is fine for simple dApps, but DeFi apps like Cauldron keep funds on several addresses and need more than one.</div></li>
          <li class="scan-item"><div class="scan-item-line"><strong>You stay in control.</strong> Keys never leave Purze. Every transaction is shown to you and needs your approval. WizardConnect signs transactions only - use WalletConnect for message signing.</div></li>
        </ul>
        <button type="button" class="btn btn-primary btn-block" @click="emit('close')">Got it</button>
      </div>
    </div>
  </div>
</template>
