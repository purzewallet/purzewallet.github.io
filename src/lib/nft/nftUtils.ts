// CashToken NFT helpers: reading NFTs out of a wallet's UTXOs, describing them, and a small, lazy,
// cached loader for their registry (BCMR) metadata.
//
// Everything here is display-only. Nothing in this file creates or signs a transaction.

import { ref } from 'vue';

export type NftCapability = 'none' | 'mutable' | 'minting';

export interface NftHolding {
  /** `txid:vout` of the UTXO holding the NFT. Unique per NFT. */
  id: string;
  category: string;
  /** Hex, possibly empty (a zero-length commitment is valid). */
  commitment: string;
  capability: NftCapability;
  txid: string;
  vout: number;
  /** Fungible amount of the same category riding on this NFT's UTXO (0n when none). */
  tokenAmount: bigint;
  /** BCH (in satoshis) locked in the same output as the NFT. */
  satoshis: bigint;
}

export interface NftCollectionInfo {
  name?: string;
  symbol?: string;
  description?: string;
  imageUri?: string;
  links?: Array<{ label: string; url: string }>;
}

export interface NftMetadata {
  name?: string;
  description?: string;
  imageUri?: string;
  attributes?: Array<{ label: string; value: string }>;
  /** Collection-level info from the same registry response, when present. */
  collection?: NftCollectionInfo;
}

const HEX = /^[0-9a-f]*$/i;

function toHex(value: unknown): string {
  if (typeof value === 'string') return HEX.test(value) ? value.toLowerCase() : '';
  if (value instanceof Uint8Array) return Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return '';
}

function toCapability(value: unknown): NftCapability {
  return value === 'minting' || value === 'mutable' ? value : 'none';
}

function toAmount(value: unknown): bigint {
  try {
    if (typeof value === 'bigint') return value > 0n ? value : 0n;
    if (typeof value === 'number' && Number.isFinite(value)) return value > 0 ? BigInt(Math.trunc(value)) : 0n;
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  } catch {
    // fall through
  }
  return 0n;
}

/** Pulls NFTs out of a list of wallet UTXOs. Tolerant of the exact UTXO shape; skips anything unexpected. */
export function nftHoldingsFromUtxos(utxos: ReadonlyArray<unknown>): NftHolding[] {
  const holdings: NftHolding[] = [];
  for (const raw of utxos) {
    if (typeof raw !== 'object' || raw === null) continue;
    const utxo = raw as { txid?: unknown; vout?: unknown; satoshis?: unknown; token?: { category?: unknown; amount?: unknown; nft?: { capability?: unknown; commitment?: unknown } } };
    const category = utxo.token?.category;
    const nft = utxo.token?.nft;
    if (typeof category !== 'string' || !nft || typeof utxo.txid !== 'string' || typeof utxo.vout !== 'number') continue;
    holdings.push({
      id: `${utxo.txid}:${utxo.vout}`,
      category: category.toLowerCase(),
      commitment: toHex(nft.commitment),
      capability: toCapability(nft.capability),
      txid: utxo.txid,
      vout: utxo.vout,
      tokenAmount: toAmount(utxo.token?.amount),
      satoshis: toAmount(utxo.satoshis),
    });
  }
  return holdings.sort((a, b) => a.category.localeCompare(b.category) || a.commitment.localeCompare(b.commitment) || a.id.localeCompare(b.id));
}

export interface NftCollectionGroup {
  category: string;
  holdings: NftHolding[];
  hasMinting: boolean;
}

export function groupNftsByCategory(holdings: ReadonlyArray<NftHolding>): NftCollectionGroup[] {
  const groups = new Map<string, NftCollectionGroup>();
  for (const holding of holdings) {
    const group = groups.get(holding.category) ?? { category: holding.category, holdings: [], hasMinting: false };
    group.holdings.push(holding);
    if (holding.capability === 'minting') group.hasMinting = true;
    groups.set(holding.category, group);
  }
  // Collections with a minting NFT first (the most powerful thing you can hold), then biggest first.
  return [...groups.values()].sort((a, b) => Number(b.hasMinting) - Number(a.hasMinting)
    || b.holdings.length - a.holdings.length
    || a.category.localeCompare(b.category));
}

