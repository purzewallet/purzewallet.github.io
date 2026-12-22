<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { detectQrVideoFrame, nativeQrDetector, type BarcodeDetectorLike } from '../lib/qrVideo';

const emit = defineEmits<{
  scan: [rawValue: string];
  close: [];
}>();

const video = ref<HTMLVideoElement | null>(null);
const error = ref('');
const starting = ref(true);
let stream: MediaStream | null = null;
let frame: number | null = null;
let disposed = false;
const canvas = document.createElement('canvas');
let lastFallbackScanAt = 0;

function stop() {
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  if (video.value) video.value.srcObject = null;
}

async function detectLoop(detector: BarcodeDetectorLike | null) {
  const element = video.value;
  if (disposed || !element || !stream) return;
  if (!detector && Date.now() - lastFallbackScanAt < 120) {
    frame = requestAnimationFrame(() => void detectLoop(detector));
    return;
  }
  if (!detector) lastFallbackScanAt = Date.now();
  try {
    const value = await detectQrVideoFrame(element, canvas, detector);
    if (value) {
      stop();
      emit('scan', value);
      return;
    }
  } catch {
    // A frame can be unavailable while the camera is focusing.
  }
  frame = requestAnimationFrame(() => void detectLoop(detector));
}

onMounted(async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    error.value = 'QR camera scanning is unavailable in this browser.';
    starting.value = false;
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    if (disposed || !video.value) {
      stop();
      return;
    }
    video.value.srcObject = stream;
    await video.value.play();
    starting.value = false;
    await detectLoop(nativeQrDetector());
  } catch (caught) {
    stop();
    error.value = caught instanceof Error && caught.name === 'NotAllowedError'
      ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
      : caught instanceof Error
        ? caught.message
        : 'Could not start the camera.';
    starting.value = false;
  }
});

onBeforeUnmount(() => {
  disposed = true;
  stop();
});
</script>

<template>
  <div class="recipient-qr-scanner">
    <div class="recipient-qr-head">
      <strong>Scan recipient QR</strong>
      <button type="button" class="mini-btn" aria-label="Close recipient scanner" @click="emit('close')">
        <FontAwesomeIcon :icon="['fas', 'xmark']" />
      </button>
    </div>
    <div class="recipient-qr-view">
      <video ref="video" playsinline muted></video>
      <div class="recipient-qr-frame" aria-hidden="true"></div>
      <span v-if="starting" class="recipient-qr-starting">Starting camera…</span>
    </div>
    <p v-if="error" class="hint limit-order-error" role="alert">{{ error }}</p>
    <p v-else class="hint">Keep the QR inside the frame. The camera stops after one scan.</p>
  </div>
</template>
