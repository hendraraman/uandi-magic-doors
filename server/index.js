// Local server: serves the game UI and a small JSON API around the speech engine and the classroom data.
// Everything stays on this computer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as engine from './engine.js';
import * as pron from './pron.js';
import { engineSettings } from './config.js';
import { Store } from './store.js';
import { createAi, FOCUS } from './llm/index.js';
import { startInbox, EXT } from './inbox.js';
import { LIBRARY, librarySummary, PAIR_BANK } from './lessons.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function start({ port = 0, dataDir, modelsDir, resources = null, webDir = path.join(here, '..', 'web'), log = console.log, logFile = null, appVersion = 'dev' } = {}) {
  const store = new Store(dataDir);
  pron.configure({ appDir: path.join(here, '..'), resources });
  const vcDir = path.join(dataDir, 'voice-check');
  const attemptsDir = path.join(dataDir, 'attempts');
  const saveWav = (file, pcm) => {
    const b = Buffer.alloc(44 + pcm.length * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
    for (let i = 0; i < pcm.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2);
    fs.writeFileSync(file, b);
  };
  // keep the newest ~4,000 recordings (about 250 MB); older ones are removed so the disk never fills up
  let lastPrune = 0;
  const pruneAttempts = () => {
    if (Date.now() - lastPrune < 60_000) return;
    lastPrune = Date.now();
    try {
      const wavs = fs.readdirSync(attemptsDir).filter((f) => f.endsWith('.wav')).sort();
      for (const f of wavs.slice(0, Math.max(0, wavs.length - 4000))) {
        fs.rmSync(path.join(attemptsDir, f), { force: true });
        fs.rmSync(path.join(attemptsDir, f.replace(/\.wav$/, '.json')), { force: true });
      }
    } catch {}
  };
  const readPcm = async (req) => { const raw = await body(req); return Float32Array.from(new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4))); };
  const tokens = new Set();
  // Pre-make the voice for every word in today's set (normal and slow), so no child waits on a first listen.
  const warmQueue = [];
  let warming = false;
  function warmList(list) {
    if (!list) return;
    const v = store.settings().voice;
    for (const w of list.words) warmQueue.push([w.text, v, 1], [w.text, v, 0.72]);
    if (!warming) drain();
  }
  async function drain() {
    warming = true;
    while (warmQueue.length) {
      const [text, voice, speed] = warmQueue.shift();
      try { await engine.wordInfo(text); await engine.speak(text, { voice, speed }); } catch (e) { log('warm failed', text, e?.message); }
    }
    warming = false;
  }
  // start the engine; if it fails (e.g. antivirus briefly locking a file) try once more before giving up
  const bootEngine = (attempt = 1) => engine.init(modelsDir, path.join(dataDir, 'audio-cache')).then(
    () => { log('engine ready', attempt > 1 ? `(attempt ${attempt})` : ''); warmList(store.active()); },
    (e) => { log('ENGINE FAILED', `(attempt ${attempt})`, e, '| hint:', engine.explain(e)); if (attempt < 2) setTimeout(() => bootEngine(attempt + 1), 4000); },
  );
  bootEngine();
  const appDir = path.join(here, '..');
  const ai = createAi({ dataDir, resources, appDir, store, log });
  // class files dropped next to the app (or in "<data>/Class files") are imported by themselves
  const inbox = startInbox({ store, dataDir, extraDirs: [path.dirname(dataDir)], log, onImport: () => engine.status().ready && warmList(store.active()) });
  const fileName = (n) => String(n || 'class').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'class';

  const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
    '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  };
  const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  };
  const body = (req, limit = 8e6) =>
    new Promise((ok, bad) => {
      const parts = [];
      let n = 0;
      req.on('data', (c) => { n += c.length; if (n > limit) { bad(Object.assign(new Error('too big'), { status: 413 })); req.destroy(); } else parts.push(c); });
      req.on('end', () => ok(Buffer.concat(parts)));
      req.on('error', bad);
    });
  const json = async (req) => { const b = await body(req, 2e6); return b.length ? JSON.parse(b.toString('utf8')) : {}; };
  const teacher = (req) => {
    if (!tokens.has(req.headers['x-teacher'])) throw Object.assign(new Error('Teacher PIN needed'), { status: 401 });
  };

  // Public website only (UANDI_PUBLIC=1): fair-use limits. Per DEVICE (a random id each browser keeps), because a
  // whole school often shares one internet address; plus an overall cap that keeps the server responsive.
  const PUBLIC = process.env.UANDI_PUBLIC === '1';
  const LIMITS = { '/api/speak': [120, 1500], '/api/assess': [60, 600], '/api/teacher/login': [10, 200], '/api/teacher/ai/run': [20, 120] };
  const buckets = new Map();
  function allowed(route, who) {
    const lim = LIMITS[route];
    if (!PUBLIC || !lim) return true;
    const minute = Math.floor(Date.now() / 60000);
    const hit = (k, max) => { const b = buckets.get(k); if (!b || b.m !== minute) { buckets.set(k, { m: minute, n: 1 }); return true; } return ++b.n <= max; };
    if (buckets.size > 20000) buckets.clear();
    return hit(`${route}|all`, lim[1]) && hit(`${route}|${who}`, lim[0]);
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    // which class this request is for: the link's class code (website) or this laptop's current class (desktop)
    const code = req.headers['x-class'] || url.searchParams.get('class');
    const S = store.forClass(store.classIdFor(code));
    // a class link that does not exist must never fall back to another class's words
    if (code && p.startsWith('/api/') && !store.classIdFor(code) && p !== '/api/classes' && p !== '/api/status')
      return send(res, 404, { error: 'No such class', code: 'NO_CLASS' });
    try {
      if (!p.startsWith('/api/')) {
        // static files
        let file = path.normalize(path.join(webDir, p === '/' || /^\/c\/[\w-]+\/?$/.test(p) ? 'index.html' : decodeURIComponent(p)));
        if (!file.startsWith(path.normalize(webDir))) return send(res, 403, { error: 'no' });
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
        return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
      }
      const m = req.method;
      const who = String(req.headers['x-client'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 80);
      if (!allowed(p, who)) return send(res, 429, { error: 'Too many tries at once — wait a moment and try again.', code: 'SLOW_DOWN' });
      if (p === '/api/status') return send(res, 200, { ...engine.status(), judge: pron.status() });
      // test mode only (UANDI_ASR_DEBUG): pick the speech-to-text model from the game
      if (p === '/api/asr' && process.env.UANDI_ASR_DEBUG) {
        if (m === 'POST') {
          const { name } = await json(req);
          engine.switchAsr(name).catch(() => {}); // runs in the background; the page polls GET /api/asr
          return send(res, 202, engine.asrList());
        }
        return send(res, 200, engine.asrList());
      }
      if (p === '/api/state' && m === 'GET') return send(res, 200, S.publicState());
      if (p === '/api/classes' && m === 'GET') return send(res, 200, store.data.classes.map((c) => ({ code: c.code, name: c.name })));
      if (p === '/api/notices' && m === 'GET') return send(res, 200, inbox.notices(Number(url.searchParams.get('since')) || 0));
      if (p === '/api/word' && m === 'GET') {
        await waitReady();
        return send(res, 200, await engine.wordInfo(url.searchParams.get('w') || ''));
      }
      if (p === '/api/speak' && m === 'GET') {
        await waitReady();
        const text = url.searchParams.get('text') || '';
        if (text.length > 200) return send(res, 400, { error: 'Text too long' });
        const s = S.settings();
        const wavBuf = await engine.speak(text, {
          voice: url.searchParams.get('voice') || s.voice,
          speed: Math.min(1.4, Math.max(0.5, Number(url.searchParams.get('speed')) || 1)),
          ipa: url.searchParams.get('ipa') === '1',
        });
        return send(res, 200, wavBuf, 'audio/wav', { 'Cache-Control': 'max-age=86400' });
      }
      if (p === '/api/assess' && m === 'POST') {
        await waitReady();
        const pcm = await readPcm(req);
        const word = url.searchParams.get('word') || '';
        const level = url.searchParams.get('level') || S.settings().level;
        const kind = url.searchParams.get('type') || 'word';
        const opts = { level, helped: url.searchParams.get('helped') === '1', settings: S.settings() };
        const r = kind === 'sentence'
          ? await engine.assessSentence(pcm, word, opts)
          : await engine.assess(pcm, word, { ...opts, contrast: url.searchParams.get('contrast') || null });
        if (engineSettings(S.settings()).saveAttempts) {
          try {
            fs.mkdirSync(attemptsDir, { recursive: true });
            const id = `${Date.now()}-${word.replace(/[^a-z]/gi, '')}`;
            saveWav(path.join(attemptsDir, id + '.wav'), pcm);
            fs.writeFileSync(path.join(attemptsDir, id + '.json'), JSON.stringify({ word, kind, contrast: url.searchParams.get('contrast') || null, level, student: url.searchParams.get('student') || '', at: Date.now(), score: r.score, pass: r.pass, passed: r.passed, text: r.text, detail: r.detail, words: r.words }, null, 1));
            pruneAttempts();
          } catch (e) { log('could not save attempt', e.message); }
        }
        return send(res, 200, r);
      }
      // ----- students -----
      if (p === '/api/sessions' && m === 'POST') return send(res, 200, S.startSession(await json(req)));
      const sm = p.match(/^\/api\/sessions\/([\w-]+)\/result$/);
      if (sm && m === 'POST') return send(res, 200, S.addResult(sm[1], await json(req)));
      // ----- teacher -----
      if (p === '/api/teacher/login' && m === 'POST') {
        const { pin } = await json(req);
        if (!S.checkPin(pin)) return send(res, 401, { error: 'That PIN is not right.' });
        const t = crypto.randomUUID();
        tokens.add(t);
        return send(res, 200, { token: t, state: S.teacherState() });
      }
      if (p.startsWith('/api/teacher/')) teacher(req);
      if (p === '/api/teacher/state' && m === 'GET') return send(res, 200, S.teacherState());
      if (p === '/api/teacher/lists' && m === 'POST') {
        const st = S.saveList(await json(req));
        if (engine.status().ready) warmList(st.lists[0]); // the set just saved (lists are newest first)
        return send(res, 200, st);
      }
      const lm = p.match(/^\/api\/teacher\/lists\/([\w-]+)$/);
      if (lm && m === 'DELETE') return send(res, 200, S.deleteList(lm[1]));
      if (lm && m === 'POST' && url.searchParams.get('copy')) return send(res, 200, S.copyList(lm[1]));
      if (p === '/api/teacher/active' && m === 'POST') {
        const st = S.setActive((await json(req)).id);
        if (engine.status().ready) warmList(S.active());
        return send(res, 200, st);
      }
      if (p === '/api/teacher/settings' && m === 'POST') {
        const before = S.settings().voice;
        const beforePrec = engineSettings(S.settings()).precision;
        const st = S.saveSettings(await json(req));
        const es = engineSettings(S.settings());
        if (es.precision !== beforePrec && es.judge !== 'classic') pron.start(es.precision).catch((e) => log('judge restart failed', e.message));
        if (es.judge !== 'pronunciada') engine.ensureClassic().catch((e) => log('classic load failed', e.message));
        if (engine.status().ready && before !== S.settings().voice) warmList(S.active());
        return send(res, 200, st);
      }
      if (p === '/api/teacher/sessions' && m === 'DELETE') return send(res, 200, S.clearSessions());
      if (p === '/api/teacher/diagnostics' && m === 'GET') {
        const os = await import('node:os');
        let logTail = '';
        try { logTail = fs.readFileSync(logFile, 'utf8').split('\n').slice(-40).join('\n'); } catch {}
        let aiSum = null;
        try { const a = await ai.status(); aiSum = a.providers.map((x) => ({ name: x.name, keys: x.keys.length, resting: x.keys.filter((k) => k.resting).length, ok: x.stats.ok, fail: x.stats.fail, lastError: x.stats.lastError || null })); } catch {}
        let freeGb = null;
        try { const st = fs.statfsSync(dataDir); freeGb = +((st.bavail * st.bsize) / 1e9).toFixed(1); } catch {}
        return send(res, 200, {
          app: appVersion, time: new Date().toISOString(),
          os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length,
          ramGb: +(os.totalmem() / 1e9).toFixed(1), freeRamGb: +(os.freemem() / 1e9).toFixed(1), diskFreeGb: freeGb,
          dataDir, logFile, engine: engine.status(), judge: pron.status(), ai: aiSum, logTail,
        });
      }
      // ----- voice check: record real voices, compare every judge, suggest pass marks -----
      if (p === '/api/teacher/voicecheck' && m === 'POST') {
        await waitReady();
        const pcm = await readPcm(req);
        const word = url.searchParams.get('word') || '';
        const rec = { id: `${Date.now()}`, word, said: url.searchParams.get('said') || word, expect: url.searchParams.get('expect') !== '0', who: url.searchParams.get('who') || '', at: Date.now() };
        rec.result = await engine.assessAll(pcm, word, S.settings());
        fs.mkdirSync(vcDir, { recursive: true });
        saveWav(path.join(vcDir, rec.id + '.wav'), pcm);
        fs.writeFileSync(path.join(vcDir, rec.id + '.json'), JSON.stringify(rec, null, 1));
        return send(res, 200, rec);
      }
      if (p === '/api/teacher/voicecheck' && m === 'GET') {
        const list = fs.existsSync(vcDir) ? fs.readdirSync(vcDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(vcDir, f), 'utf8'))) : [];
        return send(res, 200, list.sort((a, b) => a.at - b.at));
      }
      if (p === '/api/teacher/voicecheck' && m === 'DELETE') {
        const id = url.searchParams.get('id');
        if (fs.existsSync(vcDir)) for (const f of fs.readdirSync(vcDir)) if (!id || f.startsWith(id + '.')) fs.unlinkSync(path.join(vcDir, f));
        return send(res, 200, { ok: true });
      }
      const vw = p.match(/^\/api\/teacher\/voicecheck\/(\d+)\.wav$/);
      if (vw && m === 'GET') return send(res, 200, fs.readFileSync(path.join(vcDir, vw[1] + '.wav')), 'audio/wav');
      // ----- classes & class files -----
      if ((p === '/api/teacher/export' || p === '/api/teacher/class/export') && m === 'GET')
        return send(res, 200, JSON.stringify(S.exportClass(), null, 1), 'application/octet-stream', {
          'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName(S.cls.name))}${EXT}"`,
        });
      if ((p === '/api/teacher/import' || p === '/api/teacher/class/import') && m === 'POST') {
        const r = S.importClass(await json(req), { activate: true, source: 'teacher' });
        if (engine.status().ready) warmList(S.active());
        return send(res, 200, r);
      }
      if (p === '/api/teacher/class/new' && m === 'POST') return send(res, 200, S.createClass((await json(req)).name));
      if (p === '/api/teacher/class/switch' && m === 'POST') {
        const st = S.switchClass((await json(req)).id);
        if (engine.status().ready) warmList(S.active());
        return send(res, 200, st);
      }
      if (p === '/api/teacher/class/rename' && m === 'POST') return send(res, 200, S.renameClass((await json(req)).name));
      if (p === '/api/teacher/class' && m === 'DELETE') return send(res, 200, S.deleteClass(url.searchParams.get('id')));
      if (p === '/api/teacher/class/inbox' && m === 'GET') return send(res, 200, { folder: inbox.inbox, appFolder: path.dirname(dataDir) });
      // ----- ready-made lessons -----
      if (p === '/api/teacher/library' && m === 'GET') return send(res, 200, librarySummary());
      if (p === '/api/teacher/library/add' && m === 'POST') {
        const l = LIBRARY.find((x) => x.id === (url.searchParams.get('id') || ''));
        if (!l) return send(res, 404, { error: 'No such lesson' });
        const st = S.saveList({ name: l.name, words: l.items, goal: l.goal });
        if (engine.status().ready) warmList(st.lists[0]);
        return send(res, 200, { ...st, addedId: st.lists[0].id });
      }
      // ----- AI helper (teacher only; never receives student data) -----
      if (p === '/api/teacher/ai/status' && m === 'GET') return send(res, 200, { ...(await ai.status()), focus: FOCUS });
      if (p === '/api/teacher/ai/run' && m === 'POST') {
        if (!ai.enabled()) return send(res, 409, { error: 'The AI helper is switched off in Settings.' });
        const q = await json(req);
        const r = await ai.run(q.task, q.input, { noCache: !!q.noCache });
        // check suggested words against the pronunciation dictionary, so typos and made-up words are flagged
        if (q.task === 'words.suggest' && r.value?.words?.length) {
          try {
            const known = await pron.check(r.value.words.map((w) => w.text));
            r.value.words.forEach((w, i) => (w.known = known[i]));
          } catch {}
        }
        // twin pairs: keep only true minimal pairs (exactly one sound apart, checked here, not trusted to the AI);
        // top up from the hand-checked bank for the chosen sound
        if (q.task === 'lesson.create' && r.value) {
          const want = Math.max(0, Math.min(6, Number(q.input?.pairs ?? 3)));
          const keep = [];
          for (const pr of r.value.pairs || []) if ((await engine.soundDistance(pr.a, pr.b).catch(() => 9)) === 1) keep.push({ ...pr, from: 'ai' });
          const have = new Set(keep.flatMap((x) => [x.a, x.b]).map((x) => x.toLowerCase()));
          for (const [a, b] of PAIR_BANK[q.input?.focus] || PAIR_BANK.any) {
            if (keep.length >= want) break;
            if (!have.has(a) && !have.has(b)) { keep.push({ a, b, from: 'bank' }); have.add(a); have.add(b); }
          }
          r.value.pairs = keep;
          try {
            const known = await pron.check(r.value.words.map((w) => w.text));
            r.value.words.forEach((w, i) => (w.known = known[i]));
          } catch {}
        }
        return send(res, 200, r);
      }
      if (p === '/api/teacher/ai/key' && m === 'POST') { ai.saveKey(await json(req)); return send(res, 200, await ai.status()); }
      if (p === '/api/teacher/ai/enabled' && m === 'POST') { ai.setEnabled((await json(req)).on); return send(res, 200, await ai.status()); }
      if (p === '/api/teacher/ai/test' && m === 'POST') {
        try { const r = await ai.test(); return send(res, 200, { ok: true, provider: r.provider, model: r.model, ms: r.ms }); }
        catch (e) { return send(res, 200, { ok: false, error: e.message, attempts: e.attempts || [] }); }
      }
      if (p === '/api/teacher/words/check' && m === 'POST') {
        const words = ((await json(req)).words || []).slice(0, 60);
        return send(res, 200, { known: await pron.check(words).catch(() => words.map(() => null)) });
      }
      return send(res, 404, { error: 'Unknown route' });
    } catch (e) {
      log(e);
      return send(res, e.status || 500, { error: e.message || String(e) });
    }
  });

  async function waitReady() {
    for (let i = 0; i < 600 && !engine.status().ready; i++) {
      if (engine.status().stage === 'error') throw Object.assign(new Error('ENGINE_FAILED: ' + engine.status().hint), { status: 503, code: 'ENGINE_FAILED' });
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!engine.status().ready) throw Object.assign(new Error('ENGINE_STARTING: Pip is still waking up — try again in a minute.'), { status: 503, code: 'ENGINE_STARTING' });
  }

  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const addr = server.address();
  return { server, port: addr.port, url: `http://127.0.0.1:${addr.port}/`, store };
}

// run directly: node server/index.js
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(here, '..');
  const s = await start({
    port: Number(process.env.PORT) || 5178,
    dataDir: process.env.UANDI_DATA || path.join(root, '.data'),
    modelsDir: path.join(root, 'models'),
  });
  console.log('Magic Doors running at', s.url);
}
