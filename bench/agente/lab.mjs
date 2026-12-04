// The dev lab as the panel reaches it: the session the lab keeps (~/.spreadr/lab-env/session-dev, never printed),
// control on 4710 and ai on 4730, with the panel's origin.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CONTROL = 'http://127.0.0.1:4710';
export const AI = 'http://127.0.0.1:4730';
const PANEL = 'http://localhost:5710';
const cookie = readFileSync(join(homedir(), '.spreadr', 'lab-env', 'session-dev'), 'utf8').trim();

let active = 0;
/** A session only read goes idle after an hour: say it is in use, as the panel does, every 20 minutes. */
async function keepActive() {
  if (Date.now() - active < 20 * 60_000) return;
  active = Date.now();
  await fetch(`${CONTROL}/session/active`, { method: 'POST', headers: { cookie, origin: PANEL } }).catch(() => undefined);
}

export async function call(base, method, path, body, extra = {}) {
  await keepActive();
  const raw = body instanceof Uint8Array || typeof body === 'string';
  const response = await fetch(base + path, { method, headers: { cookie, origin: PANEL, ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...extra }, ...(body ? { body: raw ? body : JSON.stringify(body) } : {}) });
  const text = await response.text();
  let parsed = text;
  try { parsed = text ? JSON.parse(text) : null; } catch {}
  return { status: response.status, body: parsed };
}

export async function must(promise, what) {
  const answer = await promise;
  if (answer.status >= 300) throw new Error(`${what}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 300)}`);
  return answer.body;
}
