<script setup lang="ts">
// The one explorer link for a transaction: tap copies the ID and opens the explorer; long-press only copies.
import { computed, inject, onBeforeUnmount } from 'vue';

const props = defineProps<{ txid: string; href: string; suffix?: string }>();
const notify = inject<(message: string) => void>('notifyCopy', () => {});

const label = computed(() => `${props.txid.slice(0, 8)}...${props.txid.slice(-6)}${props.suffix ?? ''}`);

const LONG_PRESS_MS = 450;
let timer: ReturnType<typeof setTimeout> | undefined;
let longPressed = false;

async function copy() {
  try {
    await navigator.clipboard.writeText(props.txid);
    notify('Transaction ID copied');
  } catch {
    notify('Could not copy the transaction ID');
  }
}

function cancel() {
  clearTimeout(timer);
}

function onPointerDown(event: PointerEvent) {
  longPressed = false;
  cancel();
  if (event.button !== 0) return;
  timer = setTimeout(() => {
    longPressed = true;
    void copy();
  }, LONG_PRESS_MS);
}

function onClick(event: MouseEvent) {
  cancel();
  // detail is 0 for keyboard clicks, which are never the end of a long press.
  if (longPressed && event.detail !== 0) {
    event.preventDefault();
    longPressed = false;
    return;
  }
  void copy();
}

function onContextMenu(event: Event) {
  // Stops the phone's link menu after a long-press; a mouse right-click keeps its menu.
  if (longPressed) event.preventDefault();
}

onBeforeUnmount(cancel);
</script>

<template>
  <a class="explorer-link" :href="href" target="_blank" rel="noopener noreferrer" :title="txid"
    @pointerdown="onPointerDown" @pointerup="cancel" @pointerleave="cancel" @pointercancel="cancel"
    @click="onClick" @contextmenu="onContextMenu">{{ label }} <span aria-hidden="true">↗</span></a>
</template>

<style scoped>
.explorer-link { display: inline-block; max-width: 100%; color: #c084fc; font-size: 13px; text-decoration: none; overflow-wrap: anywhere; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.explorer-link + .explorer-link { margin-left: 10px; }
.explorer-link:hover, .explorer-link:active, .explorer-link:focus-visible { text-decoration: underline; }
</style>
