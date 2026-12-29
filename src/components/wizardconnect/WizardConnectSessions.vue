<script setup lang="ts">
import { getDappByUrl, getDappOpenUrl } from '../../data/dapps';
import DappSessionActions from '../DappSessionActions.vue';
import { computed, ref } from 'vue';
import { hostOf } from '../../lib/wizardconnect/uri';
import type { ActivityEntry, WizardSession } from '../../stores/wizardconnectStore';

const props = defineProps<{
  sessions: WizardSession[];
  activity: ActivityEntry[];
  /** WizardConnect activity log is only offered while WizardConnect is the selected protocol. */
  showActivityLog?: boolean;
  walletNames: string[];
  activeWalletName: string;
}>();
const emit = defineEmits<{ (e: 'disconnect', id: string): void; (e: 'switch-wallet', session: WizardSession, name: string): void }>();
const showActivity = ref(false);
const canShowActivity = computed(() => props.showActivityLog !== false && props.activity.length > 0);
const when = (ts: number) => new Date(ts).toLocaleString();
</script>

<template>
  <div v-if="sessions.length > 0 || canShowActivity" class="wc-sessions">
    <ul v-if="sessions.length > 0" class="session-list">
      <li v-for="session in sessions" :key="`wiz-${session.id}`" class="wc-recent-row">
        <span class="session-row wc-recent-top">
        <span class="dapp-avatar" aria-hidden="true">
          <img v-if="session.dappIcon" :src="session.dappIcon" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
          <span v-else>{{ (session.dappName || '?').charAt(0).toUpperCase() }}</span>
        </span>
        <component
          :is="getDappOpenUrl(session.dappUrl, session.dappName) ? 'a' : 'span'"
          class="session-main session-link"
          :href="getDappOpenUrl(session.dappUrl, session.dappName) || undefined"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span class="session-name">{{ session.dappName }} <span class="chip chip-accent" title="WizardConnect" aria-label="WizardConnect session">WZ</span></span>
          <span class="session-host">{{ getDappByUrl(session.dappUrl) ? `${getDappByUrl(session.dappUrl)?.name} · ${hostOf(session.dappUrl)}` : hostOf(session.dappUrl) || 'Unknown dApp' }} · {{ when(session.connectedAt) }}</span>
          <span v-if="!getDappByUrl(session.dappUrl)" class="session-host" style="color: #fb923c">Only approve if you recognize this dApp</span>
          <span v-if="session.domainWarning" class="session-host is-mismatch">{{ session.domainWarning }}</span>
          <span v-if="session.status === 'inactive'" class="session-host">Reconnects when {{ session.walletName }} is active</span>
          <span v-if="session.error" class="session-host is-mismatch">{{ session.error }}</span>
        </component>
        <span class="status-pill" :class="session.status === 'connected' ? 'ok' : session.status === 'error' ? 'warn' : 'off'">
          {{ session.status === 'connected' ? 'Live' : session.status === 'connecting' ? 'Connecting' : session.status === 'error' ? 'Error' : 'Idle' }}
        </span>
        <button type="button" class="mini-btn" :aria-label="`Disconnect ${session.dappName}`" title="Disconnect" @click="emit('disconnect', session.id)">
          <FontAwesomeIcon :icon="['fas', 'xmark']" />
        </button>
        </span>
        <DappSessionActions
          :dapp-name="session.dappName"
          :url="getDappOpenUrl(session.dappUrl, session.dappName)"
          :wallet-names="walletNames"
          :active-wallet-name="activeWalletName"
          @switch-wallet="emit('switch-wallet', session, $event)"
        />
        <span class="wc-recent-hint">Connected with {{ session.walletName }}. To use another wallet here, switch, then connect again from the dApp.</span>
      </li>
    </ul>
    <button v-if="canShowActivity" type="button" class="btn btn-ghost btn-block" @click="showActivity = !showActivity">
      {{ showActivity ? 'Hide' : 'Show' }} WizardConnect activity
    </button>
    <ul v-if="showActivity && canShowActivity" class="scan-list">
      <li v-for="(entry, i) in activity.slice(0, 15)" :key="`act-${i}-${entry.at}`" class="scan-item">
        <div class="scan-item-line"><strong>{{ entry.dapp }}</strong> · {{ entry.kind }} · {{ when(entry.at) }}</div>
        <div class="scan-item-line">{{ entry.detail }}<template v-if="entry.txid"> · <span class="mono">{{ entry.txid.slice(0, 16) }}...</span></template></div>
      </li>
    </ul>
  </div>
</template>
