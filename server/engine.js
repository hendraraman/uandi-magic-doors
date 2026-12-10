// Speech engine, fully offline on the CPU:
//   - Kokoro-82M (the same TTS Feynman uses) with its British voices speaks words and syllables.
//   - Whisper base.en (Feynman's listening model) writes down what it heard, for the "I heard…" line.
//   - Pronunciada (ZIPA + calibrators trained on expert-rated learner speech) judges the word against a British
//     reference: the default judge. Runs as a small local service (server/pron.js).
//   - "Classic": wav2vec2 lv-60 espeak phoneme CTC with hand-set rules. Optional, loaded only when chosen.
import { loadAsr, asrName, setAsrName, ASR_CHOICES } from './asr.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  tokenize, syllabify, respellSyllable, cleanIpa, isVowel, classMap, splitHeard, LEVELS, zipaPhones,
} from './phonetics.js';
import * as pron from './pron.js';
import { engineSettings, levelSettings } from './config.js';

const TTS_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const ASR_MODEL = 'onnx-community/whisper-base.en';
const PH_MODEL = 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';

let T; // transformers module
let tts, asr, ph, phProc, vocab, id2tok, phonemize;
let loading = null;
const state = { ready: false, stage: 'starting', error: null };
export const status = () => ({ ...state, hint: state.error ? explain(state.error) : null });
/** Plain-language cause + fix for an engine start-up error (shown to teachers). */
export function explain(err) {
  const m = String(err || '');
  if (/dlopen|specified module could not be found|cannot run %1|onnxruntime_binding|VCRUNTIME|MSVCP/i.test(m))
    return 'A Windows system file failed to load (Visual C++ runtime). This copy of Magic Doors is older or incomplete: copy the latest version again. If it still happens, send the System check report.';
  if (/ENOSPC|no space/i.test(m)) return 'The disk is full. Free at least 2 GB on this laptop, then restart Magic Doors.';
  if (/ENOMEM|out of memory|bad_alloc|allocation failed/i.test(m)) return 'This laptop ran out of memory. Close other programs (browsers, games) and restart Magic Doors. 4 GB of RAM is the minimum.';
  if (/EPERM|EACCES|access is denied|operation not permitted/i.test(m)) return 'Windows blocked a file (often antivirus or a read-only folder). Move Magic Doors to the Desktop or Documents, or allow it in the antivirus, then restart.';
  if (/ENOENT|no such file/i.test(m)) return 'Some app files are missing. Copy the whole Magic Doors folder (or the .exe) again, then restart.';
  return 'Restart Magic Doors. If it happens again, send the System check report (Teacher → Settings) to whoever set up the app.';
}

export function init(modelsDir, cacheDir) {
  loading ||= (async () => {
    T = await import('@huggingface/transformers');
    T.env.cacheDir = modelsDir;
    T.env.localModelPath = modelsDir;
    T.env.allowRemoteModels = !!process.env.UANDI_ALLOW_DOWNLOAD;
    T.env.allowLocalModels = true;
    audioCache = cacheDir;
    fs.mkdirSync(cacheDir, { recursive: true });
    ({ phonemize } = await import('phonemizer'));
    const { KokoroTTS } = await import('kokoro-js');
    state.stage = 'voice';
    tts = await KokoroTTS.from_pretrained(TTS_MODEL, { dtype: 'fp32', device: 'cpu' });
    modelsRoot = modelsDir;
    state.stage = 'ears';
    const es = engineSettings();
    if (es.judge !== 'classic') await pron.start(es.precision);
    if (es.judge !== 'pronunciada') await ensureClassic();
    state.stage = 'whisper';
    if (process.env.UANDI_ASR && process.env.UANDI_ASR !== 'whisper-base') T.env.allowRemoteModels = true; // small.en may need a first download
    asr = await loadAsr(T);
    // warm up each model once so the first child does not wait
    state.stage = 'warming';
    await tts.generate('Hello.', { voice: 'bf_emma' });
    const quiet = new Float32Array(16000);
    await asr(quiet);
    state.ready = true;
    state.stage = 'ready';
  })().catch((e) => {
    state.error = String(e?.stack || e);
    state.stage = 'error';
    loading = null;
    throw e;
  });
  return loading;
}

