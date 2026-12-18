// The MCP server as a client meets it: a separate process over stdio, a compiled store on disk, memory kept on disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, saveStore } from '../src/index.mjs';

test('serves a store over stdio and keeps memory on disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rein-'));
  const docs = [{ path: 'envios.md', text: '# Envíos\n\nQuito: $ 41.000 COP. Lima: $ 38.000 COP.' }];
  const ask = async (system, content, { schema } = {}) => (schema ? { rules: [{ id: 'R1', topics: ['envío', 'impuestos'] }] } : system.includes('Escribe de 5') ? '¿Cuánto cuesta mandar a Quito?' : 'Tarifas de envío por ciudad.');
  saveStore(await compile({ docs, rules: [{ id: 'R1', text: 'Para envíos fuera de Colombia, aclara los impuestos.' }], ask, lang: 'es' }), dir);
  const child = spawn(process.execPath, [new URL('../bin/rein.mjs', import.meta.url).pathname, 'mcp', '--store', dir], { env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  const replies = new Map();
  let buffer = '';
  child.stdout.on('data', (chunk) => { buffer += chunk; let at; while ((at = buffer.indexOf('\n')) >= 0) { const reply = JSON.parse(buffer.slice(0, at)); replies.set(reply.id, reply); buffer = buffer.slice(at + 1); } });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'rein_context', arguments: { request: '¿Cuánto vale mandar algo a Quito?' } } });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'rein_remember', arguments: { subject: 'Ana', note: 'Se mudó a Quito.' } } });
  await new Promise((resolve) => { const started = Date.now(); const wait = () => (replies.size >= 3 || Date.now() - started > 4000 ? resolve() : setTimeout(wait, 20)); wait(); });
  child.kill();
  assert.equal(replies.get(1).result.serverInfo.name, 'rein');
  assert.match(replies.get(2).result.content[0].text, /\[envios\.md\] Tarifas de envío por ciudad\./);
  assert.match(replies.get(2).result.content[0].text, /aclara los impuestos/);
  assert.equal(replies.get(3).result.content[0].text, 'ok');
  assert.ok(existsSync(join(dir, 'memory.json')));
});
