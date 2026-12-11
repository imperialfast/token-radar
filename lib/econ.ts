// Farm economics (entry 5): the expected-return arithmetic layered on the model's pro-rata farm
// capital. Pure functions, standard library only. Every number derives from the board's own
// values plus the stated assumptions — no protocol name is special-cased anywhere in this layer.
//
//   C            a row's farm capital — the model's capitalFor(V) = clamp(round(V × 0.1%), $10, $1,000)
//   f_alloc      the share of the launch mint paid to farm participants — a fixed, transparent constant
//   allocation   a position's cut of the farm pool is proportional to its capital: C / ΣC, where
//                ΣC sums over every pre-token row on the board (a board-level aggregate)
//   cost ratio   C / V — the stake as a fraction of the implied launch value, in basis points
//   Scenario A   the token launches at a market cap roughly equal to its implied value V:
//                value_A = f_alloc × V × C / ΣC
//   Scenario B   the token never launches: the stake is the worst case, max loss = C

/** The only free constant in scenario A: share of the launch mint paid to farm participants. */
export const F_ALLOC = 0.01;

export interface RowEcon {
  cost_ratio_bp: number;
  scenario_a_value_usd: number;
  max_loss_usd: number;
}

export interface BoardEcon {
  f_alloc: number;
  pre_rows: number;
  sum_capital_usd: number;
  sum_capital_top10_usd: number;
  median_cost_ratio_bp: number;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function medianOf(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** One pre-token row's farm economics: its stake C, its implied value V, and the board sum of C. */
export function rowEcon(capital: number, implied: number, sumCapital: number, fAlloc: number = F_ALLOC): RowEcon {
  return {
    cost_ratio_bp: round4((capital / implied) * 1e4),
    scenario_a_value_usd: Math.round(fAlloc * implied * (capital / sumCapital)),
    max_loss_usd: capital,
  };
}

/** Board-level aggregates over the pre-token rows, in rank order (the top-10 slice is rank order). */
export function boardEcon(rows: { capital: number; implied: number }[]): BoardEcon {
  const sum = rows.reduce((a, r) => a + r.capital, 0);
  return {
    f_alloc: F_ALLOC,
    pre_rows: rows.length,
    sum_capital_usd: sum,
    sum_capital_top10_usd: rows.slice(0, 10).reduce((a, r) => a + r.capital, 0),
    median_cost_ratio_bp: round4(medianOf(rows.map((r) => (r.capital / r.implied) * 1e4))),
  };
}
