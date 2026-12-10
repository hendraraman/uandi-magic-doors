// Teacher Hub: "Listening engine" (every scoring setting) and "Voice check" (record real voices, compare the
// judges, and pick pass marks from the recordings instead of guessing).
import { toast, withClass } from './app.js';
import { record, micReady, play, audioCtx } from './audio.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LEVELS = [['beginner', 'Beginner', '🌱'], ['intermediate', 'Intermediate', '🌿'], ['advanced', 'Advanced', '🌳']];

// ======================= Listening engine =======================
export function engineView(T) {
  const e = T.settings.engine, L = T.settings.levels;
  const radio = (name, val, opts) => opts.map(([v, t, d]) => `
    <label class="opt ${val === v ? 'on' : ''}"><input type="radio" name="${name}" value="${v}" ${val === v ? 'checked' : ''}/><b>${t}</b><small>${d}</small></label>`).join('');
  return `
  <div class="engine">
    <section class="paper">
      <h2>Who judges the word?</h2>
      <div class="opts">${radio('judge', e.judge, [
        ['pronunciada', 'Pronunciada (recommended)', 'Trained on thousands of real learners, scored by expert teachers. Checks every sound against a British reference.'],
        ['classic', 'Classic', 'The first version: a sound recogniser with hand-made rules. Kept for comparison.'],
        ['both', 'Both must agree', 'Strictest: the door opens only when both judges are happy.'],
      ])}</div>
      <h2 class="mt">Model quality</h2>
      <div class="opts">${radio('precision', e.precision, [
        ['q4', 'Compact (built in)', '52 MB, fast. Nearly as accurate as the full model.'],
        ['fp32', 'Full', '260 MB, a little more exact. Downloads once (needs internet the first time).'],
      ])}</div>
      <h2 class="mt">Whisper (“I heard…”)</h2>
      <div class="opts">${radio('whisper', e.whisper, [
        ['off', 'Off', 'Do not show what was heard.'],
        ['show', 'Show only', 'Show the words Whisper heard. It never changes the score.'],
        ['vote', 'Show and check', 'If Whisper clearly heard a different word, take points off.'],
      ])}</div>
      <div class="row-num ${e.whisper === 'vote' ? '' : 'dim'}"><span>Points taken off</span><input type="number" min="0" max="60" step="1" data-eng="whisperPenalty" value="${e.whisperPenalty}"/></div>
    </section>
    <section class="paper">
      <h2>Each level</h2>
      <p class="help"><b>Pass mark</b>: how sure the judge must be that a teacher would accept the word (0–100). <b>Strictness</b>: how closely each sound must match. Use <b>Voice check</b> to find good values for your class.</p>
      ${LEVELS.map(([k, n, ic]) => `
      <div class="lvl-card">
        <div class="lvl-name">${ic} ${n}</div>
        <label class="slider"><span>Pass mark</span><input type="range" min="5" max="95" step="1" data-lvl="${k}" data-key="pass" value="${L[k].pass}"/><output>${L[k].pass}</output></label>
        <label class="slider"><span>Strictness</span><input type="range" min="0" max="1" step="0.05" data-lvl="${k}" data-key="strictness" value="${L[k].strictness}"/><output>${L[k].strictness}</output></label>
        <label class="sel"><span>Accepts</span><select data-lvl="${k}" data-key="accents">
          <option value="gb" ${L[k].accents === 'gb' ? 'selected' : ''}>British pronunciation only</option>
          <option value="gb+us" ${L[k].accents === 'gb+us' ? 'selected' : ''}>British or American</option></select></label>
      </div>`).join('')}
    </section>
    <section class="paper">
      <h2>Listening &amp; retries</h2>
      <label class="slider"><span>Stop after silence</span><input type="range" min="400" max="2500" step="50" data-eng="quietMs" value="${e.quietMs}"/><output>${(e.quietMs / 1000).toFixed(2)} s</output></label>
      <label class="slider"><span>Longest recording</span><input type="range" min="2000" max="15000" step="500" data-eng="maxMs" value="${e.maxMs}"/><output>${(e.maxMs / 1000).toFixed(1)} s</output></label>
      <label class="slider"><span>Helping hand after</span><input type="range" min="1" max="12" step="1" data-eng="helpAfter" value="${e.helpAfter}"/><output>${e.helpAfter} tries</output></label>
      <label class="slider"><span>…makes it easier by</span><input type="range" min="0" max="30" step="1" data-eng="helpEase" value="${e.helpEase}"/><output>${e.helpEase} pts</output></label>
      <label class="toggle mt"><input type="checkbox" data-eng="saveAttempts" ${e.saveAttempts ? 'checked' : ''}/><span class="sw"></span>
        <span><b>Keep children’s recordings</b> <small>(on by default)</small><br/><small>Saves every try (sound + score + student name) on this laptop in <i>Magic Doors Data/attempts</i>, to tune the doors later. The newest ~4,000 are kept (about 250 MB). Nothing leaves the laptop. Tell students and parents their practice is recorded.</small></span></label>
      <div class="inline mt"><button class="btn btn-ghost btn-small dark" id="reset-engine">Reset to recommended</button></div>
    </section>
  </div>`;
}

