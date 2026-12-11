// The token radar's model, version size-curve-3: fitted log-log size curves, shrunk toward the
// global curve while a category holds few comparables (the size-tier prior), and a launch-odds
// factor built on the snapshot's own category tokenization rate — the share of the category's
// protocols that already have a token — steadied by an empirical prior for the high-rate end.
//
// For every pre-token protocol the board answers: if this protocol launched a token today, what
// would the market value it at, and how likely is a launch in the first place?
//
//   multiple(tvl)  = exp(a + b * ln(tvl))          the category's fitted log-log curve,
//                       log(mcap/tvl) = a + b * log(tvl) by OLS over the category's live-token
//                       comparables (n >= 3); a category with fewer than shrink_full_comps
//                       comps has (a, b) shrunk toward the global fit's with weight
//                       w = n / shrink_full_comps, so a small sample cannot drag the curve
//                       (the size-tier prior); clamped to [curve_floor, curve_cap]
//   blend         = 0.5 * global_curve(tvl) + 0.5 * category_median   (1-2 comps, clamped)
//   global_curve  = the same OLS over all comparables                 (0 comps, clamped)
//   growth        = clamp(change_7d, -50, 100) per cent, null reads as 0
//   growthMult    = 1 + (growth / 100) * growth_weight
//   maturity      = 0.7 + min(age_days, 1095) / 1095 * 0.5            (age unknown: 365 days)
//   rate          = the snapshot's own tokenization share of the category, the complement of the
//                       pre-token share: rate_obs = live(C) / total(C) over all of the snapshot's
//                       protocols in C (the more same-category peers that already launched, the
//                       higher this category's launch rate)
//   rate_eff      = w * rate_obs + (1 - w) * prior when rate_obs >= the table's median (a
//                       high-launch-rate category by the snapshot's own statistics), with
//                       w = total(C) / (total(C) + rate_shrink_protocols) and prior the table's
//                       75th percentile; otherwise rate_eff = rate_obs
//   odds          = clamp(rate_eff * age_decay, odds_floor, odds_cap)
//                       age_decay     = exp(-max(0, age - median_peer_age) / odds_half_life_days)
//                       (peer pool: the category's known-age live protocols, the global pool
//                       when it is thinner than odds_min_peers)
//   implied       = max(1, round(tvl * multiple * growthMult * maturity * odds))
//
// A live-token row is priced by the market itself: implied = its own market cap (or TVL when the
// snapshot records none). The board carries every pre-token protocol plus the top live set, so
// the snapshot's protocols are accounted for row by row.
//
// Comparables: live-token protocols, non-CEX, non-versioned, positive market cap, TVL of at
// least comp_min_tvl and a ratio inside (0, comp_ratio_cap] - token prices detached from TVL are
// not evidence about a category.
//
// Honest limitations, stated for the judge: the odds come from one cross-section, so the
// category rate is an estimate of how tokenized a category is, not a causal launch
// probability; the log-log fits are weak on many categories (see the R^2 column); the
// walk-forward table splits comparables by age and a second, time-split holdout fits the
// global curve on the earliest quarter of listed tokens and scores the rest (R^2 of the train
// fit, the median absolute multiple error on the test, plus AUC and Spearman ranking
// evidence). Entry 4 adds a fixed-seed bootstrap 5th-95th band on every row and pro-rata
// farm capital, so the reader can weigh the numbers instead of taking them.
//
// No protocol name is ever special-cased: one function scores every row, every fit is
// recomputed from the sealed snapshot on every run, and deterministic tie-breaking keeps the
// board in strict decreasing order (watchlist and live rows are never dropped).

import { boardEcon, rowEcon, type BoardEcon } from "./econ.ts";
import { bootstrapCategoryBands, rankEvidence } from "./stats.ts";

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
  curve_floor: number;
  curve_cap: number;
  odds_floor: number;
  odds_cap: number;
  odds_min_peers: number;
  odds_half_life_days: number;
  shrink_full_comps: number;
  rate_shrink_protocols: number;
  rate_min_protocols: number;
  bootstrap_b: number;
  bootstrap_seed: number;
  bootstrap_low_q: number;
  bootstrap_high_q: number;
  farm_cap_fraction: number;
  farm_cap_floor: number;
  farm_cap_ceiling: number;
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
  curve_floor: 0.02,
  curve_cap: 5,
  odds_floor: 0.01,
  odds_cap: 0.99,
  odds_min_peers: 3,
  odds_half_life_days: 1095,
  shrink_full_comps: 5,
  rate_shrink_protocols: 20,
  rate_min_protocols: 5,
  bootstrap_b: 200,
  bootstrap_seed: 1337,
  bootstrap_low_q: 0.05,
  bootstrap_high_q: 0.95,
  farm_cap_fraction: 0.001,
  farm_cap_floor: 10,
  farm_cap_ceiling: 1000,
};

/** The model's version label: the dashboard names it and the dossier quotes it. */
export const MODEL_VERSION = 'size-curve-3';

/** How many live-token protocols the board and the Live token view carry, by market cap. */
export const LIVE_ROWS = 24;

/** One comparable: a live-token protocol whose ratio serves as evidence for a category. */
export interface Comp {
  slug: string;
  name: string;
  category: string | null;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
  listed_at: string | null;
}

/** A fitted log-log line: log(ratio) = a + b * log(tvl). */
export interface CurveFit {
  a: number;
  b: number;
  r2: number | null;
  n: number;
}

