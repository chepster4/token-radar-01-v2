# token-radar-01-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/chepster4/token-radar-01-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/chepster4/token-radar-01-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a frozen DefiLlama protocol snapshot, ranks every
pre-token protocol by an implied value, and shows a reader how to farm each one.

## The model

Implied value is fitted on the market itself, not on a list of names. One pooled
curve is fitted on the 128 traded protocols in the snapshot that record a market
cap above zero: log(market cap) against log(TVL). No per-category multiple is
used — category multiples were fitted and tested, and they failed the
walk-forward test (rank correlation −0.11, worse than guessing), so they were
dropped. Growth and age multipliers were tested the same way and dropped too.

    implied = round(exp(intercept + slope x ln(tvl_usd)))

Traded protocols are priced at their recorded market cap: they are the peers
the curve is fitted on, shown in their own lane. Every protocol carries a
token-odds estimate from its TVL band's record (shrunk to the global rate),
a bootstrap rank range (200 deterministic resamples refit the curve), and a
costed farm plan with a verdict: FARM, THIN or SKIP by net dollars per hour.

## Validation (computed at runtime, shown on the board)

- Held-out test A (slug even/odd split) and test B (walk-forward, older half
  fits, newer half tested): median absolute error and rank correlation.
- Placebo: the same fit on shuffled market caps — it cannot rank anything.
- Terms are kept only if they pass the held-out tests.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Writes `board.json`, `dashboard/` (with generated `z-data.js`), `screenshots/`
and `dossier.json` into the output directory. Node 22, standard library only,
no network, deterministic: two runs write the same bytes.

## Layout

- `main.ts` — entrypoint: read the snapshot, score it, write the outputs.
- `lib/model.ts` — the model: fit, validation, odds, bootstrap ranges, farm plans.
- `vendor/makefun-board.ts` — make.fun's dossier library (vendored from the kit).
- `dashboard/` — the page: `index.html`, `app.css`, `app.js`, generated `z-data.js`.
- `screenshots/` — board, detail and filtered views of the page.

---

<sub>Entered on [make.fun](https://make.fun/?ref=b5gt2sm0&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
