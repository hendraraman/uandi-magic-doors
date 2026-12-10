// Which AI providers, keys and models the app may use, in priority order.
//
// Sources, merged (first wins for ordering):
//   1. keys a teacher adds on this laptop (Teacher Hub → Settings → AI helper)   — device only
//   2. llm.json shipped with the app (resources/llm.json, or app/llm.json in development)
//
// llm.json shape (all OpenAI-compatible chat endpoints):
// {
//   "providers": [
//     { "id": "groq", "baseUrl": "https://api.groq.com/openai/v1", "keys": ["…", "…"],
//       "models": ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"] },
//     { "id": "openrouter", "baseUrl": "https://openrouter.ai/api/v1", "keys": ["…"],
//       "models": ["auto:free"], "prefer": ["gemma-4-31b", "nemotron"] }
//   ]
// }
// Keys may be written as "obf:<base64>" (scripts/llm-keys.mjs). That only stops a casual look inside the app
// files; anyone determined can still read a key shipped with an app. Use free-tier keys with no card attached.
import fs from 'node:fs';
import path from 'node:path';
import { readPack } from './vault.js';

export const KNOWN = {
  // Groq (checked 9 Dec 2026). Free plan, 30 req/min and 1,000 req/day EACH: gpt-oss-120b, qwen3.8-27b, gpt-oss-20b.
  // The last two are tried only if the first three are resting; if they are not on the plan they simply get skipped.
  // Verified live on 9 Dec 2026 with the shipped keys. muse-spark-open needs a one-time "accept terms" in the Groq
  // console per account; until then it is skipped automatically.
  groq: { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', models: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'meta-models/muse-spark-open'] },
  // OpenRouter: auto:free = today's free models that return JSON (best first, found at runtime); then pinned free
  // models (so there are always 3+ even if that lookup fails); then OpenRouter's own free router as the last resort.
  // A pinned model that disappears answers 404 and is skipped for 24 h automatically.
  openrouter: {
    name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
    // fastest reliable first (measured): muse-ember ~7 s, openrouter/free ~9 s; nemotron is good but ~45 s
    models: ['meta/muse-ember-1.1:free', 'google/gemma-4-31b-it:free', 'openrouter/free', 'google/gemma-4-26b-a4b-it:free', 'auto:free', 'nvidia/nemotron-3.5-super-vl:free'],
    prefer: ['muse-ember', 'gemma-4-31b', 'gemma-4-26b', 'nemotron-3.5-super', 'flint'],
  },
};
const PAD = 'magic-doors:u&i';

export function deobfuscate(k) {
  if (typeof k !== 'string') return '';
  if (!k.startsWith('obf:')) return k.trim();
  const b = Buffer.from(k.slice(4), 'base64');
  return Buffer.from(b.map((x, i) => x ^ PAD.charCodeAt(i % PAD.length))).toString('utf8');
}
export function obfuscate(k) {
  const b = Buffer.from(k, 'utf8');
  return 'obf:' + Buffer.from(b.map((x, i) => x ^ PAD.charCodeAt(i % PAD.length))).toString('base64');
}

/** Read llm.json from the first place it exists. */
export function readShipped(dirs) {
  const pack = readPack(dirs);
  if (pack) return pack;
  for (const d of dirs.filter(Boolean)) {
    const f = path.join(d, 'llm.json');
    try { return { ...JSON.parse(fs.readFileSync(f, 'utf8')), _file: f }; } catch {}
  }
  return { providers: [] };
}

/**
 * Merge device keys (teacher-entered) with shipped config into one ordered provider list.
 * Each provider: { id, name, baseUrl, keys: [{ key, source, label }], models, prefer }
 */
export function resolve(shipped, device) {
  const byId = new Map();
  const add = (p, source) => {
    if (!p || !p.id) return;
    const base = KNOWN[p.id] || {};
    const cur = byId.get(p.id) || { id: p.id, name: p.name || base.name || p.id, baseUrl: p.baseUrl || base.baseUrl, keys: [], models: p.models || base.models || [], prefer: p.prefer || base.prefer || [] };
    for (const k of p.keys || []) {
      const key = deobfuscate(k);
      if (key && !cur.keys.some((x) => x.key === key)) cur.keys.push({ key, source, label: `${source === 'teacher' ? 'your' : 'built-in'} key …${key.slice(-4)}` });
    }
    if (p.models?.length && source === 'shipped' && !byId.has(p.id)) cur.models = p.models;
    byId.set(p.id, cur);
  };
  for (const p of device?.providers || []) add(p, 'teacher');
  for (const p of shipped?.providers || []) add(p, 'shipped');
  const out = [...byId.values()].filter((p) => p.baseUrl && p.keys.length);
  if (device?.order?.length) out.sort((a, b) => device.order.indexOf(a.id) - device.order.indexOf(b.id));
  return out;
}