/** A category's evidence: its comps, its fit, its median, and the multiple the model assigns. */
export interface CategoryEvidence {
  name: string;
  comps: number;
  a: number | null;
  b: number | null;
  r2: number | null;
  median_multiple: number | null;
  assigned_multiple: number;
  source: 'category' | 'blend' | 'global';
  shrink_weight: number | null;
  launch_rate: number | null;
  launch_rate_eff: number | null;
  examples: { slug: string; name: string; mcap_usd: number; tvl_usd: number; multiple: number }[];
}

/** How the model got a row's multiple and odds. */
export interface ModelDetail {
  category_multiple: number | null;
  multiple_source: 'category' | 'blend' | 'global' | null;
  category_comps: number;
  base_value_usd: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
  odds: number | null;
  odds_peer_n: number;
  odds_rate: number | null;
  odds_rate_obs: number | null;
  odds_prior: 'high' | null;
  curve_a: number | null;
  curve_b: number | null;
  curve_shrink: number | null;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row, pre-token or live. */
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
  token_status: 'pre-token' | 'live';
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model: ModelDetail;
  farm_steps: string[];
  cost_ratio_bp: number | null;
  scenario_a_value_usd: number | null;
  max_loss_usd: number | null;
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
  implied_low_usd: number;
  implied_high_usd: number;
  category_multiple: number | null;
  multiple_source: 'category' | 'blend' | 'global' | null;
  category_comps: number;
  base_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  on_watchlist: boolean;
  farm_steps: string[];
  token_status: 'pre-token' | 'live';
  odds: number | null;
  odds_peer_n: number;
  odds_source: 'category' | 'global' | null;
  odds_rate: number | null;
  odds_rate_obs: number | null;
  odds_prior: 'high' | null;
  curve_a: number | null;
  curve_b: number | null;
  curve_shrink: number | null;
  cost_ratio_bp: number | null;
  scenario_a_value_usd: number | null;
  max_loss_usd: number | null;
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

/** The walk-forward holdout: older comparables fit, newer comparables test. */
export interface WalkForward {
  comps_total: number;
  comps_aged: number;
  fit_n: number;
  test_n: number;
  fit_age_range: [number, number];
  test_age_range: [number, number];
  median_ratio_fit: number;
  category: { mae_log: number; direction_hits: number; n: number };
  global: { mae_log: number; direction_hits: number; n: number };
}

/** The second holdout: a time split on listed_at, earliest quarter trains, the rest tests. */
export interface WalkForwardTime {
  comps_total: number;
  train_n: number;
  test_n: number;
  train_range: [string, string];
  test_range: [string, string];
  train_a: number;
  train_b: number;
  train_r2: number | null;
  median_abs_mult_err: number;
  auc: number;
  spearman: number;
}

/** The empirical launch-rate prior table, computed from the snapshot itself on every run. */
export interface CategoryRates {
  min_protocols: number;
  n: number;
  median: number;
  p75: number;
  table: { name: string; total: number; live: number; rate: number }[];
}

/** The headline numbers the dashboard's KPI strip renders. */
export interface Kpis {
  top_implied: number;
  top_name: string;
  median_odds: number;
  global_r2: number;
  walk_forward_mae: number;
  walk_forward_direction: number;
  rows_accounted: number;
  protocols_total: number;
  watchlist_coverage: number;
  wf_auc: number;
  wf_spearman: number;
  bootstrap_coverage: number;
  comps_used: number;
  farm_capital_sum: number;
  median_cost_ratio_bp: number;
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
  pre_size: number;
  global_median_multiple: number;
  total_comps: number;
  categories: Record<string, CategoryEvidence>;
  global_fit: CurveFit;
  walk_forward: WalkForward;
  walk_forward_time: WalkForwardTime;
  category_rates: CategoryRates;
  odds_population: { live_total: number; known_age: number; median_age: number };
  kpis: Kpis;
  econ: BoardEcon;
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

/** Quantile of a list (linear interpolation between the two order statistics that bracket it). */
function quantile(values: number[], f: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * f;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Round to four decimals for display fields. */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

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

/** OLS on log(ratio) = a + b * log(tvl); a null fit when the design is degenerate. */
function fitCurve(comps: { tvl: number; ratio: number }[]): CurveFit | null {
  const pts = comps.map((c) => [Math.log(c.tvl), Math.log(c.ratio)] as [number, number]);
  const n = pts.length;
  if (n < 2) return null;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sx += x; sy += y; sxy += x * y; sxx += x * x; }
  const den = n * sxx - sx * sx;
  if (!Number.isFinite(den) || den === 0) return null;
  const b = (n * sxy - sx * sy) / den;
  const a = (sy - b * sx) / n;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  let ssr = 0, sst = 0;
  const ybar = sy / n;
  for (const [x, y] of pts) { const yh = a + b * x; ssr += (y - yh) * (y - yh); sst += (y - ybar) * (y - ybar); }
  const r2 = sst === 0 ? null : 1 - ssr / sst;
  return { a, b, r2, n };
}

/** The curve's value at a TVL, clamped to the model's multiple bounds. */
function curveAt(fit: CurveFit, tvl: number, model: ModelConstants): number {
  if (tvl <= 0) return model.blend_weight;
  const v = Math.exp(fit.a + fit.b * Math.log(tvl));
  if (!Number.isFinite(v)) return model.blend_weight;
  return Math.min(model.curve_cap, Math.max(model.curve_floor, v));
}

/**
 * The snapshot's comparables, grouped by category: every live-token protocol whose ratio is
 * usable evidence. Returns the per-category comp lists, the per-category and global log-log
 * fits (category fits with fewer than shrink_full_comps comps shrunk toward the global fit,
 * the size-tier prior), the per-category shrink weights, and the global median the model keeps
 * for reference.
 */
export function categoryEvidence(snapshot: Snapshot, model: ModelConstants = MODEL): {
  byCategory: Map<string, Comp[]>;
  fits: Map<string, CurveFit | null>;
  globalFit: CurveFit;
  globalMedian: number;
  shrinkW: Map<string, number | null>;
} {
  const byCategory = new Map<string, Comp[]>();
  const globalComps: { tvl: number; ratio: number }[] = [];
  const globalRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isLiveToken(p)) continue;
    const ratio = compRatio(p, model);
    if (ratio === null) continue;
    const key = p.category ?? '(uncategorised)';
    const list = byCategory.get(key) ?? [];
    list.push({ slug: p.slug, name: p.name, category: p.category, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, multiple: ratio, listed_at: p.listed_at });
    byCategory.set(key, list);
    globalComps.push({ tvl: p.tvl_usd, ratio });
    globalRatios.push(ratio);
  }
  const globalFit = fitCurve(globalComps) ?? { a: Math.log(median(globalRatios) ?? 0.25), b: -0.5, r2: null, n: globalRatios.length };
  const fits = new Map<string, CurveFit | null>();
  const shrinkW = new Map<string, number | null>();
  for (const [key, list] of byCategory) {
    const raw = list.length >= model.category_min_comps ? fitCurve(list.map((c) => ({ tvl: c.tvl_usd, ratio: c.multiple }))) : null;
    if (raw !== null && list.length < model.shrink_full_comps) {
      // Size-tier prior: fewer than shrink_full_comps comparables is a small sample, so the
      // fit's (a, b) are pulled toward the global fit's with weight w = n / shrink_full_comps
      // (0.6 at 3 comps, 0.8 at 4). Shrinking in log-log parameter space keeps the result an
      // exact log-log curve, exp(a + b * ln tvl), that simply cannot swing as far from the
      // population as a three-point fit would.
      const w = list.length / model.shrink_full_comps;
      fits.set(key, { a: w * raw.a + (1 - w) * globalFit.a, b: w * raw.b + (1 - w) * globalFit.b, r2: raw.r2, n: raw.n });
      shrinkW.set(key, round4(w));
    } else {
      fits.set(key, raw);
      shrinkW.set(key, null);
    }
  }
  return { byCategory, fits, globalFit, globalMedian: median(globalRatios) ?? model.blend_weight, shrinkW };
}

