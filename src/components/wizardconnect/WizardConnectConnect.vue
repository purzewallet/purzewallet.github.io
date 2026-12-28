<script setup lang="ts">
// Protocol selector + WizardConnect pairing input. WalletConnect's own pairing field stays in
// App.vue untouched; this component renders only the selector and the WizardConnect side.
import { onBeforeUnmount, ref } from 'vue';
import InfoHint from '../InfoHint.vue';
import { detectQrVideoFrame, nativeQrDetector, type BarcodeDetectorLike } from '../../lib/qrVideo';

export type ConnectProtocol = 'walletconnect' | 'wizardconnect';

const props = defineProps<{
  modelValue: ConnectProtocol;
  wizardEnabled: boolean;
  /** Set when opened from Cauldron's "Open in Cauldron". */
  cauldronHint: boolean;
  disabled: boolean;
  uri: string;
  /** Specific pairing error (from the URI parser), shown inline under the field. */
  error?: string;
  /** Set when a valid link was found on the clipboard and pre-filled for review. */
  clipboardFilled?: boolean;
  /** Simple mode: WizardConnect only, so the protocol selector is not shown. */
  hideProtocolSelector?: boolean;
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: ConnectProtocol): void;
  (e: 'update:uri', value: string): void;
  (e: 'pair'): void;
  (e: 'paste'): void;
  (e: 'help'): void;
}>();

const inputEl = ref<HTMLInputElement | null>(null);
function focusInput() {
  if (manualEl.value) manualEl.value.open = true;
  const el = inputEl.value;
  if (!el) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
  return true;
}
const manualEl = ref<HTMLDetailsElement | null>(null);
function openManual() { if (manualEl.value) manualEl.value.open = true; }
defineExpose({ focusInput, openManual });

const scanning = ref(false);
const scanError = ref('');
const videoEl = ref<HTMLVideoElement | null>(null);
let stream: MediaStream | null = null;
let raf = 0;
const canvas = document.createElement('canvas');
let lastFallbackScanAt = 0;

const canScan = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

