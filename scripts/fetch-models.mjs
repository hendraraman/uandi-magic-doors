// Download the speech models (not kept in git: too big). Same layout the app reads from models/.
//   node scripts/fetch-models.mjs [modelsDir] [--classic] [--python <path to python with pronunciada>]
// Kokoro (Pip's British voice) ~311 MB · Whisper base.en ~76 MB · optional classic judge ~304 MB.
// The Pronunciada judge model (~52 MB) is fetched by Pronunciada itself (with --python, or on first start).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const dir = path.resolve(args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--python') || 'models');
const HF = 'https://huggingface.co';
const MODELS = {
  'onnx-community/Kokoro-82M-v1.0-ONNX': ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx'],
  'onnx-community/whisper-base.en': ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'],
};
if (args.includes('--classic'))
  MODELS['onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX'] = ['config.json', 'preprocessor_config.json', 'special_tokens_map.json', 'tokenizer_config.json', 'vocab.json', 'onnx/model_quantized.onnx'];

async function get(repo, file) {
  const dest = path.join(dir, repo, file);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return 'have';
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(`${HF}/${repo}/resolve/main/${file}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const tmp = dest + '.part';
      fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      fs.renameSync(tmp, dest);
      return `${(fs.statSync(dest).size / 1e6).toFixed(1)} MB`;
    } catch (e) {
      if (attempt >= 3) throw new Error(`${repo}/${file}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

for (const [repo, files] of Object.entries(MODELS))
  for (const f of files) console.log(`${(await get(repo, f)).padStart(9)}  ${repo}/${f}`);

const pi = args.indexOf('--python');
if (pi >= 0) {
  const cache = path.join(dir, 'pronunciada');
  execFileSync(args[pi + 1], ['-c', 'import pronunciada; pronunciada.Scorer("en")'], { stdio: 'inherit', env: { ...process.env, PRONUNCIADA_CACHE: cache } });
  console.log('judge model ready in', cache);
}
console.log('models ready in', dir);
