<script setup lang="ts">
// Approval dialog shown BEFORE anything connects. Never auto-approves.
import { computed } from 'vue';
import { WIZARD_PATHS, WIZARD_ACCOUNT_PATH } from '../../lib/wizardconnect/paths';
import { hostOf } from '../../lib/wizardconnect/uri';
import type { PendingConnect } from '../../stores/wizardconnectStore';

const props = defineProps<{
  pending: PendingConnect;
  busy: boolean;
  /** Account path the wallet is currently on, e.g. m/44'/145'/0'. */
  walletAccountPath: string;
  walletName: string;
}>();
const emit = defineEmits<{ (e: 'approve'): void; (e: 'reject'): void }>();

const parsed = computed(() => props.pending.parsed);
const dappName = computed(() => parsed.value.name || hostOf(parsed.value.url) || 'Unknown dApp');
const host = computed(() => hostOf(parsed.value.url) || 'Unknown origin');
const pathMismatch = computed(() => !!props.walletAccountPath && props.walletAccountPath !== WIZARD_ACCOUNT_PATH);
</script>

<template>
  <div class="sheet-body">
    <div class="session-row">
      <span class="dapp-avatar" aria-hidden="true">
        <img v-if="parsed.icon" :src="parsed.icon" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
        <span v-else>{{ dappName.charAt(0).toUpperCase() }}</span>
      </span>
      <span class="session-main">
        <span class="session-name">{{ dappName }}</span>
        <span class="session-host">{{ host }}</span>
      </span>
      <span class="chip chip-accent">WizardConnect</span>
    </div>

    <div class="info-row"><span class="info-label">Website</span><span class="info-value wrap">{{ parsed.url || 'Not provided in the link' }}</span></div>
    <div class="info-row"><span class="info-label">Relay</span><span class="info-value mono wrap">{{ parsed.relays[0] }}</span></div>
    <div class="info-row"><span class="info-label">Wallet</span><span class="info-value">{{ walletName }}</span></div>

    <p class="hint"><strong>This dApp will receive three extended public keys (xpubs):</strong></p>
    <ul class="scan-list">
      <li class="scan-item"><div class="scan-item-line"><strong>receive</strong> <span class="mono">{{ WIZARD_PATHS.receive }}</span></div></li>
      <li class="scan-item"><div class="scan-item-line"><strong>change</strong> <span class="mono">{{ WIZARD_PATHS.change }}</span></div></li>
      <li class="scan-item"><div class="scan-item-line"><strong>defi</strong> <span class="mono">{{ WIZARD_PATHS.defi }}</span></div></li>
    </ul>
    <p class="hint">This dApp can see your addresses and balances, but <strong>cannot move funds without your approval</strong>. Every transaction it asks you to sign is shown to you first.</p>

    <div v-if="pending.firstConnect" class="notice notice-warn" role="alert">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
      <span>Sharing xpubs lets this dApp see all your addresses on these paths. Only connect to dApps you trust.</span>
    </div>
    <div v-if="pathMismatch" class="notice notice-warn" role="note">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
      <span>WizardConnect always uses {{ WIZARD_ACCOUNT_PATH }}. This wallet's selected path is {{ walletAccountPath }}, so the dApp will not see the address shown on your Dashboard.</span>
    </div>
    <div v-for="warning in pending.warnings" :key="warning" class="notice notice-warn" role="note">
      <FontAwesomeIcon :icon="['fas', 'triangle-exclamation']" />
      <span>{{ warning }}</span>
    </div>

    <div class="button-pair">
      <button type="button" class="btn btn-danger" :disabled="busy" @click="emit('reject')">Reject</button>
      <button type="button" class="btn btn-primary" :disabled="busy" @click="emit('approve')">
        <FontAwesomeIcon :icon="['fas', 'plug']" /> {{ busy ? 'Connecting...' : 'Approve' }}
      </button>
    </div>
  </div>
</template>