async function startScan() {
  scanError.value = '';
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    scanning.value = true;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const video = videoEl.value;
    if (!video) return stopScan();
    video.srcObject = stream;
    await video.play();
    const detector: BarcodeDetectorLike | null = nativeQrDetector();
    const tick = async () => {
      if (!scanning.value) return;
      if (!detector && Date.now() - lastFallbackScanAt < 120) {
        raf = requestAnimationFrame(tick);
        return;
      }
      if (!detector) lastFallbackScanAt = Date.now();
      try {
        const value = await detectQrVideoFrame(video, canvas, detector);
        if (value) {
          stopScan();
          emit('update:uri', value);
          emit('pair');
          return;
        }
      } catch {
        // Keep scanning.
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  } catch (error) {
    stopScan();
    scanError.value = error instanceof Error && error.name === 'NotAllowedError'
      ? 'Camera permission was denied. Allow camera access in Safari settings and try again.'
      : error instanceof Error
        ? error.message
        : 'Camera not available';
  }
}

function stopScan() {
  scanning.value = false;
  cancelAnimationFrame(raf);
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}

onBeforeUnmount(stopScan);
</script>

<template>
  <div class="wc-connect-section">
    <h3 class="wc-section-title">Connect a dApp</h3>
    <div v-if="!hideProtocolSelector" class="seg seg-wide" role="tablist" aria-label="Connection protocol">
      <button type="button" role="tab" class="seg-btn" :class="{ active: modelValue === 'walletconnect' }" :aria-selected="modelValue === 'walletconnect'" @click="emit('update:modelValue', 'walletconnect')">
        WalletConnect <span class="proto-badge">WC</span>
      </button>
      <button v-if="wizardEnabled" type="button" role="tab" class="seg-btn" :class="{ active: modelValue === 'wizardconnect' }" :aria-selected="modelValue === 'wizardconnect'" @click="emit('update:modelValue', 'wizardconnect')">
        WizardConnect <span class="proto-badge">WZ</span>
      </button>
    </div>
    <InfoHint class="hint" :title="modelValue === 'wizardconnect' && wizardEnabled ? 'About WizardConnect' : 'About WalletConnect'">
      <template v-if="modelValue === 'wizardconnect' && wizardEnabled">BCH-native and HD-aware. For Cauldron, DeFi and multi-address dApps. Transaction signing only.</template>
      <template v-else>Universal. One address. Message and transaction signing.</template>
    </InfoHint>
    <slot />
    <p v-if="wizardEnabled && modelValue === 'walletconnect'" class="hint wz-recommend">
      <span class="chip chip-accent">Recommended for Cauldron / DeFi</span>
      <button type="button" class="btn btn-small btn-ghost" @click="emit('update:modelValue', 'wizardconnect')">Use WizardConnect</button>
    </p>

    <details v-if="modelValue === 'wizardconnect' && wizardEnabled" ref="manualEl" :open="!!uri || !!error || undefined">
      <summary>Can't find your dApp? Connect manually</summary>
      <p class="wc-connect-instruction" role="status">
        <FontAwesomeIcon :icon="['fas', 'plug']" />
        <span>{{ cauldronHint ? 'In Cauldron, choose WizardConnect and copy the connection link.' : 'In the dApp, choose WizardConnect and copy its connection link.' }}</span>
      </p>
      <label for="wiz-uri-input" class="field-label">WizardConnect URI</label>
      <div class="wc-pair-row">
        <input id="wiz-uri-input" ref="inputEl" :value="uri" placeholder="Paste a dApp connection link" inputmode="url" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" :aria-invalid="!!error" @input="emit('update:uri', ($event.target as HTMLInputElement).value)" @keydown.enter.prevent="emit('pair')" />
        <button type="button" class="btn btn-ghost wc-paste-btn" @click="emit('paste')">Paste</button>
        <button type="button" class="btn btn-primary" :disabled="disabled || !/^wiz/i.test(uri.trim())" @click="emit('pair')">Connect</button>
      </div>
      <p v-if="clipboardFilled && !error" class="hint" role="status">Connection link found on the clipboard. Review it, then tap Connect.</p>
      <p v-if="error" class="nostr-error" role="alert">{{ error }}</p>
      <p class="wc-approval-note"><FontAwesomeIcon :icon="['fas', 'shield-halved']" aria-hidden="true" /> Connecting does not move funds. Every transaction requires your approval.</p>
      <div class="wc-connect-actions">
        <button v-if="canScan && !scanning" type="button" class="btn btn-ghost" :disabled="disabled" @click="startScan">Scan QR</button>
        <button v-if="scanning" type="button" class="btn btn-ghost" @click="stopScan">Stop scanning</button>
        <button type="button" class="btn btn-ghost" aria-label="Learn about WizardConnect" title="Learn about WizardConnect" @click="emit('help')"><FontAwesomeIcon :icon="['fas', 'circle-info']" /> Learn more</button>
      </div>
      <video v-show="scanning" ref="videoEl" class="wiz-scan-video" playsinline muted></video>
      <p v-if="scanError" class="nostr-error" role="alert">{{ scanError }}</p>
      <p v-if="disabled" class="hint">Select an HD wallet before pairing.</p>
    </details>
  </div>
</template>

<style scoped>
.wz-recommend { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.wiz-scan-video { width: 100%; max-height: 240px; border-radius: var(--radius-sm); background: var(--surface-hover); object-fit: cover; }
.wc-connect-actions { display: flex; gap: 8px; }
.wc-connect-actions .btn { flex: 1; min-width: 0; padding-left: 8px; padding-right: 8px; font-size: 12px; white-space: nowrap; }
.proto-badge { margin-left: 4px; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 800; letter-spacing: 0.04em; background: var(--surface-hover); color: var(--text-muted); }
.seg-btn.active .proto-badge { background: rgba(255, 255, 255, 0.22); color: inherit; }
</style>