let modelsRoot = '';
/** TEST MODE: choose which speech-to-text model writes the "I heard" words, without restarting. */
export const asrState = { switching: null, error: null };
export const asrList = () => ({
  current: asrName(), switching: asrState.switching, error: asrState.error,
  choices: Object.entries(ASR_CHOICES).map(([id, c]) => ({ id, label: c.label })),
});
export async function switchAsr(name) {
  if (!ASR_CHOICES[name]) throw Object.assign(new Error('Unknown model'), { status: 400 });
  if (asrState.switching) throw Object.assign(new Error('Still loading ' + asrState.switching), { status: 409 });
  if (name === asrName()) return asrList();
  asrState.switching = name; asrState.error = null;
  try {
    T.env.allowRemoteModels = true; // small.en may need a first download
    const next = await loadAsr(T, name);
    await next(new Float32Array(16000)); // warm up so the first real try is not slow
    asr = next;
    setAsrName(name);
  } catch (e) {
    asrState.error = String(e?.message || e);
  } finally {
    asrState.switching = null;
  }
  return asrList();
}
let classicLoading = null;
/** The classic phoneme model loads only when a setting (or the Voice check comparison) needs it. */
export function ensureClassic() {
  classicLoading ||= (async () => {
    phProc = await T.AutoProcessor.from_pretrained(PH_MODEL);
    ph = await T.AutoModelForCTC.from_pretrained(PH_MODEL, { dtype: 'q8', device: 'cpu' });
    const v = JSON.parse(fs.readFileSync(path.join(modelsRoot, ...PH_MODEL.split('/'), 'vocab.json'), 'utf8'));
    vocab = new Map(Object.entries(v));
    id2tok = [];
    for (const [k, i] of vocab) id2tok[i] = k;
  })().catch((e) => { classicLoading = null; throw e; });
  return classicLoading;
}

// ---------- one model call at a time, children first ----------
// Two lanes: a child's try (listening) always goes before background work such as preparing voices.
const lanes = { high: [], low: [] };
let busy = false;
function pump() {
  if (busy) return;
  const job = lanes.high.shift() || lanes.low.shift();
  if (!job) return;
  busy = true;
  Promise.resolve().then(job.fn).then(job.ok, job.bad).finally(() => { busy = false; pump(); });
}
const queue = (lane) => (fn) => new Promise((ok, bad) => { lanes[lane].push({ fn, ok, bad }); pump(); });
const serial = queue('high');
const background = queue('low');

// ---------- word info ----------
const infoCache = new Map();
export async function wordInfo(word) {
  const key = word.toLowerCase().trim();
  if (infoCache.has(key)) return infoCache.get(key);
  const gb = (await phonemize(key, 'en')).join(' ');
  const us = (await phonemize(key, 'en-us')).join(' ');
  const toks = tokenize(gb, vocab);
  const syl = syllabify(toks);
  const syllables = syl.map((s, i) => ({
    say: respellSyllable(toks, s, i === 0),
    ipa: s.idx.map((k) => toks[k].p).join(''),
    stress: s.stress,
    idx: s.idx,
  }));
  const info = { word: key, ipa: gb.replace(/\s+/g, ' '), ipaUs: us, syllables };
  infoCache.set(key, info);
  return info;
}

