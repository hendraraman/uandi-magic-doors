import { env, AutoProcessor, AutoModelForCTC, pipeline } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';
import { phonemize } from 'phonemizer';
env.cacheDir = './models'; env.allowRemoteModels = true;
const t0 = Date.now();
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
const PM = 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';
const proc = await AutoProcessor.from_pretrained(PM);
const model = await AutoModelForCTC.from_pretrained(PM, { dtype: process.argv[2] || 'quantized', device: 'cpu' });
const asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base.en', { dtype: 'q8', device: 'cpu' });
console.log('loaded', Date.now() - t0, 'ms');
const vocab = model.config.id2label || null;
function resample(a, from, to) { const r = from / to, n = Math.floor(a.length / r), o = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * r, j = Math.floor(x), f = x - j; o[i] = (a[j] || 0) * (1 - f) + (a[j + 1] || 0) * f; } return o; }
for (const w of ['butterfly', 'umbrella', 'adventure', 'champion', 'batterfly', 'umbrello', 'water', 'schedule']) {
  const au = await tts.generate(w, { voice: 'bf_emma' });
  const pcm = resample(au.audio, 24000, 16000);
  const t1 = Date.now();
  const inp = await proc(pcm);
  const { logits } = await model(inp);
  const [_, T, V] = logits.dims; const d = logits.data; let ids = [];
  for (let t = 0; t < T; t++) { let b = 0, bv = -1e9; for (let v = 0; v < V; v++) if (d[t * V + v] > bv) { bv = d[t * V + v]; b = v; } ids.push(b); }
  const col = ids.filter((x, i) => x !== ids[i - 1]).filter((x) => x !== 0);
  const ph = proc.tokenizer ? proc.tokenizer.decode(col) : col.join(',');
  const t2 = Date.now();
  const wh = (await asr(pcm)).text;
  const ipa = (await phonemize(w, 'en')).join(' ');
  console.log(w.padEnd(10), '| model:', ph, '| espeak-gb:', ipa, '| whisper:', wh, `| ${t2 - t1}ms / ${Date.now() - t2}ms`);
}
