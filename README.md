# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/imperialfast/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/imperialfast/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks pre-token DeFi protocols by the implied value of a token launch. Each protocol's TVL is anchored to a shrunken log-log size curve fitted on its live-token peers in the same category (from the same sealed snapshot), then adjusted for 7-day TVL momentum, time alive, and the category's empirical launch rate. Every row carries a fixed-seed bootstrap 5–95% band on the implied value, and the time-split walk-forward holdout publishes its ranking evidence (AUC, Spearman, median multiple error). Entry 5 adds farm economics: each pre-token row shows its stake as a cost ratio in basis points of implied value, the scenario-A expected return under a stated 1%-of-mint constant with pro-rata allocation, the scenario-B worst case, and board-level capital aggregates as KPIs. The dashboard is a static page with no network: an evidence board, a sortable table with CI bands and stake ratios, per-protocol derivations with comparable evidence, a farm-economics card, and a concrete pro-rata farm plan for every protocol.

## Run it

```sh
# Node >= 22.18, no dependencies
node main.ts --input input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=n0nj4ah2&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
