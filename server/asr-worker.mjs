// Runs one sherpa-onnx speech model in its OWN process.
//
// Why a separate process: sherpa-onnx brings its own onnxruntime, and loading it into the same process as
// onnxruntime-node (used by Whisper and Pronunciada) crashes the whole game with a native segfault.
// Messages in:  { type: 'load', model }   { type: 'decode', id, samples: Float32Array }
// Messages out: { type: 'ready' }  { type: 'result', id, text }  { type: 'error', id?, message }
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';

const BENCH = process.env.UANDI_BENCH || 'C:/Hendra/develop/asr-bench';
const MODELS2 = path.join(BENCH, 'models2');
const FEYNMAN = path.join(os.homedir(), '.feynman', 'models');
const sherpa = createRequire(path.join(BENCH, 'run.mjs'))('sherpa-onnx-node');

const offline = (modelConfig) => new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: { numThreads: 4, provider: 'cpu', debug: 0, ...modelConfig },
  decodingMethod: 'greedy_search',
});
const transducer = (dir) => offline({
  transducer: { encoder: path.join(dir, 'encoder.int8.onnx'), decoder: path.join(dir, 'decoder.int8.onnx'), joiner: path.join(dir, 'joiner.int8.onnx') },
  tokens: path.join(dir, 'tokens.txt'), modelType: 'nemo_transducer',
});
const MODELS = {
  'parakeet-v2': () => transducer(path.join(FEYNMAN, 'parakeet-tdt-0.6b-v2-int8')),
  'parakeet-v3': () => transducer(path.join(MODELS2, 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8')),
  'parakeet-unified': () => transducer(path.join(MODELS2, 'sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming')),
  'parakeet-110m': () => {
    const d = path.join(MODELS2, 'sherpa-onnx-nemo-parakeet_tdt_ctc_110m-en-36000-int8');
    return offline({ nemoCtc: { model: path.join(d, 'model.int8.onnx') }, tokens: path.join(d, 'tokens.txt') });
  },
  'canary-180m': () => {
    const d = path.join(MODELS2, 'sherpa-onnx-nemo-canary-180m-flash-en-es-de-fr-int8');
    return offline({ canary: { encoder: path.join(d, 'encoder.int8.onnx'), decoder: path.join(d, 'decoder.int8.onnx'), srcLang: 'en', tgtLang: 'en', usePnc: 0 }, tokens: path.join(d, 'tokens.txt') });
  },
};

let rec = null;
process.on('message', (m) => {
  try {
    if (m.type === 'load') {
      if (!MODELS[m.model]) throw new Error('unknown sherpa model ' + m.model);
      rec = MODELS[m.model]();
      process.send({ type: 'ready' });
    } else if (m.type === 'decode') {
      const st = rec.createStream();
      st.acceptWaveform({ samples: Float32Array.from(m.samples), sampleRate: 16000 });
      rec.decode(st);
      process.send({ type: 'result', id: m.id, text: rec.getResult(st).text });
    }
  } catch (e) {
    process.send({ type: 'error', id: m.id, message: String(e?.message || e) });
  }
});
