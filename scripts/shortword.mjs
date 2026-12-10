import { env, pipeline } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';
import { phonemize } from 'phonemizer';
import * as E from '../server/engine.js';
env.cacheDir = './models'; env.allowRemoteModels = false;
await E.init('./models', './.cache/audio2');
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
const asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base.en', { dtype: 'q8', device: 'cpu' });
const forms = {
  plain: (w) => w,
  dot: (w) => w + '.',
  excl: (w) => w + '!',
  ipa: null,
  ipaDot: null,
};
let score = {};
for (const w of ['ship', 'thought', 'water', 'three', 'world', 'squirrel', 'rhythm', 'sheep', 'very']) {
  const ipa = (await phonemize(w, 'en')).join(' ');
  for (const v of ['bf_emma', 'bf_isabella', 'bm_george']) {
    const line = [];
    for (const f of Object.keys(forms)) {
      let a;
      if (f === 'ipa' || f === 'ipaDot') { const { input_ids } = tts.tokenizer(f === 'ipa' ? ipa : ipa + '.', { truncation: true }); a = await tts.generate_from_ids(input_ids, { voice: v }); }
      else a = await tts.generate(forms[f](w), { voice: v });
      const pcm = E.resample(a.audio, 24000, 16000);
      const t = (await asr(pcm)).text.trim().toLowerCase().replace(/[^a-z]/g, '');
      const ok = t === w;
      score[f] = (score[f] || 0) + ok;
      line.push(`${f}:${ok ? '✓' : t}`);
    }
    console.log(w.padEnd(9), v.padEnd(12), line.join('  '));
  }
}
console.log(score);