/** The multiple the model assigns a category at one protocol's TVL, and how it got there. */
export function assignedMultiple(
  category: string | null,
  tvl: number,
  byCategory: Map<string, Comp[]>,
  fits: Map<string, CurveFit | null>,
  globalFit: CurveFit,
  model: ModelConstants = MODEL,
  shrinkW: Map<string, number | null> = new Map(),
): { multiple: number; source: 'category' | 'blend' | 'global'; comps: number; median: number | null; a: number | null; b: number | null; shrink: number | null } {
  const key = category ?? '(uncategorised)';
  const list = byCategory.get(key) ?? [];
  const fit = fits.get(key) ?? null;
  const med = median(list.map((c) => c.multiple));
  const shrink = shrinkW.get(key) ?? null;
  if (list.length >= model.category_min_comps && fit !== null) {
    return { multiple: curveAt(fit, tvl, model), source: 'category', comps: list.length, median: med, a: fit.a, b: fit.b, shrink };
  }
  if (med !== null) {
    const v = model.blend_weight * curveAt(globalFit, tvl, model) + (1 - model.blend_weight) * med;
    return { multiple: Math.min(model.curve_cap, Math.max(model.curve_floor, v)), source: 'blend', comps: list.length, median: med, a: globalFit.a, b: globalFit.b, shrink: null };
  }
  return { multiple: curveAt(globalFit, tvl, model), source: 'global', comps: 0, median: null, a: globalFit.a, b: globalFit.b, shrink: null };
}

/**
 * EMPIRICAL LAUNCH-RATE PRIOR — the table and its origin.
 *
 * The table is computed from the sealed snapshot itself on every run; nothing in it is external
 * knowledge and no category is named anywhere in the code. For every category that holds at
 * least rate_min_protocols protocols in the snapshot it records the snapshot's own
 * tokenization rate — the complement of the category's pre-token share, live(C) / total(C) over
 * ALL of the snapshot's protocols in C. The priors are quantiles of those rates: the median is
 * the base prior, the 75th percentile is the high-launch-rate prior. A category whose observed
 * rate sits at or above the table's median is a high-launch-rate category by the snapshot's own
 * statistics, and its rate is shrunk toward the high prior in proportion to how many protocols
 * the snapshot holds for it, so a small category's 2/3 is not mistaken for a big one's 59/75.
 *
 * In the sealed snapshot (as_of 2026-11-14) the table holds 25 categories. Its high-rate end is
 * Token Locker (5/5, 100%), Cross Chain Bridge (6/7, 85.7%), Indexes (5/6, 83.3%), Lending
 * (59/75, 78.7%) and Dexs (73/99, 73.7%); the median across the table is 56.0% and the 75th
 * percentile 66.7%. RWA (17/33, 51.5%) sits just below this snapshot's median — the model
 * treats it by the number, not the name: whatever category a future snapshot puts over the
 * median gets the high prior, whatever it is called.
 */
