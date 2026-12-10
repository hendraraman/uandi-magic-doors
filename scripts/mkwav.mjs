// Make a padded WAV for Chromium's fake microphone: node scripts/mkwav.mjs "<text>" out.wav [voice] [ipa]
import fs from 'node:fs';
const [text, out, voice = 'bm_george', ipa] = process.argv.slice(2);
const r = await fetch(`http://127.0.0.1:5178/api/speak?text=${encodeURIComponent(text)}&voice=${voice}${ipa ? '&ipa=1' : ''}`);
const b = Buffer.from(await r.arrayBuffer());
const pcm = b.subarray(44);
const rate = 24000, pre = rate * 1.2 * 2, post = rate * 2.5 * 2;
const data = Buffer.concat([Buffer.alloc(pre), pcm, Buffer.alloc(post)]);
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
h.write('data', 36); h.writeUInt32LE(data.length, 40);
fs.writeFileSync(out, Buffer.concat([h, data]));
console.log('wrote', out, data.length / 2 / rate, 's');