// ---------- speaking ----------
let audioCache = '';
function wav(samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-1, Math.min(1, samples[i])) * 32767, 44 + i * 2);
  return b;
}
/** Speak text (or raw IPA when ipa=true). Returns a WAV buffer; cached on disk. */
export async function speak(text, { voice = 'bf_emma', speed = 1, ipa = false } = {}) {
  await loading;
  text = text.trim();
  const key = crypto.createHash('sha1').update(JSON.stringify([text, voice, speed, ipa, 3])).digest('hex');
  const file = path.join(audioCache, key + '.wav');
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const single = !ipa && /^[\p{L}' -]{1,40}$/u.test(text) && text.split(' ').length <= 3;
  const out = single ? await bestTake(text, voice, speed) : await background(() => gen(text, voice, speed, ipa));
  const buf = wav(out, 24000);
  fs.writeFileSync(file, buf);
  return buf;
}
async function gen(text, voice, speed, ipa = false) {
  let audio;
  if (ipa) {
    const { input_ids } = tts.tokenizer(text, { truncation: true });
    audio = await tts.generate_from_ids(input_ids, { voice, speed });
  } else audio = await tts.generate(text, { voice, speed });
  return trim(audio.audio, audio.sampling_rate);
}
// Kokoro sometimes mumbles a lone short word ("ship" comes out as "shipless"). Make a few takes and keep the one
// the pronunciation judge rates closest to the British target; fall back to Emma if this voice cannot say it well.
export async function bestTake(word, voice, speed) {
  const forms = [word, word + '.', word + '!'];
  let best = null;
  const info = await wordInfo(word);
  const judge = async (a) => {
    const pcm = resample(a, 24000, 16000);
    try {
      // the clearest British take: Pronunciada, strict, British reference only
      const r = await pron.score(normalise(pcm).pcm, { word, gb: zipaPhones(info.ipa), accents: ['gb'], strictness: 0.7, precision: engineSettings().precision });
      return 100 * r.best.prob;
    } catch {
      const F = await features(pcm, word, ['advanced']);
      return F.heardNothing ? 0 : decide(F, word, 'advanced').score;
    }
  };
  const tryVoice = async (v) => {
    for (const f of forms) {
      const a = await background(() => gen(f, v, speed));
      const score = await judge(a);
      if (!best || score > best.score) best = { a, score, v, f };
      if (best.score >= 90) return;
    }
  };
  await tryVoice(voice);
  if (best.score < 72 && voice !== 'bf_emma') await tryVoice('bf_emma');
  return best.a;
}
function trim(a, rate) {
  // remove leading/trailing near-silence, keep a short pad
  let s = 0, e = a.length - 1;
  const th = 0.01;
  while (s < e && Math.abs(a[s]) < th) s++;
  while (e > s && Math.abs(a[e]) < th) e--;
  const pad = Math.round(rate * 0.06);
  return a.slice(Math.max(0, s - pad), Math.min(a.length, e + pad));
}

// ---------- listening ----------
async function runPhones(pcm) {
  const inp = await phProc(pcm);
  const { logits } = await ph(inp);
  const [, Tn, V] = logits.dims;
  const d = logits.data;
  // log-softmax per frame
  const lp = new Float32Array(Tn * V);
  for (let t = 0; t < Tn; t++) {
    let m = -Infinity;
    for (let v = 0; v < V; v++) m = Math.max(m, d[t * V + v]);
    let s = 0;
    for (let v = 0; v < V; v++) s += Math.exp(d[t * V + v] - m);
    const ls = m + Math.log(s);
    for (let v = 0; v < V; v++) lp[t * V + v] = d[t * V + v] - ls;
  }
  return { lp, T: Tn, V };
}

function greedy({ lp, T: Tn, V }) {
  const ids = [];
  for (let t = 0; t < Tn; t++) {
    let b = 0, bv = -Infinity;
    for (let v = 0; v < V; v++) if (lp[t * V + v] > bv) { bv = lp[t * V + v]; b = v; }
    ids.push(b);
  }
  const out = [];
  ids.forEach((x, i) => { if (x !== ids[i - 1] && x > 3) out.push(id2tok[x]); });
  return out;
}

const lse = (a, b) => (a === -Infinity ? b : b === -Infinity ? a : Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b))));

