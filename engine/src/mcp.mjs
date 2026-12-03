// Rein as an MCP server over stdio, with no SDK: any agent that speaks MCP (Claude Code, spredr's agents, others) can
// ask for the context of a request, search and read the compiled files, and keep and read memory. JSON-RPC 2.0, one
// message per line. `handle` is exported so the server can be tested without a process.

import { createInterface } from 'node:readline';
import { createRein } from './context.mjs';
import { consolidate, recallSubject, remember } from './memory.mjs';

const TOOLS = [
  { name: 'rein_context', description: 'The context for a request: the pieces of the compiled files most like it, grouped by file with what is known of each, the rules that touch them, and what is true today of the subject if one is given. Call it first.', inputSchema: { type: 'object', properties: { request: { type: 'string' }, subject: { type: 'string' } }, required: ['request'] } },
  { name: 'search_knowledge', description: 'Searches the compiled files and returns the most similar pieces, grouped by file.', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'read_knowledge', description: 'Reads a compiled file by its path, or only the part that contains some words.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, contains: { type: 'string' } }, required: ['path'] } },
  { name: 'rein_remember', description: 'Keeps a note about a subject (a customer, a thread), dated today.', inputSchema: { type: 'object', properties: { subject: { type: 'string' }, note: { type: 'string' } }, required: ['subject', 'note'] } },
  { name: 'rein_memory', description: 'What is true today about a subject, from its notes.', inputSchema: { type: 'object', properties: { subject: { type: 'string' } }, required: ['subject'] } },
];

/** A server over one store and one memory. `ask` (optional) consolidates memory; without it, notes are read with their days. */
export function createServer({ store, memory, ask = null, onMemoryChange = () => {}, name = 'rein', version = '0.1.0' }) {
  // over MCP the client's own prompt holds the instructions, not Rein's prefix: rules are recalled by their text,
  // never by a number the client never saw
  const rein = createRein(store, { rulesByNumber: false });
  const text = (value) => ({ content: [{ type: 'text', text: String(value) }] });
  const calls = {
    async rein_context({ request, subject }) {
      if (subject && ask) await consolidate(memory, subject, { ask, lang: store.lang }).catch(() => null);
      return text(rein.context({ request, subject, memory }).first);
    },
    search_knowledge: ({ query }) => text(rein.context({ request: query }).run('search_knowledge', { query })),
    read_knowledge: (input) => text(rein.context({ request: '' }).run('read_knowledge', input)),
    rein_remember({ subject, note }) { remember(memory, subject, note); onMemoryChange(memory); return text('ok'); },
    async rein_memory({ subject }) {
      if (ask) await consolidate(memory, subject, { ask, lang: store.lang }).catch(() => null);
      return text(recallSubject(memory, subject, store.lang) || '-');
    },
  };
  async function handle(message) {
    const { id, method, params } = message;
    const reply = (result) => (id === undefined ? null : { jsonrpc: '2.0', id, result });
    const fail = (code, msg) => (id === undefined ? null : { jsonrpc: '2.0', id, error: { code, message: msg } });
    if (method === 'initialize') return reply({ protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name, version } });
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: TOOLS });
    if (method === 'tools/call') {
      const call = calls[params?.name];
      if (!call) return fail(-32602, `Unknown tool ${params?.name}`);
      try { return reply(await call(params.arguments ?? {})); } catch (error) { return reply({ ...text(`Error: ${error.message}`), isError: true }); }
    }
    if (method?.startsWith('notifications/')) return null;
    return fail(-32601, `Unknown method ${method}`);
  }
  function serve(input = process.stdin, output = process.stdout) {
    const lines = createInterface({ input });
    lines.on('line', async (line) => {
      if (!line.trim()) return;
      let message;
      try { message = JSON.parse(line); } catch { output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`); return; }
      const answer = await handle(message);
      if (answer) output.write(`${JSON.stringify(answer)}\n`);
    });
  }
  return { handle, serve };
}
