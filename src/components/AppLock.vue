<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { auth, biometricUnlock, checkPin, finishAuth, lock } from '../lib/appLock';

export interface LockJob { id: string; title: string; detail: string; status: string; note?: string }
// The theme colors are scoped to .app-shell, and this overlay is teleported outside it.
defineProps<{ jobs: LockJob[]; theme: string; mode: string }>();
const root = ref<HTMLElement>();
const pin = ref('');
const message = ref('');
const viewing = ref(false);
const busy = ref(false);
const shown = computed(() => lock.locked || !!auth.resolve);

function press(digit: string) {
  if (busy.value || pin.value.length >= 6) return;
  pin.value += digit;
  if (pin.value.length === 6) submit();
}
function typed(e: KeyboardEvent) {
  if (!shown.value || viewing.value) return;
  if (/^\d$/.test(e.key)) press(e.key);
  else if (e.key === 'Backspace') pin.value = pin.value.slice(0, -1);
}
function open() { finishAuth(true); lock.locked = false; reset(); last = Date.now(); }
function reset() { pin.value = message.value = ''; viewing.value = false; }
function cancel() { finishAuth(false); reset(); }
async function submit() {
  if (busy.value) return;
  busy.value = true;
  message.value = await checkPin(pin.value);
  pin.value = '';
  busy.value = false;
  if (!message.value) open();
}
async function biometric() { if (await biometricUnlock()) open(); else message.value = 'Not verified. Use your PIN.'; }

let last = Date.now();
function check() {
  if (lock.saved && !lock.locked && Date.now() - last > lock.saved.minutes * 60000) lock.locked = true;
}
// Check before counting the activity, so returning after a long break still locks.
function activity() { check(); last = Date.now(); }

// Everything outside the lock screen is unclickable and unfocusable while locked.
function guard() {
  for (const el of Array.from(document.body.children) as HTMLElement[]) {
    if (el !== root.value) el.inert = shown.value;
  }
}
const observer = new MutationObserver(guard);
watch(shown, () => nextTick(guard));
// If the app locks while a check is waiting, that request is dropped.
watch(() => lock.locked, (locked) => { if (locked) cancel(); });
const events = ['pointerdown', 'keydown'];
let timer = 0;
onMounted(() => {
  window.addEventListener('keydown', typed);
  events.forEach((e) => window.addEventListener(e, activity, true));
  document.addEventListener('visibilitychange', check);
  timer = window.setInterval(check, 15000);
  observer.observe(document.body, { childList: true });
  nextTick(guard);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', typed);
  events.forEach((e) => window.removeEventListener(e, activity, true));
  document.removeEventListener('visibilitychange', check);
  clearInterval(timer);
  observer.disconnect();
});
</script>

<template>
  <Teleport to="body">
    <div v-if="shown" ref="root" class="app-shell lock" :data-theme="theme" :data-mode="mode" role="dialog" aria-modal="true" aria-label="App locked">
      <div class="brand"><img src="/brand-icon.png?v=3" alt="" width="56" height="56" /><span class="word" role="img" aria-label="Purze"></span></div>
      <template v-if="viewing">
        <h2>Running jobs</h2>
        <p v-if="!jobs.length">No running grids or limit orders.</p>
        <article v-for="job in jobs" :key="job.id" class="card">
          <strong>{{ job.title }}</strong> <span>{{ job.status }}</span>
          <p>{{ job.detail }}</p>
          <p v-if="job.note">{{ job.note }}</p>
        </article>
        <button type="button" class="btn btn-primary wide" @click="viewing = false">Unlock to make changes</button>
      </template>
      <template v-else>
        <h2>{{ lock.locked ? 'Enter your PIN' : 'Confirm it is you' }}</h2>
        <div class="dots" :aria-label="`${pin.length} of 6 digits entered`"><i v-for="n in 6" :key="n" :class="{ on: n <= pin.length }"></i></div>
        <p class="msg" role="status">{{ message }}</p>
        <div class="pad">
          <button v-for="d in ['1', '2', '3', '4', '5', '6', '7', '8', '9']" :key="d" type="button" class="btn btn-ghost" @click="press(d)">{{ d }}</button>
          <span></span>
          <button type="button" class="btn btn-ghost" @click="press('0')">0</button>
          <button type="button" class="btn btn-ghost" aria-label="Delete digit" @click="pin = pin.slice(0, -1)">⌫</button>
        </div>
        <button v-if="lock.saved?.credentialId" type="button" class="btn btn-primary wide" @click="biometric">Use fingerprint or face</button>
        <button v-if="lock.locked" type="button" class="btn btn-ghost wide" @click="viewing = true">View job status</button>
        <button v-else type="button" class="btn btn-ghost wide" @click="cancel">Cancel</button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.lock { position: fixed; inset: 0; box-sizing: border-box; width: 100%; max-width: none; min-height: 0; margin: 0; z-index: 2147483647; overflow-y: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 32px 20px; color: var(--text); background: linear-gradient(var(--bg-glow-1), var(--bg-glow-3) 45%, var(--bg-base)); }
.brand { display: flex; align-items: center; gap: 12px; }
.word { width: 100px; height: 28px; background: var(--text); -webkit-mask: url('/purze-wordmark.svg?v=3') center / contain no-repeat; mask: url('/purze-wordmark.svg?v=3') center / contain no-repeat; }
h2 { margin: 8px 0 0; font-size: 20px; }
.dots { display: flex; gap: 16px; }
.dots i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--accent); }
.dots i.on { background: var(--accent); box-shadow: 0 0 10px var(--accent-glow); }
.msg { min-height: 20px; margin: 0; }
.pad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; width: 100%; max-width: 320px; }
.pad .btn { min-height: 56px; font-size: 22px; }
.wide { width: 100%; max-width: 320px; flex: none; }
article { width: 100%; max-width: 420px; padding: 12px; }
article p { margin: 4px 0 0; color: var(--text-muted); font-size: 13px; }
</style>
