// Offline, no API (DIAGNOSTICO.md §5): the store's pairs against RAG, counted by question instead of by run. A pair in
// the reports is one task × size × repetition, so one question that RAG always misses counts 6 or 9 times.
//   node diagnostico/store-per-task.mjs [condition] [rival]      (default: horse-6 rag)
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const RUNS = new URL('../runs/', import.meta.url).pathname;
const [mine = 'horse-6', rival = 'rag'] = process.argv.slice(2);
const load = (dir) => (existsSync(`${RUNS}${dir}/runs.jsonl`) ? readFileSync(`${RUNS}${dir}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);

// the exact two-sided sign test over the questions that split
function signTest(wins, losses) {
  const total = wins + losses;
  if (!total) return 1;
  const choose = (n, k) => { let value = 1; for (let i = 1; i <= k; i += 1) value = (value * (n - k + i)) / i; return value; };
  const low = Math.min(wins, losses);
  let tail = 0;
  for (let k = 0; k <= low; k += 1) tail += choose(total, k);
  return Math.min(1, (2 * tail) / 2 ** total);
}

for (const model of ['haiku', 'opus']) {
  const rows = readdirSync(RUNS).filter((dir) => dir.includes(model)).flatMap(load);
  const byCell = (condition) => {
    const cells = new Map();
    for (const row of rows.filter((one) => one.condition === condition)) {
      const key = `${row.task}|${row.size}`;
      cells.set(key, [...(cells.get(key) ?? []), row]);
    }
    return cells;
  };
  const a = byCell(mine);
  const b = byCell(rival);
  const tasks = new Map();
  for (const [key, list] of a) {
    const other = b.get(key);
    if (!other) continue;
    for (let index = 0; index < Math.min(list.length, other.length); index += 1) {
      if (list[index].pass === other[index].pass) continue;
      const task = key.split('|')[0];
      const tally = tasks.get(task) ?? { wins: 0, losses: 0 };
      if (list[index].pass) tally.wins += 1; else tally.losses += 1;
      tasks.set(task, tally);
    }
  }
  const runs = [...tasks.values()].reduce((sum, one) => ({ wins: sum.wins + one.wins, losses: sum.losses + one.losses }), { wins: 0, losses: 0 });
  const won = [...tasks.values()].filter((one) => one.wins > one.losses).length;
  const lost = [...tasks.values()].filter((one) => one.losses > one.wins).length;
  console.log(`${model}: ${mine} against ${rival}`);
  console.log(`  by run:      ${runs.wins} to ${runs.losses}, p = ${signTest(runs.wins, runs.losses).toPrecision(2)}`);
  console.log(`  by question: ${won} to ${lost} (of ${tasks.size} questions that split), p = ${signTest(won, lost).toPrecision(2)}`);
  console.log(`  ${[...tasks.entries()].sort((x, y) => (y[1].wins - y[1].losses) - (x[1].wins - x[1].losses)).map(([task, one]) => `${task} ${one.wins}-${one.losses}`).join(', ')}`);
}
