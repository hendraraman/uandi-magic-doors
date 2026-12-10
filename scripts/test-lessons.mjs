// Live test of the lesson kinds against the running server (node server/index.js on :5178).
//   node scripts/test-lessons.mjs
import { LIBRARY, PAIR_BANK } from '../server/lessons.js';
const U = 'http://127.0.0.1:5178';
const tok = (await (await fetch(U + '/api/teacher/login', { method: 'POST', body: JSON.stringify({ pin: '1234' }) })).json()).token;
const H = { 'content-type': 'application/json', 'x-teacher': tok };

// 1) every library word and twin is in the dictionary
const words = [...new Set(LIBRARY.flatMap((l) => l.items.flatMap((i) => (i.type === 'pair' ? [i.text, i.pair] : i.type === 'word' ? [i.text] : []))))];
const known = []; for (let i = 0; i < words.length; i += 50) known.push(...(await (await fetch(U + '/api/teacher/words/check', { method: 'POST', headers: H, body: JSON.stringify({ words: words.slice(i, i + 50) }) })).json()).known);
const unknown = words.filter((_, i) => !known[i]);
console.log(`1) library words in the dictionary: ${words.length - unknown.length}/${words.length}`, unknown.length ? `→ not found: ${unknown.join(', ')}` : '✅');

// 2) audio helper: Pip's own voice saying something, resampled to 16 kHz
async function say(text) {
  const b = Buffer.from(await (await fetch(`${U}/api/speak?text=${encodeURIComponent(text)}&voice=bf_emma`)).arrayBuffer());
  const n = (b.length - 44) / 2, a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = b.readInt16LE(44 + i * 2) / 32768;
  const o = new Float32Array(Math.floor(n / 1.5));
  for (let i = 0; i < o.length; i++) o[i] = a[Math.floor(i * 1.5)];
  const pad = new Float32Array(o.length + 16000);
  pad.set(o, 8000);
  return Buffer.from(pad.buffer);
}
const judge = async (audio, word, extra = '') => (await fetch(`${U}/api/assess?word=${encodeURIComponent(word)}&level=intermediate${extra}`, { method: 'POST', body: audio })).json();

console.log('2) twin doors (audio said → door it is judged on)');
for (const [a, b] of [['three', 'tree'], ['ship', 'sheep'], ['vest', 'west']]) {
  const sa = await say(a), sb = await say(b);
  const r1 = await judge(sa, a, `&contrast=${b}`);
  const r2 = await judge(sb, a, `&contrast=${b}`);
  console.log(`   said “${a}” on the “${a}” door: ${r1.passed ? '✅ opens' : '❌ shut'} (${r1.score}, twin ${r1.detail?.verdicts?.pronunciada?.contrast})`
    + ` | said “${b}” on the “${a}” door: ${!r2.passed ? '✅ stays shut' : '❌ OPENED'} (${r2.score}${r2.soundedLike ? `, “sounded like ${r2.soundedLike}”` : ''})`);
}

console.log('3) sentence doors');
const sent = 'Thank you for the three thick books.';
const good = await judge(await say(sent), sent, '&type=sentence');
console.log(`   read correctly: ${good.passed ? '✅ opens' : '❌ shut'} (${good.score}) words: ${good.words?.map((w) => `${w.text}:${w.score}`).join(' ')}`);
const bad = await judge(await say('The cat sat quietly on the mat.'), sent, '&type=sentence');
console.log(`   a different sentence: ${!bad.passed ? '✅ stays shut' : '❌ OPENED'} (${bad.score}) weak: ${bad.weakWords?.join(', ')}`);

// 4) the pair bank really is one sound apart (server-side check used to filter AI pairs)
const ai = await (await fetch(U + '/api/teacher/ai/run', { method: 'POST', headers: H, body: JSON.stringify({ task: 'lesson.create', noCache: true, input: { topic: 'At the railway station', focus: 'vw', level: 'intermediate', words: 5, pairs: 3, sentences: 2 } }) })).json();
console.log(`4) AI whole lesson (${ai.provider} · ${ai.model}): ${ai.value?.words?.length} words, pairs: ${ai.value?.pairs?.map((p) => `${p.a}/${p.b}${p.from === 'bank' ? '(bank)' : ''}`).join(', ')}, sentences: ${ai.value?.sentences?.length}`);
console.log('   goal:', ai.value?.goal);
for (const s of ai.value?.sentences || []) console.log('   📜', s.text);
console.log('   (pair bank sizes:', Object.entries(PAIR_BANK).map(([k, v]) => `${k} ${v.length}`).join(', ') + ')');
