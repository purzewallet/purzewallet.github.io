// Block explorers the user can pick in Settings > App > Block explorer (mainnet only;
// chipnet always uses its own explorer). Add an entry here to offer another one.

export type ExplorerId = 'toknsight' | 'salemkode' | 'blockchair' | 'custom';

export type ExplorerOption = {
  id: ExplorerId;
  label: string;
  addressUrl: (address: string) => string;
  txUrl: (hash: string) => string;
};

export const EXPLORER_STORAGE_KEY = 'slim.explorer.v1';
export const DEFAULT_EXPLORER_ID: ExplorerId = 'toknsight';

export const EXPLORERS: ExplorerOption[] = [
  {
    id: 'toknsight',
    label: 'ToknSight Explorer',
    addressUrl: (address) => `https://toknsight.pages.dev/address/${encodeURIComponent(address)}`,
    txUrl: (hash) => `https://toknsight.pages.dev/tx/${encodeURIComponent(hash)}`,
  },
  {
    id: 'salemkode',
    label: 'SalemKode Explorer',
    addressUrl: (address) => `https://explorer.salemkode.com/address/${encodeURIComponent(address)}`,
    txUrl: (hash) => `https://explorer.salemkode.com/tx/${encodeURIComponent(hash)}`,
  },
  {
    id: 'blockchair',
    label: 'Blockchair',
    addressUrl: (address) => `https://blockchair.com/bitcoin-cash/address/${encodeURIComponent(address)}`,
    txUrl: (hash) => `https://blockchair.com/bitcoin-cash/transaction/${encodeURIComponent(hash)}`,
  },
];

export function isExplorerId(value: unknown): value is ExplorerId {
  return value === 'custom' || EXPLORERS.some((explorer) => explorer.id === value);
}

export function getExplorer(id: string): ExplorerOption {
  return EXPLORERS.find((explorer) => explorer.id === id) ?? EXPLORERS.find((e) => e.id === DEFAULT_EXPLORER_ID)!;
}

// ---- Custom explorer: the user types their own link templates ----
// {address} and {txid} are replaced with the (URL-encoded) address or transaction id.

export type CustomExplorer = { address: string; tx: string };
export const CUSTOM_EXPLORER_STORAGE_KEY = 'slim.explorer.custom.v1';
export const ADDRESS_PLACEHOLDER = '{address}';
export const TX_PLACEHOLDER = '{txid}';

export function readCustomExplorer(): CustomExplorer {
  const fallback = { address: 'https://explorer.example.com/address/{address}', tx: 'https://explorer.example.com/tx/{txid}' };
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOM_EXPLORER_STORAGE_KEY) ?? 'null') as Partial<CustomExplorer> | null;
    return {
      address: typeof parsed?.address === 'string' ? parsed.address : fallback.address,
      tx: typeof parsed?.tx === 'string' ? parsed.tx : fallback.tx,
    };
  } catch {
    return fallback;
  }
}

export function saveCustomExplorer(custom: CustomExplorer) {
  try {
    localStorage.setItem(CUSTOM_EXPLORER_STORAGE_KEY, JSON.stringify(custom));
  } catch {
    // The templates just won't be remembered.
  }
}

// Only https links that contain the placeholder are accepted.
export function isValidExplorerTemplate(template: string, placeholder: string): boolean {
  const value = template.trim();
  if (!value.includes(placeholder)) return false;
  try {
    return new URL(value.split(placeholder).join('x')).protocol === 'https:';
  } catch {
    return false;
  }
}

function fillTemplate(template: string, placeholder: string, value: string): string {
  return template.trim().split(placeholder).join(encodeURIComponent(value));
}

// An invalid custom template falls back to the default explorer, so links never break.
export function explorerAddressUrl(id: ExplorerId, custom: CustomExplorer, address: string): string {
  if (id === 'custom' && isValidExplorerTemplate(custom.address, ADDRESS_PLACEHOLDER)) {
    return fillTemplate(custom.address, ADDRESS_PLACEHOLDER, address);
  }
  return getExplorer(id).addressUrl(address);
}

export function explorerTxUrl(id: ExplorerId, custom: CustomExplorer, hash: string): string {
  if (id === 'custom' && isValidExplorerTemplate(custom.tx, TX_PLACEHOLDER)) {
    return fillTemplate(custom.tx, TX_PLACEHOLDER, hash);
  }
  return getExplorer(id).txUrl(hash);
}

export function readSavedExplorerId(): ExplorerId {
  try {
    const raw = localStorage.getItem(EXPLORER_STORAGE_KEY);
    return isExplorerId(raw) ? raw : DEFAULT_EXPLORER_ID;
  } catch {
    return DEFAULT_EXPLORER_ID;
  }
}

export function saveExplorerId(id: ExplorerId) {
  try {
    localStorage.setItem(EXPLORER_STORAGE_KEY, id);
  } catch {
    // The choice just won't be remembered.
  }
}