export const CAPABILITY_INFO: Record<NftCapability, { label: string; hint: string }> = {
  none: {
    label: 'Immutable',
    hint: 'A fixed NFT: its data can never change and it cannot create more NFTs.',
  },
  mutable: {
    label: 'Mutable',
    hint: 'The holder can change this NFT\'s data when it is spent. Often used for game, ticket or membership state.',
  },
  minting: {
    label: 'Minting',
    hint: 'Can create more NFTs of this collection. Treat it like a key: whoever holds it controls the supply.',
  },
};

export interface CommitmentView {
  hex: string;
  byteLength: number;
  /** Set only when every byte is printable text. */
  text?: string;
}

export function describeCommitment(commitmentHex: string): CommitmentView {
  const hex = toHex(commitmentHex);
  const byteLength = hex.length / 2;
  if (byteLength === 0 || !Number.isInteger(byteLength)) return { hex, byteLength: Math.floor(byteLength) };
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // eslint-disable-next-line no-control-regex
    if (text.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(text)) return { hex, byteLength, text };
  } catch {
    // not text
  }
  return { hex, byteLength };
}

export function shortCommitment(commitmentHex: string): string {
  const hex = toHex(commitmentHex);
  if (!hex) return 'no data';
  return hex.length <= 10 ? hex : `${hex.slice(0, 8)}…`;
}

// --- naming, amounts, images ----------------------------------------------------------------------

/**
 * A readable name for an NFT the registry knows nothing about. Readable text commitments are used as
 * they are; other data becomes `#<hex…>`; an empty commitment falls back to what the NFT can do.
 */
export function fallbackNftName(holding: Pick<NftHolding, 'commitment' | 'capability'>): string {
  const view = describeCommitment(holding.commitment);
  if (view.text && view.text.trim().length <= 28) return view.text.trim();
  if (view.byteLength > 0) return `#${shortCommitment(holding.commitment)}`;
  if (holding.capability === 'minting') return 'Minting NFT';
  if (holding.capability === 'mutable') return 'Mutable NFT';
  return 'NFT';
}

