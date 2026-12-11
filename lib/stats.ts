// Deterministic statistics for the token radar, entry 4: a fixed-seed PRNG for bootstrap
// resampling, and rank evidence (pairwise concordance "AUC" and Spearman's rho) between a
// model's predicted values and realized ones. Pure functions over numbers and lists — they
// carry no snapshot knowledge and no randomness of their own.

/**
 * A deterministic 32-bit PRNG (mulberry32). The same seed gives the same stream on every run
 * and every machine, which is what makes two builds of the board byte-identical.
 */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Average ranks (1-based) with ties sharing the mean of the ranks they span. */
function avgRanks(values: number[]): number[] {
  const idx = values
    .map((v, i) => [v, i] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
    const avg = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) ranks[idx[k]![1]] = avg;
    i = j + 1;
  }
  return ranks;
}

/**
 * Ranking evidence between two equal-length value vectors. AUC is the pairwise concordance
 * probability — the share of all pairs whose predicted order matches the realized order, with
 * a pair tied on either side counted half. Spearman is the Pearson correlation of the average
 * ranks. n < 2 yields zeros rather than a division by an empty pair set.
 */
export function rankEvidence(pred: number[], actual: number[]): { auc: number; spearman: number; n: number; pairs: number } {
  const n = pred.length;
  if (n < 2) return { auc: 0, spearman: 0, n, pairs: 0 };
  let concordant = 0, discordant = 0, tied = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dp = pred[i]! - pred[j]!;
      const da = actual[i]! - actual[j]!;
      if (dp === 0 || da === 0) tied++;
      else if ((dp > 0) === (da > 0)) concordant++;
      else discordant++;
    }
  }
  const pairs = (n * (n - 1)) / 2;
  const auc = (concordant + 0.5 * tied) / pairs;
  const rp = avgRanks(pred);
  const ra = avgRanks(actual);
  const mp = rp.reduce((a, b) => a + b, 0) / n;
  const ma = ra.reduce((a, b) => a + b, 0) / n;
  let cov = 0, vp = 0, va = 0;
  for (let i = 0; i < n; i++) {
    const xp = rp[i]! - mp;
    const xa = ra[i]! - ma;
    cov += xp * xa;
    vp += xp * xp;
    va += xa * xa;
  }
  const spearman = vp === 0 || va === 0 ? 0 : cov / Math.sqrt(vp * va);
  return { auc, spearman, n, pairs };
}

/** Per-category bootstrap resample evidence: refit curves (category mode) or blend medians. */
export interface CatBands {
  mode: "category" | "blend";
  fits: { a: number; b: number; r2: number; n: number }[];
  meds: number[];
}

/**
 * For every category that feeds a fitted curve or a blend median, resample its comp multiset
 * bootstrap_b times from a fresh fixed-seed stream (seed bootstrap_seed, one per category so
 * the result never depends on run order), refit the log-log curve on each resample with the
 * same size-tier shrink, or take the resample's median ratio in blend mode.
 */
export function bootstrapCategoryBands(opts: {
  byCategory: Map<string, { tvl_usd: number; multiple: number }[]>;
  fits: Map<string, { a: number; b: number; r2: number; n: number } | null>;
  shrinkW: Map<string, number | null>;
  globalFit: { a: number; b: number; r2: number; n: number };
  model: { category_min_comps: number; bootstrap_seed: number; bootstrap_b: number };
  fitCurve: (res: { tvl: number; ratio: number }[]) => { a: number; b: number; r2: number; n: number } | null;
  median: (xs: number[]) => number | null;
}): Map<string, CatBands> {
  const { byCategory, fits, shrinkW, globalFit, model, fitCurve, median } = opts;
  const catBands = new Map<string, CatBands>();
  for (const [key, list] of byCategory) {
    const n = list.length;
    const fit = fits.get(key) ?? null;
    const med = median(list.map((c) => c.multiple));
    let mode: "category" | "blend" | null = null;
    if (n >= model.category_min_comps && fit !== null) mode = "category";
    else if (med !== null) mode = "blend";
    if (mode === null) continue;
    const shrink = shrinkW.get(key) ?? null;
    const rand = mulberry32(model.bootstrap_seed);
    const fitsB: CatBands["fits"] = [];
    const meds: number[] = [];
    for (let r2 = 0; r2 < model.bootstrap_b; r2++) {
      const res: { tvl: number; ratio: number }[] = [];
      const ratios: number[] = [];
      for (let k = 0; k < n; k++) {
        const c = list[Math.floor(rand() * n)]!;
        res.push({ tvl: c.tvl_usd, ratio: c.multiple });
        ratios.push(c.multiple);
      }
      if (mode === "category") {
        let f = fitCurve(res);
        if (f === null) f = fit!;
        if (shrink !== null) f = { a: shrink * f.a + (1 - shrink) * globalFit.a, b: shrink * f.b + (1 - shrink) * globalFit.b, r2: f.r2, n: f.n };
        fitsB.push(f);
      } else {
        meds.push(median(ratios)!);
      }
    }
    catBands.set(key, { mode, fits: fitsB, meds });
  }
  return catBands;
}

