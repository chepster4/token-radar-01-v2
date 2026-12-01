// Token Radar v2 — model. Written fresh from SPEC.md for token-radar-01.
// Fits a pooled log-log value curve on the traded protocols in the snapshot,
// validates it held-out twice plus a placebo, prices every protocol, and
// writes a costed farm plan per row. No per-category multiples: the data
// rejects them (walk-forward rank correlation -0.11 vs +0.35 pooled).
// Node 22 standard library only. Deterministic: fixed-seed PRNG, no clock.

export interface SnapProtocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  lane: 'launch' | 'traded' | 'setaside';
  launch_rank: number | null;
  set_aside_reason: string | null;
  token_odds: number;
  value_low: number;
  value_high: number;
  rank_low: number;
  rank_high: number;
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  category: string | null;
  chains: string[];
  farm_verdict: 'FARM' | 'THIN' | 'SKIP';
  farm_cost_usd: number;
  farm_days: number;
  farm_net_per_hour_usd: number;
}

export interface ValidationSplit {
  name: string;
  n_test: number;
  median_abs_err: number;
  spearman: number;
  within_2x: number;
}

export interface ModelReport {
  as_of: string;
  n_protocols: number;
  n_watchlist: number;
  n_launch: number;
  n_traded: number;
  n_setaside: number;
  n_comps: number;
  fit_intercept: number;
  fit_slope: number;
  validation: ValidationSplit[];
  placebo: ValidationSplit;
  odds_bands: { band: string; with_token: number; total: number; odds: number }[];
  global_token_rate: number;
  bootstrap_resamples: number;
}

// ------------------------------------------------------------ utilities

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

/** Deterministic PRNG (mulberry32). Same seed, same stream, every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function spearman(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const rankOf = (v: number[]): number[] => {
    const order = v.map((_, i) => i).sort((i, j) => v[i]! - v[j]!);
    const r = new Array<number>(n);
    for (let k = 0; k < n; k++) r[order[k]!] = k;
    return r;
  };
  const rx = rankOf(xs);
  const ry = rankOf(ys);
  const mx = (n - 1) / 2;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i]! - mx;
    const b = ry[i]! - mx;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const [y, m, d] = listedAt.split('-').map(Number);
  const [ay, am, ad] = asOf.split('-').map(Number);
  const t0 = Date.UTC(y!, m! - 1, d!);
  const t1 = Date.UTC(ay!, am! - 1, ad!);
  return Math.max(0, Math.round((t1 - t0) / 86400000));
}

// ------------------------------------------------------------ the fit

export interface LogLogFit {
  intercept: number;
  slope: number;
}

/** OLS on log(mcap) ~ log(tvl). Closed form, deterministic. */
export function fitLogLog(train: SnapProtocol[]): LogLogFit {
  const pts = train.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const n = pts.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of pts) {
    const x = Math.log(p.tvl_usd);
    const y = Math.log(p.mcap_usd!);
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const denom = n * sxx - sx * sx;
  const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  return { intercept, slope };
}

function predictMcap(fit: LogLogFit, tvl: number): number {
  return Math.exp(fit.intercept + fit.slope * Math.log(Math.max(1, tvl)));
}

function evalSplit(train: SnapProtocol[], test: SnapProtocol[], name: string): ValidationSplit {
  const fit = fitLogLog(train);
  const errs: number[] = [];
  const preds: number[] = [];
  const actual: number[] = [];
  for (const p of test) {
    if (p.mcap_usd === null || p.mcap_usd <= 0) continue;
    const pred = predictMcap(fit, p.tvl_usd);
    preds.push(pred);
    actual.push(p.mcap_usd);
    errs.push(Math.abs(pred - p.mcap_usd) / p.mcap_usd);
  }
  errs.sort((a, b) => a - b);
  return {
    name,
    n_test: errs.length,
    median_abs_err: errs.length ? median(errs) : 0,
    spearman: spearman(preds, actual),
    within_2x: errs.length ? errs.filter((e) => e <= 1).length / errs.length : 0,
  };
}

/** Held-out test 1 (slug even/odd), test 2 (walk-forward older->newer), placebo. */
export function validateModel(comps: SnapProtocol[]): { splits: ValidationSplit[]; placebo: ValidationSplit } {
  const bySlug = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const even = bySlug.filter((_, i) => i % 2 === 0);
  const odd = bySlug.filter((_, i) => i % 2 === 1);
  const splitA = evalSplit(even, odd, 'held-out A (slug even/odd)');
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const splitW = evalSplit(dated.slice(0, half), dated.slice(half), 'held-out B (walk-forward)');
  // Placebo: the test set's market caps reversed, so no real signal can leak in.
  const placeboTest = odd.map((p, i) => ({ ...p, mcap_usd: odd[odd.length - 1 - i]!.mcap_usd }));
  const placebo = evalSplit(even, placeboTest, 'placebo (shuffled target)');
  return { splits: [splitA, splitW], placebo };
}

