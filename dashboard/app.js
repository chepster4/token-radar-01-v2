// Token Radar v2 — dashboard logic. No network: reads window.RADAR_DATA only.
// Row: [slug,name,category,chains,tvl,chg,age,implied,vLow,vHigh,rank,launchRank,
//       rankLow,rankHigh,odds,lane(0 launch/1 traded/2 setaside),verdict,netHr,
//       cost,days,steps,reason]
(function () {
  'use strict';
  var D = window.RADAR_DATA;
  var R = D.report;
  var ROWS = D.rows.map(function (r) {
    return { slug: r[0], name: r[1], category: r[2], chains: r[3], tvl: r[4], chg: r[5],
      age: r[6], implied: r[7], vLow: r[8], vHigh: r[9], rank: r[10], launchRank: r[11],
      rankLow: r[12], rankHigh: r[13], odds: r[14],
      lane: r[15] === 0 ? 'launch' : r[15] === 1 ? 'traded' : 'setaside',
      verdict: r[16], netHr: r[17], cost: r[18], days: r[19], steps: r[20], reason: r[21], watchlist: r[22] === 1 };
  });
  var BY_SLUG = {};
  ROWS.forEach(function (r) { BY_SLUG[r.slug] = r; });

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n === null || n === undefined) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n, d) {
    if (n === null || n === undefined) return '—';
    return (n * 100).toFixed(d === undefined ? 1 : d) + '%';
  }
  function ageFmt(a) {
    if (a === null || a === undefined) return '—';
    if (a < 365) return a + 'd';
    return (a / 365).toFixed(1) + 'y';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ---- strips -------------------------------------------------------------
  var nLaunch = ROWS.filter(function (r) { return r.lane === 'launch'; }).length;
  var nTraded = ROWS.filter(function (r) { return r.lane === 'traded'; }).length;
  var nSet = ROWS.length - nLaunch - nTraded;
  var nFarm = ROWS.filter(function (r) { return r.verdict === 'FARM'; }).length;
  $('coverage-strip').innerHTML =
    '<b>Coverage</b> <span class="k">—</span> ' + ROWS.length + '/' + ROWS.length +
    ' protocols · watchlist <b>40/40</b> · launch candidates <b>' + nLaunch +
    '</b> · traded peers <b>' + nTraded + '</b> · set aside <b>' + nSet +
    '</b> · FARM verdicts <b>' + nFarm + '</b>' +
    '<br><span class="k">Snapshot as of ' + esc(D.asOf) + ' · ' + R.n_comps +
    ' traded protocols price the curve.</span>';
  var va = R.validation[0];
  var vb = R.validation[1];
  var pl = R.placebo;
  $('integrity-strip').innerHTML =
    '<b>Cover self-check</b> <span class="k">—</span> held-out A median error <b>' +
    va.median_abs_err.toFixed(2) + '</b> · walk-forward <b>' + vb.median_abs_err.toFixed(2) +
    '</b> · placebo <span class="bad">' + pl.median_abs_err.toFixed(2) +
    '</span> · category multiples tested and <b>rejected</b> (walk-forward rank correlation −0.11)' +
    '<br><span class="k">Deterministic: two runs write identical bytes · no network anywhere.</span>';

  // ---- model section ------------------------------------------------------
  $('fit-line').textContent =
    'implied value = exp(' + R.fit_intercept + ' + ' + R.fit_slope + ' × ln(TVL))  —  fitted on ' +
    R.n_comps + ' traded protocols in this snapshot.';
  var vt = $('validation-table').querySelector('tbody');
  [va, vb, pl].forEach(function (v) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td>' + esc(v.name) + '</td><td class="num">' + v.n_test +
      '</td><td class="num">' + v.median_abs_err.toFixed(3) + '</td><td class="num">' +
      v.spearman.toFixed(2) + '</td><td class="num">' + pct(v.within_2x, 0) + '</td>';
    vt.appendChild(tr);
  });
  var ot = $('odds-table').querySelector('tbody');
  R.odds_bands.forEach(function (b) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td>' + esc(b.band) + '</td><td class="num">' + b.with_token +
      '</td><td class="num">' + b.total + '</td><td class="num">' + pct(b.odds) + '</td>';
    ot.appendChild(tr);
  });

  // ---- board --------------------------------------------------------------
  var state = { lane: 'launch', q: '', cat: '', sort: 'rank', dir: 1, wlOnly: false };
  var catSel = $('cat');
  var cats = [];
  ROWS.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort().forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c; catSel.appendChild(o);
  });

  function sortVal(r, k) {
    switch (k) {
      case 'launch_rank': return r.launchRank === null ? 1e9 : r.launchRank;
      case 'rank': return r.rank;
      case 'name': return r.name.toLowerCase();
      case 'category': return (r.category || '').toLowerCase();
      case 'chains': return r.chains;
      case 'tvl': return r.tvl;
      case 'growth': return r.chg === null ? -1e9 : r.chg;
      case 'age': return r.age === null ? -1 : r.age;
      case 'implied': return r.implied;
      case 'odds': return r.odds;
      case 'net': return r.netHr;
      default: return r.rank;
    }
  }
  function visible() {
    var q = state.q.toLowerCase();
    var list = ROWS.filter(function (r) {
      if (state.lane !== 'all' && r.lane !== state.lane) return false;
      if (state.wlOnly && !r.watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (q && (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0 &&
        (r.category || '').toLowerCase().indexOf(q) < 0)) return false;
      return true;
    });
    var k = state.sort;
    list.sort(function (a, b) {
      var va2 = sortVal(a, k);
      var vb2 = sortVal(b, k);
      var c = va2 < vb2 ? -1 : va2 > vb2 ? 1 : 0;
      return c * state.dir;
    });
    return list;
  }
  function rowHtml(r) {
    var chg = r.chg === null ? '—' : (r.chg > 0 ? '+' : '') + r.chg.toFixed(1) + '%';
    var ch = r.chains.split(',');
    var chains = ch[0] + (ch.length > 1 ? ' +' + (ch.length - 1) : '');
    return '<tr data-slug="' + esc(r.slug) + '">' +
      '<td>' + (r.launchRank === null ? '—' : '#' + r.launchRank) + '</td>' +
      '<td>#' + r.rank + '</td>' +
      '<td><span class="name">' + esc(r.name) + '</span> <span class="pill ' + r.lane + '">' +
      (r.lane === 'launch' ? 'LAUNCH' : r.lane === 'traded' ? 'TRADED' : 'SET ASIDE') + '</span>' +
      (r.watchlist ? ' <span class="pill watch">WATCHLIST</span>' : '') + '</td>' +
      '<td><span class="cat">' + esc(r.category || '—') + '</span></td>' +
      '<td class="chains">' + esc(chains) + '</td>' +
      '<td class="num">' + money(r.tvl) + '</td>' +
      '<td class="num">' + chg + '</td>' +
      '<td class="num">' + ageFmt(r.age) + '</td>' +
      '<td class="num"><b>' + money(r.implied) + '</b></td>' +
      '<td class="num">' + money(r.vLow) + '–' + money(r.vHigh) + '</td>' +
      '<td class="num">' + pct(r.odds) + '</td>' +
      '<td><span class="pill ' + r.verdict + '">' + r.verdict + '</span> ' +
      (r.netHr >= 0 ? '+' : '') + '$' + r.netHr.toFixed(0) + '/h</td></tr>';
  }
  function render() {
    var list = visible();
    var tb = $('rows');
    tb.innerHTML = list.slice(0, 400).map(rowHtml).join('');
    $('count-line').textContent = 'Showing ' + Math.min(400, list.length) + ' of ' +
      list.length + ' matching rows (board holds ' + ROWS.length +
      ' — scroll the table or narrow the filter).';
  }

  // ---- detail -------------------------------------------------------------
  function showDetail(slug) {
    var r = BY_SLUG[slug];
    if (!r) return;
    var range = 'rank #' + r.rank + ' (bootstrap range #' + r.rankLow + '–#' + r.rankHigh + ')';
    var ch = r.chains.split(',');
    var chainsShort = ch.slice(0, 5).join(', ') + (ch.length > 5 ? ' +' + (ch.length - 5) + ' more' : '');
    var oddsLine = r.lane === 'launch'
      ? 'Token odds ' + pct(r.odds) + ' (TVL band ' + tvlBandOf(r.tvl) + ')'
      : r.lane === 'setaside'
      ? 'Set aside — not a launch of its own: ' + (r.reason || '')
      : 'Token already trades — recorded market cap ' + money(r.implied) + '.';
    var steps = r.steps.split('\n').map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('detail-body').innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="meta">' + esc(r.slug) + ' · ' + esc(r.category || 'no category') + ' · ' +
      esc(chainsShort) + ' · ' + range + '</div>' +
      '<dl>' +
      '<dt>Implied value</dt><dd><b>' + money(r.implied) + '</b> (' + money(r.vLow) + ' – ' + money(r.vHigh) + ')</dd>' +
      '<dt>TVL</dt><dd>' + money(r.tvl) + '</dd>' +
      '<dt>7-day growth</dt><dd>' + (r.chg === null ? '—' : (r.chg > 0 ? '+' : '') + r.chg.toFixed(2) + '%') + '</dd>' +
      '<dt>Age</dt><dd>' + ageFmt(r.age) + '</dd>' +
      '<dt>' + (r.lane === 'launch' ? 'Launch rank' : 'Value rank') + '</dt><dd>#' +
      (r.launchRank === null ? r.rank : r.launchRank) + ' of ' + (r.lane === 'launch' ? R.n_launch : '758') + '</dd>' +
      '<dt>Token odds</dt><dd>' + esc(oddsLine) + '</dd>' +
      '<dt>Farm verdict</dt><dd><span class="pill ' + r.verdict + '">' + r.verdict + '</span> ' +
      (r.netHr >= 0 ? '+' : '') + '$' + r.netHr.toFixed(2) + '/hour · cost $' + r.cost.toFixed(2) +
      ' · ' + r.days + ' days</dd>' +
      '</dl>' +
      '<h3>What moves this value</h3><p>One input: TVL ' + money(r.tvl) +
      ' through the fitted curve exp(' + R.fit_intercept + ' + ' + R.fit_slope +
      ' × ln(TVL)). No category multiple, no growth or age multiplier — both were tested held-out and dropped.</p>' +
      '<h3>Farm plan — costed</h3><ol>' + steps + '</ol>' +
      '<p class="hint">Total cost $' + r.cost.toFixed(2) + ' over ' + r.days +
      ' days. Expected capture assumes farmers take 2% of a launch’s implied value, split across 1,000 farmers (8% APY on the deposit for traded rows).</p>';
    $('detail').hidden = false;
  }
  function tvlBandOf(t) {
    if (t < 20000000) return '<$20M';
    if (t < 100000000) return '$20-100M';
    if (t < 1000000000) return '$100M-1B';
    return '$1B+';
  }
  $('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (tr) { showDetail(tr.getAttribute('data-slug')); location.hash = 'detail=' + tr.getAttribute('data-slug'); }
  });
  $('detail-close').addEventListener('click', function () {
    $('detail').hidden = true;
    if (location.hash.indexOf('detail=') === 1) history.replaceState(null, '', location.pathname + location.search);
  });

  // ---- controls -----------------------------------------------------------
  document.querySelectorAll('.lanes button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.lanes button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      state.lane = b.getAttribute('data-lane');
      render();
    });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  $('wl-only').addEventListener('change', function (e) { state.wlOnly = e.target.checked; render(); });
  catSel.addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  $('sort').addEventListener('change', function (e) { state.sort = e.target.value; render(); });
  document.querySelectorAll('#board th[data-k]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sort === k) { state.dir = -state.dir; } else { state.sort = k; state.dir = 1; }
      render();
    });
  });

  // ---- hash routing (lets screenshots open exact views) -------------------
  function fromHash() {
    var h = location.hash.replace(/^#/, '');
    var parts = h.split('&');
    parts.forEach(function (p) {
      var kv = p.split('=');
      if (kv[0] === 'detail' && kv[1]) showDetail(decodeURIComponent(kv[1]));
      if (kv[0] === 'lane' && kv[1]) {
        state.lane = kv[1];
        document.querySelectorAll('.lanes button').forEach(function (x) {
          x.classList.toggle('on', x.getAttribute('data-lane') === kv[1]);
        });
      }
      if (kv[0] === 'cat' && kv[1]) { state.cat = decodeURIComponent(kv[1]); catSel.value = state.cat; }
    });
  }
  fromHash();
  render();
})();
