// Smoke test of a BUILT app (the real .exe): node scripts/test-built.mjs <port>
const U = `http://127.0.0.1:${process.argv[2]}`;
const ok = (c, m) => console.log(`${c ? '✅' : '❌'} ${m}`);
const st = await (await fetch(U + '/api/status')).json();
ok(st.ready && st.judge?.ready, `engine ready (voice, Whisper) and offline judge running: ${JSON.stringify(st)}`);
const tj = await (await fetch(U + '/teacher.js')).text();
ok(tj.includes('back-doors'), 'new “◀ Back to the doors” button is in this build');
const tok = (await (await fetch(U + '/api/teacher/login', { method: 'POST', body: JSON.stringify({ pin: '1234' }) })).json()).token;
const H = { 'content-type': 'application/json', 'x-teacher': tok };
const ai = await (await fetch(U + '/api/teacher/ai/status', { headers: H })).json();
ok(String(ai.shippedFrom || '').endsWith('ai.pack'), `AI keys loaded from the encrypted ai.pack: ${ai.providers.map((p) => `${p.name} ×${p.keys.length}`).join(', ')}`);
ok(!JSON.stringify(ai).match(/gsk_|sk-or-v1-[0-9a-f]{20}/), 'no key visible in the status the UI receives');
const t = await (await fetch(U + '/api/teacher/ai/test', { method: 'POST', headers: H })).json();
ok(t.ok, `live AI call: ${t.ok ? `${t.provider} · ${t.model} ${(t.ms / 1000).toFixed(1)}s` : t.error}`);
const lib = await (await fetch(U + '/api/teacher/library', { headers: H })).json();
ok(lib.length === 8, `lesson library: ${lib.length} lessons`);
async function say(text) {
  const b = Buffer.from(await (await fetch(`${U}/api/speak?text=${encodeURIComponent(text)}&voice=bf_emma`)).arrayBuffer());
  const n = (b.length - 44) / 2, a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = b.readInt16LE(44 + i * 2) / 32768;
  const o = new Float32Array(Math.floor(n / 1.5));
  for (let i = 0; i < o.length; i++) o[i] = a[Math.floor(i * 1.5)];
  const p = new Float32Array(o.length + 16000); p.set(o, 8000);
  return Buffer.from(p.buffer);
}
const judge = async (audio, w, x = '') => (await fetch(`${U}/api/assess?word=${encodeURIComponent(w)}&level=intermediate${x}`, { method: 'POST', body: audio })).json();
let tt = Date.now();
const w1 = await judge(await say('butterfly'), 'butterfly');
ok(w1.passed, `word door: “butterfly” scored ${w1.score} (opens) in ${Date.now() - tt} ms`);
const w2 = await judge(await say('umbrella'), 'butterfly');
ok(!w2.passed, `wrong word stays shut (${w2.score})`);
const p1 = await judge(await say('tree'), 'three', '&contrast=tree');
ok(!p1.passed && p1.soundedLike === 'tree', `twin door: “tree” on the “three” door stays shut, “sounded like tree”`);
const s = 'Thank you for the three thick books.';
const s1 = await judge(await say(s), s, '&type=sentence');
ok(s1.passed, `sentence door opens (${s1.score})`);
