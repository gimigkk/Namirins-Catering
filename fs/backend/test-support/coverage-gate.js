// Runs the backend suite with Node's built-in coverage and fails below the agreed thresholds.
// TEST_CONCURRENCY lowers the number of test files run at once on a busy machine.
// Source files that no test imports count as 0 %, so an untested new file cannot hide.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REPORT = path.join(ROOT, 'coverage/lcov.info');
const GROUPS = [
  { name: 'services + middleware', match: /^src\/(services|middleware)\//, min: 90 },
  { name: 'all of src', match: /^src\//, min: 85 },
];

mkdirSync(path.dirname(REPORT), { recursive: true });
const run = spawnSync(process.execPath, [
  '--test', `--test-concurrency=${process.env.TEST_CONCURRENCY ?? Math.min(4, availableParallelism())}`, '--experimental-test-coverage',
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=lcov', `--test-reporter-destination=${REPORT}`,
], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'test' } });

const files = new Map(readdirSync(path.join(ROOT, 'src'), { recursive: true })
  .map((file) => `src/${file.replaceAll('\\', '/')}`).filter((file) => file.endsWith('.js'))
  .map((file) => [file, null]));
for (const record of readFileSync(REPORT, 'utf8').split('end_of_record')) {
  const file = /^SF:(.+)$/m.exec(record)?.[1].replaceAll('\\', '/').replace(/^.*(?=src\/)/, '');
  if (!files.has(file)) continue;
  const lines = [...record.matchAll(/^DA:(\d+),(\d+)/gm)];
  const branches = [...record.matchAll(/^BRDA:\d+,\d+,\d+,(\d+|-)/gm)];
  files.set(file, {
    lines: [lines.filter(([, , hits]) => hits !== '0').length, lines.length],
    branches: [branches.filter(([, hits]) => hits !== '0' && hits !== '-').length, branches.length],
    missing: lines.filter(([, , hits]) => hits === '0').map(([, line]) => Number(line)),
  });
}
for (const [file, coverage] of files) {
  if (coverage) continue;
  const total = readFileSync(path.join(ROOT, file), 'utf8').split('\n').length;
  files.set(file, { lines: [0, total], branches: [0, 0], missing: [1] });
}

const percent = ([hit, total]) => (total ? (100 * hit) / total : 100);
const ranges = (lines) => lines.reduce((all, line) => {
  if (all.at(-1)?.[1] === line - 1) all.at(-1)[1] = line;
  else all.push([line, line]);
  return all;
}, []).map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(', ');

let failed = run.status !== 0;
for (const [file, { lines, branches, missing }] of [...files].sort()) {
  if (percent(lines) < 90 || percent(branches) < 90) {
    console.log(`${file}: lines ${percent(lines).toFixed(1)} %, branches ${percent(branches).toFixed(1)} %, uncovered ${ranges(missing) || 'branches only'}`);
  }
}
for (const { name, match, min } of GROUPS) {
  for (const metric of ['lines', 'branches']) {
    const sum = [...files].filter(([file]) => match.test(file)).reduce(([hit, total], [, value]) => [hit + value[metric][0], total + value[metric][1]], [0, 0]);
    const ok = percent(sum) >= min;
    failed ||= !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${metric}: ${percent(sum).toFixed(2)} % (minimum ${min} %)`);
  }
}
process.exitCode = failed ? 1 : 0;
