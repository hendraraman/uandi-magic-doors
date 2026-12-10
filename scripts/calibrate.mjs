// Calibration data: record model features for correct and mispronounced clips, for offline tuning (scripts/tune.mjs).
//  - correct: plain-word takes in 6 voices (kept only if Whisper independently wrote the word) + the British IPA itself
//  - wrong: hand-written IPA mispronunciations, each tagged with the strictest level that must still ACCEPT it
//    G = wrong at every level, I = wrong at intermediate and advanced, A = wrong only at advanced
import * as E from '../server/engine.js';
import fs from 'node:fs';
await E.init('./models', './.cache/audio-cal');
const { KokoroTTS } = await import('kokoro-js');

const WRONG = [
  ['butterfly', 'bˈatəflˌaɪ', 'G'], ['butterfly', 'bˈʌtəflˌeɪ', 'G'], ['butterfly', 'bˈʌtəflˌaɪz', 'G'],
  ['umbrella', 'ʌmbɹˈɛləʊ', 'G'], ['umbrella', 'ambɹˈɛlə', 'G'], ['umbrella', 'ʌmbɹˈiːlə', 'G'],
  ['adventure', 'ɐdvˈɛntʊə', 'G'], ['adventure', 'ɐdwˈɛntʃə', 'I'], ['adventure', 'ɐdvˈɛnʃə', 'G'],
  ['champion', 'ʃˈampiən', 'G'], ['champion', 'tʃˈɪmpiən', 'G'],
  ['beautiful', 'bˈuːtifəl', 'G'], ['beautiful', 'bjˈuːtifʊl', 'A'],
  ['thought', 'tˈɔːt', 'I'], ['thought', 'θˈəʊt', 'G'], ['thought', 'θˈɔːts', 'G'],
  ['three', 'tɹˈiː', 'I'], ['three', 'θɹˈeɪ', 'G'],
  ['very', 'wˈɛɹi', 'I'], ['very', 'bˈɛɹi', 'G'],
  ['ship', 'ʃˈiːp', 'I'], ['ship', 'sˈɪp', 'G'], ['ship', 'ʃˈɪb', 'G'],
  ['sheep', 'ʃˈɪp', 'I'], ['sheep', 'tʃˈiːp', 'G'],
  ['world', 'vˈɜːld', 'I'], ['world', 'wˈɔːld', 'G'],
  ['water', 'vˈɔːtə', 'I'], ['water', 'wˈeɪtə', 'G'],
  ['squirrel', 'skwˈiːɹəl', 'I'], ['squirrel', 'skˈɪɹəl', 'G'],
  ['rhythm', 'ɹˈɪdəm', 'I'], ['rhythm', 'ɹˈaɪðəm', 'G'],
  ['island', 'ˈaɪslənd', 'G'], ['island', 'ˈɪzlənd', 'G'],
  ['comfortable', 'kˈʌmfɔːteɪbəl', 'G'], ['Wednesday', 'wˈɛdnɛsdeɪ', 'G'], ['vegetable', 'vˈɛdʒɪteɪbəl', 'G'],
  ['library', 'lˈɪbəɹi', 'G'], ['environment', 'ɛnwˈaɪɹənmənt', 'I'], ['environment', 'ɛnvˈaɪɹmənt', 'G'],
  ['school', 'ɪskˈuːl', 'G'], ['school', 'skˈʊl', 'I'], ['zoo', 'dʒˈuː', 'G'], ['think', 'tˈɪŋk', 'I'], ['think', 'sˈɪŋk', 'G'],
  ['pleasure', 'plˈɛdʒə', 'I'], ['tomato', 'təmˈeɪtəʊ', 'A'], ['dance', 'dˈæns', 'A'], ['bottle', 'bˈɒɾəl', 'A'],
  ['elephant', 'ˈɛlɪpənt', 'G'], ['jump', 'zˈʌmp', 'G'], ['happy', 'hˈɛpi', 'G'], ['cat', 'kˈʌt', 'G'], ['bird', 'bˈɪəd', 'G'],
];
const CORRECT = [...new Set(WRONG.map((w) => w[0]))];
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
const say = async (text, voice, ipa = false) => {
  let a;
  if (ipa) { const { input_ids } = tts.tokenizer(text, { truncation: true }); a = await tts.generate_from_ids(input_ids, { voice }); }
  else a = await tts.generate(text, { voice });
  return E.resample(a.audio, 24000, 16000);
};
const levels = ['beginner', 'intermediate', 'advanced'];
const rows = [];
const add = (kind, word, src, voice, F, tag = '') => rows.push({ kind, word, src, voice, tag, text: F.text, heard: F.heard, per: F.per, heardNothing: !!F.heardNothing });
const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
let k = 0;
for (const w of CORRECT) {
  const info = await E.wordInfo(w);
  for (const v of ['bf_emma', 'bf_isabella', 'bm_george', 'bm_fable', 'af_heart', 'am_michael']) {
    for (const form of [w, w + '.']) {
      const pcm = await say(form, v);
      const F = await E.features(pcm, w, levels);
      const valid = norm(F.text || '') === norm(w);
      add(valid ? 'ok' : 'okUnverified', w, form, v, F);
    }
  }
  for (const v of ['bf_emma', 'bf_isabella', 'af_heart']) add('okIpa', w, info.ipa, v, await E.features(await say(info.ipa, v, true), w, levels));
  process.stdout.write(`\r${++k}/${CORRECT.length} correct words`);
}
console.log();
k = 0;
for (const [w, ipa, tag] of WRONG) {
  for (const v of ['bf_emma', 'bf_isabella', 'af_heart']) add('bad', w, ipa, v, await E.features(await say(ipa, v, true), w, levels), tag);
  process.stdout.write(`\r${++k}/${WRONG.length} wrong variants`);
}
fs.writeFileSync('.cache/calib2.json', JSON.stringify(rows));
console.log('\nsaved', rows.length, 'clips');
