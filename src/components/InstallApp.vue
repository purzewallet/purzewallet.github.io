<script setup lang="ts">
import { ref } from 'vue';
import { canPrompt, isInstalled, isIos, isMobile, promptInstall } from '../lib/installPrompt';

const props = defineProps<{ variant: 'row' | 'banner' }>();

const DISMISSED_KEY = 'purze.installBannerDismissed.v1';
const showHelp = ref(false);
const dismissed = ref(false);
try {
  dismissed.value = localStorage.getItem(DISMISSED_KEY) === '1';
} catch {
  // Show the banner.
}

function dismiss() {
  dismissed.value = true;
  try {
    localStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // It will show again next time.
  }
}

async function install() {
  if (!(await promptInstall())) showHelp.value = true;
}
</script>

<template>
  <template v-if="!isInstalled">
    <button v-if="props.variant === 'row'" type="button" class="setting-row" @click="install">
      <span class="setting-icon"><FontAwesomeIcon :icon="['fas', 'mobile-screen']" /></span>
      <span class="setting-main"><span class="setting-title">Install app</span></span>
      <FontAwesomeIcon :icon="['fas', 'chevron-right']" class="setting-chevron" />
    </button>
    <div v-else-if="isMobile && !dismissed && (isIos || canPrompt)" class="card install-banner">
      <span>Add Purze to your home screen</span>
      <button type="button" class="btn btn-small" @click="install">Install</button>
      <button type="button" class="mini-btn" aria-label="Dismiss" @click="dismiss">✕</button>
    </div>

    <Teleport v-if="showHelp" to=".app-shell">
      <div class="sheet-overlay sheet-overlay-high" @click.self="showHelp = false">
        <div class="sheet" role="dialog" aria-modal="true" aria-label="Install Purze">
          <div class="sheet-head">
            <h2 class="sheet-title">Install Purze</h2>
            <button type="button" class="sheet-close" aria-label="Close" @click="showHelp = false">✕</button>
          </div>
          <div class="sheet-body">
            <template v-if="isIos">
              <p class="hint hint-warn">Back up your recovery phrase first. The installed app may start empty, and you would need the phrase to restore your wallet.</p>
              <ol class="install-steps">
                <li>Open this page in Safari.</li>
                <li>Tap the Share button.</li>
                <li>Choose “Add to Home Screen”, then “Add”.</li>
              </ol>
            </template>
            <ol v-else class="install-steps">
              <li>Open this page in Chrome.</li>
              <li>Tap the ⋮ menu.</li>
              <li>Choose “Install app” or “Add to Home screen”.</li>
            </ol>
          </div>
        </div>
      </div>
    </Teleport>
  </template>
</template>

<style scoped>
.install-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px 8px 14px;
  font-size: 13.5px;
}

.install-banner > span {
  flex: 1;
}

.install-steps {
  display: grid;
  gap: 10px;
  margin: 0;
  padding-left: 22px;
}
</style>
