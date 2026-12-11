(function () {
  "use strict";
  var main = document.getElementById("main");
  var D = window.RADAR;
  if (!D) { main.innerHTML = '<p class="empty">No data loaded: the data script next to this page is missing.</p>'; return; }

  var ROWS = D.rows;
  var m = D.model;
  var WFT = D.walk_forward_time;
  var RATES = D.category_rates;
  var RATEMAP = {};
  RATES.table.forEach(function (t) { RATEMAP[t.name] = t; });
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
  function shrinkChip(r) { return r && r.curve_shrink != null ? '<span class="src-chip s" title="Fitted curve shrunk toward the global fit (fewer than ' + m.shrink_full_comps + ' comps, w=' + r.curve_shrink + ')">S</span>' : ""; }
  function priorChip(r) { return r && r.odds_prior === "high" ? '<span class="src-chip h" title="High-launch-rate category — rate steadied by the empirical prior">H</span>' : ""; }
  function srcBadge(src) {
    if (src === "category") return '<span class="src-badge category">fitted category curve</span>';
    if (src === "blend") return '<span class="src-badge blend">50% curve + 50% category median</span>';
    return '<span class="src-badge global">global curve</span>';
  }
  function fact(k, v, cls) { return '<div class="fact"><span class="k">' + k + '</span><span class="v ' + (cls || "") + '">' + v + "</span></div>"; }
  function curveClamped(a, b, tvl) {
    if (tvl <= 0) return m.blend_weight;
    var v = Math.exp(a + b * Math.log(tvl));
    if (!isFinite(v)) return m.blend_weight;
    return Math.min(m.curve_cap, Math.max(m.curve_floor, v));
  }
  function medianOf(list) {
    if (!list.length) return null;
    var s = list.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  function bpTxt(bp) { return num(bp, bp >= 1 ? 2 : 3) + " bp"; }

  /* ---------- header / meta ---------- */
  document.getElementById("meta-asof").textContent = "as of " + D.as_of;
  document.getElementById("meta-source").textContent = D.source;
  document.getElementById("meta-counts").textContent = D.kpis.protocols_total + " protocols · " + ROWS.length + " rows · " + D.watchlist_size + " watchlist";
  document.getElementById("meta-model").textContent = D.model_version + " · shrunk size curves + category launch rates + two holdouts + bootstrap 5–95% bands + farm economics";
  document.getElementById("foot-model").textContent = "Token Radar entry 5 — model " + D.model_version + " · implied = TVL × fitted multiple × growth × maturity × launch odds, bootstrap 5–95% bands on every row · farm economics: stake C, expected return f·V·C/ΣC, worst case −C · single cross-section, a screening order not a price target";

  /* ---------- evidence cover (top of the board, shown unfiltered) ---------- */
  function coverHtml() {
    var k = D.kpis;
    var h = '<div class="cover"><div class="cover-head"><h2>Evidence board</h2>' +
      '<span class="cover-sub">fit quality on the snapshot\'s own time split, uncertainty from ' + m.bootstrap_b + ' fixed-seed resamples per category</span></div>';
    h += '<div class="cover-kpis">' +
      '<div class="ckpi"><span class="ckpi-k">Walk-forward AUC</span><span class="ckpi-v">' + num(WFT.auc, 3) + '</span><span class="ckpi-s">time split · Spearman \u03c1 ' + num(WFT.spearman, 2) + ' · ' + WFT.test_n + ' test comps</span></div>' +
      '<div class="ckpi"><span class="ckpi-k">Median multiple error</span><span class="ckpi-v">' + pct(WFT.median_abs_mult_err, 1) + '</span><span class="ckpi-s">train-fit curve vs realized mcap/TVL on the test set</span></div>' +
      '<div class="ckpi"><span class="ckpi-k">Bootstrap coverage</span><span class="ckpi-v">' + pct(k.bootstrap_coverage, 0) + '</span><span class="ckpi-s">pre rows whose 5–95% band spans at most half the value</span></div>' +
      '<div class="ckpi"><span class="ckpi-k">Comps used</span><span class="ckpi-v">' + k.comps_used + '</span><span class="ckpi-s">live-token comparables in ' + Object.keys(D.categories).length + ' category fits</span></div>' +
      "</div>";
    h += '<div class="cover-top"><h3>Top 10 by implied value, with bootstrap 5–95% bands</h3>' +
      '<table class="cover-table"><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Implied (band)</th></tr></thead><tbody>';
    ROWS.slice(0, 10).forEach(function (r) {
      var band = r.implied_low_usd !== r.implied_high_usd;
      h += '<tr><td class="num">' + r.rank + "</td>" +
        '<td><div class="proto-name">' + esc(r.name) + (r.token_status === "live" ? ' <span class="live-tag">LIVE</span>' : "") + '</div><div class="proto-sub">' + esc(r.slug) + "</div></td>" +
        '<td><span class="cat-pill">' + esc(r.category || "—") + "</span></td>" +
        '<td class="num">' + usd(r.tvl_usd) + "</td>" +
        '<td class="num implied-cell"><span class="ci-main">' + usd(r.implied_value_usd) + "</span>" + (band ? '<span class="ci-band">' + usd(r.implied_low_usd) + " – " + usd(r.implied_high_usd) + "</span>" : '<span class="ci-band">observed market cap</span>') + "</td></tr>";
    });
    h += "</tbody></table></div>";
    h += '<div class="glance"><h3>Method at a glance</h3>' +
      "<p><b>Value:</b> implied = TVL × fitted multiple × growth × maturity × launch odds; the multiple is the category's log-log size curve (shrunk while thin), a 50/50 blend at 1–2 comps, or the global curve.</p>" +
      "<p><b>Uncertainty:</b> " + m.bootstrap_b + " fixed-seed resamples (seed " + m.bootstrap_seed + ") refit each category's comps; the 5–95% band under every implied value. Two runs are byte-identical.</p>" +
      "<p><b>Evidence:</b> two walk-forwards — age split (" + pct(D.walk_forward.global.direction_hits, 0) + " direction hits) and time split (AUC " + num(WFT.auc, 3) + " on " + WFT.test_n + " newest comps, median error " + pct(WFT.median_abs_mult_err, 1) + ").</p>" +
      "<p><b>Farm economics:</b> stake C = " + (m.farm_cap_fraction * 100) + "% of implied, clamped $10–$1,000; A pays f·V·C/ΣC (f = " + pct(D.econ.f_alloc, 0) + " of mint, ΣC = " + usd(D.econ.sum_capital_usd) + " over " + D.econ.pre_rows + " pre rows); B is −C.</p>" +
      "</div></div>";
    return h;
  }

  /* ---------- KPI strip ---------- */
  function kpiHtml() {
    var k = D.kpis, wf = D.walk_forward, g = D.global_fit, e = D.econ;
    return '<div class="kpis">' +
      '<div class="kpi"><span class="kpi-k">Top implied</span><span class="kpi-v">' + usd(k.top_implied) + '</span><span class="kpi-s">' + esc(k.top_name) + " · rank 1</span></div>" +
      '<div class="kpi"><span class="kpi-k">Rows accounted</span><span class="kpi-v">' + k.rows_accounted + "/" + k.protocols_total + '</span><span class="kpi-s">' + D.pre_size + " pre-token + " + D.live_size + " live</span></div>" +
      '<div class="kpi"><span class="kpi-k">Watchlist coverage</span><span class="kpi-v">' + pct(k.watchlist_coverage, 0) + '</span><span class="kpi-s">' + D.watchlist_size + "/" + D.watchlist_size + " slugs on the board</span></div>" +
      '<div class="kpi"><span class="kpi-k">Model R²</span><span class="kpi-v">' + num(k.global_r2, 3) + '</span><span class="kpi-s">global log-log · a ' + num(g.a, 2) + " · b " + num(g.b, 2) + " · n " + g.n + "</span></div>" +
      '<div class="kpi"><span class="kpi-k">Farm capital Σ</span><span class="kpi-v">' + usd(e.sum_capital_usd) + '</span><span class="kpi-s">' + e.pre_rows + " pre rows · top-10 " + usd(e.sum_capital_top10_usd) + "</span></div>" +
      '<div class="kpi"><span class="kpi-k">Walk-forward MAE</span><span class="kpi-v">' + num(wf.global.mae_log, 2) + '</span><span class="kpi-s">age split · ' + pct(wf.global.direction_hits, 0) + " direction hits</span></div>" +
      '<div class="kpi"><span class="kpi-k">Median launch odds</span><span class="kpi-v">' + pct(k.median_odds, 1) + '</span><span class="kpi-s">pre-token rows · rate × decay</span></div>' +
      '<div class="kpi"><span class="kpi-k">Median stake ratio</span><span class="kpi-v">' + num(e.median_cost_ratio_bp, 2) + ' bp</span><span class="kpi-s">C ÷ implied · 1 bp = 0.01%</span></div>' +
      "</div>";
  }

  /* ---------- board ---------- */
  var state = { sort: "rank", dir: 1, q: "", cat: "All", watchOnly: false };
  var SORTLABEL = { rank: "rank", category: "category", implied: "implied value", tvl: "TVL", "7d": "7d change", age: "age", mult: "fitted multiple", odds: "launch odds" };
  function sortVal(r, key) {
    switch (key) {
      case "tvl": return r.tvl_usd;
      case "implied": return r.implied_value_usd;
      case "7d": return r.change_7d;
      case "age": return r.age_days;
      case "mult": return r.category_multiple;
      case "odds": return r.odds;
      case "category": return r.category || "";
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
    h += live ? '<td class="num">—</td>' : '<td class="num mult-cell">' + num(r.category_multiple, 2) + " " + srcChip(r.multiple_source) + shrinkChip(r) + "</td>";
    h += live ? '<td class="num">—</td>' : '<td class="num odds-cell">' + pct(r.odds, 1) + priorChip(r) + (r.odds_peer_n != null ? '<span class="odds-n">n=' + r.odds_peer_n + "</span>" : "") + "</td>";
    h += '<td class="num implied-cell">' + usd(r.implied_value_usd) + (r.implied_low_usd !== r.implied_high_usd ? '<div class="ci">' + usd(r.implied_low_usd) + "–" + usd(r.implied_high_usd) + "</div>" : "") + (r.cost_ratio_bp != null ? '<div class="cr">stake ' + bpTxt(r.cost_ratio_bp) + "</div>" : "") + "</td>";
    return h + "</tr>";
  }
  function renderBoard() {
    var rows = filtered();
    var unfiltered = !state.q && state.cat === "All" && !state.watchOnly;
    var h = unfiltered ? coverHtml() : "";
    h += kpiHtml();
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
      '<th data-k="rank"> #</th><th>Protocol</th><th data-k="category">Category</th>' +
      '<th class="num" data-k="tvl">TVL</th><th class="num" data-k="7d">7d</th><th class="num" data-k="age">Age</th>' +
      '<th class="num" data-k="mult">Multiple</th><th class="num" data-k="odds">Launch odds</th><th class="num" data-k="implied">Implied</th>' +
      "</tr></thead><tbody>" + rows.map(rowHtml).join("") + "</tbody></table>";
    h += '<p class="note">' + rows.length + " rows · sorted by " + SORTLABEL[state.sort] + (state.dir < 0 ? " (high → low)" : "") +
      " · multiple source: C = fitted category curve, S = shrunk fit, B = 50/50 blend, G = global curve · H = high-launch-rate category · ★ = watchlist · LIVE rows rank at observed market cap · band under implied = bootstrap 5–95% range</p>";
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
  function chainStep(op, val, note, formula) {
    var h = '<div class="chain-step"><div class="cs-head" role="button" tabindex="0" aria-expanded="false">' +
      '<span class="cs-op">' + op + '</span><span class="cs-val">' + val + '</span>' +
      (formula ? '<span class="cs-tw" aria-hidden="true">▸</span>' : "") +
      '<span class="cs-note">' + note + "</span>";
    if (formula) h += '<div class="cs-formula">' + formula + "</div>";
    return h + "</div></div>";
  }
  function multipleFormula(r) {
    var tvl = Math.round(r.tvl_usd).toLocaleString("en-US");
    var g = D.global_fit, c = r.category ? D.categories[r.category] : null;
    if (r.multiple_source === "category" && r.curve_shrink != null) {
      var w = r.curve_shrink, gw = 1 - w;
      var rawA = (r.curve_a - gw * g.a) / w, rawB = (r.curve_b - gw * g.b) / w;
      return "raw category fit (n=" + r.category_comps + "): a = " + num(rawA, 4) + ", b = " + num(rawB, 4) +
        "\nshrunk toward global, w = n/" + m.shrink_full_comps + " = " + num(w, 2) + ":  a = " + num(w, 2) + "·" + num(rawA, 4) + " + " + num(gw, 2) + "·" + num(g.a, 4) + " = " + num(r.curve_a, 4) +
        "\nmultiple = exp(a + b·ln TVL) = exp(" + num(r.curve_a, 4) + " + " + num(r.curve_b, 4) + "·ln " + tvl + ") = " + num(r.category_multiple, 4);
    }
    if (r.multiple_source === "category") {
      return "multiple = exp(a + b·ln TVL) = exp(" + num(r.curve_a, 4) + " + " + num(r.curve_b, 4) + "·ln " + tvl + ") = " + num(r.category_multiple, 4) + "  (fit n=" + r.category_comps + ", clamped " + m.curve_floor + "–" + m.curve_cap + ")";
    }
    if (r.multiple_source === "blend") {
      var gv = curveClamped(g.a, g.b, r.tvl_usd);
      var med = c ? c.median_multiple : null;
      return "multiple = 0.5·exp(a_g + b_g·ln TVL) + 0.5·median(comps) = 0.5·" + num(gv, 4) + " + 0.5·" + num(med, 4) + " = " + num(r.category_multiple, 4) + "  (" + r.category_comps + " comps, clamped " + m.curve_floor + "–" + m.curve_cap + ")";
    }
    return "multiple = exp(a_g + b_g·ln TVL) = exp(" + num(g.a, 4) + " + " + num(g.b, 4) + "·ln " + tvl + ") = " + num(r.category_multiple, 4) + "  (no comps in category, clamped " + m.curve_floor + "–" + m.curve_cap + ")";
  }
  function oddsFormula(r) {
    var t = r.category ? RATEMAP[r.category] : null;
    var f = "rate_obs = live/total in " + esc(r.category || "category") + (t ? " = " + t.live + "/" + t.total + " = " + num(r.odds_rate_obs, 4) : " = " + num(r.odds_rate_obs, 4));
    if (r.odds_prior === "high") {
      var w = t ? t.total / (t.total + m.rate_shrink_protocols) : null;
      f += "\ncategory at/above the table median (" + pct(RATES.median, 1) + ") → high-launch-rate: rate_eff = w·rate_obs + (1−w)·p75 = " + num(w, 3) + "·" + num(r.odds_rate_obs, 4) + " + " + num(1 - w, 3) + "·" + num(RATES.p75, 4) + " = " + num(r.odds_rate, 4) + (t ? "   (w = " + t.total + "/(" + t.total + " + " + m.rate_shrink_protocols + "))" : "");
    } else {
      f += "\nrate_eff = rate_obs = " + num(r.odds_rate, 4);
    }
    var decay = r.odds_rate ? r.odds / r.odds_rate : null;
    f += "\nX = " + (r.age_days == null ? "no listing date → assumed " + m.unknown_age_days + "d" : r.age_days + "d") + ", decay = exp(−max(0, X − peer median)/" + m.odds_half_life_days + ") = " + num(decay, 4) +
      "\nodds = clamp(" + num(r.odds_rate, 4) + " × " + num(decay, 4) + ", " + m.odds_floor + ", " + m.odds_cap + ") = " + num(r.odds, 4);
    return f;
  }
  function chainPre(r) {
    var tvlTxt = Math.round(r.tvl_usd).toLocaleString("en-US");
    var gPct = (r.growth_multiplier - 1) / m.growth_weight * 100;
    var steps = [
      ["TVL", usdFull(r.tvl_usd), "on-chain value secured today", "tvl_usd = " + tvlTxt + " · change_7d = " + chgTxt(r.change_7d) + " (snapshot input)"],
      ["× fitted multiple", num(r.category_multiple, 4) + " " + srcChip(r.multiple_source) + shrinkChip(r), r.multiple_source + (r.curve_a != null ? " · curve a " + num(r.curve_a, 3) + ", b " + num(r.curve_b, 3) : "") + " · clamped " + m.curve_floor + "–" + m.curve_cap, multipleFormula(r)],
      ["= base value", usdFull(r.base_value_usd), "TVL × fitted multiple", "base = " + tvlTxt + " × " + num(r.category_multiple, 4) + " = " + Math.round(r.base_value_usd).toLocaleString("en-US")],
      ["× growth", num(r.growth_multiplier, 4), "7d momentum " + chgTxt(r.change_7d) + ", clamped " + m.growth_floor + "…" + m.growth_cap + "% at " + (m.growth_weight * 100) + "% weight", "growth = 1 + clamp(change_7d, " + m.growth_floor + ", " + m.growth_cap + ") × " + m.growth_weight + " = 1 + " + num(gPct, 2) + "% × " + m.growth_weight + " = " + num(r.growth_multiplier, 4)],
      ["× maturity", num(r.maturity_multiplier, 4), "age ramp " + m.maturity_floor + " → " + (m.maturity_floor + m.maturity_range) + " over " + m.maturity_days + "d", "maturity = " + m.maturity_floor + " + min(X, " + m.maturity_days + ")/" + m.maturity_days + " × " + m.maturity_range + " = " + m.maturity_floor + " + " + (r.age_days == null ? m.unknown_age_days : Math.min(r.age_days, m.maturity_days)) + "/" + m.maturity_days + " × " + m.maturity_range + " = " + num(r.maturity_multiplier, 4)],
      ["× launch odds", pct(r.odds, 1) + " " + priorChip(r), "category launch rate × age decay · " + r.odds_source + " pool, n=" + r.odds_peer_n, oddsFormula(r)]
    ];
    var h = '<div class="card"><h3>Implied value — step chain</h3><p class="h-hint">click a step to open its formula with the numbers</p><div class="chain-calc">';
    steps.forEach(function (st, i) {
      h += chainStep(st[0], st[1], st[2], st[3]);
      if (i < steps.length - 1) h += '<div class="cs-arrow">↓</div>';
    });
    h += '<div class="cs-arrow">↓</div>' +
      chainStep("Implied", usdFull(r.implied_value_usd), "rank " + r.rank + " of " + ROWS.length + " on the board",
        "implied = max(1, round(base × growth × maturity × odds)) = max(1, round(" + Math.round(r.base_value_usd).toLocaleString("en-US") + " × " + num(r.growth_multiplier, 4) + " × " + num(r.maturity_multiplier, 4) + " × " + num(r.odds, 4) + ")) = " + Math.round(r.implied_value_usd).toLocaleString("en-US"))
      .replace('<div class="chain-step">', '<div class="chain-step result">').replace('<div class="cs-head"', '<div class="cs-head cs-readonly"');
    return h + "</div></div>";
  }
  function chainLive(r) {
    var h = '<div class="card"><h3>Implied value — live token</h3><div class="chain-calc">' +
      chainStep("Observed market cap", usdFull(r.mcap_usd), "the token is already issued — its value is observed, not fitted", null) +
      '<div class="cs-arrow">↓</div>' +
      chainStep("Implied", usdFull(r.implied_value_usd), "set equal to market cap so live and pre-token rows share one ranking", null)
      .replace('<div class="chain-step">', '<div class="chain-step result">').replace('<div class="cs-head"', '<div class="cs-head cs-readonly"');
    return h + "</div></div>";
  }
  function bindChain() {
    Array.prototype.forEach.call(main.querySelectorAll(".cs-head"), function (head) {
      if (head.classList.contains("cs-readonly")) return;
      var step = head.closest(".chain-step");
      function toggle() {
        step.classList.toggle("open");
        head.setAttribute("aria-expanded", step.classList.contains("open") ? "true" : "false");
      }
      head.addEventListener("click", toggle);
      head.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
      });
    });
  }
  function econCard(r) {
    if (r.cost_ratio_bp == null) return "";
    var e = D.econ, V = r.implied_value_usd, C = r.max_loss_usd, A = r.scenario_a_value_usd;
    var w = Math.max(2, Math.min(100, (Math.log10(r.cost_ratio_bp) + 2) / 4 * 100));
    var h = '<div class="card econ-card"><h3>Farm economics</h3>' +
      '<table class="evidence"><thead><tr><th>Scenario</th><th class="num">Value</th></tr></thead><tbody>' +
      '<tr><td><b>A · launch at ' + usd(V) + '</b><div class="f-mut">farm pool = f·V = ' + usdFull(Math.round(e.f_alloc * V)) + " · my cut = C/ΣC = " + num(C / e.sum_capital_usd * 100, 3) + "%</div></td>" +
      '<td class="num">' + usdFull(A) + '<div class="f-mut">' + num(e.f_alloc * V / e.sum_capital_usd, 1) + "× the " + usdFull(C) + " stake</div></td></tr>" +
      '<tr><td><b>B · no launch</b><div class="f-mut">worst case: the stake is lost</div></td><td class="num">' + "\u2212" + usdFull(C) + "</td></tr>" +
      "</tbody></table>" +
      '<div class="ebar"><div class="ebar-fill" style="width:' + w + '%"></div></div>' +
      '<div class="ebar-ticks">0.01 · 0.1 · 1 · 10 · 100 bp</div>' +
      '<div class="f-mut">stake ÷ implied = ' + bpTxt(r.cost_ratio_bp) + " (log scale)</div>" +
      "<ul class='note-list'>" +
      "<li>f = " + pct(e.f_alloc, 0) + " of the launch mint goes to farm participants — a fixed constant (method, card 7).</li>" +
      "<li>Allocation ∝ capital: my cut of the farm pool = C/ΣC, ΣC = " + usdFull(e.sum_capital_usd) + " over all " + e.pre_rows + " pre-token rows.</li>" +
      "<li>A prices the launch at mcap ≈ implied V (the row's band shows how far V can move); B is the no-launch worst case.</li>" +
      "</ul></div>";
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
      h += '<table class="evidence"><thead><tr><th>comps</th><th>a</th><th>b</th><th>R²</th><th>shrink w</th><th>median</th><th>assigned</th><th>rate</th><th>rate eff</th></tr></thead><tbody><tr>' +
        "<td>" + c.comps + "</td><td>" + num(c.a, 3) + "</td><td>" + num(c.b, 3) + "</td><td>" + num(c.r2, 3) + "</td><td>" + num(c.shrink_weight, 2) + "</td><td>" + num(c.median_multiple, 3) + "</td><td>" + num(c.assigned_multiple, 3) + "</td><td>" + pct(c.launch_rate, 1) + "</td><td>" + pct(c.launch_rate_eff, 1) + "</td></tr></tbody></table>";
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
    h += '<p class="note">Global curve: a = ' + num(D.global_fit.a, 4) + ", b = " + num(D.global_fit.b, 4) + ", R² = " + num(D.global_fit.r2, 3) + " (n = " + D.global_fit.n + "). Assigned multiple = curve value at this protocol's own TVL.</p></div>";
    return h;
  }
  function oddsCard(r) {
    var h = '<div class="card"><h3>Launch odds</h3>';
    if (r.token_status === "live") {
      h += '<p class="note">Live token — odds measure pre-token launch timing, so they are not shown for issued rows.</p>';
    } else {
      var t = r.category ? RATEMAP[r.category] : null;
      var ageLine = r.age_days == null ? "no listing date — age assumed " + m.unknown_age_days + "d" : "age " + r.age_days + "d (listed " + esc(r.listed_at) + ")";
      h += '<p class="odds-big">' + pct(r.odds, 1) + priorChip(r) + "</p>";
      if (r.odds_prior === "high") {
        h += "<p>High-launch-rate category: observed rate " + pct(r.odds_rate_obs, 1) + (t ? " (" + t.live + "/" + t.total + " in " + esc(r.category) + " launched)" : "") + " ≥ table median " + pct(RATES.median, 1) + ", steadied toward the p75 " + pct(RATES.p75, 1) + " — effective rate " + pct(r.odds_rate, 1) + ".</p>";
      } else {
        h += "<p>Category launch rate: " + pct(r.odds_rate, 1) + (t ? " — " + t.live + "/" + t.total + " in " + esc(r.category) + " hold a token" : "") + ".</p>";
      }
      h += "<p>" + (r.odds_source === "category"
        ? "Peer pool: same category — " + r.odds_peer_n + " known-age live protocols."
        : "Peer pool: global — " + r.odds_peer_n + " (fewer than " + m.odds_min_peers + " category peers).") + " " + ageLine + ".</p>";
      h += '<p class="note">odds = clamp(rate_eff × exp(−max(0, X − peer median)/' + m.odds_half_life_days + "), " + m.odds_floor + ", " + m.odds_cap + ") · population: " + D.odds_population.known_age + "/" + D.odds_population.live_total + " live protocols with known age (median " + D.odds_population.median_age + "d). The rate is the category's own tokenization cross-section — how tokenized it is, not a forecast for this protocol.</p>";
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
      fact("Value band (5–95%)", r.implied_low_usd === r.implied_high_usd ? "observed market cap" : usd(r.implied_low_usd) + " – " + usd(r.implied_high_usd)) +
      "</div></div>" +
      econCard(r) +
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
    var shrunkCount = Object.keys(D.categories).filter(function (k) { return D.categories[k].shrink_weight != null; }).length;
    var h = '<div class="method-grid">';
    h += '<div class="card"><h3>1 · Fitted size curve + size-tier prior</h3>' +
      '<div class="formula">log(mcap/TVL) = a + b·log(TVL) <span class="f-mut">ordinary least squares on live-token comps</span></div>' +
      "<p>Comps are live-token protocols, neither CEX nor versioned, mcap &gt; 0, TVL ≥ $" + (m.comp_min_tvl / 1e6).toFixed(0) + "M, mcap/TVL ≤ " + m.comp_ratio_cap + " — " + D.total_comps + " in this snapshot. ≥" + m.category_min_comps + " comps: own curve, clamped to [" + m.curve_floor + ", " + m.curve_cap + "]; 1–2 comps: " + (m.blend_weight * 100) + "% global + " + (m.blend_weight * 100) + "% category median; none: global curve. The multiple is evaluated at the protocol's own TVL.</p>" +
      "<p>Size-tier prior: fewer than " + m.shrink_full_comps + " comps pulls (a, b) toward the global fit with weight w = n/" + m.shrink_full_comps + " (0.6 at 3, 0.8 at 4), so a three-point fit cannot drag the curve to the clamp edge. " + shrunkCount + " of " + Object.keys(D.categories).length + " categories are shrunk here (chip S).</p>" +
      "<p>Global fit: a = " + num(g.a, 4) + ", b = " + num(g.b, 4) + ", R² = " + num(g.r2, 3) + " (n = " + g.n + "). The negative slope — bigger protocols carry thinner mcap/TVL — is the systematic part; the category premium is largely idiosyncratic, which is why every row shows its source chip and the category table below.</p></div>";
    h += '<div class="card"><h3>2 · Launch odds — category rate × age decay</h3>' +
      '<div class="formula">odds = clamp(rate_eff × exp(−max(0, X − peer median)/' + m.odds_half_life_days + "), " + m.odds_floor + ", " + m.odds_cap + ") <span class='f-mut'>X = protocol age (assumed " + m.unknown_age_days + "d when unlisted)</span></div>" +
      "<p>rate_eff is the category's own tokenization share — live(C) / total(C) over every protocol the snapshot holds in C. The more peers that already launched, the higher the rate.</p>" +
      "<p>Empirical prior: in the table of categories holding at least " + m.rate_min_protocols + " protocols, rates at or above the median (" + pct(RATES.median, 1) + ") are high-launch-rate by the snapshot's own statistics; those categories blend the observed rate toward the p75 (" + pct(RATES.p75, 1) + ") with weight w = total/(total + " + m.rate_shrink_protocols + "), so a small category's 2/3 is not mistaken for a big one's 59/75 (chip H).</p>" +
      "<p>Decay keeps the age read: protocols older than their peer pool's median token age are discounted. Pool = the category's known-age live protocols when it holds ≥" + m.odds_min_peers + ", else the whole pool (" + op.known_age + "/" + op.live_total + ", median " + op.median_age + "d).</p>" +
      '<p class="note">A single-cross-section estimate, not a causal probability: how tokenized the category is, nothing about this protocol\'s plans.</p></div>';
    h += '<div class="card"><h3>3 · Implied value & the board</h3>' +
      '<div class="formula">implied = TVL × multiple(TVL) × growth × maturity × odds</div>' +
      "<p>Growth clamps the 7d TVL change to " + m.growth_floor + "…" + m.growth_cap + "% at " + (m.growth_weight * 100) + "% weight; maturity ramps " + m.maturity_floor + " → " + (m.maturity_floor + m.maturity_range) + " across " + m.maturity_days + " days. Board = all " + D.pre_size + " pre-token protocols plus the top " + D.live_size + " live by market cap — " + ROWS.length + " rows, watchlist of " + D.watchlist_size + " always in (coverage " + pct(D.kpis.watchlist_coverage, 0) + "). Live rows rank at observed market cap; equal values step down by $1 so ranks stay strictly decreasing.</p></div>";
    h += '<div class="card"><h3>4 · Walk-forward holdout — age split</h3>' +
      "<p>Known-age comps (n = " + wf.comps_aged + "/" + wf.comps_total + ") split by age: the older half fits, the newer half tests — the newer protocols' multiples were unknown while the older ones already existed, a proxy for predicting the future from the past.</p>" +
      '<table class="evidence"><thead><tr><th>model</th><th>MAE (log ratio)</th><th>direction hits</th><th>test n</th></tr></thead><tbody>' +
      "<tr><td>category curves (fit half)</td><td>" + num(wf.category.mae_log, 3) + "</td><td>" + pct(wf.category.direction_hits, 1) + "</td><td>" + wf.category.n + "</td></tr>" +
      "<tr><td>global curve (fit half)</td><td>" + num(wf.global.mae_log, 3) + "</td><td>" + pct(wf.global.direction_hits, 1) + "</td><td>" + wf.global.n + "</td></tr>" +
      "</tbody></table>" +
      "<p>Fit half: " + wf.fit_n + " comps, ages " + wf.fit_age_range[0] + "–" + wf.fit_age_range[1] + "d; test half: " + wf.test_n + ", ages " + wf.test_age_range[0] + "–" + wf.test_age_range[1] + "d. Direction = prediction and actual on the same side of the fit-half median ratio (" + num(wf.median_ratio_fit, 3) + ").</p>" +
      '<p class="note">MAE in log space ~' + num(wf.global.mae_log, 1) + " is a big multiple error — but " + pct(wf.global.direction_hits, 0) + " direction hits is what a ranking product needs: most holdout protocols land on the right side of the median.</p></div>";
    h += '<div class="card"><h3>5 · Walk-forward holdout — time split</h3>' +
      '<div class="formula">train = earliest ' + WFT.train_n + ' of ' + WFT.comps_total + ' listed comps · test = the rest <span class="f-mut">split by listed_at, not by age</span></div>' +
      "<p>Listing-dated comps cut on time: the earliest quarter (" + WFT.train_n + ", " + WFT.train_range[0] + " – " + WFT.train_range[1] + ") trains a global log-log curve — a = " + num(WFT.train_a, 4) + ", b = " + num(WFT.train_b, 4) + ", train R² = " + num(WFT.train_r2, 3) + " — and the later " + WFT.test_n + " (" + WFT.test_range[0] + " – " + WFT.test_range[1] + ") test it: protocols that had not listed when the train window closed.</p>" +
      "<p>Median absolute multiple error on the test set: " + pct(WFT.median_abs_mult_err, 1) + " — the typical miss when the oldest-quarter curve is applied to the rest.</p>" +
      "<p>Ranking evidence over all " + (WFT.test_n * (WFT.test_n - 1) / 2) + " test pairs — AUC (pairwise concordance) " + num(WFT.auc, 3) + ", Spearman \u03c1 " + num(WFT.spearman, 2) + ". AUC 1 = the fitted ratio order is the realized order; 0.5 = chance. With the age split beside it, the reader sees the honest size of the error from two cuts of the same data.</p></div>";
    h += '<div class="card"><h3>6 · Bootstrap rank ranges</h3>' +
      '<div class="formula">' + m.bootstrap_b + ' resamples per category · seed ' + m.bootstrap_seed + ' · 5th–95th percentiles <span class="f-mut">fixed-seed PRNG — byte-identical across runs</span></div>' +
      "<p>For every category supplying a fitted curve or a blend median, the comp multiset is resampled with replacement " + m.bootstrap_b + " times from a fixed-seed stream (one fresh stream per category), refit with the same size-tier shrink, and evaluated at the protocol's own TVL. The 5th–95th percentiles of the implied values are the row's band, shown under the implied value in the board table and on the cover. Categories on the global curve carry no resampled evidence — point value only.</p>" +
      "<p>The point estimate stays the full-set fit; the band is how much that fit could move on a different sample of comps. Bootstrap coverage = share of pre-token rows whose band spans at most half of the implied value. Two runs are byte-identical: the bands are reproducible evidence, not noise.</p></div>";
    h += '<div class="card"><h3>7 · Farm economics — expected return</h3>' +
      '<div class="formula">C = clamp(round(V × ' + (m.farm_cap_fraction * 100) + '%), $' + m.farm_cap_floor + ', $' + m.farm_cap_ceiling.toLocaleString("en-US") + ')<br>cost ratio = C ÷ V (bp) · A = f·V·C/ΣC · B = −C</div>' +
      "<p>Board aggregates over the pre rows, recomputed every run: ΣC = " + usdFull(D.econ.sum_capital_usd) + " over " + D.econ.pre_rows + " rows, top-10 ΣC = " + usdFull(D.econ.sum_capital_top10_usd) + ", median cost ratio " + num(D.econ.median_cost_ratio_bp, 2) + " bp. Each row's detail page runs the two scenarios against its own C and V.</p>" +
      "<ul class='note-list'>" +
      "<li><b>f = " + pct(D.econ.f_alloc, 0) + "</b> of the launch mint is paid to farm participants — scenario A's only free constant.</li>" +
      "<li><b>Pro-rata allocation:</b> a position's cut of the farm pool is C/ΣC, so per dollar staked, A is worth f·V/ΣC — higher for higher-implied rows.</li>" +
      "<li><b>Scenario A</b> prices the launch at mcap ≈ implied V (the bootstrap band shows how far that moves); <b>scenario B</b> is the no-launch worst case: the stake is lost.</li>" +
      "</ul></div>";
    h += '<div class="card"><h3>8 · Empirical launch-rate prior</h3>' +
      "<p>Every category holding ≥" + RATES.min_protocols + " protocols contributes one row: tokenization rate, live/total, recomputed from the snapshot each run. The median (" + pct(RATES.median, 1) + ") and p75 (" + pct(RATES.p75, 1) + ") of the " + RATES.n + " rates are the table's priors; no category name is hard-coded — a future snapshot re-derives the whole table.</p>" +
      '<table class="evidence"><thead><tr><th>category</th><th class="num">total</th><th class="num">live</th><th class="num">rate</th><th>prior</th></tr></thead><tbody>' +
      RATES.table.slice(0, 12).map(function (t) {
        return "<tr><td>" + esc(t.name) + '</td><td class="num">' + t.total + '</td><td class="num">' + t.live + '</td><td class="num">' + pct(t.rate, 1) + '</td><td>' + (t.rate >= RATES.median ? 'high · ' + pct(RATES.p75, 1) : "—") + "</td></tr>";
      }).join("") +
      '</tbody></table><p class="note">Top 12 of ' + RATES.n + " by rate; rows at or above the median get the high-launch-rate prior.</p></div>";
    h += '<div class="card full"><h3>9 · Category evidence</h3><table class="evidence wide"><thead><tr><th>category</th><th>comps</th><th>a</th><th>b</th><th>R²</th><th>shrink w</th><th>median multiple</th><th>assigned multiple</th><th>launch rate</th><th>source</th></tr></thead><tbody>';
    Object.keys(D.categories).sort().forEach(function (name) {
      var c = D.categories[name];
      h += "<tr><td>" + esc(name) + "</td><td>" + c.comps + "</td><td>" + num(c.a, 3) + "</td><td>" + num(c.b, 3) + "</td><td>" + num(c.r2, 3) + "</td><td>" + num(c.shrink_weight, 2) + "</td><td>" + num(c.median_multiple, 3) + "</td><td>" + num(c.assigned_multiple, 3) + "</td><td>" + pct(c.launch_rate_eff, 1) + "</td><td>" + srcBadge(c.source) + "</td></tr>";
    });
    h += "</tbody></table><p class='note'>a, b, R² show — for &lt;2 comps or a degenerate fit; shrink w = size-tier prior's weight; launch rate = the effective rate the odds read; assigned multiple = curve (or blend) at the category median comp TVL.</p></div>";
    h += '<div class="card full"><h3>10 · Constants</h3><table class="const-table">';
    [
      ["comp_min_tvl", usd(m.comp_min_tvl), "minimum comp TVL"],
      ["comp_ratio_cap", m.comp_ratio_cap, "maximum comp mcap/TVL ratio"],
      ["category_min_comps", m.category_min_comps, "comps needed for a fitted category curve"],
      ["shrink_full_comps", m.shrink_full_comps, "comps at which a category fit stops being shrunk (size-tier prior)"],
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
      ["odds_half_life_days", m.odds_half_life_days, "age-decay window (days)"],
      ["rate_min_protocols", m.rate_min_protocols, "protocols needed for a category in the launch-rate table"],
      ["rate_shrink_protocols", m.rate_shrink_protocols, "shrinkage constant of the high-rate prior (total/(total+k))"],
      ["bootstrap_b", m.bootstrap_b, "bootstrap resamples per category (fixed seed)"],
      ["bootstrap_seed", m.bootstrap_seed, "PRNG seed — reproducibility across runs"],
      ["bootstrap_low_q", m.bootstrap_low_q, "lower quantile of the implied-value band"],
      ["bootstrap_high_q", m.bootstrap_high_q, "upper quantile of the implied-value band"],
      ["farm_cap_fraction", (m.farm_cap_fraction * 100) + "% of implied", "farm capital, pro-rata to the row's implied value"],
      ["farm_cap_floor", "$" + m.farm_cap_floor, "farm capital clamp, downside"],
      ["farm_cap_ceiling", "$" + m.farm_cap_ceiling, "farm capital clamp, upside"],
      ["F_ALLOC (econ)", pct(D.econ.f_alloc, 0) + " of mint", "share of the launch mint paid to farm participants — scenario A's only free constant"]
    ].forEach(function (row) { h += "<tr><td>" + row[0] + '</td><td class="num">' + row[1] + "</td><td>" + row[2] + "</td></tr>"; });
    h += "</table></div>";
    h += '<div class="card full"><h3>11 · Limitations</h3><ul class="note-list">' +
      "<li>Single cross-section (" + D.as_of + "): the launch rate measures category tokenization in this snapshot, not a causal probability for one protocol; the walk-forwards are age and listing-date proxies, not true point-in-time data.</li>" +
      "<li>Low R²: most of the multiple is protocol-specific; the fitted part is the size effect only — shrinkage keeps small categories honest but cannot create signal that is not there.</li>" +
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
    else { main.innerHTML = renderDetail(slug); bindChain(); }
  }
  window.addEventListener("hashchange", route);
  route();
})();
