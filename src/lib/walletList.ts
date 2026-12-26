/** Pure helpers for the wallet list: search, filters, pins, sorting, saved figures. */

export type WalletListFilter = 'all' | 'cauldron' | 'trading' | 'nfts' | 'locked';
export type WalletListSort = 'recent' | 'name' | 'balance' | 'added';

export type WalletListRow = {
  lockedSats?: bigint;
  name: string;
  /** Position in the stored list (the "Added" order). */
  index: number;
  lastUsed: number;
  /** Spendable BCH plus the Cauldron position value. */
  totalSats: bigint;
  inCauldron: boolean;
  trading: boolean;
  nfts: boolean;
  /** True only when every figure was checked and there is nothing in the wallet. */
  empty: boolean;
};

export function isWalletEmpty(facts: {
  balanceKnown: boolean;
  sats: bigint;
  hasTokens: boolean | undefined;
  cauldronChecked: boolean;
  cauldronSats: bigint;
  trading: boolean;
}): boolean {
  return facts.balanceKnown && facts.cauldronChecked && facts.hasTokens === false
    && facts.sats === 0n && facts.cauldronSats === 0n && !facts.trading;
}

export function buildWalletList(rows: WalletListRow[], options: {
  active: string;
  pinned: ReadonlySet<string>;
  sort: WalletListSort;
  filter: WalletListFilter;
  query: string;
  /** Decides whether a wallet name matches the (trimmed, lower-cased) search; defaults to "contains". */
  match?: (name: string, query: string) => boolean;
}): { shown: WalletListRow[]; empty: WalletListRow[] } {
  const { active, pinned, sort, filter } = options;
  const query = options.query.trim().toLocaleLowerCase();
  const rank = (row: WalletListRow) => (row.name === active ? 0 : pinned.has(row.name) ? 1 : 2);
  const compare = (a: WalletListRow, b: WalletListRow) => {
    let order = filter === 'locked' ? Number((b.lockedSats ?? 0n) - (a.lockedSats ?? 0n)) : rank(a) - rank(b);
    if (order) return order;
    if (sort === 'recent') order = b.lastUsed - a.lastUsed;
    else if (sort === 'name') order = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
    else if (sort === 'balance') order = b.totalSats > a.totalSats ? 1 : b.totalSats < a.totalSats ? -1 : 0;
    return order || a.index - b.index;
  };
  const matching = rows
    .filter((row) => !query || (options.match ? options.match(row.name, query) : row.name.toLocaleLowerCase().includes(query)))
    .filter((row) => filter === 'all'
      || (filter === 'cauldron' && row.inCauldron)
      || (filter === 'trading' && row.trading)
      || (filter === 'nfts' && row.nfts)
      || (filter === 'locked' && (row.lockedSats ?? 0n) > 0n))
    .sort(compare);
  // Searching or filtering shows every match; only the plain list tucks empty wallets away.
  if (query || filter !== 'all') return { shown: matching, empty: [] };
  const collapsible = (row: WalletListRow) => row.empty && rank(row) === 2;
  return { shown: matching.filter((row) => !collapsible(row)), empty: matching.filter(collapsible) };
}

export type SavedWalletFigures = {
  sats?: bigint;
  hasTokens?: boolean;
  nfts?: boolean;
  cauldronSats?: bigint;
  poolCount?: number;
};

export function serializeWalletFigures(figures: Record<string, SavedWalletFigures>): string {
  return JSON.stringify(figures, (_key, value) => (typeof value === 'bigint' ? value.toString() : value));
}

export function parseWalletFigures(raw: string | null): Record<string, SavedWalletFigures> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const sats = (value: unknown) => (typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value) : undefined);
  const flag = (value: unknown) => (typeof value === 'boolean' ? value : undefined);
  const entries = Object.entries(parsed).flatMap(([name, value]) => {
    if (!value || typeof value !== 'object') return [];
    const v = value as Record<string, unknown>;
    const figures: SavedWalletFigures = {
      sats: sats(v.sats),
      hasTokens: flag(v.hasTokens),
      nfts: flag(v.nfts),
      cauldronSats: sats(v.cauldronSats),
      poolCount: typeof v.poolCount === 'number' ? v.poolCount : undefined,
    };
    return [[name, figures] as const];
  });
  return Object.fromEntries(entries);
}

export async function forEachWithLimit<T>(items: readonly T[], limit: number, task: (item: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
}
