// "Purze picks": a plain checklist that ranks Cauldron tokens for a Spot Grid or Limit Order.
// It is NOT an AI and not advice. It looks at three things and shows its reasons for every pick:
//   1. Liquidity: a deep pool means orders move the price less.
//   2. The last 24 hours of prices: how far the price swung, whether it went up and down (choppy,
//      which suits grids) or in one direction (a trend, which hurts grids), and how steadily it traded.
//   3. Movement: a token that does not move gives a grid nothing to trade.
// Everything is a pure function of the numbers it is given, so the same data always gives the same list.

export interface RecommendationInput {
  category: string;
  /** Pool liquidity in sats. */
  tvlSats: number;
  /** Prices over the last 24 hours, oldest first (any unit, as long as it is the same throughout). */
  prices: number[];
}

export interface RecommendationResult {
  category: string;
  /** 0 to 100. */
  score: number;
  tvlBch: number;
  /** High minus low over the period, as a percent of the average price. */
  rangePercent: number;
  /** Absolute change from first to last price, in percent. */
  netPercent: number;
  /** 0 (one straight line) to 1 (up and down a lot). */
  choppiness: number;
  /** Short plain-language points in favour. */
  reasons: string[];
  /** Things to be careful about. Empty when there is nothing notable. */
  cautions: string[];
}

export const RECOMMENDATION_MIN_TVL_SATS = 100_000_000; // 1 BCH
export const RECOMMENDATION_MIN_POINTS = 8;
export const RECOMMENDATION_MIN_RANGE_PERCENT = 1.5;
export const RECOMMENDATION_LIMIT = 5;

const SATS_PER_BCH = 100_000_000;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** 0 for a pool of 1 BCH, 1 for 100 BCH or more (log scale). */
function liquidityScore(tvlBch: number): number {
  if (tvlBch <= 1) return 0;
  return clamp(Math.log10(tvlBch) / 2, 0, 1);
}

/** Best between a clear swing (about 8% to 15%) and not so wild that it is a pump or dump. */
function movementScore(rangePercent: number): number {
  if (rangePercent < 1) return 0;
  if (rangePercent < 8) return (rangePercent - 1) / 7;
  if (rangePercent <= 15) return 1;
  if (rangePercent <= 40) return 1 - ((rangePercent - 15) / 25) * 0.7;
  return 0.3;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Scores one token. Returns null when it is not usable at all (too thin, too quiet or too little history). */
export function scoreRecommendation(input: RecommendationInput): RecommendationResult | null {
  const prices = input.prices.filter((price) => Number.isFinite(price) && price > 0);
  const tvlBch = input.tvlSats / SATS_PER_BCH;
  if (input.tvlSats < RECOMMENDATION_MIN_TVL_SATS || prices.length < RECOMMENDATION_MIN_POINTS) return null;

  const first = prices[0];
  const last = prices[prices.length - 1];
  const high = Math.max(...prices);
  const low = Math.min(...prices);
  const mean = prices.reduce((sum, price) => sum + price, 0) / prices.length;
  const rangePercent = ((high - low) / mean) * 100;
  if (rangePercent < RECOMMENDATION_MIN_RANGE_PERCENT) return null; // no movement, nothing for a grid to trade

  const netPercent = (Math.abs(last - first) / first) * 100;
  let path = 0;
  let activeSteps = 0;
  for (let i = 1; i < prices.length; i++) {
    const step = Math.abs(prices[i] - prices[i - 1]);
    path += step;
    if (step / prices[i - 1] > 0.0005) activeSteps++;
  }
  // 1 means the price went straight from first to last; near 0 means it wandered up and down.
  const efficiency = path > 0 ? clamp(Math.abs(last - first) / path, 0, 1) : 1;
  const choppiness = 1 - efficiency;
  const activeRatio = activeSteps / (prices.length - 1);

  const liquidity = liquidityScore(tvlBch);
  const movement = movementScore(rangePercent);
  const chop = choppiness * 0.6 + (1 - clamp(netPercent / 15, 0, 1)) * 0.4;
  const activity = clamp(activeRatio / 0.5, 0, 1);
  const score = Math.round(100 * (0.35 * liquidity + 0.3 * movement + 0.2 * chop + 0.15 * activity));

  const reasons: string[] = [];
  if (tvlBch >= 20) reasons.push(`deep pool (${round1(tvlBch)} BCH)`);
  else if (tvlBch >= 5) reasons.push(`decent pool (${round1(tvlBch)} BCH)`);
  if (rangePercent >= 4 && rangePercent <= 25) reasons.push(`swung ${round1(rangePercent)}% in 24h`);
  if (choppiness >= 0.6) reasons.push('moves up and down');
  if (activeRatio >= 0.5) reasons.push('trades steadily');

  const cautions: string[] = [];
  if (tvlBch < 5) cautions.push('thin pool: bigger orders move the price');
  if (rangePercent > 25) cautions.push(`very volatile (${round1(rangePercent)}% swing)`);
  if (netPercent > 15 && choppiness < 0.5) cautions.push('strong one-way move: grids can lose in a trend');
  if (activeRatio < 0.25) cautions.push('trades rarely: orders may wait a long time');

  return { category: input.category, score, tvlBch: round1(tvlBch), rangePercent: round1(rangePercent), netPercent: round1(netPercent), choppiness: Math.round(choppiness * 100) / 100, reasons, cautions };
}

/** Best first. Ties go to the deeper pool, then to the category so the order never flickers. */
export function topRecommendations(results: RecommendationResult[], limit = RECOMMENDATION_LIMIT): RecommendationResult[] {
  return [...results].sort((a, b) => b.score - a.score || b.tvlBch - a.tvlBch || a.category.localeCompare(b.category)).slice(0, limit);
}

export function rankRecommendations(inputs: RecommendationInput[], limit = RECOMMENDATION_LIMIT): RecommendationResult[] {
  return topRecommendations(
    inputs.map((input) => scoreRecommendation(input)).filter((result): result is RecommendationResult => result !== null),
    limit,
  );
}

/** Which tokens are worth fetching price history for: the deepest pools plus the biggest 24h movers. */
export function recommendationCandidates(
  tokens: Array<{ category: string; tvlSats?: number; change24hPercent?: number | null }>,
  deepest = 14,
  movers = 10,
): string[] {
  const usable = tokens.filter((token) => token.tvlSats !== undefined && token.tvlSats >= RECOMMENDATION_MIN_TVL_SATS);
  const byTvl = [...usable].sort((a, b) => (b.tvlSats ?? 0) - (a.tvlSats ?? 0)).slice(0, deepest);
  const byMove = usable
    .filter((token) => token.change24hPercent !== null && token.change24hPercent !== undefined && Number.isFinite(token.change24hPercent))
    .sort((a, b) => Math.abs(b.change24hPercent as number) - Math.abs(a.change24hPercent as number))
    .slice(0, movers);
  return [...new Set([...byTvl, ...byMove].map((token) => token.category))];
}
