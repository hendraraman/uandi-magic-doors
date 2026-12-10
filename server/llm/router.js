// The AI router: one call in, one answer out, across several providers, keys and models.
//
// Tries candidates (provider × model × key) in order. Every failure is classified so only the broken part rests:
//   bad key (401/403) → that key, 12 h     out of credit (402) → that key, 6 h
//   rate limit (429)  → that key, until the provider says (Retry-After / reset headers / "try again in …")
//   model gone (404, "decommissioned", "not found") → that model, 24 h
//   server error / timeout / network → that provider+model, 1 min
// Cooldowns are saved to disk so a key that ran out today is not hammered after a restart.
// JSON tasks are parsed and validated; a bad answer gets one "please fix" round, then the next candidate.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { redact } from './vault.js';

const MIN = 60_000, HOUR = 60 * MIN;

export class LlmRouter {
  /** @param {{ providers: () => any[], stateFile?: string, log?: Function, timeoutMs?: number }} o */
  constructor(o) {
    this.o = { timeoutMs: 45_000, maxAttempts: 10, ...o };
    const log = o.log || (() => {});
    this.log = (...a) => log(...a.map(redact));
    this.health = {}; // key -> { until, reason }
    this.stats = {}; // provider id -> { ok, fail, lastOk, lastError, lastModel, ms }
    this.noJsonMode = new Set(); // "provider|model" that rejected response_format
    this.freeCache = null; // OpenRouter free-model discovery
    this.cache = new Map(); // answer cache (task + input hash)
    this.inflight = 0;
    this.waiters = [];
    try { this.health = JSON.parse(fs.readFileSync(o.stateFile, 'utf8')); } catch {}
  }
  saveHealth() {
    if (!this.o.stateFile) return;
    const now = Date.now();
    for (const k of Object.keys(this.health)) if (this.health[k].until < now) delete this.health[k];
    try { fs.writeFileSync(this.o.stateFile, JSON.stringify(this.health)); } catch {}
  }
  rest(key, ms, reason) {
    this.health[key] = { until: Date.now() + ms, reason };
    this.saveHealth();
  }
  resting(key) {
    const h = this.health[key];
    return h && h.until > Date.now() ? h : null;
  }

  // ---------- candidates ----------
  async models(p) {
    const out = [];
    for (const m of p.models) {
      if (m === 'auto:free') out.push(...(await this.freeModels(p)));
      else out.push(m);
    }
    return [...new Set(out)];
  }
  /** OpenRouter: today's free models that can return JSON, best first. Cached 6 h; falls back to the last list. */
  async freeModels(p) {
    if (this.freeCache && this.freeCache.at > Date.now() - 6 * HOUR) return this.freeCache.list;
    try {
      const r = await fetch(`${p.baseUrl}/models`, { signal: AbortSignal.timeout(15_000) });
      const all = (await r.json()).data || [];
      const free = all.filter((m) => m.id.endsWith(':free') && (m.supported_parameters || []).includes('response_format') && (m.context_length || 0) >= 32_000);
      const rank = (id) => { const i = (p.prefer || []).findIndex((x) => id.includes(x)); return i < 0 ? 99 : i; };
      free.sort((a, b) => rank(a.id) - rank(b.id) || (b.context_length || 0) - (a.context_length || 0));
      this.freeCache = { at: Date.now(), list: free.slice(0, 5).map((m) => m.id) };
    } catch (e) {
      this.log('free model list failed', e.message);
      if (!this.freeCache) return [];
    }
    return this.freeCache.list;
  }
  async candidates() {
    const out = [];
    for (const p of this.o.providers()) {
      const models = await this.models(p);
      for (const model of models) {
        if (this.resting(`m|${p.id}|${model}`)) continue;
        p.keys.forEach((k, i) => {
          if (this.resting(`k|${p.id}|${k.key}`) || this.resting(`km|${p.id}|${k.key}|${model}`)) return;
          out.push({ p, model, k, i });
        });
      }
    }
    return out;
  }

