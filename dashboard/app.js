(function () {
  "use strict";
  var main = document.getElementById("main");
  var D = window.RADAR;
  if (!D) { main.innerHTML = '<p class="empty">No data loaded: the data script next to this page is missing.</p>'; return; }

  var ROWS = D.rows;
  var m = D.model;
  var BYSLUG = {};
  ROWS.forEach(function (r) { BYSLUG[r.slug] = r; });
  var CATSET = {};
  ROWS.forEach(function (r) { if (r.category) CATSET[r.category] = 1; });
  var CATS = Object.keys(CATSET).sort();

  /* ---------- formatting ---------- */
  function usd(x) {
    if (x == null) return "—";
    var a = Math.abs(x);
    if (a >= 1e12) return "$" + (x / 1e12).toFixed(2) + "T";
    if (a >= 1e9) return "$" + (x / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return "$" + (x / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return "$" + (x / 1e3).toFixed(0) + "K";
    return "$" + Math.round(x);
  }
  function usdFull(x) { return x == null ? "—" : "$" + Math.round(x).toLocaleString("en-US"); }
  function num(x, dp) { return x == null ? "—" : x.toFixed(dp == null ? 2 : dp); }
  function pct(x, dp) { return x == null ? "—" : (x * 100).toFixed(dp == null ? 1 : dp) + "%"; }
  function ageTxt(a) { if (a == null) return "—"; if (a < 90) return a + "d"; if (a < 720) return Math.round(a / 30.44) + "mo"; return (a / 365.25).toFixed(1) + "y"; }
  function chgCls(c) { return c == null ? "flat" : c > 0.05 ? "up" : c < -0.05 ? "down" : "flat"; }
  function chgTxt(c) { return c == null ? "—" : (c > 0 ? "+" : "") + num(c, 1) + "%"; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function srcChip(src) {
    if (src === "category") return '<span class="src-chip c" title="Fitted category curve">C</span>';
    if (src === "blend") return '<span class="src-chip b" title="50% global curve + 50% category median">B</span>';
    return '<span class="src-chip g" title="Global curve fallback">G</span>';
  }
  function srcBadge(src) {
    if (src === "category") return '<span class="src-badge category">fitted category curve</span>';
    if (src === "blend") return '<span class="src-badge blend">50% curve + 50% category median</span>';
    return '<span class="src-badge global">global curve</span>';
  }
  function fact(k, v, cls) { return '<div class="fact"><span class="k">' + k + '</span><span class="v ' + (cls || "") + '">' + v + "</span></div>"; }

  /* ---------- header / meta ---------- */
  document.getElementById("meta-asof").textContent = "as of " + D.as_of;
  document.getElementById("meta-source").textContent = D.source;
  document.getElementById("meta-counts").textContent = D.kpis.protocols_total + " protocols · " + ROWS.length + " rows · " + D.watchlist_size + " watchlist";
  document.getElementById("meta-model").textContent = D.model_version + " · fitted curves + launch odds + walk-forward holdout";
  document.getElementById("foot-model").textContent = "Token Radar entry 2 — model " + D.model_version + " · implied = TVL × fitted multiple × growth × maturity × launch odds · single cross-section, a screening order not a price target";

  /* ---------- KPI strip ---------- */
  function kpiHtml() {
    var k = D.kpis, wf = D.walk_forward;
    return '<div class="kpis">' +
      '<div class="kpi"><span class="kpi-k">Top implied</span><span class="kpi-v">' + usd(k.top_implied) + '</span><span class="kpi-s">' + esc(k.top_name) + " · rank 1</span></div>" +
      '<div class="kpi"><span class="kpi-k">Median launch odds</span><span class="kpi-v">' + pct(k.median_odds) + '</span><span class="kpi-s">pre-token rows · upper bound</span></div>' +
      '<div class="kpi"><span class="kpi-k">Global curve R²</span><span class="kpi-v">' + num(k.global_r2, 3) + '</span><span class="kpi-s">a ' + num(D.global_fit.a, 2) + " · b " + num(D.global_fit.b, 2) + " · n " + D.global_fit.n + "</span></div>" +
      '<div class="kpi"><span class="kpi-k">Walk-forward</span><span class="kpi-v">MAE ' + num(wf.global.mae_log, 2) + '</span><span class="kpi-s">' + pct(wf.global.direction_hits, 0) + " direction hits · " + wf.test_n + " holdout comps</span></div>" +
      '<div class="kpi"><span class="kpi-k">Rows accounted</span><span class="kpi-v">' + k.rows_accounted + "/" + k.protocols_total + '</span><span class="kpi-s">' + D.pre_size + " pre-token + " + D.live_size + " live</span></div>" +
      "</div>";
  }

  /* ---------- board ---------- */
  var state = { sort: "rank", dir: 1, q: "", cat: "All", watchOnly: false };
  var SORTLABEL = { rank: "rank", implied: "implied value", tvl: "TVL", "7d": "7d change", age: "age", mult: "fitted multiple", odds: "launch odds" };
  function sortVal(r, key) {
    switch (key) {
      case "tvl": return r.tvl_usd;
      case "implied": return r.implied_value_usd;
      case "7d": return r.change_7d;
      case "age": return r.age_days;
      case "mult": return r.category_multiple;
      case "odds": return r.odds;
      default: return r.rank;
    }
  }
  function filtered() {
    var q = state.q.toLowerCase();
    var out = ROWS.filter(function (r) {
      if (state.cat !== "All" && r.category !== state.cat) return false;
      if (state.watchOnly && !r.on_watchlist) return false;
      if (q && (r.name + " " + r.slug + " " + (r.category || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort, dir = state.dir;
    out.sort(function (a, b) {
      var va = sortVal(a, key), vb = sortVal(b, key);
      if (va == null && vb == null) return a.rank - b.rank;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va !== vb) return va < vb ? -dir : dir;
      return a.rank - b.rank;
    });
    return out;
  }
  function chipHtml() {
    var h = '<div class="chips"><button class="chip' + (state.cat === "All" ? " on" : "") + '" data-cat="All">All</button>';
    CATS.forEach(function (c) { h += '<button class="chip' + (state.cat === c ? " on" : "") + '" data-cat="' + esc(c) + '">' + esc(c) + "</button>"; });
    return h + "</div>";
  }
  function rowHtml(r) {
    var live = r.token_status === "live";
    var h = '<tr class="' + (r.rank <= 3 ? "top3" : "") + '" data-slug="' + esc(r.slug) + '">';
    h += '<td class="rank-cell"><span class="rk">' + r.rank + "</span>" + (r.on_watchlist ? '<span class="wl-star" title="On the watchlist">★</span>' : "") + (live ? '<span class="live-tag" title="Live token, ranked at observed market cap">LIVE</span>' : "") + "</td>";
    h += '<td><div class="proto-name">' + esc(r.name) + '</div><div class="proto-sub">' + esc(r.slug) + "</div></td>";
    h += '<td><span class="cat-pill">' + esc(r.category || "—") + "</span></td>";
    h += '<td class="num">' + usd(r.tvl_usd) + "</td>";
    h += '<td class="num ' + chgCls(r.change_7d) + '">' + chgTxt(r.change_7d) + "</td>";
    h += '<td class="num">' + ageTxt(r.age_days) + "</td>";
    h += live ? '<td class="num">—</td>' : '<td class="num mult-cell">' + num(r.category_multiple, 2) + " " + srcChip(r.multiple_source) + "</td>";
    h += live ? '<td class="num">—</td>' : '<td class="num odds-cell">' + pct(r.odds, 1) + (r.odds_peer_n != null ? '<span class="odds-n">n=' + r.odds_peer_n + "</span>" : "") + "</td>";
    h += '<td class="num implied-cell">' + usd(r.implied_value_usd) + "</td>";
    return h + "</tr>";
  }
  function renderBoard() {
    var rows = filtered();
    var h = kpiHtml();
    h += '<div class="controls">' +
      '<input class="search" id="q" type="text" placeholder="Search protocol, slug or category…" value="' + esc(state.q) + '">' +
      '<select class="sortsel" id="sortsel">';
    Object.keys(SORTLABEL).forEach(function (k) {
      h += '<option value="' + k + '"' + (state.sort === k ? " selected" : "") + ">" + SORTLABEL[k] + "</option>";
    });
    h += "</select>" +
      '<button class="toggle' + (state.watchOnly ? " on" : "") + '" id="wl-toggle">★ Watchlist only</button>' +
      "</div>";
    h += chipHtml();
    h += '<table class="board"><thead><tr>' +
      '<th data-k="rank"> #</th><th>Protocol</th><th>Category</th>' +
      '<th class="num" data-k="tvl">TVL</th><th class="num" data-k="7d">7d</th><th class="num" data-k="age">Age</th>' +
      '<th class="num" data-k="mult">Multiple</th><th class="num" data-k="odds">Launch odds</th><th class="num" data-k="implied">Implied</th>' +
      "</tr></thead><tbody>" + rows.map(rowHtml).join("") + "</tbody></table>";
    h += '<p class="note">' + rows.length + " rows · sorted by " + SORTLABEL[state.sort] + (state.dir < 0 ? " (high → low)" : "") +
      " · multiple source: C = fitted category curve, B = 50/50 blend, G = global curve · ★ = watchlist · LIVE rows rank at observed market cap</p>";
    return h;
  }
  function rerenderBoard(keepFocus) {
    var pos = 0, had = null;
    if (keepFocus) { var old = document.getElementById("q"); if (old) pos = old.selectionStart; }
    main.innerHTML = renderBoard();
    bindBoard();
    if (keepFocus) {
      var nq = document.getElementById("q");
      if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch (e) {} }
    }
  }
  function bindBoard() {
    var q = document.getElementById("q");
    if (q) q.addEventListener("input", function () { state.q = q.value; rerenderBoard(true); });
    var s = document.getElementById("sortsel");
    if (s) s.addEventListener("change", function () { state.sort = s.value; state.dir = s.value === "rank" ? 1 : -1; rerenderBoard(false); });
    var t = document.getElementById("wl-toggle");
    if (t) t.addEventListener("click", function () { state.watchOnly = !state.watchOnly; rerenderBoard(false); });
    Array.prototype.forEach.call(document.querySelectorAll(".chip"), function (c) {
      c.addEventListener("click", function () { state.cat = c.getAttribute("data-cat"); rerenderBoard(false); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("th[data-k]"), function (th) {
      th.addEventListener("click", function () {
        var k = th.getAttribute("data-k");
        if (state.sort === k) state.dir = -state.dir;
        else { state.sort = k; state.dir = k === "rank" ? 1 : -1; }
        var s2 = document.getElementById("sortsel"); if (s2) s2.value = k;
        rerenderBoard(false);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll("tr[data-slug]"), function (tr) {
      tr.addEventListener("click", function () { location.hash = "#detail/" + encodeURIComponent(tr.getAttribute("data-slug")); });
    });
  }

  /* ---------- detail ---------- */
  function chainPre(r) {
    var steps = [
      ["TVL", usdFull(r.tvl_usd), "on-chain value secured today"],
      ["× fitted multiple", num(r.category_multiple, 4) + " " + srcChip(r.multiple_source), r.multiple_source + (r.curve_a != null ? " (fit a " + num(r.curve_a, 3) + ", b " + num(r.curve_b, 3) + ")" : "") + ", clamped " + m.curve_floor + "–" + m.curve_cap],
      ["= base value", usdFull(r.base_value_usd), "TVL × fitted multiple"],
      ["× growth", num(r.growth_multiplier, 3), "7d momentum " + chgTxt(r.change_7d) + ", clamped " + m.growth_floor + "…" + m.growth_cap + "% at " + (m.growth_weight * 100) + "% weight"],
      ["× maturity", num(r.maturity_multiplier, 3), "age ramp " + m.maturity_floor + " → " + (m.maturity_floor + m.maturity_range) + " over " + m.maturity_days + "d"],
      ["× launch odds", num(r.odds, 4), "peer-fraction upper bound × age decay · " + r.odds_source + " pool, n=" + r.odds_peer_n]
    ];
    var h = '<div class="card"><h3>Implied value — five-step chain</h3><div class="chain-calc">';
    steps.forEach(function (st, i) {
      h += '<div class="chain-step"><span class="cs-op">' + st[0] + '</span><span class="cs-val">' + st[1] + '</span><span class="cs-note">' + st[2] + "</span></div>";
      if (i < steps.length - 1) h += '<div class="cs-arrow">↓</div>';
    });
    h += '<div class="cs-arrow">↓</div><div class="chain-step result"><span class="cs-op">Implied</span><span class="cs-val">' + usdFull(r.implied_value_usd) + '</span><span class="cs-note">rank ' + r.rank + " of " + ROWS.length + " on the board</span></div></div></div>";
    return h;
  }
  function chainLive(r) {
    var h = '<div class="card"><h3>Implied value — live token</h3><div class="chain-calc">' +
      '<div class="chain-step"><span class="cs-op">Observed market cap</span><span class="cs-val">' + usdFull(r.mcap_usd) + '</span><span class="cs-note">the token is already issued — its value is observed, not fitted</span></div>' +
      '<div class="cs-arrow">↓</div>' +
      '<div class="chain-step result"><span class="cs-op">Implied</span><span class="cs-val">' + usdFull(r.implied_value_usd) + '</span><span class="cs-note">set equal to market cap so live and pre-token rows share one ranking</span></div></div></div>';
    return h;
  }
  function farmCard(r) {
    var h = '<div class="card"><h3>' + (r.token_status === "live" ? "Position plan (live token)" : "Farm plan (pre-token)") + "</h3><div class='farm'>";
    r.farm_steps.forEach(function (s, i) {
      var mm = / Cost: (.+?). Time: (.+?).?s*$/.exec(s);
      h += '<div class="farm-item"><span class="farm-num">' + (i + 1) + '</span><span class="farm-text">' + esc(mm ? s.slice(0, mm.index) : s) +
        (mm ? ' <span class="farm-ct"><span class="ct cost">' + esc(mm[1]) + '</span><span class="ct time">' + esc(mm[2]) + "</span></span>" : "") + "</span></div>";
    });
    return h + "</div></div>";
  }
  function evidenceCard(r) {
    var c = r.category ? D.categories[r.category] : null;
    var h = '<div class="card"><h3>Category evidence</h3><div class="src-badge-wrap">' + srcBadge(r.multiple_source) + "</div>";
    if (c) {
      h += '<table class="evidence"><thead><tr><th>comps</th><th>a</th><th>b</th><th>R²</th><th>median</th><th>assigned</th></tr></thead><tbody><tr>' +
        "<td>" + c.comps + "</td><td>" + num(c.a, 3) + "</td><td>" + num(c.b, 3) + "</td><td>" + num(c.r2, 3) + "</td><td>" + num(c.median_multiple, 3) + "</td><td>" + num(c.assigned_multiple, 3) + "</td></tr></tbody></table>";
      var ex = (c.examples || []).slice(0, 6);
      h += '<div class="comp-list"><div class="comp-head">comps · live token · TVL · market cap · multiple</div>';
      ex.forEach(function (e) {
        h += '<div class="comp-row"><span class="comp-name" title="' + esc(e.slug) + '">' + esc(e.name) + '</span><span class="num">' + usd(e.tvl_usd) + '</span><span class="num">' + usd(e.mcap_usd) + '</span><span class="num">' + num(e.multiple, 2) + "</span></div>";
      });
      if (c.comps > ex.length) h += '<div class="comp-more">+' + (c.comps - ex.length) + " more comps in the fit</div>";
      h += "</div>";
    } else {
      h += '<p class="note">No live comps in ' + esc(r.category || "this category") + " — the global curve sets the multiple.</p>";
    }
    h += '<p class="note">Global curve: a = ' + num(D.global_fit.a, 4) + ", b = " + num(D.global_fit.b, 4) + ", R² = " + num(D.global_fit.r2, 3) + " (n = " + D.global_fit.n + "). Assigned multiple is the curve value at this protocol's own TVL.</p></div>";
    return h;
  }
  function oddsCard(r) {
    var h = '<div class="card"><h3>Launch odds</h3>';
    if (r.token_status === "live") {
      h += '<p class="note">Live token — odds measure pre-token launch timing, so they are not shown for issued rows.</p>';
    } else {
      var ageLine = r.age_days == null ? "no listing date — age assumed " + m.unknown_age_days + "d" : "age " + r.age_days + "d (listed " + esc(r.listed_at) + ")";
      h += '<p class="odds-big">' + pct(r.odds, 1) + "</p>";
      h += "<p>" + (r.odds_source === "category"
        ? "Peer pool: same category — " + r.odds_peer_n + " known-age live protocols."
        : "Peer pool: global — " + r.odds_peer_n + " known-age live protocols (this category holds fewer than " + m.odds_min_peers + " known-age peers).") + "</p>";
      h += '<p class="note">odds = share of the pool already launched at or before this protocol\'s age (' + ageLine + "), times exp(−max(0, X − " + D.odds_population.median_age + "d)/" + m.odds_half_life_days + "). Population: " + D.odds_population.known_age + " of " + D.odds_population.live_total + " live protocols carry a known listing age (median " + D.odds_population.median_age + "d). An upper bound from one cross-section — not a forecast of whether this protocol will tokenize.</p>";
    }
    return h + "</div>";
  }
  function renderDetail(slug) {
    var r = BYSLUG[slug];
    if (!r) return '<p class="empty">Protocol "' + esc(slug) + '" is not on this board.</p>';
    var live = r.token_status === "live";
    var h = '<div class="detail-wrap"><div class="detail-main"><div class="card">' +
      '<div class="head-row"><h2>' + esc(r.name) + "</h2>" + (r.category ? '<span class="cat-pill">' + esc(r.category) + "</span>" : "") + (live ? '<span class="live-tag">LIVE</span>' : '<span class="pre-tag">PRE-TOKEN</span>') + "</div>" +
      '<div class="head-facts">' +
      fact("TVL", usd(r.tvl_usd)) +
      fact("7d change", chgTxt(r.change_7d), chgCls(r.change_7d)) +
      fact("Age", ageTxt(r.age_days) + (r.listed_at ? " · listed " + esc(r.listed_at) : " · no listing date")) +
      fact("Board rank", "#" + r.rank + (r.on_watchlist ? " · ★ watchlist" : "")) +
      fact("Chains", esc((r.chains || []).join(", ") || "—")) +
      (r.mcap_usd != null ? fact("Market cap", usd(r.mcap_usd)) : "") +
      "</div></div>" +
      (live ? chainLive(r) : chainPre(r)) +
      farmCard(r) +
      '</div><div class="detail-side">' +
      (live ? "" : evidenceCard(r)) +
      oddsCard(r) +
      (live ? '<div class="card"><h3>The live set</h3><p class="note">The top ' + D.live_size + " live tokens by market cap rank on the board at observed value: " + D.live.map(function (l) { return esc(l.name); }).join(", ") + ".</p></div>" : "") +
      "</div></div>";
    return h;
  }

  /* ---------- live set ---------- */
  function renderLive() {
    var h = "<div class='card'><h3>Live tokens — top " + D.live.length + " by market cap</h3>" +
      '<p class="note">Issued rows rank on the board at observed market cap — no fitted multiple, no odds. The mcap/TVL column here is the observed size curve the model fits.</p>' +
      '<table class="board"><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">mcap/TVL</th><th class="num">7d</th></tr></thead><tbody>';
    D.live.forEach(function (l, i) {
      var ratio = l.tvl_usd > 0 && l.mcap_usd ? l.mcap_usd / l.tvl_usd : null;
      h += '<tr class="live-row" data-slug="' + esc(l.slug) + '"><td class="rank-cell"><span class="rk">' + (i + 1) + "</span></td>" +
        '<td><div class="proto-name">' + esc(l.name) + '</div><div class="proto-sub">' + esc(l.slug) + "</div></td>" +
        "<td><span class='cat-pill'>" + esc(l.category || "—") + "</span></td>" +
        '<td class="num">' + usd(l.mcap_usd) + "</td><td class='num'>" + usd(l.tvl_usd) + "</td>" +
        '<td class="num mult-cell">' + (ratio == null ? "—" : num(ratio, 2)) + "</td>" +
        '<td class="num ' + chgCls(l.change_7d) + '">' + chgTxt(l.change_7d) + "</td></tr>";
    });
    return h + "</tbody></table></div>";
  }

  /* ---------- methodology ---------- */
  function renderMethod() {
    var g = D.global_fit, wf = D.walk_forward, op = D.odds_population;
    var h = '<div class="method-grid">';
    h += '<div class="card"><h3>1 · Fitted size curve</h3>' +
      '<div class="formula">log(mcap/TVL) = a + b·log(TVL) <span class="f-mut">ordinary least squares on live-token comps</span></div>' +
      "<p>Comps are live-token protocols that are neither CEX nor versioned, with market cap &gt; 0, TVL ≥ $" + (m.comp_min_tvl / 1e6).toFixed(0) + "M and mcap/TVL inside (0, " + m.comp_ratio_cap + "] — " + D.total_comps + " protocols in this snapshot. Categories with at least " + m.category_min_comps + " comps get their own curve, clamped to [" + m.curve_floor + ", " + m.curve_cap + "]; 1–2 comps blend " + (m.blend_weight * 100) + "% global curve with " + (m.blend_weight * 100) + "% category median; none falls back to the global curve. The multiple is evaluated at the protocol's own TVL.</p>" +
      "<p>Global fit: a = " + num(g.a, 4) + ", b = " + num(g.b, 4) + ", R² = " + num(g.r2, 3) + " (n = " + g.n + "). The negative slope — bigger protocols carry thinner mcap/TVL ratios — is the systematic part; R² stays low because the category premium is largely idiosyncratic, which is why every row shows its source chip and the evidence table below.</p></div>";
    h += '<div class="card"><h3>2 · Launch odds</h3>' +
      '<div class="formula">odds = clamp(peer_fraction × exp(−max(0, X − ' + "median_age)/" + m.odds_half_life_days + "), " + m.odds_floor + ", " + m.odds_cap + ") <span class='f-mut'>X = protocol age (assumed " + m.unknown_age_days + "d when unlisted)</span></div>" +
      "<p>peer_fraction is the share of the peer pool that already launched a token at or before this protocol's age — the pool is the same category's known-age live protocols when it holds " + m.odds_min_peers + " or more, otherwise the whole pool (" + op.known_age + " of " + op.live_total + " live protocols, median age " + op.median_age + "d). The decay term lowers the odds for protocols already older than the pool median.</p>" +
      '<p class="note">An upper bound from a single cross-section, not a causal estimate: it measures how tokenized the category is at a given age and says nothing about this protocol\'s own plans.</p></div>';
    h += '<div class="card"><h3>3 · Implied value & the board</h3>' +
      '<div class="formula">implied = TVL × multiple(TVL) × growth × maturity × odds</div>' +
      "<p>Growth clamps the 7d TVL change to " + m.growth_floor + "…" + m.growth_cap + "% and applies it at " + (m.growth_weight * 100) + "% weight; maturity ramps " + m.maturity_floor + " → " + (m.maturity_floor + m.maturity_range) + " across " + m.maturity_days + " days. The board holds all " + D.pre_size + " pre-token protocols plus the top " + D.live_size + " live by market cap — " + ROWS.length + " rows, watchlist of " + D.watchlist_size + " always included. Live rows rank at observed market cap so both sets share one order; equal implied values step down by $1 so the rank stays strictly decreasing.</p></div>";
    h += '<div class="card"><h3>4 · Walk-forward holdout</h3>' +
      "<p>Comps with a known age (n = " + wf.comps_aged + " of " + wf.comps_total + ") are split by age: the older half fits, the newer half tests — the newer protocols' multiples were unknown while the older ones already existed, so this approximates predicting the future from the past.</p>" +
      '<table class="evidence"><thead><tr><th>model</th><th>MAE (log ratio)</th><th>direction hits</th><th>test n</th></tr></thead><tbody>' +
      "<tr><td>category curves (fit half)</td><td>" + num(wf.category.mae_log, 3) + "</td><td>" + pct(wf.category.direction_hits, 1) + "</td><td>" + wf.category.n + "</td></tr>" +
      "<tr><td>global curve (fit half)</td><td>" + num(wf.global.mae_log, 3) + "</td><td>" + pct(wf.global.direction_hits, 1) + "</td><td>" + wf.global.n + "</td></tr>" +
      "</tbody></table>" +
      "<p>Fit half: " + wf.fit_n + " comps, ages " + wf.fit_age_range[0] + "–" + wf.fit_age_range[1] + "d. Test half: " + wf.test_n + " comps, ages " + wf.test_age_range[0] + "–" + wf.test_age_range[1] + "d. Direction = prediction and actual on the same side of the fit-half median ratio (" + num(wf.median_ratio_fit, 3) + ").</p>" +
      '<p class="note">MAE in log space is ~' + num(wf.global.mae_log, 1) + " — a big absolute error in multiples — but near " + pct(wf.global.direction_hits, 0) + " direction hits is what a ranking product needs: most holdout protocols land on the right side of the median.</p></div>";
    h += '<div class="card full"><h3>5 · Category evidence</h3><table class="evidence wide"><thead><tr><th>category</th><th>comps</th><th>a</th><th>b</th><th>R²</th><th>median multiple</th><th>assigned multiple</th><th>source</th></tr></thead><tbody>';
    Object.keys(D.categories).sort().forEach(function (name) {
      var c = D.categories[name];
      h += "<tr><td>" + esc(name) + "</td><td>" + c.comps + "</td><td>" + num(c.a, 3) + "</td><td>" + num(c.b, 3) + "</td><td>" + num(c.r2, 3) + "</td><td>" + num(c.median_multiple, 3) + "</td><td>" + num(c.assigned_multiple, 3) + "</td><td>" + srcBadge(c.source) + "</td></tr>";
    });
    h += "</tbody></table><p class='note'>a, b, R² show — when a category has fewer than 2 comps or a degenerate fit. Assigned multiple = curve (or blend) value at the category median comp TVL.</p></div>";
    h += '<div class="card full"><h3>6 · Constants</h3><table class="const-table">';
    [
      ["comp_min_tvl", usd(m.comp_min_tvl), "minimum comp TVL"],
      ["comp_ratio_cap", m.comp_ratio_cap, "maximum comp mcap/TVL ratio"],
      ["category_min_comps", m.category_min_comps, "comps needed for a fitted category curve"],
      ["blend_weight", m.blend_weight, "global-curve share of the 1–2 comp blend"],
      ["curve_floor", m.curve_floor, "clamped multiple floor"],
      ["curve_cap", m.curve_cap, "clamped multiple ceiling"],
      ["growth_weight", m.growth_weight, "weight of the 7d momentum term"],
      ["growth_floor", m.growth_floor + "%", "growth clamp, downside"],
      ["growth_cap", m.growth_cap + "%", "growth clamp, upside"],
      ["maturity_floor", m.maturity_floor, "maturity at launch"],
      ["maturity_range", m.maturity_range, "maturity ramp over maturity_days"],
      ["maturity_days", m.maturity_days, "full-maturity age (days)"],
      ["unknown_age_days", m.unknown_age_days, "assumed age when listed_at is missing"],
      ["odds_floor", m.odds_floor, "odds clamp floor"],
      ["odds_cap", m.odds_cap, "odds clamp ceiling"],
      ["odds_min_peers", m.odds_min_peers, "known-age peers needed for a category odds pool"],
      ["odds_half_life_days", m.odds_half_life_days, "age-decay window (days)"]
    ].forEach(function (row) { h += "<tr><td>" + row[0] + '</td><td class="num">' + row[1] + "</td><td>" + row[2] + "</td></tr>"; });
    h += "</table></div>";
    h += '<div class="card full"><h3>7 · Limitations</h3><ul class="note-list">' +
      "<li>Single cross-section (" + D.as_of + "): no panel over time — odds are an upper bound and the walk-forward is an age proxy, not true point-in-time data.</li>" +
      "<li>Low R² means most of the multiple is protocol-specific; the fitted part is the size effect only.</li>" +
      "<li>Comps exclude CEX and versioned names; thin categories fall back to blend or global curves.</li>" +
      "<li>TVL and the 7d change come from one source as of the snapshot; a stale TVL moves implied directly.</li>" +
      "<li>Implied is a screening order for farm capital, not a price target.</li>" +
      "</ul></div>";
    return h + "</div>";
  }

  /* ---------- router ---------- */
  function route() {
    var hash = location.hash || "#board";
    var view = "board", slug = null;
    if (hash.indexOf("#detail/") === 0) { view = "detail"; slug = decodeURIComponent(hash.slice(8)); }
    else if (hash === "#live") view = "live";
    else if (hash === "#method") view = "method";
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      var href = t.getAttribute("href");
      t.className = "tab" + ((href === "#" + view) || (view === "detail" && href === "#board") ? " active" : "");
    });
    if (view === "board") { main.innerHTML = renderBoard(); bindBoard(); }
    else if (view === "live") {
      main.innerHTML = renderLive();
      Array.prototype.forEach.call(document.querySelectorAll("tr.live-row"), function (tr) {
        tr.addEventListener("click", function () { location.hash = "#detail/" + encodeURIComponent(tr.getAttribute("data-slug")); });
      });
    }
    else if (view === "method") main.innerHTML = renderMethod();
    else main.innerHTML = renderDetail(slug);
  }
  window.addEventListener("hashchange", route);
  route();
})();
