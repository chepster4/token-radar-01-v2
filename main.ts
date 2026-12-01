// Token Radar v2 — entrypoint. Node 22 standard library only.
// Reads the sealed snapshot, builds the board, writes board.json, the
// dashboard (with its generated data file) and dossier.json into the output
// directory. Deterministic: two runs write the same bytes.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

function argValue(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : null;
}

function main(): void {
  const repoRoot = dirname(fileURLToPath(import.meta.url));
  const inputPath = argValue('--input') ?? '/input/snapshot.json';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? 'out';
  const snapshot = JSON.parse(readFileSync(inputPath, 'utf8'));
  const { rows, report } = buildBoard(snapshot);

  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outDir, 'dashboard'), { recursive: true });

  // board.json: the ranked board, one object with rows.
  writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows }, null, 2) + '\n', 'utf8');

  // dashboard/: the page files from the repo, plus the generated data file.
  for (const f of ['index.html', 'app.css', 'app.js']) {
    const src = join(repoRoot, 'dashboard', f);
    writeFileSync(join(outDir, 'dashboard', f), readFileSync(src), 'utf8');
  }
  const dataRows = rows.map((r) => [
    r.slug,
    r.name,
    r.category,
    r.chains.join(','),
    r.tvl_usd,
    r.change_7d,
    r.age_days,
    r.implied_value_usd,
    r.value_low,
    r.value_high,
    r.rank,
    r.launch_rank,
    r.rank_low,
    r.rank_high,
    r.token_odds,
    r.lane === 'launch' ? 0 : r.lane === 'traded' ? 1 : 2,
    r.farm_verdict,
    r.farm_net_per_hour_usd,
    r.farm_cost_usd,
    r.farm_days,
    r.farm_steps.join('\n'),
    r.set_aside_reason,
    snapshot.watchlist.includes(r.slug) ? 1 : 0,
  ]);
  const dataJs =
    'window.RADAR_DATA = ' +
    JSON.stringify({ asOf: report.as_of, report, rows: dataRows }) +
    ';\n';
  writeFileSync(join(outDir, 'dashboard', 'z-data.js'), dataJs, 'utf8');

  // screenshots/: copied from the repo when present.
  const shotsSrc = join(repoRoot, 'screenshots');
  const shots = existsSync(shotsSrc) ? readdirSync(shotsSrc).filter((f) => !f.startsWith('.')) : [];
  if (shots.length > 0) {
    mkdirSync(join(outDir, 'screenshots'), { recursive: true });
    cpSync(shotsSrc, join(outDir, 'screenshots'), { recursive: true });
  }

  // dossier.json: byte for byte what the scorer's own library writes.
  if (shots.length > 0) {
    const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
    writeFileSync(join(outDir, 'dossier.json'), dossier);
  } else {
    console.log('NOTE: no screenshots/ yet, dossier.json skipped (render them first).');
  }

  const watch = new Set(snapshot.watchlist as string[]);
  const covered = rows.filter((r) => watch.has(r.slug)).length;
  const launch = rows.filter((r) => r.lane === 'launch');
  const traded = rows.filter((r) => r.lane === 'traded');
  const setaside = rows.filter((r) => r.lane === 'setaside');
  const verdicts = { FARM: 0, THIN: 0, SKIP: 0 };
  for (const r of rows) verdicts[r.farm_verdict]++;
  console.log(`rows=${rows.length} watchlist=${covered}/${watch.size} launch=${launch.length} traded=${traded.length} setaside=${setaside.length}`);
  console.log(`fit: log(mcap) = ${report.fit_intercept} + ${report.fit_slope} * log(TVL) on ${report.n_comps} comps`);
  for (const v of report.validation) {
    console.log(`${v.name}: n=${v.n_test} med_err=${v.median_abs_err.toFixed(3)} spearman=${v.spearman.toFixed(3)} within2x=${v.within_2x.toFixed(2)}`);
  }
  console.log(`placebo: med_err=${report.placebo.median_abs_err.toFixed(3)} spearman=${report.placebo.spearman.toFixed(3)}`);
  console.log(`verdicts: FARM=${verdicts.FARM} THIN=${verdicts.THIN} SKIP=${verdicts.SKIP}`);
  console.log(`dossier: ${shots.length > 0 ? 'written' : 'skipped'}`);
}

main();