/** Viterbi CTC alignment of target classes. Returns, per target token, its best frame posterior share. */
function align({ lp, T: Tn, V }, classes) {
  const L = classes.length;
  const S = 2 * L + 1; // blank, c1, blank, c2, ...
  const emit = (t, s) => {
    if (s % 2 === 0) return lp[t * V + 0];
    let v = -Infinity;
    for (const id of classes[(s - 1) >> 1]) v = lse(v, lp[t * V + id]);
    return v;
  };
  const NEG = -1e30;
  let prev = new Float64Array(S).fill(NEG);
  const back = [];
  prev[0] = emit(0, 0);
  if (S > 1) prev[1] = emit(0, 1);
  back.push(new Int16Array(S).fill(-1));
  for (let t = 1; t < Tn; t++) {
    const cur = new Float64Array(S).fill(NEG);
    const bk = new Int16Array(S);
    for (let s = 0; s < S; s++) {
      let best = prev[s], from = s;
      if (s > 0 && prev[s - 1] > best) { best = prev[s - 1]; from = s - 1; }
      if (s > 1 && s % 2 === 1 && !sameClass(classes, s) && prev[s - 2] > best) { best = prev[s - 2]; from = s - 2; }
      cur[s] = best + emit(t, s);
      bk[s] = from;
    }
    back.push(bk);
    prev = cur;
  }
  let s = S - 1;
  if (S > 1 && prev[S - 2] > prev[S - 1]) s = S - 2;
  const total = prev[s];
  const frames = Array.from({ length: L }, () => []);
  for (let t = Tn - 1; t >= 0; t--) {
    if (s % 2 === 1) frames[(s - 1) >> 1].push(t);
    if (t > 0) s = back[t][s];
  }
  // per-token goodness: best over its frames of P(class) / P(any non-blank)
  const good = frames.map((fr, i) => {
    let best = 0;
    for (const t of fr) {
      let pc = 0, pnb = 0;
      for (const id of classes[i]) pc += Math.exp(lp[t * V + id]);
      const pb = Math.exp(lp[t * V + 0]);
      pnb = Math.max(1e-6, 1 - pb);
      best = Math.max(best, Math.min(1, pc / pnb));
    }
    return best;
  });
  return { good, total, frames };
}
function sameClass(classes, s) {
  const a = classes[(s - 1) >> 1], b = classes[(s - 3) >> 1];
  return a && b && a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Edit alignment of heard phones against the target. Counts substitutions, deletions and insertions, telling
 * insertions at the very start/end (often breath or noise) apart from ones inside the word. */
function editOps(target, heard, cls) {
  const n = target.length, m = heard.length;
  const same = (i, j) => cls[i].includes(vocab.get(heard[j]) ?? -1);
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (same(i - 1, j - 1) ? 0 : 1));
  let i = n, j = m;
  const bad = new Array(n).fill(0);
  let subs = 0, dels = 0, insMid = 0, insEdge = 0;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + (same(i - 1, j - 1) ? 0 : 1)) {
      if (!same(i - 1, j - 1)) { subs++; bad[i - 1] = 1; }
      i--; j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) { dels++; bad[i - 1] = 1; i--; }
    else { if (i === 0 || i === n) insEdge++; else { insMid++; bad[Math.min(i, n - 1)] = Math.max(bad[Math.min(i, n - 1)], 0.5); } j--; }
  }
  return { n, subs, dels, insMid, insEdge, bad };
}

function rms(pcm) {
  let s = 0;
  for (const x of pcm) s += x * x;
  return Math.sqrt(s / Math.max(1, pcm.length));
}
function normalise(pcm) {
  // trim silence and normalise loudness so quiet mics still score fairly
  const win = 320;
  const e = [];
  for (let i = 0; i < pcm.length; i += win) {
    let s = 0;
    for (let k = i; k < Math.min(pcm.length, i + win); k++) s += pcm[k] * pcm[k];
    e.push(Math.sqrt(s / win));
  }
  const peak = Math.max(...e, 1e-6);
  const th = Math.max(0.006, peak * 0.08);
  let a = e.findIndex((x) => x > th), b = e.length - 1 - [...e].reverse().findIndex((x) => x > th);
  if (a < 0) return { pcm, voiced: 0 };
  a = Math.max(0, a - 8); b = Math.min(e.length - 1, b + 8);
  const cut = pcm.slice(a * win, (b + 1) * win);
  let mx = 0;
  for (const x of cut) mx = Math.max(mx, Math.abs(x));
  const g = mx > 0 ? Math.min(20, 0.7 / mx) : 1;
  const out = new Float32Array(cut.length);
  for (let i = 0; i < cut.length; i++) out[i] = cut[i] * g;
  // pad 150 ms of silence each side: the CTC model likes a little room
  const pad = new Float32Array(2400);
  const full = new Float32Array(out.length + 4800);
  full.set(pad, 0); full.set(out, 2400);
  return { pcm: full, voiced: (b - a + 1) * win / 16000, peak: mx };
}