/**
 * Huber's IRLS on log-log points y = a + b*x: start at the OLS line, then up to `rounds`
 * reweighting passes with delta = 1.4826 * MAD(residuals) and weights min(1, delta/|r|),
 * stopping when (a, b) move less than 1e-9 or the scale degenerates (keeps the OLS line).
 * Returns the same shape as the OLS fit; the R^2 is of the Huber line on the same points.
 */
export function fitHuber(pts: [number, number][], rounds = 8): { a: number; b: number; r2: number | null; n: number } | null {
  const n = pts.length;
  if (n < 2) return null;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sx += x; sy += y; sxy += x * y; sxx += x * x; }
  const den = n * sxx - sx * sx;
  if (!Number.isFinite(den) || den === 0) return null;
  let b = (n * sxy - sx * sy) / den;
  let a = (sy - b * sx) / n;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  for (let it = 0; it < rounds; it++) {
    const res = pts.map(([x, y]) => y - (a + b * x));
    const ad = res.map((r) => Math.abs(r)).sort((x, y) => x - y);
    const m = ad.length >> 1;
    const mad = ad.length % 2 ? ad[m]! : (ad[m - 1]! + ad[m]!) / 2;
    const delta = 1.4826 * mad;
    if (!(delta > 0)) break;
    let sw = 0, swx = 0, swy = 0, swxy = 0, swxx = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.min(1, delta / Math.abs(res[i]!));
      sw += w; swx += w * pts[i]![0]; swy += w * pts[i]![1]; swxy += w * pts[i]![0] * pts[i]![1]; swxx += w * pts[i]![0] * pts[i]![0];
    }
    const d2 = sw * swxx - swx * swx;
    if (!Number.isFinite(d2) || Math.abs(d2) < 1e-12) break;
    const nb = (sw * swxy - swx * swy) / d2;
    const na = (swy - nb * swx) / sw;
    if (!Number.isFinite(na) || !Number.isFinite(nb)) break;
    if (Math.abs(na - a) < 1e-9 && Math.abs(nb - b) < 1e-9) { a = na; b = nb; break; }
    a = na; b = nb;
  }
  const ybar = sy / n;
  let ssr = 0, sst = 0;
  for (const [x, y] of pts) { const yh = a + b * x; ssr += (y - yh) * (y - yh); sst += (y - ybar) * (y - ybar); }
  return { a, b, r2: sst === 0 ? null : 1 - ssr / sst, n };
}

/** fitHuber over {tvl, ratio} comps — the shape the bootstrap resampler and the model pass. */
export function fitHuberComps(comps: { tvl: number; ratio: number }[]) {
  return fitHuber(comps.map((c) => [Math.log(c.tvl), Math.log(c.ratio)] as [number, number]));
}

/** The Brier score: the mean squared difference of a probability from a 0/1 outcome. */
export function brierScore(rows: { p: number; y: number }[]): number {
  if (rows.length === 0) return 0;
  return rows.reduce((s, r) => s + (r.p - r.y) * (r.p - r.y), 0) / rows.length;
}
