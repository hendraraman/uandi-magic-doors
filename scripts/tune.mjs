// Offline tuner: grid-search the scoring weights on .cache/calib2.json and print accuracy per level.
import fs from 'node:fs';
import { combine, whisperVote } from '../server/engine.js';
const rows = JSON.parse(fs.readFileSync('.cache/calib2.json', 'utf8'));
const LEVELS = ['beginner', 'intermediate', 'advanced'];
const US = new Set(['af_heart', 'am_michael']);
const FAIL_AT = { G: ['beginner', 'intermediate', 'advanced'], I: ['intermediate', 'advanced'], A: ['advanced'] };

// expected outcome per (row, level): true = should open, false = should stay shut, null = ignore
function expected(r, level) {
  if (r.heardNothing) return null;
  if (r.kind === 'ok' || r.kind === 'okIpa') return level === 'advanced' && US.has(r.voice) && r.kind === 'ok' ? null : true;
  if (r.kind === 'bad') return !FAIL_AT[r.tag].includes(level);
  return null;
}
function score(r, level, t) {
  let best = -1;
  for (const v of r.per[level] || []) best = Math.max(best, combine(v, t));
  const vote = whisperVote(r.text || '', r.word);
  return best + (vote > 0 ? t.bonus : vote < 0 ? -t.penalty : 0);
}
function evalLevel(t, level, pass) {
  let tp = 0, p = 0, tn = 0, n = 0;
  for (const r of rows) {
    const e = expected(r, level);
    if (e === null) continue;
    const ok = score(r, level, t) >= pass;
    if (e) { p++; if (ok) tp++; } else { n++; if (!ok) tn++; }
  }
  return { tpr: tp / p, tnr: tn / n, p, n, bal: (tp / p + tn / n) / 2 };
}
let best = null;
for (const a of [0.3, 0.45, 0.6, 0.75, 0.9])
  for (const p of [0.5, 1, 1.5, 2, 3])
    for (const edge of [0, 0.3, 0.6])
      for (const bonus of [0, 4, 8])
        for (const penalty of [0, 8, 16, 25]) {
          const t = { a, p, edge, bonus, penalty, pass: {} };
          let tot = 0;
          const res = {};
          for (const L of LEVELS) {
            let bl = null;
            for (let pass = 40; pass <= 92; pass += 2) {
              const r = evalLevel(t, L, pass);
              // weigh missed mistakes a little more than extra retries, but keep retries rare
              const obj = 0.5 * r.tpr + 0.5 * r.tnr - (r.tpr < 0.9 ? (0.9 - r.tpr) : 0);
              if (!bl || obj > bl.obj) bl = { obj, pass, ...r };
            }
            t.pass[L] = bl.pass;
            res[L] = bl;
            tot += bl.obj;
          }
          if (!best || tot > best.tot) best = { tot, t, res };
        }
console.log('best weights', JSON.stringify(best.t));
for (const L of LEVELS) {
  const r = best.res[L];
  console.log(L.padEnd(13), `pass ${r.pass}  correct accepted ${(100 * r.tpr).toFixed(1)}% (${r.p})  mistakes caught ${(100 * r.tnr).toFixed(1)}% (${r.n})`);
}
if (process.argv[2] === 'v') {
  for (const L of LEVELS) for (const r of rows) {
    const e = expected(r, L);
    if (e === null) continue;
    const s = score(r, L, best.t);
    if ((s >= best.t.pass[L]) !== e) console.log(L.slice(0, 3), e ? 'REJECTED' : 'ACCEPTED', r.word.padEnd(12), r.src.padEnd(16), r.voice.padEnd(11), s.toFixed(0), r.heard, '|', r.text);
  }
}
