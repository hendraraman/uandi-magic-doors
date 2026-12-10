// Website mode tests against a running server (PORT, default 5178). Uses a throwaway data folder when started via
//   UANDI_DATA=<tmp> PORT=5179 node server/index.js   then   node scripts/test-web.mjs 5179
import assert from 'node:assert/strict';
const U = `http://127.0.0.1:${process.argv[2] || 5178}`;
const j = async (p, o = {}) => { const r = await fetch(U + p, o); return { status: r.status, body: await r.json().catch(() => null), r }; };
const tok = (await j('/api/teacher/login', { method: 'POST', body: JSON.stringify({ pin: '1234' }) })).body.token;
const H = (code) => ({ 'content-type': 'application/json', 'x-teacher': tok, ...(code ? { 'x-class': code } : {}) });

// two classes A and B
const a = (await j('/api/teacher/class/new', { method: 'POST', headers: H(), body: JSON.stringify({ name: 'Web Test A' }) })).body;
const b = (await j('/api/teacher/class/new', { method: 'POST', headers: H(), body: JSON.stringify({ name: 'Web Test B' }) })).body;
const classes = (await j('/api/classes')).body;
const A = classes.find((c) => c.name === 'Web Test A'), B = classes.find((c) => c.name === 'Web Test B');
assert.ok(A?.code && B?.code && A.code !== B.code, 'each class has its own link code');
assert.equal(a.created, A.code, 'createClass tells the new class code');

// edits through A's link change only A
const stA = (await j('/api/teacher/state', { headers: H(A.code) })).body;
assert.equal(stA.className, 'Web Test A');
await j('/api/teacher/lists', { method: 'POST', headers: H(A.code), body: JSON.stringify({ id: stA.activeListId, name: 'A words', words: [{ text: 'umbrella' }] }) });
const pubA = (await j('/api/state', { headers: { 'x-class': A.code } })).body;
const pubB = (await j('/api/state', { headers: { 'x-class': B.code } })).body;
assert.equal(pubA.list.words[0]?.text, 'umbrella', 'A sees its word');
assert.equal(pubB.list.words.length, 0, 'B is untouched');
assert.equal(pubA.className, 'Web Test A');
assert.equal(pubB.className, 'Web Test B');

// the class page is the app; an unknown class is a clear 404, never another class's words
const page = await fetch(`${U}/c/${A.code}`);
assert.equal(page.status, 200);
assert.match(await page.text(), /<base href="\/"/);
const bad = await j('/api/state', { headers: { 'x-class': 'no-such-class' } });
assert.equal(bad.status, 404);
assert.match(bad.body.error, /No such class/);

// tidy up
for (const c of [A, B]) {
  const st = (await j('/api/teacher/state', { headers: H(c.code) })).body;
  const del = await j(`/api/teacher/class?id=${st.classId}`, { method: 'DELETE', headers: H() });
  assert.equal(del.status, 200, 'test class removed');
}
assert.ok(!(await j('/api/classes')).body.some((c) => c.name.startsWith('Web Test')), 'no test classes left behind');
// public-website limits (server started with UANDI_PUBLIC=1): long text refused; one device hammering gets 429,
// another device on the same network is not blocked; status stays up
if (process.env.EXPECT_PUBLIC) {
  const long = await fetch(`${U}/api/speak?text=${'a'.repeat(400)}`);
  assert.equal(long.status, 400, 'very long text refused');
  const burst = await Promise.all(Array.from({ length: 140 }, () => fetch(`${U}/api/speak?text=hello`, { headers: { 'x-client': 'device-1' }, signal: AbortSignal.timeout(2500) }).then((r) => r.status, () => 'slow')));
  assert.ok(burst.includes(429), 'a device hammering the voice gets 429');
  const other = await fetch(`${U}/api/speak?text=hello`, { headers: { 'x-client': 'device-2' }, signal: AbortSignal.timeout(2500) }).then((r) => r.status, () => 'slow');
  assert.notEqual(other, 429, 'another device in the same class is not blocked');
  assert.equal((await fetch(`${U}/api/status`)).status, 200, 'status stays up');
  console.log('limits ok: device-1 got', burst.filter((x) => x === 429).length, 'x 429; device-2 not blocked');
}
console.log('ALL WEB TESTS PASSED');