const norm = (s) => s.toLowerCase().replace(/[^a-z' ]/g, '').trim();

// Scoring weights, tuned on the calibration set (scripts/calibrate.mjs). See combine().
export const TUNE = { a: 0.55, p: 1.6, edge: 0.3, bonus: 4, penalty: 14, pass: { beginner: 62, intermediate: 72, advanced: 80 } };

/** Pure scoring of one variant's features (no models): used live and by the offline tuner. */
export function combine(f, t = TUNE) {
  const errors = f.subs + f.dels + f.insMid + t.edge * f.insEdge;
  const accN = Math.max(0, 1 - errors / Math.max(f.n, 3));
  return 100 * (t.a * f.gop + (1 - t.a) * f.worst) * Math.pow(accN, t.p);
}

/** Model features for a recording, for one or more levels. */
export async function features(raw, word, levels = ['intermediate']) {
  await ensureClassic();
  const info = await wordInfo(word);
  const { pcm, voiced, peak } = normalise(raw);
  if (!voiced || voiced < 0.15 || (peak ?? 0) < 0.008) return { heardNothing: true, info };
  return serial(async () => {
    const out = await runPhones(pcm);
    const heard = greedy(out).flatMap(splitHeard);
    const per = {};
    for (const level of levels) {
      const L = LEVELS[level] || LEVELS.intermediate;
      const cm = classMap(level, vocab);
      per[level] = [];
      for (const lang of L.variants) {
        const ipa = lang === 'en' ? info.ipa : info.ipaUs;
        const toks = tokenize(ipa, vocab);
        if (!toks.length) continue;
        const classes = toks.map((x) => cm(x.p));
        const { good } = align(out, classes);
        const ops = editOps(toks.map((x) => x.p), heard, classes);
        // a sound the free decode got wrong counts as weak even if the forced alignment was kind to it
        const goodAdj = good.map((g, k) => (ops.bad[k] ? Math.min(g, 1 - 0.6 * ops.bad[k]) : g));
        per[level].push({ lang, good: goodAdj, gop: goodAdj.reduce((a, b) => a + b, 0) / goodAdj.length, worst: Math.min(...goodAdj), ...ops, bad: undefined });
      }
    }
    let text = '';
    try { text = (await asr(pcm)).text.trim(); } catch {}
    return { info, per, text, heard: heard.join('') };
  });
}

/** Whisper's verdict: 1 = wrote the target word, -1 = wrote a clearly different word, 0 = unsure. */
export function whisperVote(text, word) {
  const said = norm(text).replace(/\s+/g, '');
  const target = norm(word).replace(/\s+/g, '');
  if (!said) return 0;
  if (said === target || said === target + 's' && target.length > 5) return 1;
  // digits for number words, homophone-ish spellings: be lenient when the spelling is close
  if (lev(said, target) <= Math.max(1, Math.floor(target.length / 6))) return 0;
  return -1;
}

export function decide(F, word, level, helped = false, t = TUNE) {
  const vars = F.per[level] || [];
  let best = null;
  for (const v of vars) {
    const s = combine(v, t);
    if (!best || s > best.s) best = { ...v, s };
  }
  const vote = whisperVote(F.text, word);
  let score = (best?.s ?? 0) + (vote > 0 ? t.bonus : vote < 0 ? -t.penalty : 0);
  score = Math.round(Math.max(0, Math.min(100, score)));
  const pass = t.pass[level] - (helped ? 5 : 0);
  return { score, pass, passed: score >= pass, best, vote };
}

/** Map a list of per-sound probabilities onto the British syllables (index-aligned when the counts match). */
function syllableScores(info, probs) {
  const total = info.syllables.reduce((a, s) => a + s.idx.length, 0);
  let at = 0;
  return info.syllables.map((s) => {
    let sl;
    if (probs.length === total) sl = s.idx.map((k) => probs[k]);
    else {
      const n = probs.length;
      const from = Math.floor((at / total) * n), to = Math.max(from + 1, Math.round(((at + s.idx.length) / total) * n));
      sl = probs.slice(from, to);
    }
    at += s.idx.length;
    return { say: s.say, ipa: s.ipa, stress: s.stress, score: Math.round(100 * Math.min(...(sl.length ? sl : [1]))) };
  });
}

/** Pronunciada's verdict for one level's settings. */
async function judgePron(pcm, info, word, L, es, contrast = null) {
  const q = { word, gb: zipaPhones(info.ipa), accents: L.accents === 'gb' ? ['gb'] : ['gb', 'us'], strictness: L.strictness, precision: es.precision };
  if (contrast) { q.contrast = contrast; q.contrastGb = zipaPhones((await wordInfo(contrast)).ipa); }
  const r = await pron.score(pcm, q);
  const b = r.best;
  // twin doors: judge only the sound(s) where the twins differ, on both references (whole-word scores are too
  // forgiving to tell ship from sheep); diff > 0 means it sounded more like the target than like the twin
  let diff = null;
  if (r.contrast?.phones?.length && b.phones?.length) {
    const tp = b.phones, cp = r.contrast.phones;
    const at = [];
    if (tp.length === cp.length) tp.forEach((p, i) => { if (p.ipa !== cp[i].ipa) at.push([i, i]); });
    else {
      // different lengths: compare the stretch between the shared start and the shared end
      let s = 0; while (s < tp.length && s < cp.length && tp[s].ipa === cp[s].ipa) s++;
      let e = 0; while (e < tp.length - s && e < cp.length - s && tp[tp.length - 1 - e].ipa === cp[cp.length - 1 - e].ipa) e++;
      for (let i = s; i < tp.length - e; i++) at.push([i, Math.min(cp.length - 1, s + (i - s))]);
      if (!at.length && s < cp.length - e) at.push([Math.min(tp.length - 1, s), s]);
    }
    if (at.length) {
      // raw evidence (log-likelihood vs the best other sound), not the forgiving calibrated score: > 0 means the
      // differing sound matched the target's sound better than the twin's
      const t = at.reduce((a, [i]) => a + (tp[i].llr ?? 0), 0) / at.length;
      const c = at.reduce((a, [, j]) => a + (cp[j].llr ?? 0), 0) / at.length;
      diff = { evidence: +(t - c).toFixed(2), sounds: at.map(([i, j]) => `${tp[i].ipa}/${cp[j].ipa}`) };
    }
  }
  return { score: 100 * b.prob, phones: b.phones, accent: b.accent, contrast: r.contrast ? 100 * r.contrast.prob : null, diff, raw: r };
}

/** The classic rule-based verdict (wav2vec2 phonemes). */
async function judgeClassic(pcm, word, level, es) {
  const F = await features(pcm, word, [level]);
  if (F.heardNothing) return { score: 0, heardNothing: true };
  const t = { ...TUNE, bonus: 0, penalty: 0, pass: es.classicPass };
  const d = decide({ ...F, text: '' }, word, level, false, t);
  return { score: d.score, pass: es.classicPass[level], good: d.best?.good || [], variant: d.best?.lang };
}

/**
 * Judge a recording of one word, following the teacher's settings.
 * @param {Float32Array} raw 16 kHz mono
 * @param {string} word
 * @param {{level?: string, helped?: boolean, settings?: object}} opts
 */
export async function assess(raw, word, { level = 'intermediate', helped = false, settings, contrast = null } = {}) {
  const es = engineSettings(settings);
  const L = levelSettings(level, settings);
  const info = await wordInfo(word);
  const { pcm, voiced, peak } = normalise(raw);
  if (!voiced || voiced < 0.15 || (peak ?? 0) < 0.008) return { heardNothing: true, score: 0, passed: false, info };
  const verdicts = {};
  let score, pass, syll;
  const ease = helped ? es.helpEase : 0;
  if (es.judge !== 'classic') {
    const v = await judgePron(pcm, info, word, L, es, contrast);
    verdicts.pronunciada = { score: Math.round(v.score), pass: L.pass, accent: v.accent, contrast: v.contrast == null ? null : Math.round(v.contrast), diff: v.diff, phones: v.phones.map((p) => ({ ipa: p.ipa, prob: +p.prob.toFixed(3), heard: p.heard })) };
    syll = syllableScores(info, v.phones.map((p) => p.prob));
  }
  if (es.judge !== 'pronunciada') {
    const c = await judgeClassic(raw, word, level, es);
    verdicts.classic = { score: c.score, pass: c.pass };
    if (!syll && c.good) syll = syllableScores(info, c.good);
  }
  // one number for the child: the judge's score against its pass mark; "both" = the weaker of the two, each
  // measured against its own pass mark and shown on the pronunciada scale
  if (es.judge === 'pronunciada') { score = verdicts.pronunciada.score; pass = L.pass; }
  else if (es.judge === 'classic') { score = verdicts.classic.score; pass = verdicts.classic.pass; }
  else {
    const margin = Math.min(verdicts.pronunciada.score - L.pass, verdicts.classic.score - verdicts.classic.pass);
    pass = L.pass;
    score = Math.max(0, Math.min(100, Math.round(L.pass + margin)));
  }
  pass = Math.max(5, pass - ease);
  let text = '';
  let vote = 0;
  if (es.whisper !== 'off') {
    try { text = await serial(async () => (await asr(pcm)).text.trim()); } catch {}
    vote = whisperVote(text, word);
    if (es.whisper === 'vote' && vote < 0 && L.whisperWeight > 0) {
      // Whisper is a witness, not the judge. At full weight (advanced) it always counts; below that it only
      // breaks a tie, i.e. when the sounds were borderline anyway. A clear pass stays a pass.
      const borderline = score < pass + 10;
      if (L.whisperWeight >= 1 || borderline) score = Math.max(0, score - Math.round(es.whisperPenalty * L.whisperWeight));
    }
  }
  // twin doors: the recording must sound clearly more like this word than like its twin
  let soundedLike = null, unclearTwin = false;
  const d = verdicts.pronunciada?.diff;
  if (contrast && d) {
    const heardTwin = norm(text).replace(/\s+/g, '') === norm(contrast).replace(/\s+/g, '');
    // the differing sound must be clearly the target's (evidence >= margin); clearly the twin's -> "sounded like"
    const margin = es.twinMargin / 10;
    if (d.evidence < margin || heardTwin) {
      score = Math.min(score, pass - 1);
      if (d.evidence <= -margin || heardTwin) soundedLike = contrast;
      else unclearTwin = true;
    }
  }
  score = Math.round(Math.max(0, Math.min(100, score)));
  syll ||= info.syllables.map((s) => ({ say: s.say, ipa: s.ipa, stress: s.stress, score: 100 }));
  const weakest = syll.reduce((a, b) => (b.score < a.score ? b : a), syll[0]);
  return {
    score, pass, passed: score >= pass, text, syllables: syll, soundedLike, unclearTwin,
    asr: process.env.UANDI_ASR_DEBUG ? asrName() : undefined,
    weakest: weakest && weakest.score < 60 ? weakest : null,
    detail: { judge: es.judge, level, strictness: L.strictness, accents: L.accents, whisper: vote, verdicts },
    info,
  };
}

/** How many sounds apart two words are in British English (1 = a true minimal pair). */
export async function soundDistance(a, b) {
  const x = tokenize((await wordInfo(a)).ipa).map((t) => t.p), y = tokenize((await wordInfo(b)).ipa).map((t) => t.p);
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length];
}

/** A whole sentence: every word is scored; the weakest words are lit up for the student. Always Pronunciada. */
export async function assessSentence(raw, sentence, { level = 'intermediate', helped = false, settings } = {}) {
  const es = engineSettings(settings);
  const L = levelSettings(level, settings);
  const words = sentence.match(/[\p{L}']+/gu) || [];
  const { pcm, voiced, peak } = normalise(raw);
  if (!voiced || voiced < 0.3 || (peak ?? 0) < 0.008) return { heardNothing: true, score: 0, passed: false };
  const gbMap = {};
  for (const w of new Set(words.map((x) => x.toLowerCase()))) gbMap[w] = zipaPhones((await wordInfo(w)).ipa);
  const r = await pron.score(pcm, { word: sentence, gbMap, accents: L.accents === 'gb' ? ['gb'] : ['gb', 'us'], strictness: L.strictness, precision: es.precision });
  const b = r.best;
  const per = (b.words?.length ? b.words : [b]).map((w) => ({ text: w.text, score: Math.round(100 * w.prob), omitted: !!w.omitted }));
  const mean = per.reduce((a, w) => a + w.score, 0) / Math.max(1, per.length);
  let score = 0.5 * 100 * b.prob + 0.5 * mean;
  let pass = Math.max(5, L.pass - (helped ? es.helpEase : 0));
  let text = '';
  let vote = 0;
  if (es.whisper !== 'off') {
    try { text = await serial(async () => (await asr(pcm)).text.trim()); } catch {}
    // share of the sentence's words that Whisper also heard
    const heard = new Set(norm(text).split(/\s+/));
    const overlap = words.filter((w) => heard.has(w.toLowerCase())).length / Math.max(1, words.length);
    vote = overlap >= 0.75 ? 1 : overlap < 0.4 ? -1 : 0;
    if (es.whisper === 'vote' && vote < 0 && score < pass + 10) score -= es.whisperPenalty * (L.whisperWeight ?? 1);
  }
  score = Math.round(Math.max(0, Math.min(100, score)));
  const weakWords = per.filter((w) => w.score < 50).map((w) => w.text);
  return {
    score, pass, passed: score >= pass && per.filter((w) => w.score < 35).length <= Math.floor(per.length / 6),
    text, words: per, weakWords, fluency: b.fluency, completeness: b.completeness,
    detail: { judge: 'pronunciada', level, strictness: L.strictness, accents: L.accents, whisper: vote, sentence: Math.round(100 * b.prob) },
  };
}

/** Every judge at every level, for the Voice check comparison (nothing is decided here). */
export async function assessAll(raw, word, settings) {
  const info = await wordInfo(word);
  const { pcm, voiced, peak } = normalise(raw);
  if (!voiced || voiced < 0.15 || (peak ?? 0) < 0.008) return { heardNothing: true };
  const es = engineSettings(settings);
  const out = { pronunciada: {}, classic: {} };
  for (const level of ['beginner', 'intermediate', 'advanced']) {
    const L = levelSettings(level, settings);
    const r = await pron.score(pcm, { word, gb: zipaPhones(info.ipa), accents: ['gb', 'us'], strictness: L.strictness, precision: es.precision });
    out.pronunciada[level] = Object.fromEntries(r.all.map((x) => [x.accent, Math.round(100 * x.prob)]));
  }
  try {
    const F = await features(raw, word, ['beginner', 'intermediate', 'advanced']);
    for (const level of ['beginner', 'intermediate', 'advanced']) {
      const d = decide({ ...F, text: '' }, word, level, false, { ...TUNE, bonus: 0, penalty: 0 });
      out.classic[level] = d.score;
    }
  } catch (e) { out.classicError = String(e.message || e); }
  let text = '';
  try { text = await serial(async () => (await asr(pcm)).text.trim()); } catch {}
  out.whisper = { text, vote: whisperVote(text, word) };
  return out;
}

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export function resample(a, from, to) {
  if (from === to) return a;
  const r = from / to, n = Math.floor(a.length / r), o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * r, j = Math.floor(x), f = x - j;
    o[i] = (a[j] || 0) * (1 - f) + (a[j + 1] || 0) * f;
  }
  return o;
}
export { isVowel, cleanIpa };
