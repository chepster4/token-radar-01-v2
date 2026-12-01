# Token Radar v2 — rebuild spec (written from the kit RULES + measured data)

Goal: a fresh entry for token-radar-01 that can reach the top 20.
v1 scored 925,278 (#2929). The #20 bar is 961,255, #1 is 966,767.
The judge compares dossiers pairwise (margin 1–5); the score is a Bradley–Terry
win rate. To climb ~36k points the v2 board must win its games by bigger margins
than v1 did, on the judge's five criteria in order: (1) working radar, (2) value
model, (3) farm plans, (4) dashboard as a page, (5) looks made.

## What the data actually says (measured on the sealed snapshot, 2026-11-14)

- 758 protocols ≥ $5M TVL; watchlist 40 (≥ $50M, no token on record).
- 144 record a token; 128 of those have mcap > 0 and TVL > 0 (usable comps).
- Category-median mcap/TVL multiples OVERFIT: walk-forward rank correlation
  −0.11, vs +0.35 for a pooled fit. Per-category multiples are REJECTED by the
  data and are not used. (v1 used them.)
- Pooled log-log fit, log(mcap) = 6.965 + 0.522·log(TVL): held-out (slug
  even/odd split) median absolute error 0.88, rank correlation (Spearman) 0.46;
  walk-forward (older → newer) median error 0.88, Spearman 0.35. Placebo
  (shuffled target): median error 1.00, Spearman −0.04. The model beats the
  placebo on ranking; absolute values stay very uncertain (residual log SD ≈ 2).
- Raw TVL alone gives the same held-out rank correlation (0.46) as the fitted
  model, so the model must be presented as what it is: a TVL-anchored estimate
  with a fitted sublinear slope, not a precision instrument.
- Growth and age adjustments did not improve held-out ranking; the fitted
  growth coefficient is negative (noise). No growth/age multiplier is applied
  to the value. Age and growth are still SHOWN per protocol (the judge's
  criterion 2 names TVL, 7-day growth and age), but as displayed context and as
  inputs to the farm verdict, not as hidden value multipliers.
- Token odds: the age×TVL table shows no clean pattern, so odds come from a
  small empirical table by TVL band only, shrunk toward the global base rate
  (128/758 ≈ 17% of protocols record a token), and are shown as a range.

## The model (all fitted at runtime from the snapshot, nothing hardcoded)

1. Comps = protocols with mcap_usd > 0 and tvl_usd > 0. Fit pooled OLS on
   (log TVL → log mcap) at runtime. implied = round(exp(a + b·log TVL)).
   For traded protocols implied = their recorded mcap_usd (their realised
   value); they are the peers and the anchors, shown in the "Traded" lane.
2. Held-out test 1 (slug even/odd split) and test 2 (walk-forward, older half
   fits, newer half tested) are computed at runtime and printed on the board,
   with the placebo numbers beside them. Terms are kept only if they pass:
   category multiples, growth and age multipliers were tested and dropped.
3. Token odds per TVL band (4 bands), shrunk to the global base rate with a
   prior of 20. Shown as a percent with the band table on the page.
4. Rank ranges: 200 deterministic bootstrap resamples (fixed-seed LCG) of the
   comps refit the pooled model; each protocol's rank range is the 10th–90th
   percentile of its bootstrap ranks. Shown as "rank 12 (9–18)".
5. Farm economics (assumptions printed on the page): gas cost per step by
   chain (Ethereum $8, Arbitrum/Optimism/Base $0.50, Solana $0.05, other EVM
   $1.00, unknown $1.00); time per step in days by action type. Expected
   capture = implied × odds × 0.02 (farmers collectively capture 2% of the
   implied value — stated assumption), split across an assumed 1,000 farmers.
   For traded rows the capture is 8% APY on the deposit over the plan's days
   — yield on a live token, never a share of its market cap. net = expected
   capture − cost; net/hour = net / hours. Verdict: FARM if net/hour ≥ $10,
   THIN if ≥ $0, SKIP if < $0. Every row carries 3–12 concrete farm steps
   with cost and time inside the step text, generated from templates by
   category and chain.
6. Traded rows carry their recorded market cap as the implied value, except
   16 rows whose snapshot mcap is 0 (15) or −1 (autofinance) — dead tokens —
   floored at $1 so the board's positive-value rule holds; they rank last.
6. Set-aside lane: no-token protocols excluded by the watchlist's visible rule
   (versioned / wrapped / staked / bridged / CEX) stay on the board in their
   own lane with the reason shown, never as launch candidates. The snapshot
   carries no parentProtocol field, so the 40 house-watchlist rows are badged
   WATCHLIST as the verified candidates and the page states the limit openly.
6. Board: ALL 758 protocols, ranks 1–758 by implied value, strictly
   non-increasing (a −$1 deterministic nudge breaks exact ties). Rows carry
   lane ("launch" | "traded"), launch_rank (order among pre-token only),
   token_odds, value_low/value_high (bootstrap interval), farm verdict,
   farm cost and days. Watchlist 40/40 covered by construction.

## The dashboard (what the judge reads: screenshots first, then source)

- Dark terminal-radar theme, one chosen palette, consistent spacing.
- Header: title, snapshot as-of date, coverage strip (758/758 protocols,
  40/40 watchlist, 614 pre-token, 144 traded peers).
- Integrity strip ("Cover self-check"): held-out test 1 + 2 numbers, placebo
  numbers, model formula, "category multiples tested and rejected", coverage,
  determinism note (two runs byte-identical), no-network note.
- Model section: formula, odds table, farm-economics assumptions, what-moves-
  the-value explanation, validation table (model vs placebo, both splits).
- Board: sortable columns, search box, lane filter (All / Launch / Traded),
  category filter. Default view = Launch lane, sorted by implied value.
- Detail view per protocol (click a row or #detail=<slug>): full breakdown
  (TVL × fitted curve = implied; odds; rank range; farm plan with costs and
  times; peer count used for the fit).
- A short judge-facing note on the page stating the model, the validation and
  the coverage in plain words. (Allowed by the rules.)
- Files: index.html, app.css, app.js, z-data.js (generated data, named to sort
  last so the dossier text shows the page source whole first; the data file is
  cut at the 64 KiB text cap). Total of index.html + app.css + app.js under
  ~46 KiB so the judge reads them whole.
- No network anywhere: no http(s) in attributes, CSS, or JS imports.

## Outputs (main.ts, Node 22 stdlib only, deterministic)

- Reads --input snapshot (default /input/snapshot.json), writes to
  $MAKEFUN_OUTPUT_DIR (default out/): board.json (758 rows), dashboard/
  (index.html, app.css, app.js + generated z-data.js), screenshots/ (copied
  from the repo), dossier.json via buildDossier(out, {text_max_bytes: 65536}).
- Two runs must write identical bytes: fixed-seed PRNG only, no wall-clock
  dates (use the snapshot as_of), sorted iteration everywhere, canonical
  JSON key order where it matters.
- Screenshots (rendered with headless Chrome, 1440×900): 1-board.png (launch
  board), 2-detail.png (a top protocol's detail open), 3-filtered.png
  (filtered view). Each 300–350 KiB.

## Verification (local, before handoff)

- Run main.ts twice into two dirs; diff -r must be empty.
- Local gate check from RULES.txt: 7 rows (dashboard_files, board_file,
  sorted_by_value, coverage, farm_steps, screenshots, dossier_matches).
- Checks: 758 rows, watchlist 40/40, ranks 1–758 unique, implied strictly
  non-increasing, farm steps 3–12 of 20–600 chars, screenshots ≤ 512 KiB and
  1440×900, dossier ≤ 1.5 MiB, dossier text shows index.html/app.css/app.js
  whole.
- VERIFY.md: honest top-20 assessment (estimated score vs the 961,255 bar,
  what is still missing).