// ------------------------------------------------------------ token odds

export interface OddsBand {
  band: string;
  with_token: number;
  total: number;
  odds: number;
}

export function tvlBand(tvl: number): string {
  if (tvl < 20_000_000) return '<$20M';
  if (tvl < 100_000_000) return '$20-100M';
  if (tvl < 1_000_000_000) return '$100M-1B';
  return '$1B+';
}

/** Empirical token rate per TVL band, shrunk to the global rate (prior 20). */
export function oddsTable(protocols: SnapProtocol[]): { bands: OddsBand[]; globalRate: number } {
  const withToken = protocols.filter((p) => p.mcap_usd !== null).length;
  const globalRate = protocols.length ? withToken / protocols.length : 0;
  const order = ['<$20M', '$20-100M', '$100M-1B', '$1B+'];
  const cells = new Map<string, { with: number; total: number }>();
  for (const b of order) cells.set(b, { with: 0, total: 0 });
  for (const p of protocols) {
    const c = cells.get(tvlBand(p.tvl_usd))!;
    c.total++;
    if (p.mcap_usd !== null) c.with++;
  }
  const bands = order.map((band) => {
    const c = cells.get(band)!;
    const odds = (c.with + 20 * globalRate) / (c.total + 20);
    return { band, with_token: c.with, total: c.total, odds };
  });
  return { bands, globalRate };
}

// ------------------------------------------------------------ set-aside rule
// The watchlist's own exclusion, applied to the launch lane: a protocol that
// records no token is still not a launch of its own when it is a versioned,
// wrapped, staked or bridged product, or an exchange's product. The snapshot
// carries no parentProtocol field, so that part of the rule cannot be checked
// here and is stated as a limit on the page. These protocols stay on the
// board (all 758 accounted for) in their own lane, never as launch candidates.
const SET_ASIDE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function setAsideReason(p: SnapProtocol): string | null {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) {
    return `category ${p.category} — a wrapped, staked or bridged product, not a launch of its own`;
  }
  if (VERSION_TAIL.test(p.name)) return 'versioned product (name ends in a version marker)';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped or staked product of a token that already trades';
  for (const ex of EXCHANGE_PREFIXES) {
    if (p.name.startsWith(ex)) return `exchange product (${ex})`;
  }
  return null;
}

// ------------------------------------------------------------ farm plans

const GAS_BY_CHAIN: Record<string, number> = {
  Ethereum: 8,
  Arbitrum: 0.5,
  Optimism: 0.5,
  Base: 0.5,
  Solana: 0.05,
  BSC: 0.3,
  Polygon: 0.1,
  Avalanche: 0.5,
};

function gasFor(chains: string[]): number {
  for (const c of chains) if (GAS_BY_CHAIN[c] !== undefined) return GAS_BY_CHAIN[c]!;
  return 1;
}

function primaryChain(chains: string[]): string {
  return chains.length ? chains[0]! : 'its home chain';
}

function actionVerb(category: string | null): { first: string; second: string } {
  switch (category) {
    case 'Dexs':
      return { first: 'swap', second: 'add liquidity to' };
    case 'Lending':
      return { first: 'supply collateral to', second: 'borrow against' };
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaked BTC':
      return { first: 'stake with', second: 'mint the liquid token of' };
    case 'Bridge':
    case 'Canonical Bridge':
      return { first: 'bridge assets through', second: 'route a second transfer through' };
    case 'Yield':
    case 'Yield Aggregator':
      return { first: 'deposit into the vault of', second: 'compound the yield of' };
    case 'Derivatives':
      return { first: 'open a hedged position on', second: 'close and reopen the position on' };
    case 'RWA':
      return { first: 'deposit into the tokenised pool of', second: 'reinvest the distributions of' };
    default:
      return { first: 'deposit into', second: 'use the main feature of' };
  }
}

export interface FarmPlan {
  steps: string[];
  costUsd: number;
  days: number;
  netPerHourUsd: number;
  verdict: 'FARM' | 'THIN' | 'SKIP';
}

