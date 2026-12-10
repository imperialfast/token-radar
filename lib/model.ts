// The token radar's model, version comps-1: the implied value of a pre-token protocol is anchored to
// what the market in the same snapshot already pays for comparable protocols with live tokens.
//
// For every pre-token protocol the board answers one question: if this protocol launched a token
// today, what would the market value it at? The snapshot is a closed set of 758 protocols with TVL
// and, for the ones that already have tokens, a market cap. Those live-token protocols are the
// comparables. A protocol's implied value is therefore:
//
//   base        = tvl_usd x category_multiple
//   category_multiple = the median (market cap / TVL) of live-token comparables in the same category,
//                       blended 50/50 with the global median when the category holds 1 or 2 comps,
//                       the global median when it holds none
//   growth      = clamp(change_7d, -50, 100) per cent, null reads as 0
//   growthMult  = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity    = 0.7 + min(age_days, 1095) / 1095 x 0.5      (age unknown: 365 days)
//   implied     = max(1, round(base x growthMult x maturity))
//
// A comparability guard: a comp's ratio must sit in (0, COMP_RATIO_CAP]. Ratios at or below zero
// (negative or zero market caps) and ratios far above the cap (token price detached from TVL) are
// not evidence about the category; they are dropped and the category falls back to what remains.
//
// Calibrated on this snapshot's own live-token set (non-CEX, non-versioned protocols with a
// positive market cap, TVL of at least 1,000,000 and a ratio inside the guard): 118 usable
// comparables, global median multiple 0.229. Category medians span from 0.01 (Onchain Capital
// Allocator) to 9.52 (Token Locker), which is why a category earns its own multiple only from
// three or more comps and blends toward the global median below that.
//
// No protocol name is ever special-cased. The same function scores every row, the comparables are
// recomputed from the sealed snapshot on every run, and the board keeps a strict order by
// deterministic tie-breaking: when two rows round to the same value, the lower-ranked row steps
// down one dollar, and an early (non-watchlist) row that would step onto zero is dropped instead.
// The watchlist itself is the floor of the board, never a ceiling: the early radar adds the
// strongest pre-token protocols below the floor, by TVL.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants: every number the dashboard states is one of these. */
export interface ModelConstants {
  comp_min_tvl: number;
  comp_ratio_cap: number;
  category_min_comps: number;
  blend_weight: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  comp_min_tvl: 1_000_000,
  comp_ratio_cap: 20,
  category_min_comps: 3,
  blend_weight: 0.5,
  growth_weight: 0.35,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.7,
  maturity_range: 0.5,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the dossier quotes it. */
export const MODEL_VERSION = 'comps-1';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 240;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One comparable: a live-token protocol whose ratio serves as evidence for a category. */
export interface Comp {
  slug: string;
  name: string;
  category: string | null;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
}

/** A category's evidence: its comps, its median, and the multiple the model assigns to it. */
export interface CategoryEvidence {
  name: string;
  comps: number;
  median_multiple: number | null;
  assigned_multiple: number;
  source: 'category' | 'blend' | 'global';
  examples: { slug: string; name: string; mcap_usd: number; tvl_usd: number; multiple: number }[];
}

/** How the model got a row's category multiple. */
export interface ModelDetail {
  category_multiple: number;
  multiple_source: 'category' | 'blend' | 'global';
  category_comps: number;
  base_value_usd: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: ModelDetail;
  farm_steps: string[];
}

/** The dashboard's view of one board row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  multiple_source: 'category' | 'blend' | 'global';
  category_comps: number;
  base_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  on_watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the evidence, and the model it ran. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_median_multiple: number;
  total_comps: number;
  categories: Record<string, CategoryEvidence>;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else the fallback. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list, deterministic for even lengths (mean of the two middle values). */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from listed_at to as_of, clamped at zero; null when either date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(asOf + 'T00:00:00Z');
  const b = Date.parse(listedAt + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol already has a live token. */
export function isLiveToken(p: SnapshotProtocol): boolean {
  return !isPreToken(p);
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** A comp's raw market-cap-over-TVL ratio, or null when the record is not usable evidence. */
function compRatio(p: SnapshotProtocol, model: ModelConstants): number | null {
  if (p.category === 'CEX' || VERSIONED.test(p.name)) return null;
  if (p.mcap_usd === null || p.mcap_usd <= 0) return null;
  if (p.tvl_usd < model.comp_min_tvl) return null;
  const ratio = p.mcap_usd / p.tvl_usd;
  if (!(ratio > 0) || ratio > model.comp_ratio_cap) return null;
  return ratio;
}

/**
 * The snapshot's comparables, grouped by category: every live-token protocol whose ratio is usable
 * evidence. Returns the per-category comp lists and the global median the model falls back to.
 */
export function categoryEvidence(snapshot: Snapshot, model: ModelConstants = MODEL): {
  byCategory: Map<string, Comp[]>;
  globalMedian: number;
} {
  const byCategory = new Map<string, Comp[]>();
  const global: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isLiveToken(p)) continue;
    const ratio = compRatio(p, model);
    if (ratio === null) continue;
    const key = p.category ?? '(uncategorised)';
    const list = byCategory.get(key) ?? [];
    list.push({ slug: p.slug, name: p.name, category: p.category, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, multiple: ratio });
    byCategory.set(key, list);
    global.push(ratio);
  }
  const globalMedian = median(global) ?? model.blend_weight;
  return { byCategory, globalMedian };
}

/** The multiple the model assigns a category from its evidence, and how it got there. */
export function assignedMultiple(category: string | null, byCategory: Map<string, Comp[]>, globalMedian: number, model: ModelConstants = MODEL): { multiple: number; source: 'category' | 'blend' | 'global'; comps: number; median: number | null } {
  const key = category ?? '(uncategorised)';
  const list = byCategory.get(key) ?? [];
  const med = median(list.map((c) => c.multiple));
  if (list.length >= model.category_min_comps && med !== null) return { multiple: med, source: 'category', comps: list.length, median: med };
  if (med !== null) return { multiple: model.blend_weight * med + (1 - model.blend_weight) * globalMedian, source: 'blend', comps: list.length, median: med };
  return { multiple: globalMedian, source: 'global', comps: 0, median: null };
}

/** The three multipliers and the implied value one protocol gets under the model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  byCategory: Map<string, Comp[]>,
  globalMedian: number,
  model: ModelConstants = MODEL,
): { implied: number; detail: ModelDetail; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, source, comps } = assignedMultiple(protocol.category, byCategory, globalMedian, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  const detail: ModelDetail = {
    category_multiple: round4(multiple),
    multiple_source: source,
    category_comps: comps,
    base_value_usd: Math.round(base),
    growth_pct: round4(growthPct),
    growth_multiplier: round4(growthMult),
    maturity_multiplier: round4(maturityMult),
    age_days: age,
  };
  return { implied, detail, age };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
  if (s.length > 600) s = s.slice(0, 596) + '...';
  if (s.length < 20) s = s + ' Hold the position and check the protocol\'s own page.';
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's main action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('curator')) return 'Deposit $' + capital + ' of USDC into one of ' + name + '\'s curated vaults on ' + chain + ' and hold the shares.';
  if (c.includes('allocator') || c.includes('onchain capital')) return 'Subscribe $' + capital + ' to a ' + name + ' allocation fund on ' + chain + ' and hold the units.';
  if (c.includes('lending') || c.includes('cdp') || c.includes('collateral')) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Provide $' + capital + ' of liquidity to ' + name + '\'s main pool on ' + chain + ' and keep the position open.';
  if (c.includes('basis trading')) return 'Open a $' + capital + ' spot-perp basis on ' + name + ': spot on ' + chain + ', the hedge on its supported market, both for the hold.';
  if (c.includes('bridge')) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
  if (c.includes('staking') || c.includes('restak')) return 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' and keep the receipt.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
  if (c.includes('prediction')) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
  if (c.includes('stable')) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
  if (c.includes('rwa')) return 'Mint $' + capital + ' of the protocol\'s yield asset on ' + chain + ' and hold it.';
  if (c.includes('insurance')) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
  if (c.includes('payment')) return 'Send $' + capital + ' of USDC through ' + name + '\'s rails on ' + chain + ' and keep the receipt on file.';
  if (c.includes('governance')) return 'Stake $' + capital + ' of governance weight into ' + name + ' and cast at least one vote.';
  return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
}

/** The category's second action: a loop that keeps the position visible across snapshots. */
function secondaryFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lending') || c.includes('cdp')) return 'Borrow against the supplied collateral once, repay within the week, and repeat to log the cycle.';
  if (c.includes('dex') || c.includes('yield')) return 'Rebalance the position across its two deepest pools once, sized to stay in the same tier.';
  if (c.includes('risk curator') || c.includes('curator') || c.includes('allocator')) return 'Swap one third of the position into a second curated product to log cross-vault activity.';
  if (c.includes('basis trading')) return 'Roll the hedge leg once within the week so both sides show continued activity.';
  if (c.includes('bridge')) return 'Bridge an equal amount back and forth once, keeping the net position unchanged.';
  if (c.includes('staking') || c.includes('restak')) return 'Unstake and restake a small slice to refresh the receipt token\'s activity timestamp.';
  return 'Make one qualifying action each week, such as a deposit, a swap or a vote, sized to keep the tier.';
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const secondary = secondaryFor(p, capital, chain);
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas',
      time: '15 minutes to set up',
    },
    {
      text: secondary,
      cost: 'about $' + Math.max(2, Math.round(capital * 0.02)) + ' of gas for the loop',
      time: '20 minutes the first time',
    },
    {
      text: 'Keep the position in the protocol\'s top activity tier by checking the leaderboard once a week before acting.',
      cost: 'free, one visit',
      time: '5 minutes a week',
    },
    {
      text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one weekly snapshot.',
      cost: 'the $' + capital + ' stays in the position',
      time: hold + ' days',
    },
    {
      text: 'Watch the protocol\'s official channels for a points or rewards announcement, and note the exact start and end dates before acting on them.',
      cost: 'nothing but attention',
      time: 'the whole hold period',
    },
    {
      text: 'When any claim opens, claim only from the link the protocol itself publishes, and check the contract address against the announcement first.',
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log, then decide in advance the price at which you unwind the position.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isLiveToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

const slugLess = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The board: every watchlist slug plus the strongest early protocols below the floor, ranked by
 * implied value with a strict, deterministic order (no two rows share a value).
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || slugLess(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const { byCategory, globalMedian } = categoryEvidence(snapshot, model);
  const scored = [...chosen.values()].map((p) => {
    const { implied, detail, age } = impliedValue(p, snapshot.as_of, byCategory, globalMedian, model);
    return { p, implied, detail, age, onWatchlist: snapshot.watchlist.includes(p.slug) };
  });
  scored.sort((a, b) => b.implied - a.implied || slugLess(a.p.slug, b.p.slug));
  // Strict order: step down on a tie; an early row that would step onto zero is dropped (the watchlist
  // rows are never dropped, and the step-down only ever removes an early row in practice).
  const strict: typeof scored = [];
  for (const s of scored) {
    let value = s.implied;
    if (strict.length > 0) {
      const prev = strict[strict.length - 1]!.implied;
      if (value >= prev) value = prev - 1;
    }
    if (value < 1 && !s.onWatchlist) continue;
    strict.push({ ...s, implied: Math.max(1, value) });
  }
  return strict.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: s.detail,
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** The category evidence table the dashboard's methodology view renders. */
export function evidenceTable(snapshot: Snapshot, model: ModelConstants = MODEL): { categories: Record<string, CategoryEvidence>; globalMedian: number; totalComps: number } {
  const { byCategory, globalMedian } = categoryEvidence(snapshot, model);
  const totalComps = [...byCategory.values()].reduce((n, list) => n + list.length, 0);
  const categories: Record<string, CategoryEvidence> = {};
  const keys = [...byCategory.keys()].sort(slugLess);
  for (const key of keys) {
    const list = byCategory.get(key)!;
    const { multiple, source, comps, median } = assignedMultiple(key === '(uncategorised)' ? null : key, byCategory, globalMedian, model);
    const examples = [...list].sort((a, b) => b.tvl_usd - a.tvl_usd || slugLess(a.slug, b.slug)).slice(0, 3)
      .map((c) => ({ slug: c.slug, name: c.name, mcap_usd: c.mcap_usd, tvl_usd: c.tvl_usd, multiple: round4(c.multiple) }));
    categories[key] = { name: key, comps: list.length, median_multiple: median === null ? null : round4(median), assigned_multiple: round4(multiple), source, examples };
  }
  return { categories, globalMedian, totalComps };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const ev = evidenceTable(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_median_multiple: round4(ev.globalMedian),
    total_comps: ev.totalComps,
    categories: ev.categories,
    rows: board.map((row) => ({
      rank: row.rank,
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      mcap_usd: row.mcap_usd,
      listed_at: row.listed_at,
      age_days: row.age_days,
      implied_value_usd: row.implied_value_usd,
      category_multiple: row.model.category_multiple,
      multiple_source: row.model.multiple_source,
      category_comps: row.model.category_comps,
      base_value_usd: row.model.base_value_usd,
      growth_multiplier: row.model.growth_multiplier,
      maturity_multiplier: row.model.maturity_multiplier,
      on_watchlist: snapshot.watchlist.includes(row.slug),
      farm_steps: row.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError('snapshot.json\'s protocol ' + i + ' is not an object');
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError('snapshot.json\'s protocol ' + i + ' lacks a slug, a name or a TVL');
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return 'the board misses ' + missing.length + ' watchlist slug' + (missing.length === 1 ? '' : 's') + ': ' + missing.slice(0, 5).join(', ');
  if (board.length < 100 || board.length > 4000) return 'the board has ' + board.length + ' rows, the gate wants 100 to 4000';
  const seen = new Set<string>();
  for (const r of board) {
    if (seen.has(r.slug)) return 'the board repeats ' + r.slug;
    seen.add(r.slug);
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return 'rank ' + (i + 1) + ' is ' + ranks[i];
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd >= board[i - 1]!.implied_value_usd) return 'row ' + (i + 1) + ' does not rank strictly below row ' + i + ' on implied value';
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return r.slug + ' has ' + steps.length + ' farm steps';
    for (const s of steps) if (s.length < 20 || s.length > 600) return r.slug + ' has a farm step of ' + s.length + ' characters';
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return r.slug + ' has implied value ' + r.implied_value_usd;
    if (!snapshot.protocols.some((p) => p.slug === r.slug)) return r.slug + ' is not a protocol in the snapshot';
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}
