// Two agents from the «support» template in the dev lab, the same in all but how they read their files:
//   s06-whole  as every agent reads today (whole files, up to 80 KB)
//   s06-rein   SPREDR_KNOWLEDGE=rein
// Both think with Claude Haiku 5.5, hold the files of Andina Hogar at size XL (188 KB, the bench's world) as their
// knowledge, and its 40 rules as their owner's lessons. Run again: what exists is left as it is.
//   node setup.mjs
import { AI, CONTROL, call, must } from './lab.mjs';
import { makeMessyWorld } from '../src/messy.mjs';

export const SIZE = 'XL';
// s06-whole reads its files as the template ships (the first 80 KB); s06-full reads all 184 KB of them, the fair rival
// s06-notes is s06-rein with its own model writing Rein's notes on each file (SPREDR_REIN_NOTES=model): asked through
// s06-rein with that variable set (run.mjs --only=s06-notes --via=s06-rein), never made as an agent of its own
export const AGENTS = { 's06-whole': {}, 's06-rein': { SPREDR_KNOWLEDGE: 'rein' }, 's06-full': { SPREDR_TEXT_MOST: '400000' }, 's06-notes': { SPREDR_KNOWLEDGE: 'rein', SPREDR_REIN_NOTES: 'model' } };
export const THROUGH = { 's06-notes': 's06-rein' };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function create(name, extra) {
  if ((await call(AI, 'GET', `/agents/${name}`)).status === 200) return console.log(`${name}: there already`);
  const started = await call(CONTROL, 'POST', '/agents/from-template', { name, template: 'support', fields: { BUSINESS_NAME: 'Andina Hogar', ...extra }, lang: 'es', tz: 'America/Bogota' });
  if (started.status >= 300 && started.status !== 409) throw new Error(`${name}: ${started.status} ${JSON.stringify(started.body)}`);
  let retries = 0;
  for (let at = 0; at < 240; at += 1) {
    const { creation } = await must(call(CONTROL, 'GET', `/agents/creations/${name}`), `${name}'s creation`);
    if (creation.state !== 'running') {
      console.log(`${name}: ${creation.state} at ${creation.step}${creation.error ? ` (${creation.error})` : ''}`);
      if (creation.state === 'done' || !creation.state) return;
      // «Reintentar desde aquí», as the panel does, after a while: a refusal for too many requests passes
      if (retries >= 5) throw new Error(creation.error);
      retries += 1;
      await pause(90_000);
      await must(call(CONTROL, 'POST', `/agents/creations/${name}/retry`), `${name}'s retry`);
    }
    await pause(5000);
  }
  throw new Error(`${name}: still being made after 10 minutes`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const world = makeMessyWorld(SIZE);
  for (const [name, extra] of Object.entries(AGENTS)) {
    if (THROUGH[name]) continue;
    await create(name, extra);
    await must(call(AI, 'PUT', `/agents/${name}/model`, { provider: 'anthropic', model: 'claude-haiku-5-5' }), `${name}'s model`);
    const have = new Set(((await must(call(AI, 'GET', `/agents/${name}/files?thread=knowledge`), 'files')).files ?? []).map((one) => one.name));
    for (const doc of world.docs) {
      const file = doc.path.replaceAll('/', '__');
      if (have.has(file)) continue;
      const query = new URLSearchParams({ thread: 'knowledge', file });
      await must(call(AI, 'PUT', `/agents/${name}/files?${query}`, doc.text, { 'content-type': 'application/octet-stream', 'x-spredr-file-type': 'text/markdown' }), `${name} ${file}`);
    }
    const lessons = new Set(((await must(call(AI, 'GET', `/agents/${name}/lessons`), 'lessons')).lessons ?? []).map((one) => one.text));
    for (const rule of world.rules) if (!lessons.has(rule.text)) await must(call(AI, 'POST', `/agents/${name}/lessons`, { text: rule.text }), `${name} lesson`);
    // accepted lessons reach no task until a version of them is published (lessonsVersion 0 = none): publish one
    const got = await must(call(AI, 'GET', `/agents/${name}`), name);
    if (!(got.agent ?? got).lessonsVersion) {
      const { version } = await must(call(AI, 'POST', `/agents/${name}/versions`), `${name}'s lessons version`);
      await must(call(AI, 'POST', `/agents/${name}/versions/${version.version}`, { action: 'publish' }), `${name}'s lessons published`);
    }
    console.log(`${name}: ${world.docs.length} files, ${world.rules.length} lessons live, Haiku 5.5`);
  }
}
