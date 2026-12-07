// The Rust engine as the benches reach it: `rein serve` over stdio, one JSON-RPC line per call.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export const REIN_BIN = new URL('../../target/release/rein', import.meta.url).pathname;

/** Starts `rein serve` on a store folder (`.rein` with store.json and memory.json) and returns its call and stop. */
export function serveRein(storeDir, flags = []) {
  const child = spawn(REIN_BIN, ['serve', '--store', storeDir, ...flags], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '' } });
  const waiting = new Map();
  let last = 0;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const reply = JSON.parse(line);
    waiting.get(reply.id)(reply);
    waiting.delete(reply.id);
  });
  const call = (method, params) => new Promise((resolve, reject) => {
    last += 1;
    waiting.set(last, (reply) => (reply.error ? reject(new Error(reply.error.message)) : resolve(reply.result)));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: last, method, params })}\n`);
  });
  return { call, stop: () => child.stdin.end() };
}

/** One task on a served Rein: its context, then its tool calls, carrying what it recalled and was shown. */
export async function reinTask(served, params) {
  const context = await served.call('rein/context', params);
  let carried = { recalled: context.recalled, shown: context.shown };
  const carry = (answer) => { carried = { recalled: answer.recalled, shown: answer.shown }; return answer.text; };
  return {
    ...context,
    run: async (name, input) => carry(await served.call('rein/run', { name, input, ...carried })),
    withRules: async (text) => carry(await served.call('rein/with_rules', { text, ...carried })),
  };
}