export function bindEngine(T, tapi, done) {
  let timer = null;
  const save = (patch, msg) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try { done(await tapi('/api/teacher/settings', { method: 'POST', body: JSON.stringify(patch) })); if (msg) toast(msg); } catch (err) { toast(err.message); }
    }, 350);
  };
  document.querySelectorAll('.engine input[type=radio]').forEach((r) => (r.onchange = () => save({ engine: { [r.name]: r.value } }, r.name === 'precision' && r.value === 'fp32' ? 'Fetching the full model… the first check may take a minute.' : 'Saved ✓')));
  document.querySelectorAll('[data-eng]').forEach((i) => {
    const k = i.dataset.eng;
    const out = i.parentElement.querySelector('output');
    i.oninput = () => {
      if (out) out.textContent = k === 'quietMs' ? (i.value / 1000).toFixed(2) + ' s' : k === 'maxMs' ? (i.value / 1000).toFixed(1) + ' s' : k === 'helpAfter' ? i.value + ' tries' : k === 'helpEase' ? i.value + ' pts' : i.value;
    };
    i.onchange = () => save({ engine: { [k]: i.type === 'checkbox' ? i.checked : +i.value } }, 'Saved ✓');
  });
  document.querySelectorAll('[data-lvl]').forEach((i) => {
    const out = i.parentElement.querySelector('output');
    i.oninput = () => out && (out.textContent = i.value);
    i.onchange = () => save({ levels: { [i.dataset.lvl]: { [i.dataset.key]: i.dataset.key === 'accents' ? i.value : +i.value } } }, 'Saved ✓');
  });
  $('#reset-engine').onclick = () => confirm('Put every listening setting back to the recommended values?') && save({ resetEngine: true }, 'Back to recommended ✓');
}

// ======================= Voice check =======================
// Correct prompts and deliberate mistakes. `said` is what to actually say, `how` explains it to the speaker.
const MISTAKES = [
  ['ship', 'sheep', 'a long “ee”, like sheep'], ['three', 'tree', '“t” instead of “th”, like tree'], ['very', 'wery', '“w” instead of “v”: wery'],
  ['thought', 'tort', '“t” instead of “th”: tought'], ['umbrella', 'umbrello', 'end it with “oh”: umbrello'], ['butterfly', 'batterfly', '“a” at the start: batterfly'],
  ['water', 'waiter', 'like waiter'], ['world', 'word', 'drop the “l”: word'], ['island', 'iss-land', 'say the “s”: iss-land'],
  ['Wednesday', 'wed-nes-day', 'all three parts: wed-nes-day'], ['school', 'iss-cool', 'add “i” at the start: iss-cool'], ['zoo', 'joo', '“j” instead of “z”: joo'],
  ['think', 'sink', '“s” instead of “th”: sink'], ['cat', 'cut', 'like cut'], ['bird', 'bed', 'like bed'], ['happy', 'heppy', '“e” instead of “a”: heppy'],
  ['library', 'libary', 'drop the middle “r”: libary'], ['vegetable', 'vege-table', 'like vege + table'], ['comfortable', 'comfort-able', 'like comfort + able'], ['jump', 'zump', '“z” instead of “j”'],
];
let prompts = [];
let at = 0;
let speaker = sessionStorage.getItem('vc-who') || '';
let rows = null;

function buildPrompts(T, size) {
  const mistakes = [...MISTAKES].sort(() => Math.random() - 0.5).slice(0, size / 2);
  const correct = mistakes.map(([w]) => ({ word: w, said: w, expect: true, how: 'Say it properly, the way you would in class.' }));
  const wrong = mistakes.map(([w, said, how]) => ({ word: w, said, expect: false, how: `Say it WRONG on purpose — ${how}.` }));
  const out = [];
  for (let i = 0; i < correct.length; i++) out.push(correct[i], wrong[i]);
  return out.sort(() => Math.random() - 0.5);
}

