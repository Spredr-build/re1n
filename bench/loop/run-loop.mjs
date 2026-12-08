// The loop between agents, on spredr's lab with real agents (PREREGISTRO-bucle.md).
//
//   node loop/run-loop.mjs check                 the lab answers and the session holds (spends nothing)
//   node loop/run-loop.mjs setup                 the reviewer (an SDK agent, no model) and one writer per arm, from the
//                                                gallery's «En blanco», with the store's 46 files, each arm's variables,
//                                                connected to the reviewer with the loop on (spends nothing)
//   node loop/run-loop.mjs run --budget=6 [--arms=whole,whole-cut,rein] [--reps=3] [--cases=c1,c2]
//                                                the conversations, the arms side by side; stops starting new ones when
//                                                what they spent (ai's tally of every task in each family) reaches the budget
//
// Every conversation is a task for a writer with its own thread («loop-<case>-<arm>-r<n>»), which tells the reviewer the
// case. What a run keeps, one line each in loop/runs/runs.jsonl: every draft the writer sent the reviewer (the parts'
// input), its final answer, its model steps (tokens in, cache, cost) with the round each falls in, and the family's cost.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HERE = new URL('.', import.meta.url).pathname;
const API = join(HERE, '../../../../api');
const LAB = join(homedir(), '.spreadr', 'lab-env');
const MODE = readFileSync(join(LAB, 'mode'), 'utf8').trim();
const CONTROL = 'http://127.0.0.1:4710';
const AI = 'http://127.0.0.1:4730';
const ORIGIN = 'http://localhost:5710';
const SESSION = process.env.LAB_SESSION ?? join(LAB, MODE === 'dev' ? 'session-dev' : 'session');
const cookie = readFileSync(SESSION, 'utf8').trim();
const { cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8'));

const REVIEWER = { service: 'loop-reviewer', agent: 'revisor' };
const ARMS = {
  whole: { agent: 'loop-whole', vars: { SPREDR_KNOWLEDGE: 'whole', SPREDR_PARTS: 'whole', SPREDR_TURNS: '16' } },
  'whole-cut': { agent: 'loop-cut', vars: { SPREDR_KNOWLEDGE: 'whole', SPREDR_PARTS: 'whole', SPREDR_PART_MOST: '4000', SPREDR_TURNS: '16' } },
  rein: { agent: 'loop-rein', vars: { SPREDR_KNOWLEDGE: 'rein', SPREDR_PARTS: 'rein', SPREDR_TURNS: '16' } },
};
// more rounds than the reviewer needs (6 demands and an approval): the loop never cuts a conversation short
const LOOP = { mode: 'on', rounds: 10, budgetUsd: 1 };
const WHEN = 'siempre que escribas una cotización: pásasela completa para que la revise, y vuelve a pasársela después de cada corrección hasta que la apruebe';
const ENDED = ['done', 'failed', 'canceled'];
const CONVERSATION_MS = 20 * 60_000;

const args = Object.fromEntries(process.argv.slice(3).filter((one) => one.startsWith('--')).map((one) => one.slice(2).split('=')));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function call(base, method, path, body, raw) {
  const headers = { cookie, origin: ORIGIN, ...(raw ? raw.headers : body === undefined ? {} : { 'content-type': 'application/json' }) };
  const response = await fetch(base + path, { method, headers, ...(raw ? { body: raw.body } : body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { text }; }
  return { status: response.status, body: json };
}
const must = (answer, what) => { if (answer.status >= 300) throw new Error(`${what}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 300)}`); return answer.body; };

// ── check ──

async function check() {
  const me = await call(CONTROL, 'GET', '/me');
  console.log(`lab (${MODE}): control ${me.status}, ai ${(await call(AI, 'GET', '/health')).status}`);
  if (me.status !== 200) throw new Error(`the session in ${SESSION} does not hold: sign in again (npm run lab -- login) or set LAB_SESSION`);
  for (const name of [REVIEWER.agent, ...Object.values(ARMS).map((arm) => arm.agent)]) {
    const agent = await call(AI, 'GET', `/agents/${name}`);
    const delegation = agent.status === 200 ? await call(AI, 'GET', `/agents/${name}/delegation`) : null;
    console.log(`  ${name}: ${agent.status === 200 ? 'exists' : 'missing'}${delegation ? ` · asks ${JSON.stringify(delegation.body?.options?.filter((one) => one.on).map((one) => one.name))} · loop ${JSON.stringify(delegation.body?.loop?.[0] ?? delegation.body?.loop)}` : ''}`);
  }
}

// ── setup ──

async function deployReviewer() {
  const { packSdk, spredrUp } = await import(join(API, 'scripts', 'lab-ship.ts'));
  const folder = join(LAB, 'agents', 'loop-reviewer');
  rmSync(folder, { recursive: true, force: true });
  cpSync(join(HERE, 'reviewer'), folder, { recursive: true });
  cpSync(join(HERE, 'cases.json'), join(folder, 'cases.json'));
  console.log(`  · @spredr/sdk packed (${packSdk(join(API, '../sdk'), folder)})`);
  if ((await call(CONTROL, 'GET', `/services/${REVIEWER.service}`)).status === 404) {
    must(await call(CONTROL, 'POST', '/services', { name: REVIEWER.service, repo: '', provider: 'upload', port: 8080, healthPath: '/health', memoryMb: 128 }), 'the reviewer\'s service');
  }
  if ((await call(AI, 'GET', `/agents/${REVIEWER.agent}`)).status === 404) must(await call(AI, 'POST', '/agents', { name: REVIEWER.agent, service: REVIEWER.service, redeploy: false }), 'the reviewer');
  const cli = { api: API, control: CONTROL, token: readFileSync(join(LAB, MODE === 'dev' ? 'cli-token-dev' : 'cli-token'), 'utf8').trim(), configDir: join(LAB, MODE === 'dev' ? 'cli-dev' : 'cli') };
  if (!(await spredrUp(cli, folder, REVIEWER.service))) throw new Error('spredr up loop-reviewer did not go live');
}

async function makeWriter(name) {
  if ((await call(CONTROL, 'GET', `/services/${name}`)).status === 200) { console.log(`  · ${name} exists`); return; }
  must(await call(CONTROL, 'POST', '/agents/from-template', { name, template: 'blank', fields: {}, lang: 'es', tz: 'America/Bogota' }), `creating ${name}`);
  for (let tries = 0; tries < 120; tries += 1) {
    const creation = (await call(CONTROL, 'GET', `/agents/creations/${name}`)).body?.creation;
    if (creation?.state === 'done') { console.log(`  · ${name} made`); return; }
    if (creation && creation.state !== 'running') throw new Error(`${name}: ${creation.state} at ${creation.step}: ${creation.error}`);
    await wait(4000);
  }
  throw new Error(`${name} was not made in 8 minutes`);
}

async function giveFiles(name) {
  const have = new Set(((await call(AI, 'GET', `/agents/${name}/files?thread=knowledge`)).body?.files ?? []).map((file) => file.name));
  const folder = join(HERE, 'files');
  for (const file of readdirSync(folder).sort()) {
    const shown = file.replace(/__/g, '-');
    if (have.has(shown)) continue;
    must(await call(AI, 'PUT', `/agents/${name}/files?thread=knowledge&file=${encodeURIComponent(shown)}`, undefined, { headers: { 'content-type': 'application/octet-stream', 'x-spredr-file-type': 'text/markdown' }, body: readFileSync(join(folder, file)) }), `${name}: ${shown}`);
  }
  console.log(`  · ${name}: its files (${readdirSync(folder).length})`);
}

async function setup() {
  await deployReviewer();
  for (const [arm, { agent, vars }] of Object.entries(ARMS)) {
    await makeWriter(agent);
    await giveFiles(agent);
    must(await call(CONTROL, 'PUT', `/services/${agent}/vars`, { set: Object.entries(vars).map(([name, value]) => ({ name, value })) }), `${agent}: its variables`);
    must(await call(CONTROL, 'POST', `/services/${agent}/deploys`, { action: 'variables' }), `${agent}: applying them`);
    must(await call(AI, 'PUT', `/agents/${agent}/delegation`, { to: [REVIEWER.agent], link: { agent: REVIEWER.agent, kinds: ['review'], when: WHEN }, loop: LOOP }), `${agent}: may ask the reviewer, loop on`);
    console.log(`  · ${arm}: ${agent} asks ${REVIEWER.agent}, loop ${JSON.stringify(LOOP)}, ${JSON.stringify(vars)}`);
  }
  await check();
}

// ── run ──

/** Every task of a conversation, its steps, and what the family spent. */
async function collect(rootId) {
  const family = (await call(AI, 'GET', `/tasks/${rootId}/family`)).body?.tasks ?? [];
  const tasks = [];
  for (const one of family) {
    const task = (await call(AI, 'GET', `/tasks/${one.id}`)).body?.task ?? one;
    const steps = [];
    for (let after = 0, more = true; more;) {
      const page = (await call(AI, 'GET', `/tasks/${one.id}/steps?after=${after}`)).body ?? { steps: [], more: false };
      steps.push(...page.steps.filter((step) => step.kind !== 'wake'));
      more = page.more && page.steps.length > 0;
      after = page.steps.at(-1)?.seq ?? after;
    }
    tasks.push({ id: task.id, agent: one.agent ?? task.agent, kind: task.kind, status: task.status, parentId: task.parentId ?? null, createdAt: task.createdAt, input: task.input, result: task.result, error: task.error ?? null, steps });
  }
  return tasks;
}

const costOf = (tasks) => tasks.reduce((sum, task) => sum + task.steps.reduce((one, step) => one + (Number(step.costUsd) || 0), 0), 0);

async function converse(one, arm, rep) {
  const thread = `loop-${one.id}-${arm}-r${rep}`;
  const writer = ARMS[arm].agent;
  const made = must(await call(AI, 'POST', `/agents/${writer}/tasks`, { kind: 'use', input: { text: one.request }, thread, loop: LOOP, title: `${one.id} · ${arm} · ${rep}`, key: thread }), `${thread}: asking`);
  const id = made.task.id;
  const end = Date.now() + CONVERSATION_MS;
  let task = made.task;
  while (!ENDED.includes(task.status) && Date.now() < end) {
    await wait(5000);
    task = (await call(AI, 'GET', `/tasks/${id}`)).body?.task ?? task;
  }
  const tasks = await collect(id);
  const row = { at: new Date().toISOString(), case: one.id, arm, rep, thread, root: id, status: task.status, timedOut: !ENDED.includes(task.status), costUsd: costOf(tasks), tasks };
  appendFileSync(join(HERE, 'runs', 'runs.jsonl'), `${JSON.stringify(row)}\n`);
  return row;
}

async function run() {
  const budget = Number(args.budget ?? 0);
  if (!(budget > 0)) throw new Error('run needs --budget=<US$>: it stops starting conversations when it is spent');
  const arms = (args.arms ?? Object.keys(ARMS).join(',')).split(',');
  const reps = Number(args.reps ?? 3);
  const only = args.cases ? new Set(args.cases.split(',')) : null;
  mkdirSync(join(HERE, 'runs'), { recursive: true });
  const done = new Set(existsSync(join(HERE, 'runs', 'runs.jsonl')) ? readFileSync(join(HERE, 'runs', 'runs.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line).thread) : []);
  let spent = 0;
  for (let rep = 1; rep <= reps; rep += 1) {
    for (const one of cases.filter((item) => !only || only.has(item.id))) {
      if (spent >= budget) { console.log(`budget reached: US$${spent.toFixed(4)} of ${budget}`); return; }
      // the arms side by side, each its own writer: the same case at the same moment
      const rows = await Promise.all(arms.filter((arm) => !done.has(`loop-${one.id}-${arm}-r${rep}`)).map((arm) => converse(one, arm, rep)));
      for (const row of rows) {
        spent += row.costUsd;
        const drafts = row.tasks.filter((task) => task.agent === REVIEWER.agent).length;
        console.log(`${row.thread}: ${row.status}${row.timedOut ? ' (timed out)' : ''} · ${drafts} reviews · US$${row.costUsd.toFixed(4)} · spent US$${spent.toFixed(4)}`);
      }
    }
  }
}

const commands = new Map([['check', check], ['setup', setup], ['run', run]]);
const command = commands.get(process.argv[2] ?? '');
if (!command) { console.log('node loop/run-loop.mjs check | setup | run --budget=<US$>'); process.exit(2); }
await command();