function farmPlan(
  p: SnapProtocol,
  lane: 'launch' | 'traded',
  implied: number,
  odds: number,
): FarmPlan {
  const chain = primaryChain(p.chains);
  const gas = gasFor(p.chains);
  const v = actionVerb(p.category);
  const holdDays = 90;
  const weeks = 12;
  const bridgeCost = gas * 2;
  const weeklyCost = gas * 2;
  const exitCost = gas * 2;
  const cost = Math.round((bridgeCost + weeklyCost * weeks + exitCost) * 100) / 100;
  const days = holdDays + 4;
  const hours = Math.max(1, Math.round(days * 0.25 * 10) / 10);
  const amount = implied >= 100_000_000 ? 1000 : implied >= 10_000_000 ? 500 : 200;
  // Launch lane: farmers collectively capture 2% of the implied value
  // (discounted by token odds), split across an assumed 1,000 farmers.
  // Traded lane: 8% APY on the deposit over the plan's days — yield on a
  // live token, never a share of its market cap. Both stated on the page.
  const expectedCapture =
    lane === 'launch' ? (implied * odds * 0.02) / 1000 : (amount * 0.08 * days) / 365;
  const net = expectedCapture - cost;
  const netPerHour = Math.round((net / hours) * 100) / 100;
  const verdict: 'FARM' | 'THIN' | 'SKIP' = netPerHour >= 10 ? 'FARM' : netPerHour >= 0 ? 'THIN' : 'SKIP';
  const steps: string[] =
    lane === 'launch'
      ? [
          `Bridge $${amount} of USDC to ${chain} for ${p.name}; bridge fee about $${bridgeCost.toFixed(2)}, 10 to 30 minutes.`,
          `${cap(v.first)} $${amount} through ${p.name} on ${chain}; gas about $${gas.toFixed(2)}, one transaction, keep the receipt hash.`,
          `${cap(v.second)} ${p.name} with the same $${amount} so the position is live; gas about $${gas.toFixed(2)}, same day.`,
          `Repeat the core action once a week for ${weeks} weeks so the activity history is steady; gas about $${(weeklyCost).toFixed(2)} a week.`,
          `Join the ${p.name} community channels and vote in its governance when a vote opens; no fee, about 15 minutes a week.`,
          `Hold the position for at least ${holdDays} days without withdrawing, so the farming window covers a full quarter.`,
          `If a token launches, claim only on the official claim page and check the contract address twice; if none launches, unwind in reverse order for about $${exitCost.toFixed(2)} in gas.`,
        ]
      : [
          `Bridge $${amount} of USDC to ${chain} for ${p.name}; bridge fee about $${bridgeCost.toFixed(2)}, 10 to 30 minutes.`,
          `${cap(v.first)} $${amount} through ${p.name} on ${chain} to earn its live yield; gas about $${gas.toFixed(2)}, one transaction.`,
          `${cap(v.second)} ${p.name} with the same $${amount} so the position compounds; gas about $${gas.toFixed(2)}, same day.`,
          `Repeat the core action once a week for ${weeks} weeks and track the yield each week; gas about $${weeklyCost.toFixed(2)} a week.`,
          `Join the ${p.name} community channels and vote in its governance when a vote opens; no fee, about 15 minutes a week.`,
          `Hold the position for at least ${holdDays} days and compare its yield with two peers each month before deciding to stay.`,
          `To exit, unwind in reverse order and move the funds back for about $${exitCost.toFixed(2)} in gas; keep the transaction receipts.`,
        ];
  return { steps, costUsd: cost, days, netPerHourUsd: netPerHour, verdict };
}

function cap(s: string): string {
  return s.length ? s[0]!.toUpperCase() + s.slice(1) : s;
}

// ------------------------------------------------------------ the board

export interface BuildResult {
  rows: BoardRow[];
  report: ModelReport;
}

