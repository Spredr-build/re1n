// A compiled store and a memory, kept as JSON files in a folder (.rein by default). One file each, written whole.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyMemory } from './memory.mjs';

export const loadStore = (dir = '.rein') => (existsSync(join(dir, 'store.json')) ? JSON.parse(readFileSync(join(dir, 'store.json'), 'utf8')) : null);
export const saveStore = (store, dir = '.rein') => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'store.json'), JSON.stringify(store)); };
export const loadMemory = (dir = '.rein') => (existsSync(join(dir, 'memory.json')) ? JSON.parse(readFileSync(join(dir, 'memory.json'), 'utf8')) : emptyMemory());
export const saveMemory = (memory, dir = '.rein') => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'memory.json'), JSON.stringify(memory)); };