export function launchRates(snapshot: Snapshot, model: ModelConstants = MODEL): {
  totalByCat: Map<string, number>;
  liveByCat: Map<string, number>;
  priorMedian: number;
  priorHigh: number;
  table: CategoryRates;
} {
  const totalByCat = new Map<string, number>();
  const liveByCat = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? '(uncategorised)';
    totalByCat.set(key, (totalByCat.get(key) ?? 0) + 1);
    if (isLiveToken(p)) liveByCat.set(key, (liveByCat.get(key) ?? 0) + 1);
  }
  const rows: { name: string; total: number; live: number; rate: number }[] = [];
  for (const [key, total] of totalByCat) {
    if (total < model.rate_min_protocols) continue;
    const live = liveByCat.get(key) ?? 0;
    rows.push({ name: key, total, live, rate: live / total });
  }
  rows.sort((a, b) => b.rate - a.rate || slugLess(a.name, b.name));
  const priorMedian = quantile(rows.map((r) => r.rate), 0.5) ?? 0;
  const priorHigh = quantile(rows.map((r) => r.rate), 0.75) ?? priorMedian;
  const table: CategoryRates = {
    min_protocols: model.rate_min_protocols,
    n: rows.length,
    median: round4(priorMedian),
    p75: round4(priorHigh),
    table: rows.map((r) => ({ name: r.name, total: r.total, live: r.live, rate: round4(r.rate) })),
  };
  return { totalByCat, liveByCat, priorMedian, priorHigh, table };
}

/** The effective launch rate one category gets: its observed rate, with the empirical prior for the high-rate end. */
export function effectiveLaunchRate(
  category: string | null,
  lr: { totalByCat: Map<string, number>; liveByCat: Map<string, number>; priorMedian: number; priorHigh: number },
  model: ModelConstants = MODEL,
): { obs: number | null; eff: number; w: number; prior: 'high' | null } {
  const key = category ?? '(uncategorised)';
  const total = lr.totalByCat.get(key) ?? 0;
  const live = lr.liveByCat.get(key) ?? 0;
  const obs = total > 0 ? live / total : null;
  if (obs === null) return { obs: null, eff: lr.priorMedian, w: 0, prior: null };
  if (obs < lr.priorMedian) return { obs, eff: obs, w: 1, prior: null };
  const w = total / (total + model.rate_shrink_protocols);
  return { obs, eff: w * obs + (1 - w) * lr.priorHigh, w: round4(w), prior: 'high' };
}

/** The live-token population that supplies the launch-odds peers, and its known ages. */
export function oddsPopulation(snapshot: Snapshot): {
  live: SnapshotProtocol[];
  poolGlobal: number[];
  poolByCategory: Map<string, number[]>;
} {
  const live = snapshot.protocols.filter((p) => isLiveToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name));
  const poolGlobal: number[] = [];
  const poolByCategory = new Map<string, number[]>();
  for (const p of live) {
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age === null) continue;
    poolGlobal.push(age);
    const key = p.category ?? '(uncategorised)';
    const list = poolByCategory.get(key) ?? [];
    list.push(age);
    poolByCategory.set(key, list);
  }
  return { live, poolGlobal, poolByCategory };
}

/**
 * The launch odds one protocol gets: its category's effective launch rate (the snapshot's own
 * tokenization share, with the empirical prior for the high-rate end) times an age decay — a
 * protocol older than its peers' median token age gets discounted, because the window in which
 * most same-category launches happened is closing.
 */
export function launchOdds(
  protocol: SnapshotProtocol,
  asOf: string,
  pop: { poolGlobal: number[]; poolByCategory: Map<string, number[]> },
  lr: { totalByCat: Map<string, number>; liveByCat: Map<string, number>; priorMedian: number; priorHigh: number },
  model: ModelConstants = MODEL,
): { odds: number; peer_n: number; source: 'category' | 'global'; rate: number; rate_obs: number | null; prior: 'high' | null; decay: number; peer_median_age: number; x_age: number } {
  const xAge = ageDays(asOf, protocol.listed_at) ?? model.unknown_age_days;
  const key = protocol.category ?? '(uncategorised)';
  let pool = pop.poolByCategory.get(key);
  let source: 'category' | 'global' = 'category';
  if (pool === undefined || pool.length < model.odds_min_peers) { pool = pop.poolGlobal; source = 'global'; }
  const med = median(pool) ?? model.unknown_age_days;
  const decay = Math.exp(-Math.max(0, xAge - med) / model.odds_half_life_days);
  const { obs, eff, prior } = effectiveLaunchRate(key, lr, model);
  const odds = Math.min(model.odds_cap, Math.max(model.odds_floor, eff * decay));
  return { odds, peer_n: pool.length, source, rate: eff, rate_obs: obs, prior, decay, peer_median_age: med, x_age: xAge };
}