/** Score of one recording for a judge at a level, using that level's accent setting. */
function scoreOf(r, judge, lvl, T) {
  if (!r.result || r.result.heardNothing) return null;
  let s;
  if (judge === 'classic') s = r.result.classic?.[lvl] ?? null;
  else {
    const p = r.result.pronunciada?.[lvl];
    if (!p) return null;
    s = T.settings.levels[lvl].accents === 'gb' ? p.gb : Math.max(p.gb ?? 0, p.us ?? 0);
  }
  if (s == null) return null;
  // apply the current Whisper setting, exactly as the game does
  if (T.settings.engine.whisper === 'vote' && r.result.whisper?.vote < 0) s = Math.max(0, s - T.settings.engine.whisperPenalty);
  return s;
}

function stats(T, judge, lvl, pass) {
  let ok = 0, okN = 0, bad = 0, badN = 0;
  for (const r of rows || []) {
    const s = scoreOf(r, judge, lvl, T);
    if (s == null) continue;
    if (r.expect) { okN++; if (s >= pass) ok++; } else { badN++; if (s < pass) bad++; }
  }
  return { ok, okN, bad, badN };
}
/** The pass mark that best balances "correct words open" and "mistakes stay shut" (ties: the kinder one). */
function suggest(T, judge, lvl) {
  let best = null;
  for (let p = 5; p <= 95; p++) {
    const s = stats(T, judge, lvl, p);
    if (!s.okN || !s.badN) return null;
    const v = s.ok / s.okN + s.bad / s.badN;
    if (!best || v > best.v + 1e-9) best = { p, v, ...s };
  }
  return best;
}

export function voiceView(T) {
  const pr = prompts[at];
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '–');
  const summary = rows && rows.length ? ['pronunciada', 'classic'].map((judge) => `
    <div class="vc-judge"><h3>${judge === 'pronunciada' ? 'Pronunciada' : 'Classic'}</h3>
      <table class="tbl"><thead><tr><th>Level</th><th>Pass mark now</th><th>Correct words that opened</th><th>Mistakes kept shut</th><th>Suggested</th></tr></thead><tbody>
      ${LEVELS.map(([k, n]) => {
        const pass = judge === 'classic' ? T.settings.engine.classicPass[k] : T.settings.levels[k].pass;
        const st = stats(T, judge, k, pass);
        const sg = suggest(T, judge, k);
        return `<tr><td><b>${n}</b></td><td>${pass}</td><td>${st.ok}/${st.okN} <small>(${pct(st.ok, st.okN)})</small></td><td>${st.bad}/${st.badN} <small>(${pct(st.bad, st.badN)})</small></td>
          <td>${sg ? `${sg.p} <small>→ ${pct(sg.ok, sg.okN)} / ${pct(sg.bad, sg.badN)}</small> ${judge === 'pronunciada' ? `<button class="btn btn-ghost btn-small dark use" data-lvl="${k}" data-p="${sg.p}">Use</button>` : ''}` : '<small>needs both kinds</small>'}</td></tr>`;
      }).join('')}
      </tbody></table></div>`).join('') : '<p class="help">No recordings yet. Start a check on the left.</p>';
  return `
  <div class="vc">
    <section class="paper vc-rec">
      <h2>Voice check</h2>
      <p class="help">Say each word as asked — some properly, some <b>wrong on purpose</b>. Then see how fairly each judge treated real voices, and set the pass marks from your own class instead of guessing.</p>
      <div class="field"><label>Who is speaking? (teacher, volunteer or student)</label><input id="vc-who" value="${esc(speaker)}" placeholder="e.g. Sanjana" maxlength="30"/></div>
      ${pr ? `
        <div class="vc-card ${pr.expect ? 'good' : 'bad'}">
          <div class="vc-step">Prompt ${at + 1} of ${prompts.length}</div>
          <div class="vc-word">${esc(pr.word)}</div>
          <div class="vc-how">${pr.expect ? '✅ ' : '🙃 '}${esc(pr.how)}</div>
          <div class="inline center"><button class="btn btn-gold" id="vc-rec">🎙 Record</button><button class="btn btn-ghost btn-small dark" id="vc-skip">Skip</button></div>
          <div class="vc-status" id="vc-status"></div>
        </div>` : `
        <div class="inline"><button class="btn btn-gold" data-size="16">Start a quick check (16)</button><button class="btn btn-ghost btn-small dark" data-size="32">Full check (32)</button></div>`}
      <div class="inline mt"><span class="help" style="margin:0">${rows ? rows.length : 0} recordings saved</span>${rows && rows.length ? '<button class="btn btn-ghost btn-small dark danger" id="vc-clear">Delete all</button>' : ''}</div>
    </section>
    <section class="paper vc-res">
      <h2>How fair is each judge?</h2>
      ${summary}
      ${rows && rows.length ? `<h3 class="mt">Recordings</h3><div class="vc-list"><table class="tbl"><thead><tr><th></th><th>Word</th><th>Said</th><th>Should</th><th>Pronunciada B / I / A</th><th>Classic B / I / A</th><th>Whisper heard</th><th></th></tr></thead><tbody>
        ${[...rows].reverse().map((r) => {
          const cell = (judge) => LEVELS.map(([k]) => {
            const s = scoreOf(r, judge, k, T);
            const pass = judge === 'classic' ? T.settings.engine.classicPass[k] : T.settings.levels[k].pass;
            if (s == null) return '<span class="sc">–</span>';
            const right = (s >= pass) === r.expect;
            return `<span class="sc ${right ? 'right' : 'wrong'}" title="${right ? 'judged correctly' : 'judged wrongly'}">${s}</span>`;
          }).join('');
          return `<tr><td><button class="icon" data-play="${r.id}">▶</button></td><td><b>${esc(r.word)}</b></td><td>${esc(r.said)}</td><td>${r.expect ? 'open' : 'stay shut'}</td>
            <td>${cell('pronunciada')}</td><td>${cell('classic')}</td><td>${esc(r.result?.whisper?.text || '')}</td><td><button class="icon del" data-del="${r.id}">✕</button></td></tr>`;
        }).join('')}</tbody></table></div>` : ''}
    </section>
  </div>`;
}

