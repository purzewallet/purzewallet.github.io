import { computed, ref, shallowRef } from 'vue';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const ua = navigator.userAgent;
export const isIos = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isMobile = isIos || /android/i.test(ua);
// True when Purze is already running from its home screen icon.
export const isInstalled = ref(
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
);

// Chrome fires this once, early, so it is captured as soon as this module loads.
const deferred = shallowRef<InstallPromptEvent | null>(null);
/** True once the browser is ready to install with one tap. */
export const canPrompt = computed(() => deferred.value !== null);
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferred.value = event as InstallPromptEvent;
});
window.addEventListener('appinstalled', () => {
  deferred.value = null;
  isInstalled.value = true;
});

/** Opens the browser's own install dialog. Returns false when the browser offers none (iPhone, for one). */
export async function promptInstall(): Promise<boolean> {
  const event = deferred.value;
  if (!event) return false;
  deferred.value = null; // Each event can be used once.
  try {
    await event.prompt();
    await event.userChoice;
    return true;
  } catch {
    return false;
  }
}