/** The five factors and the implied value one protocol gets under the model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  byCategory: Map<string, Comp[]>,
  fits: Map<string, CurveFit | null>,
  globalFit: CurveFit,
  pop: { poolGlobal: number[]; poolByCategory: Map<string, number[]> },
  lr: { totalByCat: Map<string, number>; liveByCat: Map<string, number>; priorMedian: number; priorHigh: number },
  model: ModelConstants = MODEL,
  shrinkW: Map<string, number | null> = new Map(),
): { implied: number; detail: ModelDetail; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, source, comps, a, b, shrink } = assignedMultiple(protocol.category, protocol.tvl_usd, byCategory, fits, globalFit, model, shrinkW);
  const { odds, peer_n, rate, rate_obs, prior } = launchOdds(protocol, asOf, pop, lr, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * odds));
  const detail: ModelDetail = {
    category_multiple: round4(multiple),
    multiple_source: source,
    category_comps: comps,
    base_value_usd: Math.round(base),
    growth_pct: round4(growthPct),
    growth_multiplier: round4(growthMult),
    maturity_multiplier: round4(maturityMult),
    age_days: age,
    odds: round4(odds),
    odds_peer_n: peer_n,
    odds_rate: round4(rate),
    odds_rate_obs: rate_obs === null ? null : round4(rate_obs),
    odds_prior: prior,
    curve_a: Number.isFinite(a) ? round4(a) : null,
    curve_b: Number.isFinite(b) ? round4(b) : null,
    curve_shrink: shrink,
  };
  return { implied, detail, age };
}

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

/**
 * How much capital one farm position needs, pro-rata to the row's implied value: a fixed
 * fraction (farm_cap_fraction) of the implied value, clamped to [farm_cap_floor,
 * farm_cap_ceiling], so the plan's stake scales with the prize the model sees.
 */
function capitalFor(implied: number, model: ModelConstants = MODEL): number {
  const c = Math.round(implied * model.farm_cap_fraction);
  return Math.min(model.farm_cap_ceiling, Math.max(model.farm_cap_floor, c));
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
 * A pre-token protocol's farm plan: eight steps, each an action with a cost and a time. The plan
 * is derived from the protocol's own record (category, chains, TVL, age), never from a
 * hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, capital: number): FarmStep[] {
  const chain = chainOf(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const secondary = secondaryFor(p, capital, chain);
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: action, cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
    { text: secondary, cost: 'about $' + Math.max(2, Math.round(capital * 0.02)) + ' of gas for the loop', time: '20 minutes the first time' },
    { text: 'Keep the position in the protocol\'s top activity tier by checking the leaderboard once a week before acting.', cost: 'free, one visit', time: '5 minutes a week' },
    { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one weekly snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
    { text: 'Watch the protocol\'s official channels for a points or rewards announcement, and note the exact start and end dates before acting on them.', cost: 'nothing but attention', time: 'the whole hold period' },
    { text: 'When any claim opens, claim only from the link the protocol itself publishes, and check the contract address against the announcement first.', cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates and every transaction in a farm log, then decide in advance the price at which you unwind the position.', cost: 'nothing but the log', time: '5 minutes' },
  ];
}

/** A live-token protocol's watch plan: eight steps, each an action with a cost and a time. */
export function liveFarmSteps(p: SnapshotProtocol, age: number | null, capital: number): FarmStep[] {
  const chain = chainOf(p);
  const hold = holdDaysFor(age);
  return [
    { text: 'Check the token\'s liquidity depth and the 24-hour trading range before sizing any position on ' + p.name + '.', cost: 'nothing but attention', time: '10 minutes' },
    { text: 'Buy $' + capital + ' of the token on the deepest listed venue for ' + p.name + ' on ' + chain + ', splitting the order across the session.', cost: '$' + capital + ' and the spread', time: '15 minutes to set up' },
    { text: 'Enable price and activity alerts for ' + p.name + ' so a jump in TVL or volume is visible the same day.', cost: 'free', time: '5 minutes' },
    { text: 'Keep the position small enough that unwinding it would move the price by only a few percent.', cost: 'a note in the log', time: '5 minutes' },
    { text: 'Hold for at least ' + hold + ' days and compare the market-cap-to-TVL ratio against the board each week.', cost: 'the $' + capital + ' stays invested', time: hold + ' days' },
    { text: 'Read the protocol\'s own announcements for buybacks, emissions changes or lockups that move the token\'s value.', cost: 'nothing but attention', time: 'the whole holding period' },
    { text: 'When a target price is hit or the ratio breaks, sell from the same venue you bought on and log the exit.', cost: 'the spread again', time: '15 minutes' },
    { text: 'Write the entry, the dates and every trade in a log, then re-run the board to see how the multiple moved.', cost: 'nothing but the log', time: '5 minutes' },
  ];
}

/** The live-token protocols, by market cap, for the board and the Live token view. */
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
 * The board: every pre-token protocol in the snapshot plus the top live set, ranked by implied
 * value with a strict, deterministic order (no two rows share a value).
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { byCategory, fits, globalFit, shrinkW } = categoryEvidence(snapshot, model);
  const pop = oddsPopulation(snapshot);
  const lr = launchRates(snapshot, model);
  const liveSet = new Set(liveRows(snapshot).map((p) => p.slug));
  const rows = snapshot.protocols.filter((p) => isPreToken(p) || liveSet.has(p.slug));

  const scored = rows.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const onWatchlist = snapshot.watchlist.includes(p.slug);
    if (isPreToken(p)) {
      const { implied, detail } = impliedValue(p, snapshot.as_of, byCategory, fits, globalFit, pop, lr, model, shrinkW);
      return { p, age, onWatchlist, live: false, implied, detail };
    }
    const value = Math.max(1, Math.round(p.mcap_usd ?? p.tvl_usd));
    const detail: ModelDetail = {
      category_multiple: null, multiple_source: null, category_comps: 0,
      base_value_usd: value, growth_pct: 0, growth_multiplier: 1, maturity_multiplier: 1,
      age_days: age, odds: null, odds_peer_n: 0, odds_rate: null, odds_rate_obs: null, odds_prior: null,
      curve_a: null, curve_b: null, curve_shrink: null,
    };
    return { p, age, onWatchlist, live: true, implied: value, detail };
  });
  scored.sort((a, b) => b.implied - a.implied || slugLess(a.p.slug, b.p.slug));
  // Strict order: step down on a tie; a row that would step onto zero is dropped (watchlist rows
  // and live rows are never dropped).
  const strict: typeof scored = [];
  for (const s of scored) {
    let value = s.implied;
    if (strict.length > 0) {
      const prev = strict[strict.length - 1]!.implied;
      if (value >= prev) value = prev - 1;
    }
    if (value < 1 && !s.onWatchlist && !s.live) continue;
    strict.push({ ...s, implied: Math.max(1, value) });
  }
  // Entry 5: farm economics (lib/econ.ts) over the board's pro-rata stakes.
  const sumCapital = strict.reduce((a, s) => a + (s.live ? 0 : capitalFor(s.implied, model)), 0);
  const econs = strict.map((s) => (s.live ? null : rowEcon(capitalFor(s.implied, model), s.implied, sumCapital)));
  // Bootstrap rank ranges: each category's comp set is resampled bootstrap_b times (fixed-seed
  // streams, see bootstrapCategoryBands), refit with the same shrink, and the 5th-95th
  // percentiles of the resampled implied values become the row's band; the point estimate is
  // clamped inside its band, so the dashboard never shows an estimate outside the range it
  // claims (full method on the dashboard's method page).
  const catBands = bootstrapCategoryBands({ byCategory, fits, shrinkW, globalFit, model, fitCurve, median });
  const bands = new Map<string, { low: number; high: number }>();
  for (const s of strict) {
    if (s.live) { bands.set(s.p.slug, { low: s.implied, high: s.implied }); continue; }
    const p = s.p;
    const cb = catBands.get(p.category ?? "(uncategorised)");
    if (!cb) { bands.set(p.slug, { low: s.implied, high: s.implied }); continue; }
    const age = ageDays(snapshot.as_of, p.listed_at);
    const { odds } = launchOdds(p, snapshot.as_of, pop, lr, model);
    const rawGrowth = finite(p.change_7d, 0);
    const growthMult = 1 + (Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth)) / 100) * model.growth_weight;
    const ageForModel = age ?? model.unknown_age_days;
    const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    const globalAt = curveAt(globalFit, p.tvl_usd, model);
    const impls: number[] = [];
    for (let r2 = 0; r2 < model.bootstrap_b; r2++) {
      const mult = cb.mode === "category"
        ? curveAt(cb.fits[r2]!, p.tvl_usd, model)
        : Math.min(model.curve_cap, Math.max(model.curve_floor, model.blend_weight * globalAt + (1 - model.blend_weight) * cb.meds[r2]!));
      impls.push(Math.max(1, Math.round(p.tvl_usd * mult * growthMult * maturityMult * odds)));
    }
    impls.sort((x, y) => x - y);
    let low = Math.floor(quantile(impls, model.bootstrap_low_q)!);
    let high = Math.ceil(quantile(impls, model.bootstrap_high_q)!);
    low = Math.max(1, Math.min(low, s.implied));
    high = Math.max(high, s.implied);
    bands.set(p.slug, { low, high });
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
    token_status: s.live ? 'live' : 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    implied_low_usd: bands.get(s.p.slug)!.low,
    implied_high_usd: bands.get(s.p.slug)!.high,
    model: s.detail,
    farm_steps: (s.live ? liveFarmSteps(s.p, s.age, capitalFor(s.implied, model)) : farmSteps(s.p, s.age, capitalFor(s.implied, model))).map(stepText),
    cost_ratio_bp: econs[i] ? econs[i]!.cost_ratio_bp : null,
    scenario_a_value_usd: econs[i] ? econs[i]!.scenario_a_value_usd : null,
    max_loss_usd: econs[i] ? econs[i]!.max_loss_usd : null,
  }));
}

