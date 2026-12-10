/* Token Radar dashboard — a static page: no framework, no network.
   Reads window.RADAR written by data.js (produced by main.ts from lib/model.ts). */
(function () {
  'use strict';
  var D = window.RADAR;
  var main = document.getElementById('main');
  if (!D) { main.innerHTML = '<p class="empty">No data yet. Run main.ts to build it.</p>'; return; }

  /* ---------- meta strip + footer ---------- */
  document.getElementById('meta-asof').innerHTML = 'Snapshot as of <b>' + esc(D.as_of) + '</b>';
  document.getElementById('meta-source').innerHTML = 'Source <b>' + esc(D.source) + '</b>';
  document.getElementById('meta-counts').innerHTML = '<b>' + D.board_size + '</b> pre-token rows ranked · <b>' + D.watchlist_size + '</b> on the watchlist · <b>' + D.live_size + '</b> live tokens set aside';
  document.getElementById('meta-model').innerHTML = 'Model <b>' + esc(D.model_version) + '</b> · global comp multiple <b>' + D.global_median_multiple + 'x</b> TVL from ' + D.total_comps + ' comps';
  document.getElementById('foot-model').textContent = D.model_version;

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtUsd(n) {
    if (n == null) return 'n/a';
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n;
  }
  function fmtMult(m) { return (m == null ? 'n/a' : m.toFixed(2) + 'x'); }
  function fmtAge(d) {
    if (d == null) return 'n/a';
    if (d < 365) return d + 'd';
    return Math.floor(d / 365) + 'y ' + (d % 365) + 'd';
  }
  function fmt7d(v) {
    if (v == null) return '<span class="flat">n/a</span>';
    var cls = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    var s = (v > 0 ? '+' : '') + (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)) + '%';
    return '<span class="' + cls + '">' + s + '</span>';
  }
  function srcLabel(src) { return src === 'category' ? 'C' : src === 'blend' ? 'B' : 'G'; }
  function srcTitle(src, n) {
    if (src === 'category') return 'median of ' + n + ' live-token comp' + (n === 1 ? '' : 's') + ' in this category';
    if (src === 'blend') return 'blend of ' + n + ' live-token comp' + (n === 1 ? '' : 's') + ' with the global median (fewer than ' + D.model.category_min_comps + ' comps)';
    return 'global median of all ' + D.total_comps + ' usable comps (no comp in this category)';
  }

  /* ---------- state ---------- */
  var state = { sort: 'rank', dir: 1, q: '', cat: 'All', watchOnly: false };
  var cats = (function () {
    var seen = {};
    D.rows.forEach(function (r) { var c = r.category || 'Uncategorized'; seen[c] = (seen[c] || 0) + 1; });
    var arr = Object.keys(seen).map(function (k) { return [k, seen[k]]; });
    arr.sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); });
    return arr.map(function (a) { return a[0]; });
  })();
  function catOf(r) { return r.category || 'Uncategorized'; }

  /* ---------- board ---------- */
  function filtered() {
    var arr = D.rows.slice();
    if (state.watchOnly) arr = arr.filter(function (r) { return r.on_watchlist; });
    if (state.cat !== 'All') arr = arr.filter(function (r) { return catOf(r) === state.cat; });
    if (state.q) {
      var q = state.q.toLowerCase();
      arr = arr.filter(function (r) { return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0; });
    }
    var key = state.sort;
    arr.sort(function (a, b) {
      var va = key === 'rank' ? a.rank : key === 'tvl' ? a.tvl_usd : key === 'implied' ? a.implied_value_usd : key === 'age' ? (a.age_days == null ? -1 : a.age_days) : key === 'mult' ? a.category_multiple : a.change_7d;
      var vb = key === 'rank' ? b.rank : key === 'tvl' ? b.tvl_usd : key === 'implied' ? b.implied_value_usd : key === 'age' ? (b.age_days == null ? -1 : b.age_days) : key === 'mult' ? b.category_multiple : b.change_7d;
      if (va === vb) return a.rank - b.rank;
      return (va - vb) * state.dir;
    });
    return arr;
  }

  function renderBoard() {
    var rows = filtered();
    var h = [];
    h.push('<div class="controls">');
    h.push('<input class="search" id="q" type="search" placeholder="Search protocol or slug..." value="' + esc(state.q) + '" aria-label="search">');
    h.push('<select class="sortsel" id="sortsel" aria-label="sort">');
    h.push('<option value="rank" data-dir="1">' + (state.sort === 'rank' ? 'Rank (value order)' : 'Rank') + '</option>');
    h.push('<option value="implied" data-dir="-1">' + (state.sort === 'implied' ? 'Implied value' : 'Implied value') + '</option>');
    h.push('<option value="tvl" data-dir="-1">TVL</option>');
    h.push('<option value="7d" data-dir="-1">7d momentum</option>');
    h.push('<option value="age" data-dir="-1">Age</option>');
    h.push('<option value="mult" data-dir="-1">Comp multiple</option>');
    h.push('</select>');
    h.push('<label class="toggle' + (state.watchOnly ? ' on' : '') + '"><input type="checkbox" id="wl" ' + (state.watchOnly ? 'checked' : '') + '> Watchlist only</label>');
    h.push('</div>');

    h.push('<div class="chips" id="chips">');
    h.push('<span class="chip' + (state.cat === 'All' ? ' on' : '') + '" data-cat="All">All (' + D.rows.length + ')</span>');
    cats.forEach(function (c) {
      h.push('<span class="chip' + (state.cat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</span>');
    });
    h.push('</div>');

    h.push('<table class="board"><thead><tr>');
    var cols = [
      ['#', 'rank', 1], ['Protocol', 'name', 1], ['Category', 'category', 1],
      ['TVL', 'tvl', -1], ['7d', '7d', -1], ['Age', 'age', -1], ['Comp mult', 'mult', -1], ['Implied value', 'implied', -1]
    ];
    cols.forEach(function (c) {
      var arrow = state.sort === c[1] ? '<span class="arrow">' + (state.dir === 1 ? '\u25B2' : '\u25BC') + '</span>' : '';
      var cls = c[1] === 'tvl' || c[1] === '7d' || c[1] === 'age' || c[1] === 'mult' || c[1] === 'implied' ? 'num' : '';
      h.push('<th class="' + cls + '" data-k="' + c[1] + '" data-d="' + c[2] + '">' + c[0] + arrow + '</th>');
    });
    h.push('</tr></thead><tbody>');

    if (!rows.length) h.push('<tr><td colspan="8"><p class="empty">Nothing matches. Clear the search or pick another category.</p></td></tr>');
    rows.forEach(function (r) {
      var star = r.on_watchlist ? '<span class="wl-star" title="on the platform watchlist">\u2605</span>' : '';
      h.push('<tr class="' + (r.rank <= 3 ? 'top3' : '') + '" data-slug="' + esc(r.slug) + '">');
      h.push('<td class="rank-cell">' + r.rank + '</td>');
      h.push('<td><div class="proto-name">' + star + esc(r.name) + '</div><div class="proto-sub">' + esc(r.chains.join(' \u00B7 ')) + '</div></td>');
      h.push('<td><span class="cat-pill">' + esc(catOf(r)) + '</span></td>');
      h.push('<td class="num">' + fmtUsd(r.tvl_usd) + '</td>');
      h.push('<td class="num">' + fmt7d(r.change_7d) + '</td>');
      h.push('<td class="num">' + fmtAge(r.age_days) + '</td>');
      h.push('<td class="num mult-cell" title="' + srcTitle(r.multiple_source, r.category_comps) + '">' + fmtMult(r.category_multiple) + ' <span class="mult-src">' + srcLabel(r.multiple_source) + '</span></td>');
      h.push('<td class="num implied-cell">' + fmtUsd(r.implied_value_usd) + '</td>');
      h.push('</tr>');
    });
    h.push('</tbody></table>');
    h.push('<p class="note" style="margin-top:10px">\u2605 = on the platform watchlist (the floor; the board extends below it). C / B / G = multiple from the category median / a blend with the global median / the global median alone. Click a row for the full derivation and its farm plan.</p>');
    main.innerHTML = h.join('');
    wireBoard();
  }

  function wireBoard() {
    var q = document.getElementById('q');
    var t;
    q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { state.q = q.value.trim(); renderBoard(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }, 120); });
    document.getElementById('sortsel').addEventListener('change', function (e) {
      var opt = e.target.options[e.target.selectedIndex];
      state.sort = opt.value; state.dir = parseInt(opt.getAttribute('data-dir'), 10);
      renderBoard();
    });
    document.getElementById('wl').addEventListener('change', function (e) { state.watchOnly = e.target.checked; renderBoard(); });
    Array.prototype.forEach.call(document.querySelectorAll('#chips .chip'), function (chip) {
      chip.addEventListener('click', function () { state.cat = chip.getAttribute('data-cat'); renderBoard(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('table.board thead th'), function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-k');
        if (k === 'name' || k === 'category') return;
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = parseInt(th.getAttribute('data-d'), 10); }
        renderBoard();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('table.board tbody tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { location.hash = '#detail/' + tr.getAttribute('data-slug'); });
    });
  }

  /* ---------- live tokens ---------- */
  function renderLive() {
    var h = [];
    h.push('<div class="card" style="margin-bottom:18px"><h3>The market has already spoken</h3>');
    h.push('<p class="note">These ' + D.live.length + ' protocols already have a token, so the market prices them directly. They sit off the ranked board and feed it instead: their market-cap-to-TVL ratios are the comparables every implied value is anchored to (see Methodology).</p></div>');
    h.push('<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">mcap / TVL</th><th class="num">7d</th></tr></thead><tbody>');
    D.live.forEach(function (r) {
      var mult = (r.mcap_usd != null && r.mcap_usd > 0 && r.tvl_usd > 0) ? r.mcap_usd / r.tvl_usd : null;
      h.push('<tr><td><div class="proto-name">' + esc(r.name) + '</div><div class="proto-sub">' + esc(r.chains.join(' \u00B7 ')) + '</div></td>');
      h.push('<td><span class="cat-pill">' + esc(catOf(r)) + '</span></td>');
      h.push('<td class="num">' + fmtUsd(r.tvl_usd) + '</td>');
      h.push('<td class="num">' + fmtUsd(r.mcap_usd) + '</td>');
      h.push('<td class="num mult-cell">' + fmtMult(mult) + '</td>');
      h.push('<td class="num">' + fmt7d(r.change_7d) + '</td></tr>');
    });
    h.push('</tbody></table>');
    main.innerHTML = h.join('');
  }

  /* ---------- methodology ---------- */
  function renderMethod() {
    var m = D.model;
    var h = [];
    h.push('<div class="card" style="margin-bottom:18px"><h3>How an implied value is computed</h3>');
    h.push('<p class="note">The snapshot tells us which protocols <b>have</b> a token and what the market pays for them. For every protocol that does <b>not</b>, the model asks: if this one launched a token tomorrow, what would the market pay? The anchor is the median market-cap-to-TVL multiple of its own live-token peers in the same category.</p>');
    h.push('<div class="formula"><span class="f-amber">implied</span> = TVL <span class="f-cyan">\u00D7</span> comp_multiple <span class="f-cyan">\u00D7</span> growth_multiplier <span class="f-cyan">\u00D7</span> maturity_multiplier');
    h.push('<span class="f-mut">growth</span> = 1 + clamp(7d TVL change, ' + m.growth_floor + '%, +' + m.growth_cap + '%) / 100 <span class="f-cyan">\u00D7</span> ' + m.growth_weight);
    h.push('<span class="f-mut">maturity</span> = ' + m.maturity_floor + ' + min(age, ' + m.maturity_days + 'd) / ' + m.maturity_days + 'd <span class="f-cyan">\u00D7</span> ' + m.maturity_range + '   <span class="f-mut">(missing age treated as ' + m.unknown_age_days + ' days)</span></div>');
    h.push('<p class="note"><b>comp_multiple</b> is the median market-cap / TVL of the live-token protocols in the same category, with two guards: a comp needs at least $1M of TVL (it must run on real capital) and a ratio above ' + m.comp_ratio_cap + 'x is dropped (wrapped or exotic structures, not the market pricing the protocol). Categories with fewer than ' + m.category_min_comps + ' usable comps blend ' + m.blend_weight + ' with the global median (' + D.global_median_multiple + 'x, from ' + D.total_comps + ' usable protocols). The multiple is an assumption, not a measurement: every row on this page shows which comps its number came from.</p></div>');

    h.push('<div class="method-grid">');
    h.push('<div class="card"><h3>Constants</h3><table class="const-table">');
    var constRows = [
      ['Global comp median (x TVL)', D.global_median_multiple],
      ['Usable comps feeding it', D.total_comps],
      ['Comp TVL floor', '$' + fmtUsd(m.comp_min_tvl).slice(1) + 'M'],
      ['Comp ratio ceiling', m.comp_ratio_cap + 'x'],
      ['Growth weight', m.growth_weight],
      ['Growth clamp', m.growth_floor + '% to +' + m.growth_cap + '%'],
      ['Maturity floor / range / cap', m.maturity_floor + ' / ' + m.maturity_range + ' / ' + m.maturity_days + 'd'],
      ['Missing age assumed', m.unknown_age_days + 'd'],
      ['Blend in under', m.category_min_comps + ' comps (weight ' + m.blend_weight + ')'],
      ['Live protocols set aside', D.live_size],
      ['Early rows added below the floor', D.early_size]
    ];
    constRows.forEach(function (c) { h.push('<tr><td>' + c[0] + '</td><td>' + esc(String(c[1])) + '</td></tr>'); });
    h.push('</table>');
    h.push('<p class="note" style="margin-top:14px">Ties break deterministically by slug and the board is strictly decreasing, so ranks are stable across rebuilds. The watchlist is the platform floor, not the ceiling: ' + D.board_size + ' rows are ranked in total, all ' + D.watchlist_size + ' watchlist protocols covered.</p></div>');

    h.push('<div class="card"><h3>Category evidence (live-token comps in the snapshot)</h3>');
    h.push('<div style="max-height:430px;overflow:auto"><table class="evidence"><thead><tr><th>Category</th><th class="num">comps</th><th class="num">category median</th><th class="num">assigned</th><th>source</th></tr></thead><tbody>');
    var ev = Object.keys(D.categories).map(function (k) { return D.categories[k]; })
      .filter(function (e) { return e.comps > 0; })
      .sort(function (a, b) { return b.comps - a.comps || a.name.localeCompare(b.name); });
    ev.forEach(function (e) {
      h.push('<tr><td>' + esc(e.name) + '</td><td class="num">' + e.comps + '</td><td class="num">' + fmtMult(e.median_multiple) + '</td><td class="num">' + fmtMult(e.assigned_multiple) + '</td><td><span class="src-badge ' + e.source + '">' + e.source + '</span></td></tr>');
    });
    h.push('</tbody></table></div></div>');
    h.push('</div>');
    main.innerHTML = h.join('');
  }

  /* ---------- detail ---------- */
  function renderDetail(slug) {
    var r = null;
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) { r = D.rows[i]; break; }
    if (!r) { main.innerHTML = '<p class="empty">No such protocol on the board.</p>'; return; }
    var ev = D.categories[catOf(r)];
    var h = [];
    h.push('<a class="back" href="#board">&larr; Back to the board</a>');
    h.push('<div class="card" style="margin-bottom:18px"><div class="head-row"><div>');
    h.push('<h2>' + (r.on_watchlist ? '\u2605 ' : '') + esc(r.name) + '</h2>');
    h.push('<span class="cat-pill">' + esc(catOf(r)) + '</span> <span class="proto-sub" style="margin-left:8px">' + esc(r.chains.join(' \u00B7 ')) + '</span>');
    h.push('<div class="head-facts">');
    h.push('<div class="fact"><div class="k">TVL</div><div class="v">' + fmtUsd(r.tvl_usd) + '</div></div>');
    h.push('<div class="fact"><div class="k">7d change</div><div class="v">' + fmt7d(r.change_7d) + '</div></div>');
    h.push('<div class="fact"><div class="k">Age</div><div class="v">' + fmtAge(r.age_days) + '</div></div>');
    h.push('<div class="fact"><div class="k">First listed</div><div class="v">' + esc(r.listed_at || 'unknown') + '</div></div>');
    h.push('<div class="fact"><div class="k">Status</div><div class="v cyan">pre-token</div></div>');
    h.push('</div></div><div class="big-implied"><div class="k">Implied token value</div><div class="v">' + fmtUsd(r.implied_value_usd) + '</div><div class="s">rank #' + r.rank + ' of ' + D.board_size + ' pre-token protocols</div></div></div>');
    h.push('<div class="chain-calc">');
    h.push('<div class="chain-step"><span class="lbl">TVL in the snapshot</span><span class="val">' + fmtUsd(r.tvl_usd) + '</span></div>');
    h.push('<div class="chain-step"><span class="lbl">\u00D7 comp multiple <span class="src-badge ' + r.multiple_source + '" style="margin-left:6px">' + r.multiple_source + '</span> <span style="color:var(--faint);font-size:12px">(' + srcTitle(r.multiple_source, r.category_comps) + ')</span></span><span class="val">' + fmtUsd(r.base_value_usd) + '</span></div>');
    h.push('<div class="chain-step"><span class="lbl">\u00D7 growth multiplier ' + r.growth_multiplier.toFixed(3) + ' (7d TVL momentum, clamped)</span><span class="val">' + fmtUsd(r.base_value_usd * r.growth_multiplier) + '</span></div>');
    h.push('<div class="chain-step"><span class="lbl">\u00D7 maturity multiplier ' + r.maturity_multiplier.toFixed(3) + ' (age ' + fmtAge(r.age_days == null ? D.model.unknown_age_days : r.age_days) + ')</span><span class="val">' + fmtUsd(r.base_value_usd * r.growth_multiplier * r.maturity_multiplier) + '</span></div>');
    h.push('<div class="chain-step result"><span class="lbl">= implied token value</span><span class="val">' + fmtUsd(r.implied_value_usd) + '</span></div>');
    h.push('</div></div>');

    h.push('<div class="detail-wrap" style="margin-bottom:18px">');
    h.push('<div class="card"><h3>Comparable evidence</h3>');
    if (!ev || ev.comps === 0) {
      h.push('<p class="note">No usable live-token comp in the "' + esc(catOf(r)) + '" category, so the multiple falls back to the global median: <b>' + D.global_median_multiple + 'x TVL</b> across ' + D.total_comps + ' usable protocols.</p>');
    } else {
      h.push('<p class="note">Live-token protocols the snapshot prices in the same category:</p><div class="comp-list"><div class="comp-head"><div>comp</div><div class="r">market cap</div><div class="r">TVL</div><div class="r">multiple</div></div>');
      ev.examples.slice(0, 5).forEach(function (c) {
        h.push('<div class="comp-row"><div>' + esc(c.name) + '<div class="n">' + esc(c.category || 'n/a') + '</div></div><div class="r">' + fmtUsd(c.mcap_usd) + '</div><div class="r">' + fmtUsd(c.tvl_usd) + '</div><div class="r">' + c.multiple.toFixed(2) + 'x</div></div>');
      });
      h.push('</div>');
      h.push('<p class="note" style="margin-top:10px">Median of the ' + ev.comps + ' usable comp' + (ev.comps === 1 ? '' : 's') + ' = ' + fmtMult(ev.median_multiple) + '; assigned after the blend rule = <b style="color:var(--violet)">' + fmtMult(ev.assigned_multiple) + '</b> (source: ' + ev.source + ').</p>');
    }
    h.push('</div>');

    h.push('<div class="card"><h3>What to watch</h3>');
    h.push('<ul class="note" style="padding-left:18px;margin:0">');
    h.push('<li>The multiple assumes the token trades at its peer median. No token exists yet, so the <b>gap between today\u2019s market cap (zero) and the implied value is the whole opportunity</b>.</li>');
    h.push('<li>Growth uses 7d TVL momentum clamped to ' + D.model.growth_floor + '% to +' + D.model.growth_cap + '%. A protocol stalling or bleeding TVL scores lower for the same TVL.</li>');
    h.push('<li>Maturity rewards protocols that already survived: ' + r.age_days + ' days running without a token. Past ' + D.model.maturity_days + ' days it stops adding.</li>');
    h.push('<li>This is a screen, not advice: the figures come from one sealed snapshot.</li>');
    h.push('</ul></div>');
    h.push('</div>');

    h.push('<div class="card"><h3>Farm plan for this protocol</h3><p class="note" style="margin-top:-4px">Concrete steps to build the pre-token position, sized for a single operator wallet. Cost and time are stated in each step.</p><div class="farm">');
    r.farm_steps.forEach(function (s) {
      var mct = s.match(/ Cost: ([^.]+). Time: ([^.]+).?s*$/);
      var body = mct ? s.slice(0, mct.index) : s;
      h.push('<div class="farm-item"><div class="farm-num"></div><div><div class="farm-text">' + esc(body) + '</div><div class="farm-ct">' + (mct ? '<span class="ct cost">' + esc(mct[1]) + '</span><span class="ct">' + esc(mct[2]) + '</span>' : '') + '</div></div></div>');
    });
    h.push('</div></div>');
    main.innerHTML = h.join('');
  }

  /* ---------- router ---------- */
  function route() {
    var hash = location.hash || '#board';
    if (hash.indexOf('#detail/') === 0) { setTab('board'); renderDetail(decodeURIComponent(hash.slice(8))); }
    else if (hash === '#live') { setTab('live'); renderLive(); }
    else if (hash === '#method') { setTab('method'); renderMethod(); }
    else { setTab('board'); renderBoard(); }
    main.setAttribute('aria-busy', 'false');
  }
  function setTab(name) {
    var tabs = document.querySelectorAll('.tabs .tab');
    if (name === 'board') tabs[0].classList.add('active');
    else if (name === 'live') tabs[1].classList.add('active');
    else tabs[2].classList.add('active');
  }
  window.addEventListener('hashchange', route);
  route();
})();
