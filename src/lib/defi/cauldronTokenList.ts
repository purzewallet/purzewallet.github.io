// Read-only listing of every token that has a market on Cauldron (not just the ones the wallet holds).
//
// Source: Riften Labs indexer, the same one used for token prices.
//   GET /tokens/list_cached?limit&offset&by&order     browse (marked "Unstable" in the Riften docs)
//   GET /tokens/search_cached?q&limit&offset&by&order  search by name / symbol
// Both return a bare JSON array. Only token_id, name, symbol and decimals are documented, so the
// parser below reads those defensively and drops anything it cannot validate.

export const CAULDRON_TOKEN_LIST_DEFAULT_LIMIT = 40;
/** Browsing (no search text) loads a wider slice so the top-movers ranking has more than the biggest pools to pick from. */
export const CAULDRON_TOKEN_LIST_BROWSE_LIMIT = 60;

/** True for a pasted 64-char hex token ID (any case, surrounding whitespace allowed). */
export function isCauldronTokenId(text: string): boolean {
  return CATEGORY_PATTERN.test(text.trim().toLowerCase());
}

export interface CauldronListedToken {
  /** 64-char lowercase hex token category. */
  category: string;
  name: string;
  symbol?: string;
  /** Present only when the indexer sent a plausible integer; callers must not assume it. */
  decimals?: number;
  /** Total value locked in BCH satoshis, when the indexer sent a finite number (field name unconfirmed upstream). */
  tvlSats?: number;
  /**
   * Total token supply in SMALLEST units as a decimal string, when the indexer sent one (field name
   * unconfirmed upstream, so several are tried). Callers must treat it as unknown when absent.
   */
  totalSupplyRaw?: string;
}

/** A non-negative integer given as a digit string or an integer number; anything else is "unknown". */
export function parseSupplyRaw(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const text = value.trim();
    return /^\d{1,40}$/.test(text) && BigInt(text) > 0n ? BigInt(text).toString() : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0) {
    return BigInt(value).toString();
  }
  if (typeof value === 'bigint' && value > 0n) return value.toString();
  return undefined;
}

const CATEGORY_PATTERN = /^[0-9a-f]{64}$/;
const MAX_DECIMALS = 18;

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // Registry text is untrusted: drop control characters and keep rows a sane length.
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return text ? text.slice(0, 64) : undefined;
}

export function parseCauldronTokenList(payload: unknown): CauldronListedToken[] {
  if (!Array.isArray(payload)) return [];
  const seen = new Set<string>();
  const tokens: CauldronListedToken[] = [];
  for (const item of payload) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const rawId = record.token_id ?? record.category ?? record.id;
    if (typeof rawId !== 'string') continue;
    const category = rawId.trim().toLowerCase();
    if (!CATEGORY_PATTERN.test(category) || seen.has(category)) continue;
    seen.add(category);

    const symbol = cleanText(record.symbol ?? record.display_symbol ?? record.ticker);
    const name = cleanText(record.name) ?? cleanText(record.display_name) ?? symbol ?? `Token ${category.slice(0, 8)}`;
    const decimalsValue = record.decimals;
    const decimals = typeof decimalsValue === 'number'
      && Number.isInteger(decimalsValue)
      && decimalsValue >= 0
      && decimalsValue <= MAX_DECIMALS
      ? decimalsValue
      : undefined;

    const tvlValue = Number(record.tvl_sats ?? record.tvl);
    const tvlSats = record.tvl_sats !== undefined || record.tvl !== undefined
      ? (Number.isFinite(tvlValue) && tvlValue >= 0 ? tvlValue : undefined)
      : undefined;

    const totalSupplyRaw = parseSupplyRaw(record.total_supply ?? record.supply ?? record.circulating_supply);

    tokens.push({
      category,
      name,
      ...(symbol ? { symbol } : {}),
      ...(decimals !== undefined ? { decimals } : {}),
      ...(tvlSats !== undefined ? { tvlSats } : {}),
      ...(totalSupplyRaw !== undefined ? { totalSupplyRaw } : {}),
    });
  }
  return tokens;
}

export interface FetchCauldronTokensOptions {
  /** Name or symbol filter. Empty / whitespace browses by TVL. */
  query?: string;
  limit?: number;
  /** Rows to skip, for loading further pages. */
  offset?: number;
  signal?: AbortSignal;
}