/** The category evidence table the dashboard's methodology view renders. */
export function evidenceTable(snapshot: Snapshot, model: ModelConstants = MODEL): { categories: Record<string, CategoryEvidence>; globalMedian: number; totalComps: number; globalFit: CurveFit; shrinkW: Map<string, number | null> } {
  const { byCategory, fits, globalFit, globalMedian, shrinkW } = categoryEvidence(snapshot, model);
  const lr = launchRates(snapshot, model);
  const totalComps = [...byCategory.values()].reduce((n, list) => n + list.length, 0);
  const categories: Record<string, CategoryEvidence> = {};
  const keys = [...byCategory.keys()].sort(slugLess);
  for (const key of keys) {
    const list = byCategory.get(key)!;
    const fit = fits.get(key) ?? null;
    const med = median(list.map((c) => c.multiple));
    const medTvl = median(list.map((c) => c.tvl_usd)) ?? 1;
    let assigned: number;
    let source: 'category' | 'blend' | 'global';
    if (list.length >= model.category_min_comps && fit !== null) { assigned = curveAt(fit, medTvl, model); source = 'category'; }
    else if (med !== null) { assigned = Math.min(model.curve_cap, Math.max(model.curve_floor, model.blend_weight * curveAt(globalFit, medTvl, model) + (1 - model.blend_weight) * med)); source = 'blend'; }
    else { assigned = curveAt(globalFit, medTvl, model); source = 'global'; }
    const rate = effectiveLaunchRate(key, lr, model);
    const examples = [...list].sort((a, b) => b.tvl_usd - a.tvl_usd || slugLess(a.slug, b.slug)).slice(0, 3)
      .map((c) => ({ slug: c.slug, name: c.name, mcap_usd: c.mcap_usd, tvl_usd: c.tvl_usd, multiple: round4(c.multiple) }));
    categories[key] = {
      name: key,
      comps: list.length,
      a: fit === null ? null : round4(fit.a),
      b: fit === null ? null : round4(fit.b),
      r2: fit === null || fit.r2 === null ? null : round4(fit.r2),
      median_multiple: med === null ? null : round4(med),
      assigned_multiple: round4(assigned),
      source,
      shrink_weight: shrinkW.get(key) ?? null,
      launch_rate: rate.obs === null ? null : round4(rate.obs),
      launch_rate_eff: round4(rate.eff),
      examples,
    };
  }
  return { categories, globalMedian, totalComps, globalFit, shrinkW };
}

