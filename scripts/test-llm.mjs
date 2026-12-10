// Offline test of the AI router's fallbacks against a fake OpenAI-compatible server. node scripts/test-llm.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { LlmRouter, parseJson } from '../server/llm/router.js';
import { runTask } from '../server/llm/tasks.js';
import { resolve, obfuscate, deobfuscate } from '../server/llm/config.js';

const calls = [];
const words = (n) => ({ title: 'Kitchen words', words: Array.from({ length: n }, (_, i) => ({ text: ['spatula', 'saucepan', 'colander', 'kettle', 'whisk', 'ladle', 'grater', 'cutlery', 'crockery', 'oven'][i % 10] + (i >= 10 ? i : ''), hint: 'a kitchen thing', why: 'useful' })) });
const srv = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const body = JSON.parse(b || '{}');
    const key = (req.headers.authorization || '').slice(7);
    const prov = req.url.split('/')[1];
    calls.push(`${prov}:${key}:${body.model}`);
    const reply = (code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
    const ok = (content) => reply(200, { choices: [{ message: { content } }], usage: { total_tokens: 10 } });
    if (prov === 'a' && key === 'key-a1-xxxxxxxxxxxxxxxxxxxx') return reply(429, { error: { message: 'Rate limit reached for requests per day (RPD). Please try again in 7h12m3s.' } });
    if (prov === 'a' && key === 'key-a2-xxxxxxxxxxxxxxxxxxxx') return reply(401, { error: { message: 'Invalid API Key' } });
    if (prov === 'b' && body.model === 'old-model') return reply(404, { error: { message: 'The model old-model has been decommissioned' } });
    if (prov === 'b' && body.model === 'sloppy') {
      const repaired = body.messages.some((m) => m.role === 'user' && m.content.startsWith('That answer could not be used'));
      return repaired ? ok('```json\n' + JSON.stringify(words(10)) + '\n```') : ok('Sure! Here are some words: kettle, whisk');
    }
    ok(JSON.stringify(words(10)));
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-test-'));

const shipped = { providers: [
  { id: 'a', baseUrl: base + '/a', keys: ['key-a1-xxxxxxxxxxxxxxxxxxxx', obfuscate('key-a2-xxxxxxxxxxxxxxxxxxxx')], models: ['fast-model'] },
  { id: 'b', baseUrl: base + '/b', keys: ['key-b1-xxxxxxxxxxxxxxxxxxxx'], models: ['old-model', 'sloppy', 'good'] },
] };
assert.equal(deobfuscate(obfuscate('hello-key')), 'hello-key');
const providers = () => resolve(shipped, null);
let router = new LlmRouter({ providers, stateFile: path.join(tmp, 'h.json') });

// 1) a1 daily limit → a2 bad key → b old-model retired → b sloppy repaired on 2nd round
const r = await runTask(router, 'words.suggest', { topic: 'In the kitchen', level: 'beginner', count: 10 });
console.log('answer from', r.provider, r.model, '| attempts:', r.attempts.map((a) => `${a.provider}/${a.model}: ${a.error.slice(0, 50)}`).join(' → '));
assert.equal(r.model, 'sloppy');
assert.equal(r.value.words.length, 10);
assert.ok(router.resting('k|a|key-a1-xxxxxxxxxxxxxxxxxxxx').until > Date.now() + 7 * 3600e3 - 60e3, 'daily limit rests ~7h');
assert.equal(router.resting('k|a|key-a2-xxxxxxxxxxxxxxxxxxxx').reason, 'key not accepted');
assert.equal(router.resting('m|b|old-model').reason, 'model unavailable');

// 2) cooldowns persist across a restart: the resting keys/models are not called again
calls.length = 0;
router = new LlmRouter({ providers, stateFile: path.join(tmp, 'h.json') });
const r2 = await runTask(router, 'words.suggest', { topic: 'Weather', level: 'beginner', count: 10 });
console.log('after restart, calls made:', calls.join(', '));
assert.ok(!calls.some((c) => c.startsWith('a:') || c.includes('old-model')), 'resting keys/models skipped after restart');
assert.equal(r2.value.words.length, 10);

// 3) cache: the same request does not call out again; noCache does
calls.length = 0;
await runTask(router, 'words.suggest', { topic: 'Weather', level: 'beginner', count: 10 });
assert.equal(calls.length, 0, 'served from cache');
await runTask(router, 'words.suggest', { topic: 'Weather', level: 'beginner', count: 10 }, { noCache: true });
assert.ok(calls.length >= 1, 'noCache calls again');

// 4) validation: avoid list respected, junk dropped
const v = (await import('../server/llm/tasks.js')).TASKS['words.suggest'];
const x = v.input({ topic: 't', count: 5, avoid: ['kettle'] });
const out = v.validate({ words: [{ text: 'kettle' }, { text: 'whisk!!' }, { text: '<script>' }, { text: 'a very long phrase of many words' }, { text: 'ladle' }, { text: 'oven' }, { text: 'grater' }] }, x);
assert.ok(out.ok);
assert.deepEqual(out.value.words.map((w) => w.text), ['whisk', 'script', 'ladle', 'oven', 'grater']);
assert.equal(parseJson('<think>hmm</think> {"a":1}').value.a, 1);

// 5) nothing configured → a clear error, not a crash
const empty = new LlmRouter({ providers: () => [] });
await assert.rejects(() => empty.chat([{ role: 'user', content: 'hi' }]), /No AI provider/);

srv.close();
console.log('ALL AI ROUTER TESTS PASSED');

// every built-in provider has at least 3 fallback models, even when free-model discovery is offline
{
  const { KNOWN } = await import('../server/llm/config.js');
  const r = new LlmRouter({ providers: () => [] });
  r.freeCache = { at: Date.now(), list: [] }; // discovery found nothing
  for (const [id, k] of Object.entries(KNOWN)) {
    const models = await r.models({ ...k, id });
    console.log(`${id}: ${models.length} models even offline → ${models.join(', ')}`);
    assert.ok(models.length >= 3, `${id} needs 3+ fallback models`);
  }
  console.log('FALLBACK DEPTH OK');
}
