import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';

export type WcDappHistoryEntry = {
  name: string;
  url: string;
  icon?: string;
  wallet: string;
  lastUsed: number;
};

export type WcDappInfo = {
  name?: string;
  url?: string;
  icon?: string;
};

type DappHistoryStorage = Pick<Storage, 'getItem' | 'setItem'>;

type WcDappHistoryOptions = {
  walletNames: ComputedRef<string[]>;
  sessions: ComputedRef<readonly { host: string }[]>;
  activeWalletName: Ref<string>;
  switchWallet: (walletName: string) => Promise<void>;
  setStatus: (message: string) => void;
  storage?: DappHistoryStorage;
  now?: () => number;
};

export const WC_DAPP_HISTORY_STORAGE_KEY = 'purze.wcDappHistory.v1';
const WC_DAPP_HISTORY_MAX = 20;

export function safeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function getDisplayHost(url?: string): string {
  if (!url) return 'Unknown origin';
  try {
    const parsed = new URL(url);
    return parsed.hostname || url;
  } catch {
    return url;
  }
}

function parseHistory(raw: string | null): Record<string, WcDappHistoryEntry> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, WcDappHistoryEntry> = {};
    for (const [host, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<WcDappHistoryEntry>;
      const url = safeHttpUrl(entry.url);
      if (!url || typeof entry.name !== 'string' || typeof entry.wallet !== 'string' || typeof entry.lastUsed !== 'number') continue;
      result[host] = {
        name: entry.name.slice(0, 80),
        url,
        icon: safeHttpUrl(entry.icon) || undefined,
        wallet: entry.wallet,
        lastUsed: entry.lastUsed,
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function useWcDappHistory(options: WcDappHistoryOptions) {
  const storage = options.storage ?? localStorage;
  const now = options.now ?? Date.now;
  const wcDappHistory = ref(parseHistory(storage.getItem(WC_DAPP_HISTORY_STORAGE_KEY)));

  watch(wcDappHistory, (history) => {
    storage.setItem(WC_DAPP_HISTORY_STORAGE_KEY, JSON.stringify(history));
  }, { deep: true });

  const wcRecentDapps = computed(() =>
    Object.entries(wcDappHistory.value)
      .map(([host, entry]) => ({
        host,
        name: entry.name,
        url: entry.url,
        icon: entry.icon,
        wallet: options.walletNames.value.includes(entry.wallet) ? entry.wallet : '',
        lastUsed: entry.lastUsed,
        connected: options.sessions.value.some((session) => session.host === host),
      }))
      .sort((a, b) => b.lastUsed - a.lastUsed),
  );

  function recordWcDapp(info: WcDappInfo, wallet: string) {
    const url = safeHttpUrl(info.url);
    if (!url || !wallet) return;
    const host = getDisplayHost(url);
    const next = {
      ...wcDappHistory.value,
      [host]: {
        name: (info.name || host).slice(0, 80),
        url,
        icon: safeHttpUrl(info.icon) || wcDappHistory.value[host]?.icon,
        wallet,
        lastUsed: now(),
      },
    };
    const kept = Object.entries(next).sort((a, b) => b[1].lastUsed - a[1].lastUsed).slice(0, WC_DAPP_HISTORY_MAX);
    wcDappHistory.value = Object.fromEntries(kept);
  }

  function lastWalletForDapp(peerUrl?: string): string {
    const entry = wcDappHistory.value[getDisplayHost(peerUrl)];
    return entry && options.walletNames.value.includes(entry.wallet) ? entry.wallet : '';
  }

  function moveWcDappHistoryWallet(oldName: string, newName: string | null) {
    const entries = Object.entries(wcDappHistory.value);
    if (!entries.some(([, entry]) => entry.wallet === oldName)) return;
    wcDappHistory.value = Object.fromEntries(entries.map(([host, entry]) => [
      host,
      entry.wallet === oldName ? { ...entry, wallet: newName ?? '' } : entry,
    ]));
  }

  function wcRecentWhenText(timestamp: number): string {
    const minutes = Math.max(0, Math.round((now() - timestamp) / 60_000));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return `${Math.round(hours / 24)} d ago`;
  }

  async function useWalletForDapp(host: string, walletName: string) {
    if (!options.walletNames.value.includes(walletName)) return;
    if (walletName !== options.activeWalletName.value) {
      try {
        await options.switchWallet(walletName);
      } catch (error) {
        options.setStatus(error instanceof Error ? error.message : 'Could not switch wallet');
        return;
      }
    }
    const entry = wcDappHistory.value[host];
    if (entry) wcDappHistory.value = { ...wcDappHistory.value, [host]: { ...entry, wallet: walletName } };
    const live = options.sessions.value.some((session) => session.host === host);
    options.setStatus(live
      ? `${entry?.name ?? host} now uses ${walletName}. If it still shows the old address, refresh the dApp.`
      : `Switched to ${walletName}. ${entry?.name ?? host} is not connected, so connect again from the dApp.`);
  }

  return {
    wcDappHistory,
    wcRecentDapps,
    recordWcDapp,
    lastWalletForDapp,
    moveWcDappHistoryWallet,
    wcRecentWhenText,
    useWalletForDapp,
  };
}