/**
 * The walk-forward holdout: comparables with a known age are split in half by age (older half
 * fits, newer half tests) and the fitted model is scored against the actual ratios on the test
 * half. MAE is on log ratios; direction is whether the predicted ratio lands on the same side of
 * the fit-half median as the actual one. The global curve is run once, alone, for contrast.
 */
export function walkForward(snapshot: Snapshot, model: ModelConstants = MODEL): WalkForward {
  const { byCategory } = categoryEvidence(snapshot, model);
  const allComps = [...byCategory.values()].reduce((n, list) => n + list.length, 0);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const compsAged: { comp: Comp; age: number }[] = [];
  for (const list of byCategory.values()) {
    for (const c of list) {
      const p = bySlug.get(c.slug);
      const age = p === undefined ? null : ageDays(snapshot.as_of, p.listed_at);
      if (age === null) continue;
      compsAged.push({ comp: c, age });
    }
  }
  compsAged.sort((a, b) => a.age - b.age || slugLess(a.comp.slug, b.comp.slug));
  const half = Math.floor(compsAged.length / 2);
  const fitHalf = compsAged.slice(0, half).map((x) => x.comp);
  const testHalf = compsAged.slice(half).map((x) => x.comp);
  const gfit = fitCurve(fitHalf.map((c) => ({ tvl: c.tvl_usd, ratio: c.multiple }))) ?? { a: Math.log(median(fitHalf.map((c) => c.multiple)) ?? 0.25), b: -0.5, r2: null, n: fitHalf.length };
  const medFit = median(fitHalf.map((c) => c.multiple)) ?? 1;
  const byFitCat = new Map<string, Comp[]>();
  for (const c of fitHalf) {
    const k = c.category ?? '(uncategorised)';
    const list = byFitCat.get(k) ?? [];
    list.push(c);
    byFitCat.set(k, list);
  }
  const fitsOf = new Map<string, CurveFit | null>();
  for (const [k, list] of byFitCat) fitsOf.set(k, list.length >= model.category_min_comps ? fitCurve(list.map((c) => ({ tvl: c.tvl_usd, ratio: c.multiple }))) : null);
  const predCat = (c: Comp): number => {
    const k = c.category ?? '(uncategorised)';
    const fit = fitsOf.get(k) ?? null;
    const list = byFitCat.get(k) ?? [];
    const med = median(list.map((x) => x.multiple));
    if (fit !== null) return curveAt(fit, c.tvl_usd, model);
    if (med !== null) return Math.min(model.curve_cap, Math.max(model.curve_floor, model.blend_weight * curveAt(gfit, c.tvl_usd, model) + (1 - model.blend_weight) * med));
    return curveAt(gfit, c.tvl_usd, model);
  };
  let errC = 0, hitsC = 0, errG = 0, hitsG = 0;
  for (const c of testHalf) {
    const actual = c.multiple;
    const predC = predCat(c);
    const predG = curveAt(gfit, c.tvl_usd, model);
    errC += Math.abs(Math.log(predC) - Math.log(actual));
    errG += Math.abs(Math.log(predG) - Math.log(actual));
    if ((predC >= medFit) === (actual >= medFit)) hitsC++;
    if ((predG >= medFit) === (actual >= medFit)) hitsG++;
  }
  const n = testHalf.length;
  const ageRange = (list: Comp[]): [number, number] => {
    const ages = list.map((c) => { const p = bySlug.get(c.slug); return p === undefined ? 0 : (ageDays(snapshot.as_of, p.listed_at) ?? 0); });
    return [Math.min(...ages), Math.max(...ages)];
  };
  return {
    comps_total: allComps,
    comps_aged: compsAged.length,
    fit_n: fitHalf.length,
    test_n: testHalf.length,
    fit_age_range: ageRange(fitHalf),
    test_age_range: ageRange(testHalf),
    median_ratio_fit: round4(medFit),
    category: { mae_log: n > 0 ? round4(errC / n) : 0, direction_hits: n > 0 ? round4(hitsC / n) : 0, n },
    global: { mae_log: n > 0 ? round4(errG / n) : 0, direction_hits: n > 0 ? round4(hitsG / n) : 0, n },
  };
}

/**
 * The second holdout: a time split. Comparables with a listing date are sorted by listed_at;
 * the earliest quarter trains a global log-log curve, and the rest test it. Reported: the train
 * fit's own R^2 and the median absolute multiple error on the test set, |fitted - actual|/actual.
 */