  // ---------- one HTTP call ----------
  async post(c, body, signal) {
    const t0 = Date.now();
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${c.k.key}` };
    if (c.p.id === 'openrouter') { headers['HTTP-Referer'] = 'https://uandi.org.in/magic-doors'; headers['X-Title'] = 'U&I Magic Doors'; }
    const r = await fetch(`${c.p.baseUrl}/chat/completions`, {
      method: 'POST', headers, body: JSON.stringify({ ...body, model: c.model }),
      signal: AbortSignal.any([AbortSignal.timeout(this.o.timeoutMs), ...(signal ? [signal] : [])]),
    });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch {}
    if (!r.ok || j?.error) {
      const msg = j?.error?.message || j?.error || text.slice(0, 300) || r.statusText;
      throw Object.assign(new Error(redact(typeof msg === 'string' ? msg : JSON.stringify(msg))), { status: r.status || j?.error?.code, headers: r.headers });
    }
    const content = j?.choices?.[0]?.message?.content ?? '';
    if (!content.trim()) throw Object.assign(new Error('empty answer'), { status: 502 });
    return { content, usage: j.usage || null, ms: Date.now() - t0 };
  }

  /** Decide what to rest after an error. Returns true when the same candidate is worth one more try. */
  classify(c, e) {
    const st = Number(e.status) || 0;
    const msg = String(e.message || '');
    const kKey = `k|${c.p.id}|${c.k.key}`, mKey = `m|${c.p.id}|${c.model}`;
    const transient = e.name === 'AbortError' || e.name === 'TimeoutError' || st >= 500 || !st;
    if (transient && !c.retried) { c.retried = true; c.wait = 700 + Math.random() * 600; return true; } // one quick retry
    if (e.name === 'AbortError' || e.name === 'TimeoutError') { this.rest(mKey, MIN, 'timed out'); return false; }
    if (st === 401 || st === 403) { this.rest(kKey, 12 * HOUR, 'key not accepted'); return false; }
    if (st === 402) { this.rest(kKey, 6 * HOUR, 'out of credit'); return false; }
    if (st === 429 && !c.retried && this.retryAfter(e) <= 5_000) { c.retried = true; c.wait = this.retryAfter(e); return true; } // a short "slow down": wait once
    if (st === 429) { this.rest(kKey, this.retryAfter(e), /day|daily|per.day|RPD|TPD/i.test(msg) ? 'daily limit reached' : 'busy (rate limit)'); return false; }
    // an account setting (OpenRouter privacy / data policy) blocks this model for THIS key only
    if (/data policy|guardrail|privacy/i.test(msg)) { this.rest(`km|${c.p.id}|${c.k.key}|${c.model}`, 24 * HOUR, 'blocked by this account privacy settings'); return false; }
    if (/terms acceptance/i.test(msg)) { this.rest(mKey, 24 * HOUR, 'needs terms accepted in the provider console'); return false; }
    if (st === 404 || /decommission|not.found|does not exist|no endpoints/i.test(msg)) { this.rest(mKey, 24 * HOUR, 'model unavailable'); return false; }
    if (st === 400 && /response_format|json_object|json mode|json_schema/i.test(msg)) { this.noJsonMode.add(`${c.p.id}|${c.model}`); return true; }
    if (st === 400 && /context|too long|maximum.*tokens/i.test(msg)) { this.rest(mKey, HOUR, 'input too long'); return false; }
    if (st === 413) { this.rest(mKey, HOUR, 'input too long'); return false; }
    this.rest(mKey, MIN, st ? `error ${st}` : 'network problem');
    return false;
  }
  retryAfter(e) {
    const h = e.headers;
    const ra = Number(h?.get?.('retry-after'));
    if (ra > 0) return Math.min(ra * 1000, 24 * HOUR);
    const reset = h?.get?.('x-ratelimit-reset-requests') || h?.get?.('x-ratelimit-reset');
    const fromText = (s) => {
      if (!s) return 0;
      if (/^\d{10,}$/.test(s)) return Math.max(0, Number(s) * (s.length > 11 ? 1 : 1000) - Date.now());
      let ms = 0;
      for (const [, n, u] of String(s).matchAll(/([\d.]+)\s*(h|m(?!s)|s|ms)/g)) ms += Number(n) * { h: HOUR, m: MIN, s: 1000, ms: 1 }[u];
      return ms;
    };
    const ms = fromText(reset) || fromText((String(e.message).match(/try again in ([\dhms. ]+)/i) || [])[1]);
    return Math.min(Math.max(ms || 20_000, 5_000), 24 * HOUR);
  }

  // ---------- public ----------
  async slot() {
    if (this.inflight < 2) { this.inflight++; return; }
    await new Promise((r) => this.waiters.push(r));
    this.inflight++;
  }
  release() { this.inflight--; this.waiters.shift()?.(); }

  /**
   * Chat with fallback. messages: OpenAI format. opts: { json, validate(value) -> {ok, value, errors}, temperature,
   * maxTokens, cacheKey, noCache, signal }. Returns { content | value, provider, model, ms, attempts }.
   */
  async chat(messages, opts = {}) {
    const ck = opts.cacheKey && crypto.createHash('sha1').update(opts.cacheKey).digest('hex');
    if (ck && !opts.noCache && this.cache.has(ck)) return { ...this.cache.get(ck), cached: true };
    const list = await this.candidates();
    if (!list.length) throw Object.assign(new Error(this.o.providers().length ? 'Every AI key is resting right now (daily limits or errors). Try again later.' : 'No AI provider is set up on this laptop.'), { status: 503, code: 'AI_UNAVAILABLE' });
    const attempts = [];
    await this.slot();
    try {
      for (const c of list.slice(0, this.o.maxAttempts)) {
        if (this.resting(`k|${c.p.id}|${c.k.key}`) || this.resting(`m|${c.p.id}|${c.model}`)) continue;
        let msgs = messages;
        for (let round = 0; round < 3; round++) {
          const body = { messages: msgs, temperature: opts.temperature ?? 0.6, max_tokens: opts.maxTokens ?? 1800 };
          if (opts.json && !this.noJsonMode.has(`${c.p.id}|${c.model}`)) body.response_format = { type: 'json_object' };
          let r;
          try {
            r = await this.post(c, body, opts.signal);
          } catch (e) {
            const again = this.classify(c, e);
            attempts.push({ provider: c.p.id, model: c.model, key: c.k.label, error: e.message.slice(0, 160), status: e.status || null });
            this.note(c.p.id, false, e.message, c.model);
            this.log('ai fail', c.p.id, c.model, e.status, e.message.slice(0, 160));
            if (again && round === 0) {
              if (c.wait) { await new Promise((r) => setTimeout(r, c.wait)); c.wait = 0; }
              continue;
            }
            break;
          }
          if (!opts.json) return this.done(ck, { content: r.content, provider: c.p.name, model: c.model, ms: r.ms, attempts }, c);
          const parsed = parseJson(r.content);
          const v = parsed.ok ? (opts.validate ? opts.validate(parsed.value) : { ok: true, value: parsed.value }) : { ok: false, errors: [parsed.error] };
          if (v.ok) return this.done(ck, { value: v.value, provider: c.p.name, model: c.model, ms: r.ms, attempts, warnings: v.warnings || [] }, c);
          attempts.push({ provider: c.p.id, model: c.model, key: c.k.label, error: 'answer did not fit: ' + v.errors.slice(0, 3).join('; ') });
          if (round >= 1) break; // one repair round per candidate
          msgs = [...messages, { role: 'assistant', content: r.content.slice(0, 6000) }, { role: 'user', content: `That answer could not be used: ${v.errors.slice(0, 5).join('; ')}. Reply again with ONLY the corrected JSON object.` }];
        }
      }
    } finally {
      this.release();
    }
    throw Object.assign(new Error('The AI helpers could not answer just now. ' + (attempts.at(-1)?.error || '')), { status: 503, code: 'AI_FAILED', attempts });
  }
  done(ck, res, c) {
    this.note(c.p.id, true, null, c.model, res.ms);
    if (ck) {
      this.cache.set(ck, res);
      if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value);
    }
    return res;
  }
  note(pid, ok, error, model, ms) {
    const s = (this.stats[pid] ||= { ok: 0, fail: 0 });
    if (ok) { s.ok++; s.lastOk = Date.now(); s.lastModel = model; s.ms = ms; } else { s.fail++; s.lastError = String(error).slice(0, 200); s.lastErrorAt = Date.now(); }
  }
  /** For the Teacher Hub: every provider, key and resting model, without revealing keys. */
  async status() {
    const out = [];
    for (const p of this.o.providers()) {
      out.push({
        id: p.id, name: p.name,
        keys: p.keys.map((k) => ({ label: k.label, source: k.source, resting: this.resting(`k|${p.id}|${k.key}`) })),
        models: (await this.models(p).catch(() => p.models)).map((m) => ({ id: m, resting: this.resting(`m|${p.id}|${m}`) })),
        stats: this.stats[p.id] || { ok: 0, fail: 0 },
      });
    }
    return out;
  }
  resetHealth() { this.health = {}; this.saveHealth(); }
}

/** Pull a JSON object out of a model's answer (tolerates code fences and chatter around it). */
export function parseJson(text) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  // drop reasoning blocks some open models print first
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return { ok: false, error: 'no JSON object found' };
  try { return { ok: true, value: JSON.parse(t.slice(a, b + 1)) }; } catch (e) { return { ok: false, error: 'invalid JSON: ' + e.message }; }
}