export async function bindVoice(T, tapi, done) {
  const rerender = () => done(T);
  if (rows === null) {
    try { rows = await tapi('/api/teacher/voicecheck'); } catch { rows = []; }
    return rerender();
  }
  $('#vc-who').oninput = (e) => { speaker = e.target.value; sessionStorage.setItem('vc-who', speaker); };
  document.querySelectorAll('[data-size]').forEach((b) => (b.onclick = () => { prompts = buildPrompts(T, +b.dataset.size); at = 0; rerender(); }));
  $('#vc-skip') && ($('#vc-skip').onclick = () => { at++; if (at >= prompts.length) prompts = []; rerender(); });
  $('#vc-rec') && ($('#vc-rec').onclick = async () => {
    const pr = prompts[at];
    const btn = $('#vc-rec'), st = $('#vc-status');
    audioCtx();
    if (!(await micReady())) return toast('The microphone is not available.');
    btn.disabled = true;
    btn.textContent = '🎙 Listening… say it now';
    const rec = record({ quietMs: T.settings.engine.quietMs, maxMs: T.settings.engine.maxMs });
    const res = await rec.done;
    if (!res.heardSpeech) { btn.disabled = false; btn.textContent = '🎙 Record'; st.textContent = 'I did not hear anything — try again a bit louder.'; return; }
    btn.textContent = '⏳ Checking with every judge…';
    try {
      const r = await tapi(`/api/teacher/voicecheck?word=${encodeURIComponent(pr.word)}&said=${encodeURIComponent(pr.said)}&expect=${pr.expect ? 1 : 0}&who=${encodeURIComponent(speaker)}`, {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: res.pcm16k.buffer,
      });
      rows.push(r);
      at++;
      if (at >= prompts.length) { prompts = []; toast('Check finished — see the results on the right.'); }
      rerender();
    } catch (err) { btn.disabled = false; btn.textContent = '🎙 Record'; st.textContent = err.message; }
  });
  document.querySelectorAll('[data-play]').forEach((b) => (b.onclick = async () => {
    audioCtx();
    const r = await fetch(`/api/teacher/voicecheck/${b.dataset.play}.wav`, { headers: withClass({ 'x-teacher': sessionStorage.getItem('teacher') || '' }) });
    const url = URL.createObjectURL(await r.blob());
    play(url).catch(() => toast('Could not play that recording.'));
  }));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    await tapi(`/api/teacher/voicecheck?id=${b.dataset.del}`, { method: 'DELETE' });
    rows = rows.filter((r) => r.id !== b.dataset.del);
    rerender();
  }));
  $('#vc-clear') && ($('#vc-clear').onclick = async () => {
    if (!confirm('Delete every Voice check recording?')) return;
    await tapi('/api/teacher/voicecheck', { method: 'DELETE' });
    rows = [];
    rerender();
  });
  document.querySelectorAll('.use').forEach((b) => (b.onclick = async () => {
    done(await tapi('/api/teacher/settings', { method: 'POST', body: JSON.stringify({ levels: { [b.dataset.lvl]: { pass: +b.dataset.p } } }) }));
    toast('Pass mark updated ✓');
  }));
}