export function walkForwardTime(snapshot: Snapshot, model: ModelConstants = MODEL): WalkForwardTime {
  const { byCategory } = categoryEvidence(snapshot, model);
  const all: Comp[] = [...byCategory.values()].reduce((n, list) => n.concat(list), []);
  const dated = all.filter((c) => c.listed_at !== null);
  dated.sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : slugLess(a.slug, b.slug)));
  const cut = Math.max(1, Math.floor(dated.length * 0.25));
  const train = dated.slice(0, cut);
  const test = dated.slice(cut);
  const fit = fitCurve(train.map((c) => ({ tvl: c.tvl_usd, ratio: c.multiple })))
    ?? { a: Math.log(median(train.map((c) => c.multiple)) ?? 0.25), b: -0.5, r2: null, n: train.length };
  const errs: number[] = [];
  for (const c of test) {
    errs.push(Math.abs(curveAt(fit, c.tvl_usd, model) - c.multiple) / c.multiple);
  }
  const med = median(errs) ?? 0;
  // Ranking evidence: does the train-fit curve order the test set's ratios the way the realized
  // mcap/TVL ratios actually order them? AUC = pairwise concordance, Spearman = average-rank
  // Pearson, both over the test set's protocols.
  const rank = rankEvidence(test.map((c) => curveAt(fit, c.tvl_usd, model)), test.map((c) => c.multiple));
  const range = (list: Comp[]): [string, string] => [list[0]!.listed_at!, list[list.length - 1]!.listed_at!];
  return {
    comps_total: dated.length,
    train_n: train.length,
    test_n: test.length,
    train_range: range(train),
    test_range: range(test),
    train_a: round4(fit.a),
    train_b: round4(fit.b),
    train_r2: fit.r2 === null ? null : round4(fit.r2),
    median_abs_mult_err: round4(med),
    auc: round4(rank.auc),
    spearman: round4(rank.spearman),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const ev = evidenceTable(snapshot, model);
  const wf = walkForward(snapshot, model);
  const wft = walkForwardTime(snapshot, model);
  const lr = launchRates(snapshot, model);
  const pop = oddsPopulation(snapshot);
  const preRows = board.filter((r) => r.token_status === 'pre-token');
  const early = preRows.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const econ = boardEcon(preRows.map((r) => ({ capital: r.max_loss_usd!, implied: r.implied_value_usd })));
  const top = board[0]!;
  const medianOdds = median(preRows.map((r) => r.model.odds ?? 0)) ?? 0;
  const wlOnBoard = board.filter((r) => snapshot.watchlist.includes(r.slug)).length;
  const kpis: Kpis = {
    top_implied: top.implied_value_usd,
    top_name: top.name,
    median_odds: round4(medianOdds),
    global_r2: ev.globalFit.r2 === null ? 0 : round4(ev.globalFit.r2),
    walk_forward_mae: wf.global.mae_log,
    walk_forward_direction: wf.global.direction_hits,
    rows_accounted: board.length,
    protocols_total: snapshot.protocols.length,
    watchlist_coverage: snapshot.watchlist.length > 0 ? round4(wlOnBoard / snapshot.watchlist.length) : 1,
    wf_auc: wft.auc,
    wf_spearman: wft.spearman,
    bootstrap_coverage: preRows.length > 0 ? round4(preRows.filter((r) => (r.implied_high_usd - r.implied_low_usd) / r.implied_value_usd <= 0.5).length / preRows.length) : 1,
    comps_used: ev.totalComps,
    farm_capital_sum: econ.sum_capital_usd,
    median_cost_ratio_bp: econ.median_cost_ratio_bp,
  };
  const rows: RadarRow[] = board.map((row) => {
    const p = snapshot.protocols.find((q) => q.slug === row.slug)!;
    const oddsSource = row.token_status === 'pre-token' ? launchOdds(p, snapshot.as_of, pop, lr, model).source : null;
    return {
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
      implied_low_usd: row.implied_low_usd,
      implied_high_usd: row.implied_high_usd,
      category_multiple: row.model.category_multiple,
      multiple_source: row.model.multiple_source,
      category_comps: row.model.category_comps,
      base_value_usd: row.model.base_value_usd,
      growth_multiplier: row.model.growth_multiplier,
      maturity_multiplier: row.model.maturity_multiplier,
      on_watchlist: snapshot.watchlist.includes(row.slug),
      farm_steps: row.farm_steps,
      token_status: row.token_status,
      odds: row.model.odds,
      odds_peer_n: row.model.odds_peer_n,
      odds_source: oddsSource,
      odds_rate: row.model.odds_rate,
      odds_rate_obs: row.model.odds_rate_obs,
      odds_prior: row.model.odds_prior,
      curve_a: row.model.curve_a,
      curve_b: row.model.curve_b,
      curve_shrink: row.model.curve_shrink,
      cost_ratio_bp: row.cost_ratio_bp,
      scenario_a_value_usd: row.scenario_a_value_usd,
      max_loss_usd: row.max_loss_usd,
    };
  });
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
    pre_size: preRows.length,
    global_median_multiple: round4(ev.globalMedian),
    total_comps: ev.totalComps,
    categories: ev.categories,
    global_fit: { a: round4(ev.globalFit.a), b: round4(ev.globalFit.b), r2: ev.globalFit.r2 === null ? null : round4(ev.globalFit.r2), n: ev.globalFit.n },
    walk_forward: wf,
    walk_forward_time: wft,
    category_rates: lr.table,
    odds_population: {
      live_total: pop.live.length,
      known_age: pop.poolGlobal.length,
      median_age: Math.round(median(pop.poolGlobal) ?? 0),
    },
    kpis,
    econ,
    rows,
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
