<script setup lang="ts">
import { computed, ref } from 'vue';
import UiSelect from './UiSelect.vue';
import { BUILT_IN, normalizeServer, readPrefs, savePrefs, testServer, type ElectrumNet } from '../lib/electrumServers';

const props = defineProps<{ network: ElectrumNet }>();
const prefs = ref(readPrefs(props.network));
const servers = computed(() => [...BUILT_IN[props.network], ...prefs.value.custom]);
const options = computed(() => servers.value.map((url) => ({ value: url, label: url.replace('wss://', '') })));
const draft = ref('');
const message = ref('');
const messageKind = ref<'info' | 'success' | 'error'>('info');
const changed = ref(false);
const testing = ref(false);
const label = (url: string) => url.replace('wss://', '');
const reload = () => window.location.reload();

function pick(url: string) {
  prefs.value.selected = url;
  message.value = '';
  messageKind.value = 'info';
  save();
}

function save() {
  if (savePrefs(props.network, prefs.value)) changed.value = true;
  else {
    messageKind.value = 'error';
    message.value = 'Could not save in this browser.';
  }
}
function add() {
  const url = normalizeServer(draft.value);
  if (!url) {
    messageKind.value = 'error';
    message.value = 'Enter a server like host.example.com:50004.';
    return;
  }
  if (!servers.value.includes(url)) prefs.value.custom.push(url);
  prefs.value.selected = url;
  draft.value = message.value = '';
  messageKind.value = 'info';
  save();
}
function remove() {
  prefs.value.custom = prefs.value.custom.filter((u) => u !== prefs.value.selected);
  prefs.value.selected = BUILT_IN[props.network][0];
  message.value = '';
  save();
}
async function test() {
  const url = prefs.value.selected;
  testing.value = true;
  messageKind.value = 'info';
  message.value = `Testing ${label(url)}…`;
  try {
    message.value = `${label(url)} is online. Last block ${(await testServer(url)).toLocaleString()}.`;
    messageKind.value = 'success';
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Connection failed';
    message.value = `${label(url)}: ${reason}. Check that it is reachable over WSS${prefs.value.auto ? '; other servers may still be tried automatically.' : '; automatic switching is off.'}`;
    messageKind.value = 'error';
  } finally {
    testing.value = false;
  }
}
</script>

<template>
  <h2 class="section-title">Electrum server</h2>
  <section class="card group-card has-menu" aria-label="Electrum server">
    <div class="pane">
      <UiSelect class="compact-select" id="electrum-select" :model-value="prefs.selected" :options="options" @update:modelValue="pick" />
      <div class="line">
        <div class="field"><input v-model="draft" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="host:port" aria-label="New server" @keyup.enter="add" /></div>
        <button type="button" class="btn btn-ghost" @click="add">Add</button>
      </div>
    </div>
    <div class="setting-row is-static">
      <span class="setting-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4"/></svg></span>
      <span class="setting-main"><span class="setting-title">Switch automatically</span><span class="setting-sub">If the connection fails</span></span>
      <label class="toggle"><input class="toggle-input" type="checkbox" role="switch" v-model="prefs.auto" @change="save" /><span class="toggle-track" aria-hidden="true"></span><span class="sr-only">Switch servers automatically</span></label>
    </div>
    <div class="pane">
      <button type="button" class="btn btn-ghost btn-block" :disabled="testing" @click="test">{{ testing ? 'Testing connection…' : 'Test connection' }}</button>
      <button v-if="prefs.custom.includes(prefs.selected)" type="button" class="btn btn-danger btn-block" @click="remove">Remove server</button>
      <p v-if="message" class="hint" :class="{ 'hint-warn': messageKind === 'error' }" :role="messageKind === 'error' ? 'alert' : 'status'">{{ message }}</p>
      <button v-if="changed" type="button" class="btn btn-primary btn-block" @click="reload">Reload to apply</button>
    </div>
  </section>
</template>

<style scoped>
.pane { display: grid; gap: 10px; padding: 12px 14px; }
.line { display: flex; gap: 10px; align-items: center; }
.line .field { flex: 1; min-width: 0; }
</style>
