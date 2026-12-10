// The "ears that write words": one place to choose which speech-to-text model the game uses.
//
//   UANDI_ASR=<name> node server/index.js        (names below; default whisper-base)
//
// Every model is wrapped to the same shape: async (Float32Array 16 kHz) => { text }.
// This is only the "I heard…" witness; the pronunciation score comes from Pronunciada (ZIPA), not from here.
//
// DEV NOTE: the sherpa-onnx models run through the sherpa-onnx-node package and model folders from the
// benchmark project. Whichever wins gets copied into models/ and added to package.json before the exe is built.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const BENCH = process.env.UANDI_BENCH || 'C:/Hendra/develop/asr-bench';
const MODELS2 = path.join(BENCH, 'models2');
const FEYNMAN = path.join(os.homedir(), '.feynman', 'models');
const PHONON = {
  exe: process.env.UANDI_PHONON_EXE || 'C:/Hendra/develop/asr-bench-kids/.venv-phonon/Scripts/fermion.exe',
  port: Number(process.env.UANDI_PHONON_PORT) || 8765,
};

const sherpa = () => createRequire(path.join(BENCH, 'run.mjs'))('sherpa-onnx-node');
function offline(modelConfig) {
  const r = new (sherpa().OfflineRecognizer)({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { numThreads: 4, provider: 'cpu', debug: 0, ...modelConfig },
    decodingMethod: 'greedy_search',
  });
  return async (pcm) => {
    const st = r.createStream();
    st.acceptWaveform({ samples: pcm, sampleRate: 16000 });
    r.decode(st);
    return { text: r.getResult(st).text };
  };
}
const transducer = (dir) => offline({
  transducer: { encoder: path.join(dir, 'encoder.int8.onnx'), decoder: path.join(dir, 'decoder.int8.onnx'), joiner: path.join(dir, 'joiner.int8.onnx') },
  tokens: path.join(dir, 'tokens.txt'), modelType: 'nemo_transducer',
});

function wavBytes(pcm, rate = 16000) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2);
  return b;
}

// Phonon-2 is a Python model: run `fermion serve phonon-2` as a child process and talk to it over localhost.
async function phonon() {
  const url = `http://127.0.0.1:${PHONON.port}`;
  const up = async () => { try { return (await fetch(url + '/v1/models')).ok; } catch { return false; } };
  if (!(await up())) {
    const child = spawn(PHONON.exe, ['serve', 'phonon-2', '--port', String(PHONON.port)], { stdio: 'ignore', windowsHide: true });
    process.on('exit', () => child.kill());
    for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 1000));
    if (!(await up())) throw new Error('Phonon-2 server did not start');
  }
  return async (pcm) => {
    const form = new FormData();
    form.append('file', new Blob([wavBytes(pcm)], { type: 'audio/wav' }), 'a.wav');
    form.append('model', 'phonon-2');
    const r = await fetch(url + '/v1/audio/transcriptions', { method: 'POST', body: form });
    if (!r.ok) throw new Error('Phonon-2: HTTP ' + r.status);
    return { text: String((await r.json()).text || '') };
  };
}


// sherpa-onnx models run in a child process (see asr-worker.mjs for why).
function inChild(model) {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL('./asr-worker.mjs', import.meta.url)), [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    process.on('exit', () => child.kill());
    const waiting = new Map();
    let n = 0;
    child.on('message', (m) => {
      if (m.type === 'ready') return resolve(async (pcm) => new Promise((ok, bad) => { const id = ++n; waiting.set(id, { ok, bad }); child.send({ type: 'decode', id, samples: pcm }); }));
      const w = waiting.get(m.id);
      if (m.type === 'result' && w) { waiting.delete(m.id); w.ok({ text: m.text }); }
      else if (m.type === 'error') { if (w) { waiting.delete(m.id); w.bad(new Error(m.message)); } else reject(new Error(m.message)); }
    });
    child.on('exit', (code) => { const e = new Error('speech worker stopped (code ' + code + ')'); for (const w of waiting.values()) w.bad(e); reject(e); });
    child.send({ type: 'load', model });
  });
}

async function whisper(T, id, dtype) {
  const p = await T.pipeline('automatic-speech-recognition', id, { dtype, device: 'cpu' });
  return async (pcm) => ({ text: (await p(pcm)).text });
}

export const ASR_CHOICES = {
  'whisper-base': { label: 'Whisper base.en (current)', load: (T) => whisper(T, 'onnx-community/whisper-base.en', 'q8') },
  'whisper-small': { label: 'Whisper small.en', load: (T) => whisper(T, 'onnx-community/whisper-small.en', 'q8') },
  'parakeet-v2': { label: 'Parakeet TDT 0.6B v2', load: () => inChild('parakeet-v2') },
  'parakeet-v3': { label: 'Parakeet TDT 0.6B v3', load: () => inChild('parakeet-v3') },
  'parakeet-unified': { label: 'Parakeet unified 0.6B', load: () => inChild('parakeet-unified') },
  'parakeet-110m': { label: 'Parakeet TDT-CTC 110M', load: () => inChild('parakeet-110m') },
  'canary-180m': { label: 'Canary 180M Flash', load: () => inChild('canary-180m') },
  'phonon-2': { label: 'Phonon-2 (164 MB)', load: () => phonon() },
};

let current = ASR_CHOICES[process.env.UANDI_ASR] ? process.env.UANDI_ASR : 'whisper-base';
export const asrName = () => current;
export const setAsrName = (n) => { if (ASR_CHOICES[n]) current = n; };

/** Load the chosen model. `T` is the transformers.js module (only the Whisper choices use it). */
export async function loadAsr(T, name = asrName()) {
  const asr = await ASR_CHOICES[name].load(T);
  console.log(`[asr] ${name}: ${ASR_CHOICES[name].label}`);
  return asr;
}
