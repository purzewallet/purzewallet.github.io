<script setup lang="ts">
import { onMounted, ref } from 'vue';
import UiSelect from './UiSelect.vue';
import { biometricSupported, checkPin, disableLock, enableBiometric, forgetBiometric, lock, lockNow, setMinutes, setPin } from '../lib/appLock';

const current = ref('');
const next = ref('');
const again = ref('');
const message = ref('');
const canBio = ref(false);
const editing = ref(false);
const idleOptions = [1, 5, 15, 30].map((m) => ({ value: String(m), label: `${m} min` }));
onMounted(async () => { canBio.value = await biometricSupported().catch(() => false); });

async function verified() {
  if (!lock.saved) return true;
  message.value = await checkPin(current.value);
  return !message.value;
}
async function run(action: 'save' | 'off' | 'bio') {
  try {
    if (action === 'save' && (!/^\d{6}$/.test(next.value) || next.value !== again.value)) { message.value = 'Enter the same 6 digits twice.'; return; }
    if (!(await verified())) return;
    if (action === 'save') await setPin(next.value);
    else if (action === 'off') disableLock();
    else if (lock.saved?.credentialId) forgetBiometric();
    else await enableBiometric();
    message.value = 'Done.';
    current.value = next.value = again.value = '';
    editing.value = false;
  } catch { message.value = 'That did not work on this device.'; }
}
</script>

<template>
  <h2 class="section-title">App lock</h2>
  <section class="card group-card has-menu" aria-label="App lock">
    <button type="button" class="setting-row" :aria-expanded="editing" @click="editing = !editing">
      <span class="setting-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
      <span class="setting-main"><span class="setting-title">{{ lock.saved ? 'Change PIN' : 'Turn on PIN lock' }}</span><span class="setting-sub">{{ lock.saved ? 'Lock is on' : '6 digits, asked when you come back' }}</span></span>
      <span aria-hidden="true">{{ editing ? '▴' : '▾' }}</span>
    </button>
    <div v-if="editing || lock.saved" class="pane">
      <p v-if="!lock.saved" class="hint hint-warn">Back up your recovery phrase first. A forgotten PIN can only be cleared by deleting this site's data, which also deletes your wallets.</p>
      <div v-if="lock.saved" class="field"><label for="pin-now">Current PIN, needed for any change</label><input id="pin-now" v-model="current" type="password" inputmode="numeric" maxlength="6" autocomplete="off" /></div>
      <template v-if="editing">
        <div class="field"><label for="pin-new">New 6-digit PIN</label><input id="pin-new" v-model="next" type="password" inputmode="numeric" maxlength="6" autocomplete="off" /></div>
        <div class="field"><label for="pin-again">Repeat new PIN</label><input id="pin-again" v-model="again" type="password" inputmode="numeric" maxlength="6" autocomplete="off" /></div>
        <button type="button" class="btn btn-primary btn-block" @click="run('save')">Save PIN</button>
      </template>
      <p v-if="message" class="hint" role="status">{{ message }}</p>
    </div>
    <template v-if="lock.saved">
      <div v-if="canBio" class="setting-row is-static">
        <span class="setting-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 11a7 7 0 0 1 14 0v3M9 20c1-2 1-5 1-9a2 2 0 0 1 4 0c0 5 0 7-1 10M5 15v2"/></svg></span>
        <span class="setting-main"><span class="setting-title">Fingerprint or face</span><span class="setting-sub">Unlock with one touch</span></span>
        <label class="toggle"><input class="toggle-input" type="checkbox" role="switch" :checked="!!lock.saved.credentialId" @click.prevent="run('bio')" /><span class="toggle-track" aria-hidden="true"></span><span class="sr-only">Fingerprint or face</span></label>
      </div>
      <div class="setting-row is-static">
        <span class="setting-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg></span>
        <span class="setting-main"><span class="setting-title">Lock after idle</span></span>
        <UiSelect class="compact-select idle" id="lock-idle" :model-value="String(lock.saved.minutes)" :options="idleOptions" @update:modelValue="(v: string) => setMinutes(Number(v))" />
      </div>
      <div class="pane actions">
        <button type="button" class="btn btn-primary" @click="lockNow">Lock now</button>
        <button type="button" class="btn btn-danger" @click="run('off')">Turn off lock</button>
      </div>
    </template>
    <p class="hint note">Protects against casual access. It does not encrypt your wallet.</p>
  </section>
</template>

<style scoped>
.pane { display: grid; gap: 10px; padding: 12px 14px; }
.actions { grid-template-columns: 1fr 1fr; }
.idle { width: 110px; }
.note { margin: 0; padding: 0 14px 12px; }
</style>