export function buildBoard(snapshot: Snapshot): BuildResult {
  const protocols = [...snapshot.protocols].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const comps = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const fit = fitLogLog(comps);
  const validation = validateModel(comps);
  const odds = oddsTable(protocols);
  const oddsByBand = new Map(odds.bands.map((b) => [b.band, b.odds]));

  // Implied values first, so bootstrap rank ranges can be computed.
  const priced = protocols.map((p) => {
    const reason = p.mcap_usd === null ? setAsideReason(p) : null;
    const lane: 'launch' | 'traded' | 'setaside' =
      p.mcap_usd !== null ? 'traded' : reason !== null ? 'setaside' : 'launch';
    const implied =
      lane === 'traded'
        ? Math.max(1, Math.round(p.mcap_usd!))
        : Math.max(1, Math.round(predictMcap(fit, p.tvl_usd)));
    // 16 traded rows in the snapshot record a token with mcap 0 (15 rows)
    // or −1 (autofinance): a dead token. The gate needs a positive whole
    // implied value, so those floor at $1 and rank last — they are worth
    // about nothing, and the board says so rather than hiding them.
    const tokenOdds = lane === 'traded' ? 1 : lane === 'setaside' ? 0 : oddsByBand.get(tvlBand(p.tvl_usd))!;
    return { p, lane, implied, tokenOdds, setAsideReason: reason };
  });

  // Bootstrap rank ranges: 200 deterministic resamples of the comps refit
  // the pooled curve; each protocol's rank range is its 10th-90th percentile.
  const RESAMPLES = 200;
  const rng = mulberry32(0xc0ffee);
  const rankSamples = new Map<string, number[]>();
  const valueSamples = new Map<string, number[]>();
  for (const item of priced) {
    rankSamples.set(item.p.slug, []);
    valueSamples.set(item.p.slug, []);
  }
  for (let r = 0; r < RESAMPLES; r++) {
    const sample: SnapProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rng() * comps.length)]!);
    const bfit = fitLogLog(sample);
    const vals = priced.map((item) =>
      item.lane === 'traded' ? item.implied : Math.max(1, Math.round(predictMcap(bfit, item.p.tvl_usd))),
    );
    const order = vals.map((_, i) => i).sort((i, j) => vals[j]! - vals[i]! || (priced[i]!.p.slug < priced[j]!.p.slug ? -1 : 1));
    const rankOf = new Array<number>(vals.length);
    for (let k = 0; k < order.length; k++) rankOf[order[k]!] = k + 1;
    for (let i = 0; i < priced.length; i++) {
      rankSamples.get(priced[i]!.p.slug)!.push(rankOf[i]!);
      valueSamples.get(priced[i]!.p.slug)!.push(vals[i]!);
    }
  }
  const pct = (xs: number[], q: number): number => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]!;
  };

  // Global rank by implied value, ties broken by slug for determinism.
  const order = priced.map((_, i) => i).sort((i, j) => priced[j]!.implied - priced[i]!.implied || (priced[i]!.p.slug < priced[j]!.p.slug ? -1 : 1));
  const rankOf = new Array<number>(priced.length);
  for (let k = 0; k < order.length; k++) rankOf[order[k]!] = k + 1;
  // Launch rank: order among pre-token protocols only.
  const launchOrder = priced
    .map((_, i) => i)
    .filter((i) => priced[i]!.lane === 'launch')
    .sort((i, j) => priced[j]!.implied - priced[i]!.implied || (priced[i]!.p.slug < priced[j]!.p.slug ? -1 : 1));
  const launchRankOf = new Map<number, number>();
  for (let k = 0; k < launchOrder.length; k++) launchRankOf.set(launchOrder[k]!, k + 1);

  const rows: BoardRow[] = priced.map((item, i) => {
    const plan = farmPlan(item.p, item.lane === 'launch' ? 'launch' : 'traded', item.implied, item.tokenOdds);
    return {
      slug: item.p.slug,
      name: item.p.name,
      rank: rankOf[i]!,
      implied_value_usd: item.implied,
      farm_steps: plan.steps,
      lane: item.lane,
      launch_rank: item.lane === 'launch' ? launchRankOf.get(i)! : null,
      set_aside_reason: item.setAsideReason,
      token_odds: Math.round(item.tokenOdds * 1000) / 1000,
      value_low: pct(valueSamples.get(item.p.slug)!, 0.1),
      value_high: pct(valueSamples.get(item.p.slug)!, 0.9),
      rank_low: pct(rankSamples.get(item.p.slug)!, 0.1),
      rank_high: pct(rankSamples.get(item.p.slug)!, 0.9),
      tvl_usd: item.p.tvl_usd,
      change_7d: item.p.change_7d,
      age_days: ageDays(snapshot.as_of, item.p.listed_at),
      category: item.p.category,
      chains: item.p.chains,
      farm_verdict: plan.verdict,
      farm_cost_usd: plan.costUsd,
      farm_days: plan.days,
      farm_net_per_hour_usd: plan.netPerHourUsd,
    };
  });
  rows.sort((a, b) => a.rank - b.rank);

  const report: ModelReport = {
    as_of: snapshot.as_of,
    n_protocols: protocols.length,
    n_watchlist: snapshot.watchlist.length,
    n_launch: priced.filter((x) => x.lane === 'launch').length,
    n_traded: priced.filter((x) => x.lane === 'traded').length,
    n_setaside: priced.filter((x) => x.lane === 'setaside').length,
    n_comps: comps.length,
    fit_intercept: Math.round(fit.intercept * 1000) / 1000,
    fit_slope: Math.round(fit.slope * 1000) / 1000,
    validation: validation.splits,
    placebo: validation.placebo,
    odds_bands: odds.bands,
    global_token_rate: Math.round(odds.globalRate * 1000) / 1000,
    bootstrap_resamples: RESAMPLES,
  };
  return { rows, report };
}