/** Throws on network or HTTP errors so the caller can tell "no results" from "could not load". */
export async function fetchCauldronTokens(
  indexerBaseUrl: string,
  options: FetchCauldronTokensOptions = {},
): Promise<CauldronListedToken[]> {
  const query = (options.query ?? '').trim().slice(0, 64);
  const params = new URLSearchParams({
    limit: String(options.limit ?? CAULDRON_TOKEN_LIST_DEFAULT_LIMIT),
    offset: String(options.offset ?? 0),
    by: 'tvl',
    order: 'desc',
  });
  if (query) params.set('q', query);
  const path = query ? 'tokens/search_cached' : 'tokens/list_cached';
  const response = await fetch(`${indexerBaseUrl}/${path}?${params.toString()}`, { signal: options.signal });
  if (!response.ok) throw new Error(`Cauldron token list returned HTTP ${response.status}`);
  return parseCauldronTokenList(await response.json());
}

/** Same shape as the list, for specific tokens (used to get TVL for tokens the wallet holds). */
export async function fetchCauldronTokensByIds(
  indexerBaseUrl: string,
  categories: string[],
  signal?: AbortSignal,
): Promise<CauldronListedToken[]> {
  const ids = [...new Set(categories.filter((id) => CATEGORY_PATTERN.test(id)))];
  if (ids.length === 0) return [];
  const params = new URLSearchParams({ ids: ids.join(',') });
  const response = await fetch(`${indexerBaseUrl}/tokens/list_cached_by_ids?${params.toString()}`, { signal });
  if (!response.ok) throw new Error(`Cauldron token lookup returned HTTP ${response.status}`);
  return parseCauldronTokenList(await response.json());
}

export interface CauldronTokenMarket {
  /** BCH sats per SMALLEST token unit; null when the token has no price. */
  priceSats: number | null;
  /** Percent change versus 24h ago; null when either price is unknown. */
  change24hPercent: number | null;
}

export function percentChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || !(previous > 0) || !Number.isFinite(current) || !Number.isFinite(previous)) return null;
  return ((current - previous) / previous) * 100;
}

async function fetchPrice(url: string, signal?: AbortSignal): Promise<number | null> {
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  const data = (await response.json()) as { price?: unknown };
  const price = Number(data?.price);
  return typeof data?.price !== 'undefined' && Number.isFinite(price) && price > 0 ? price : null;
}

/** Current price plus the price 24h earlier (both documented stable endpoints). A missing 24h price only drops the percentage. */
export async function fetchCauldronTokenMarket(
  indexerBaseUrl: string,
  category: string,
  nowSeconds: number,
  signal?: AbortSignal,
): Promise<CauldronTokenMarket> {
  const current = await fetchPrice(`${indexerBaseUrl}/price/${category}/current`, signal);
  if (current === null) return { priceSats: null, change24hPercent: null };
  let previous: number | null = null;
  try {
    previous = await fetchPrice(`${indexerBaseUrl}/price/${category}/at/${Math.floor(nowSeconds) - 86_400}`, signal);
  } catch {
    previous = null;
  }
  return { priceSats: current, change24hPercent: percentChange(current, previous) };
}

/**
 * Prices at a handful of past moments (hours before now), oldest first, in sats per smallest unit.
 * A moment with no price comes back as NaN so the caller can score what it has.
 */
export async function fetchCauldronPriceHistory(
  indexerBaseUrl: string,
  category: string,
  nowSeconds: number,
  hoursAgo: readonly number[],
  signal?: AbortSignal,
): Promise<number[]> {
  const ordered = [...hoursAgo].sort((a, b) => b - a);
  const prices = await Promise.all(ordered.map(async (hours) => {
    try {
      return await fetchPrice(`${indexerBaseUrl}/price/${category}/at/${Math.floor(nowSeconds) - Math.round(hours * 3_600)}`, signal);
    } catch {
      return null;
    }
  }));
  return prices.map((price) => price ?? Number.NaN);
}

/**
 * Cauldron's own candlestick history between two moments, oldest first, one bar every `stepSeconds`.
 * Bars with no trades carry the last price forward, so the series is continuous. Prices are sats per smallest unit.
 */
export async function fetchCauldronCandles(
  indexerBaseUrl: string,
  category: string,
  startSeconds: number,
  endSeconds: number,
  stepSeconds: number,
  signal?: AbortSignal,
): Promise<{ t: number; v: number }[]> {
  const url = `${indexerBaseUrl}/price/${category}/candlesticks?start=${Math.floor(startSeconds)}&end=${Math.floor(endSeconds)}&stepsize=${stepSeconds}`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`candlesticks ${response.status}`);
  const data = (await response.json()) as { candlesticks?: { time?: unknown; close?: unknown }[] };
  return (data?.candlesticks ?? [])
    .map((bar) => ({ t: Number(bar.time) * 1000, v: Number(bar.close) }))
    .filter((point) => Number.isFinite(point.t) && Number.isFinite(point.v) && point.v > 0);
}
