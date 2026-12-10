// Live check of the whole AI chain. Prints only the last 4 characters of each key.  node scripts/check-keys.mjs
//  1. every key × every model, in JSON mode exactly as the app calls it
//  2. a real "Suggest words" task on each model alone (does its answer pass validation?)
//  3. the full fallback chain end to end
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { readShipped, resolve } from '../server/llm/config.js';
import { LlmRouter } from '../server/llm/router.js';
import { runTask } from '../server/llm/tasks.js';

const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const providers = resolve(readShipped([dir]), null);
const tmp = (n) => path.join(os.tmpdir(), `md-check-${n}-${process.pid}.json`);
const rows = [];
console.log('1) every key × every model (JSON mode)');
for (const p of providers) {
  const models = await new LlmRouter({ providers: () => [] }).models(p);
  for (const model of models)
    for (const k of p.keys) {
      const t = Date.now();
      let status = 0, err = '', ok = false;
      try {
        const r = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${k.key}` },
          body: JSON.stringify({ model, max_tokens: 600, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: 'Reply with JSON only: {"ok": true, "word": "<one British English word>"}' }] }),
          signal: AbortSignal.timeout(60000),
        });
        status = r.status;
        const j = await r.json().catch(() => ({}));
        const c = j.choices?.[0]?.message?.content || '';
        ok = r.ok && /\{[\s\S]*"ok"[\s\S]*\}/.test(c);
        if (!ok) err = String(j.error?.message || (r.ok ? 'answer was not JSON: ' + c.slice(0, 60) : '')).slice(0, 90);
      } catch (e) { err = e.message; }
      rows.push({ p: p.id, model, key: k.key.slice(-4), ok });
      console.log(`  ${ok ? '✅' : '❌'} ${p.id.padEnd(10)} …${k.key.slice(-4)}  ${model.padEnd(42)} ${String(status).padEnd(3)} ${String(Date.now() - t).padStart(5)}ms ${err}`);
    }
}

console.log('\n2) a real word-set task on each model alone');
for (const p of providers) {
  const models = [...new Set(rows.filter((r) => r.p === p.id && r.ok).map((r) => r.model))];
  for (const model of models) {
    const key = p.keys.find((k) => rows.some((r) => r.p === p.id && r.model === model && r.key === k.key.slice(-4) && r.ok));
    const one = [{ ...p, models: [model], keys: [key] }];
    const router = new LlmRouter({ providers: () => one, stateFile: tmp('one') });
    const t = Date.now();
    try {
      const r = await runTask(router, 'words.suggest', { topic: 'Cricket match', level: 'intermediate', count: 6 }, { noCache: true });
      console.log(`  ✅ ${p.id.padEnd(10)} ${model.padEnd(42)} ${((Date.now() - t) / 1000).toFixed(1)}s  ${r.value.words.map((w) => w.text).join(', ')}`);
    } catch (e) {
      console.log(`  ❌ ${p.id.padEnd(10)} ${model.padEnd(42)} ${e.message.slice(0, 100)}`);
    }
    fs.rmSync(tmp('one'), { force: true });
  }
}

console.log('\n3) the full chain, as the app uses it (both tasks)');
const router = new LlmRouter({ providers: () => providers, stateFile: tmp('all') });
let t = Date.now();
const s = await runTask(router, 'words.suggest', { topic: 'Pongal festival', level: 'beginner', count: 8, focus: 'vowels' }, { noCache: true });
console.log(`  ✅ suggest: ${s.provider} · ${s.model} ${((Date.now() - t) / 1000).toFixed(1)}s — ${s.value.words.map((w) => w.text).join(', ')}`);
t = Date.now();
const h = await runTask(router, 'words.hints', { words: ['Wednesday', 'squirrel', 'thorough'], level: 'intermediate' }, { noCache: true });
console.log(`  ✅ hints:   ${h.provider} · ${h.model} ${((Date.now() - t) / 1000).toFixed(1)}s — ${h.value.hints.map((x) => `${x.text}: ${x.hint}`).join(' | ')}`);
fs.rmSync(tmp('all'), { force: true });
const bad = rows.filter((r) => !r.ok);
console.log(`\nSUMMARY: ${rows.length - bad.length}/${rows.length} key×model combinations working.`);
