<script setup lang="ts">
// Full preview of a sign_transaction_request. The user must explicitly approve or reject.
import { formatSats, shortAddress, shortHex } from '../../lib/wizardconnect/format';
import type { PendingSign } from '../../stores/wizardconnectStore';

const props = defineProps<{
  pending: PendingSign;
  busy: boolean;
  error?: string;
  /** Optional token display name lookup (category hex -> "SYMBOL"). */
  tokenLabel?: (category: string) => string;
}>();
const emit = defineEmits<{ (e: 'approve'): void; (e: 'reject'): void }>();

const label = (category: string) => props.tokenLabel?.(category) || `token ${shortHex(category, 6, 4)}`;
</script>

<template>
  <div class="sheet-body">
    <div class="info-row"><span class="info-label">dApp</span><span class="info-value">{{ pending.dappName }}</span></div>
    <div class="info-row"><span class="info-label">Request</span><span class="info-value"><span class="method-pill">sign_transaction_request</span></span></div>
    <p v-if="pending.preview.userPrompt" class="hint">“{{ pending.preview.userPrompt }}”</p>

    <p class="hint"><strong>Inputs</strong> ({{ pending.preview.inputs.length }})</p>
    <ul class="scan-list">
      <li v-for="input in pending.preview.inputs" :key="`in-${input.index}`" class="scan-item">
        <div class="scan-item-line">
          <strong>{{ input.pathLabel ?? `Input ${input.index}: not signed by this wallet` }}</strong>
          <span v-if="input.isContract" class="chip"> contract</span>
        </div>
        <div class="scan-item-line">
          {{ formatSats(input.valueSats) }} BCH<template v-if="input.token"> · {{ input.token.amount }} {{ label(input.token.category) }}<template v-if="input.token.nft"> · NFT ({{ input.token.nft.capability }})</template></template>
        </div>
        <div v-if="input.fullPath" class="scan-item-line mono">{{ input.fullPath }}</div>
      </li>
    </ul>

    <p class="hint"><strong>Outputs</strong> ({{ pending.preview.outputs.length }})</p>
    <ul class="scan-list">
      <li v-for="output in pending.preview.outputs" :key="`out-${output.index}`" class="scan-item">
        <div class="scan-item-line mono" :title="output.address">{{ shortAddress(output.address) }}</div>
        <div class="scan-item-line">
          {{ formatSats(output.valueSats) }} BCH<template v-if="output.token"> · {{ output.token.amount }} {{ label(output.token.category) }}<template v-if="output.token.nft"> · NFT ({{ output.token.nft.capability }})</template></template>
        </div>
      </li>
    </ul>

    <div class="info-row"><span class="info-label">Network fee</span><span class="info-value">{{ formatSats(pending.preview.feeSats) }} BCH</span></div>
    <div class="info-row"><span class="info-label">Broadcast</span><span class="info-value">{{ pending.preview.broadcast ? 'Purze will broadcast this transaction' : 'The dApp broadcasts it' }}</span></div>
    <p v-if="error" class="nostr-error" role="alert">{{ error }}</p>

    <div class="button-pair">
      <button type="button" class="btn btn-danger" :disabled="busy" @click="emit('reject')">Reject</button>
      <button type="button" class="btn btn-primary" :disabled="busy" @click="emit('approve')">
        <FontAwesomeIcon :icon="['fas', 'plug']" /> {{ busy ? 'Signing...' : 'Approve' }}
      </button>
    </div>
  </div>
</template>
