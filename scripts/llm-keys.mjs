// Write llm.json with your keys lightly obfuscated (stops a casual look; NOT real protection).
//   node scripts/llm-keys.mjs groq=gsk_aaa groq=gsk_bbb openrouter=sk-or-v1-ccc
import fs from 'node:fs';
import { KNOWN } from '../server/llm/config.js';
import { seal, open } from '../server/llm/vault.js';
const args = process.argv.slice(2);
if (!args.length) { console.log('usage: node scripts/llm-keys.mjs groq=<key> [groq=<key2>] openrouter=<key> ...'); process.exit(1); }
const by = {};
for (const a of args) {
  const [id, ...rest] = a.split('=');
  if (!KNOWN[id]) { console.error('unknown provider', id, '- use one of', Object.keys(KNOWN).join(', ')); process.exit(1); }
  (by[id] ||= []).push(rest.join('=').trim());
}
const order = ['groq', 'openrouter'].filter((id) => by[id]);
const cfg = { providers: order.map((id) => ({ id, baseUrl: KNOWN[id].baseUrl, keys: by[id], models: KNOWN[id].models, ...(KNOWN[id].prefer ? { prefer: KNOWN[id].prefer } : {}) })) };
const packed = seal(cfg);
fs.writeFileSync(new URL('../ai.pack', import.meta.url), packed);
open(packed); // round-trip check
fs.rmSync(new URL('../llm.json', import.meta.url), { force: true }); // no readable copy left behind
console.log('wrote ai.pack (encrypted) with', args.length, 'key(s):', order.map((id) => `${id} ×${by[id].length}`).join(', '));