/** `0.00001` style BCH text from satoshis: up to 8 decimals, trailing zeros trimmed. */
export function satsToBchText(sats: bigint): string {
  if (sats <= 0n) return '0';
  const whole = sats / 100_000_000n;
  const fraction = (sats % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export const IPFS_GATEWAYS = [
  'https://ipfs.filebase.io/ipfs/',
  'https://ipfs.io/ipfs/',
  'https://w3s.link/ipfs/',
  'https://dweb.link/ipfs/',
  'https://gateway.pinata.cloud/ipfs/',
];

export const DEFAULT_IPFS_GATEWAY = IPFS_GATEWAYS[0];
export const preferredIpfsGateway = ref(DEFAULT_IPFS_GATEWAY);

export function normalizeIpfsGateway(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return undefined;
    if (url.pathname.replace(/\/+$/, '').toLowerCase() !== '/ipfs') return undefined;
    return `${url.origin}/ipfs/`;
  } catch {
    return undefined;
  }
}

export function isIpfsGateway(value: string): boolean {
  return normalizeIpfsGateway(value) !== undefined;
}

export function setPreferredIpfsGateway(value: string): boolean {
  const normalized = normalizeIpfsGateway(value);
  if (!normalized) return false;
  preferredIpfsGateway.value = normalized;
  return true;
}

export function getIpfsGateways(): string[] {
  const preferred = normalizeIpfsGateway(preferredIpfsGateway.value) ?? DEFAULT_IPFS_GATEWAY;
  return [
    preferred,
    ...IPFS_GATEWAYS.filter((gateway) => gateway !== preferred),
  ];
}

export function resolveIpfsImageUri(value: string, gateway = preferredIpfsGateway.value): string | undefined {
  const trimmed = value.trim();
  let path: string | undefined;
  if (/^ipfs:\/\//i.test(trimmed)) path = trimmed.slice('ipfs://'.length);
  else if (trimmed.startsWith('/ipfs/')) path = trimmed.slice('/ipfs/'.length);
  else if (/^https:\/\//i.test(trimmed)) {
    const marker = trimmed.indexOf('/ipfs/');
    if (marker >= 0) path = trimmed.slice(marker + '/ipfs/'.length);
  }
  if (path !== undefined) {
    if (!/^[a-z0-9]/i.test(path)) return undefined;
    return `${normalizeIpfsGateway(gateway) ?? DEFAULT_IPFS_GATEWAY}${path}`;
  }
  return /^https:\/\//i.test(trimmed) ? trimmed : undefined;
}

const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|svg\+xml|avif);base64,[a-z0-9+/=]+$/i;

export function isDataImageUri(value: string): boolean {
  return value.length <= 2_000_000 && DATA_IMAGE.test(value);
}

/**
 * Every address worth trying for one picture, best first, without duplicates. IPFS pictures are offered on
 * each gateway in turn, because any single public gateway is often slow or down. Anything that is not a
 * plain http(s), IPFS or small base64 image address is dropped, so a bad registry entry can never make the
 * page load something unexpected.
 */
export function imageUriCandidates(...uris: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  const add = (value: string) => {
    if (!out.includes(value)) out.push(value);
  };
  for (const raw of uris) {
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (!value) continue;
    if (isDataImageUri(value)) {
      add(value);
      continue;
    }
    const resolved = resolveIpfsImageUri(value);
    if (!resolved) continue;
    const marker = resolved.indexOf('/ipfs/');
    if (marker >= 0) {
      const path = resolved.slice(marker + '/ipfs/'.length);
      if (/^[a-z0-9]/i.test(path)) {
        for (const gateway of getIpfsGateways()) add(`${gateway}${path}`);
      }
    } else {
      add(resolved);
    }
  }
  return out;
}

/** A stable 0-359 hue for a seed string, for generated placeholders. */
export function seedHue(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % 360;
}

/** One or two capital letters for a placeholder, from a name. */
export function nameInitials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'NFT';
  const letters = words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[1][0]}`;
  return letters.toUpperCase();
}

// --- registry metadata --------------------------------------------------------------------------

type UnknownRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is UnknownRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 600): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);

function readAttributes(value: unknown): Array<{ label: string; value: string }> | undefined {
  const rows: Array<{ label: string; value: string }> = [];
  if (isRecord(value)) {
    for (const [label, entry] of Object.entries(value)) {
      const shown = typeof entry === 'string' || typeof entry === 'number' ? String(entry) : undefined;
      if (shown) rows.push({ label: label.slice(0, 40), value: shown.slice(0, 80) });
    }
  } else if (Array.isArray(value)) {
    for (const entry of value) {
      if (!isRecord(entry)) continue;
      const label = text(entry.trait_type ?? entry.label ?? entry.name, 40);
      const shown = typeof entry.value === 'string' || typeof entry.value === 'number' ? String(entry.value).slice(0, 80) : undefined;
      if (label && shown) rows.push({ label, value: shown });
    }
  }
  return rows.length ? rows.slice(0, 12) : undefined;
}

/**
 * Reads NFT metadata out of a registry response. The shape differs between registry servers, so this
 * looks in the known places in order and returns null when nothing usable is found.
 */
const LINK_LABELS: Record<string, string> = { web: 'Website', website: 'Website', twitter: 'Twitter', telegram: 'Telegram', discord: 'Discord', github: 'GitHub', blog: 'Blog', docs: 'Docs', support: 'Support' };

function readCollectionInfo(data: UnknownRecord, resolveUri: (candidate?: string) => string | undefined): NftCollectionInfo | undefined {
  const token = isRecord(data.token) ? data.token : undefined;
  const uris = isRecord(data.uris) ? data.uris : isRecord(isRecord(data.identity) ? data.identity.uris : undefined) ? (data.identity as UnknownRecord).uris as UnknownRecord : {};
  const links: Array<{ label: string; url: string }> = [];
  for (const [key, value] of Object.entries(uris)) {
    if (key === 'icon' || key === 'image' || key === 'asset') continue;
    if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) continue;
    links.push({ label: LINK_LABELS[key.toLowerCase()] ?? key.slice(0, 20), url: value.trim().slice(0, 300) });
  }
  const imageCandidate = text(uris.image ?? uris.icon, 500_000);
  const info: NftCollectionInfo = {
    name: text(data.name, 80),
    symbol: text(token?.symbol, 20),
    description: text(data.description),
    imageUri: imageCandidate && isDataImageUri(imageCandidate) ? imageCandidate : resolveUri(imageCandidate),
    links: links.length ? links.slice(0, 5) : undefined,
  };
  return info.name || info.symbol || info.description || info.imageUri || info.links ? info : undefined;
}

export function parseNftMetadata(
  data: unknown,
  commitmentHex: string,
  resolveUri: (candidate?: string) => string | undefined,
): NftMetadata | null {
  if (!isRecord(data)) return null;
  const collection = readCollectionInfo(data, resolveUri);
  const token = isRecord(data.token) ? data.token : undefined;
  const nfts = (isRecord(token?.nfts) ? token?.nfts : isRecord(data.nfts) ? data.nfts : undefined) as UnknownRecord | undefined;
  const parse = isRecord(nfts?.parse) ? nfts?.parse as UnknownRecord : undefined;
  const types = isRecord(parse?.types) ? parse?.types as UnknownRecord : undefined;
  const candidates: unknown[] = [data.type_metadata, types?.[commitmentHex], types?.[commitmentHex.toLowerCase()]];

  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue;
    const uris = isRecord(candidate.uris) ? candidate.uris : {};
    const meta: NftMetadata = {
      name: text(candidate.name, 80),
      description: text(candidate.description),
      imageUri: ((value) => (value && isDataImageUri(value) ? value : resolveUri(value)))(text(uris.image ?? uris.icon, 500_000)),
      attributes: readAttributes(isRecord(candidate.extensions) ? candidate.extensions.attributes : undefined),
    };
    if (meta.name || meta.description || meta.imageUri || meta.attributes) return collection ? { ...meta, collection } : meta;
  }
  return collection ? { collection } : null;
}

export interface NftMetadataLoaderOptions {
  resolveUri: (candidate?: string) => string | undefined;
  /** Registry base, without a trailing slash. */
  baseUrl?: string;
  /** Return false to skip all network use (for example on a test network). */
  enabled?: () => boolean;
  maxConcurrent?: number;
  cacheLimit?: number;
  fetchImpl?: typeof fetch;
}

export interface NftMetadataLoader {
  load(holding: Pick<NftHolding, 'category' | 'commitment'>): Promise<NftMetadata | null>;
}

/**
 * Lazy, cached metadata loader: at most `maxConcurrent` requests at a time, one request per distinct
 * NFT, results (including "nothing found") kept in memory up to `cacheLimit` entries.
 */
export function createNftMetadataLoader(options: NftMetadataLoaderOptions): NftMetadataLoader {
  const baseUrl = options.baseUrl ?? 'https://bcmr.paytaca.com/api/tokens';
  const maxConcurrent = Math.max(1, options.maxConcurrent ?? 3);
  const cacheLimit = Math.max(10, options.cacheLimit ?? 300);
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const cache = new Map<string, NftMetadata | null>();
  const inFlight = new Map<string, Promise<NftMetadata | null>>();
  const waiting: Array<() => void> = [];
  let running = 0;

  const acquire = () => new Promise<void>((resolve) => {
    if (running < maxConcurrent) {
      running += 1;
      resolve();
    } else {
      waiting.push(() => {
        running += 1;
        resolve();
      });
    }
  });
  const release = () => {
    running -= 1;
    waiting.shift()?.();
  };

  async function fetchOne(category: string, commitment: string): Promise<NftMetadata | null> {
    await acquire();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        // An empty commitment has no per-NFT page, so ask for the collection itself.
        const response = await doFetch(commitment ? `${baseUrl}/${category}/${commitment}/` : `${baseUrl}/${category}/`, { signal: controller.signal });
        if (!response.ok) return null;
        return parseNftMetadata(await response.json(), commitment, options.resolveUri);
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    } finally {
      release();
    }
  }

  return {
    async load(holding) {
      if (options.enabled && !options.enabled()) return null;
      if (!/^[0-9a-f]{64}$/i.test(holding.category) || !HEX.test(holding.commitment)) return null;
      const key = `${holding.category}:${holding.commitment}`;
      if (cache.has(key)) return cache.get(key) ?? null;
      const pending = inFlight.get(key);
      if (pending) return pending;
      const promise = fetchOne(holding.category, holding.commitment).then((result) => {
        if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value as string);
        cache.set(key, result);
        return result;
      }).finally(() => inFlight.delete(key));
      inFlight.set(key, promise);
      return promise;
    },
  };
}
