// Class store: migration from v1, export → import on "another laptop", updates, inbox folder. node scripts/test-classes.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Store } from '../server/store.js';
import { startInbox } from '../server/inbox.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));

// v1 data (what laptops have today) migrates without losing anything
const a = tmp('lapA-');
fs.writeFileSync(path.join(a, 'classroom.json'), JSON.stringify({
  version: 1, settings: { pin: '4321', voice: 'bf_isabella', level: 'advanced', className: 'Class 11 B', engine: { quietMs: 900 } },
  activeListId: 'w2', lists: [{ id: 'w1', name: 'Week 1', words: [{ id: 'x', text: 'ship' }] }, { id: 'w2', name: 'Week 2', words: [{ id: 'y', text: 'three', hint: 'th!' }] }],
  sessions: [{ id: 's1', student: 'Ravi', results: [] }],
}));
const A = new Store(a);
assert.equal(A.cls.name, 'Class 11 B');
assert.equal(A.active().name, 'Week 2');
assert.equal(A.settings().voice, 'bf_isabella');
assert.ok(A.checkPin('4321'));
assert.equal(A.teacherState().sessions.length, 1);
assert.ok(fs.existsSync(path.join(a, 'classroom.json.before-classes')), 'backup kept');

// share: export never contains the PIN, keys or student results
A.setLlm({ providers: [{ id: 'groq', keys: ['gsk_secret_secret_secret_1234'] }] });
const file = A.exportClass();
const txt = JSON.stringify(file);
assert.ok(!txt.includes('4321') && !txt.includes('gsk_') && !txt.includes('Ravi'), 'no PIN, keys or students in a class file');

// another laptop imports it
const b = tmp('lapB-');
const B = new Store(b);
const r = B.importClass(JSON.parse(txt));
assert.equal(r.mode, 'added');
assert.equal(B.cls.name, 'Class 11 B');
assert.equal(B.active().words[0].text, 'three');
assert.equal(B.settings().level, 'advanced');
assert.equal(B.teacherState().classes.length, 2, 'its own starter class is kept');

// next week the teacher adds words and re-shares: the same class is UPDATED, not duplicated
A.saveList({ id: 'w3', name: 'Week 3', words: [{ text: 'water' }, { text: 'world' }] });
A.setActive('w3');
const r2 = B.importClass(A.exportClass());
assert.equal(r2.mode, 'updated');
assert.equal(B.teacherState().classes.length, 2);
assert.equal(B.active().name, 'Week 3');

// junk is refused politely
assert.throws(() => B.importClass({ hello: 1 }), /not a Magic Doors class file/);

// inbox: dropping a file in the folder imports it by itself; the same file is not imported twice
const c = tmp('lapC-');
const C = new Store(c);
const inbox = startInbox({ store: C, dataDir: c });
fs.writeFileSync(path.join(inbox.inbox, 'Class 11 B.mdclass'), JSON.stringify(A.exportClass()));
inbox.scan();
assert.equal(C.cls.name, 'Class 11 B');
assert.equal(inbox.notices().length, 1);
inbox.scan();
assert.equal(inbox.notices().length, 1, 'not imported twice');
console.log('ALL CLASS TESTS PASSED');
process.exit(0);
