import { reactive } from 'vue';

const KEY = 'purze.lock.v1';
interface Saved { salt: string; hash: string; minutes: number; credentialId?: string; fails?: number; waitUntil?: number }
function load(): Saved | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}
const first = load();
export const lock = reactive({ saved: first, locked: !!first });

function store(next: Saved | null) {
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  lock.saved = next;
}
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function derive(pin: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: 210000 }, key, 256));
}

export async function setPin(pin: string) {
  const salt = b64(random(16));
  store({ minutes: 5, ...lock.saved, salt, hash: await derive(pin, salt), fails: 0, waitUntil: 0 });
}

/** Returns '' when the PIN is right, otherwise a message. Five misses start a growing wait. */
export async function checkPin(pin: string): Promise<string> {
  const s = lock.saved;
  if (!s) return '';
  const wait = Math.ceil(((s.waitUntil ?? 0) - Date.now()) / 1000);
  if (wait > 0) return `Too many tries. Wait ${wait}s.`;
  if ((await derive(pin, s.salt)) === s.hash) { store({ ...s, fails: 0, waitUntil: 0 }); return ''; }
  const fails = (s.fails ?? 0) + 1;
  store({ ...s, fails, waitUntil: fails >= 5 ? Date.now() + Math.min(30000 * (fails - 4), 300000) : 0 });
  return 'Wrong PIN.';
}

export const disableLock = () => store(null);
export const setMinutes = (minutes: number) => lock.saved && store({ ...lock.saved, minutes });
export const forgetBiometric = () => lock.saved && store({ ...lock.saved, credentialId: undefined });

export async function biometricSupported(): Promise<boolean> {
  return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
}
export async function enableBiometric() {
  const cred = (await navigator.credentials.create({ publicKey: {
    challenge: random(32),
    rp: { name: 'Purze' },
    user: { id: random(16), name: 'Purze app lock', displayName: 'Purze app lock' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
    timeout: 60000,
  } })) as PublicKeyCredential;
  if (lock.saved) store({ ...lock.saved, credentialId: b64(cred.rawId) });
}
/** Screen lock only: the device verifies the user; nothing is encrypted with this. */
export async function biometricUnlock(): Promise<boolean> {
  const id = lock.saved?.credentialId;
  if (!id) return false;
  try {
    return !!(await navigator.credentials.get({ publicKey: { challenge: random(32), allowCredentials: [{ type: 'public-key', id: bytes(id) }], userVerification: 'required', timeout: 60000 } }));
  } catch { return false; }
}

/** A one-off identity check before something sensitive. Passes straight through when no lock is set. */
export const auth = reactive<{ resolve: ((ok: boolean) => void) | null }>({ resolve: null });
export function requireAuth(): Promise<boolean> {
  if (!lock.saved) return Promise.resolve(true);
  finishAuth(false);
  return new Promise((resolve) => { auth.resolve = resolve; });
}
export function finishAuth(ok: boolean) {
  auth.resolve?.(ok);
  auth.resolve = null;
}

const NOW_KEY = 'purze.lock.now';

/** Locks this tab and every other open tab of the app. */
export function lockNow() {
  lock.locked = true;
  try { localStorage.setItem(NOW_KEY, String(Date.now())); } catch { /* this tab is still locked */ }
}

// Keep tabs in step: a PIN set, changed or removed elsewhere applies here too.
window.addEventListener('storage', (event) => {
  if (event.key === KEY || event.key === null) {
    lock.saved = load();
    if (!lock.saved) lock.locked = false;
  } else if (event.key === NOW_KEY) {
    lock.saved = load();
    if (lock.saved) lock.locked = true;
  }
});
