import { doorFrame, doorLeaf, doorColour, pip, lampPost, logo, doodles, moon, miniDoor, badge, planter } from './art.js';
import { record, play, loadSound, envelope, micReady, audioCtx, stopPlayback } from './audio.js';
import { openTeacher } from './teacher.js';
import './delight.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// The class this page is for: from the link (/c/<code>) on the website; empty on the desktop app.
export const CLASS_CODE = (location.pathname.match(/^\/c\/([\w-]+)/) || [])[1] || '';
export const IS_WEB = !/Electron/i.test(navigator.userAgent);
const DEVICE = localStorage.getItem('md-device') || (() => { const d = Math.random().toString(36).slice(2, 12); localStorage.setItem('md-device', d); return d; })();
export const withClass = (headers = {}) => ({ ...headers, 'x-client': DEVICE, ...(CLASS_CODE ? { 'x-class': CLASS_CODE } : {}) });
export const api = async (url, opts = {}) => {
  const r = await fetch(url, { ...opts, headers: withClass(opts.headers || {}) });
  const ct = r.headers.get('content-type') || '';
  const body = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw Object.assign(new Error(body?.error || 'Something went wrong'), { status: r.status });
  return body;
};
export function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- sky ----------
(function sky() {
  const s = $('#sky');
  s.insertAdjacentHTML('beforeend', doodles() + moon() + '<div class="grain"></div><div class="shooting" style="top:16%;left:70%"></div>');
  for (let i = 0; i < 70; i++) {
    const d = document.createElement('div');
    d.className = 'star';
    const z = Math.random();
    d.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 70}%;--d:${2 + Math.random() * 4}s;--delay:${-Math.random() * 5}s;width:${z > 0.85 ? 4 : 2}px;height:${z > 0.85 ? 4 : 2}px`;
    s.appendChild(d);
  }
})();

const KEY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/></svg>`;
const MIC_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="8.5" y="2.5" width="7" height="12" rx="3.5"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/></svg>`;
const STOP_ICON = `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="3.5"/></svg>`;
const SPIN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>`;
const EAR_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>`;
const SNAIL_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h15a3 3 0 0 0 3-3V9"/><circle cx="11" cy="12" r="5"/><path d="M11 12a2 2 0 1 0 2-2"/><path d="M19 9l-1-4M21 9l1-4"/></svg>`;

// ---------- state ----------
const S = {
  state: null, // { settings, list }
  student: '',
  session: null,
  i: 0,
  tries: 0,
  best: 0,
  info: null,
  busy: false,
  rec: null,
  wordsDone: 0,
  totalTries: 0,
};
const voiceUrl = (text, extra = '') => `/api/speak?text=${encodeURIComponent(text)}&voice=${S.state?.settings?.voice || 'bf_emma'}${extra}`;

async function loadState() {
  S.state = await api('/api/state');
  return S.state;
}

// ---------- engine readiness ----------
let engineReady = false;
async function watchEngine(onChange) {
  for (;;) {
    try {
      const st = await api('/api/status');
      engineReady = st.ready;
      onChange(st);
      if (st.ready || st.stage === 'error') return st;
    } catch {}
    await new Promise((r) => setTimeout(r, 700));
  }
}
const STAGE_TEXT = {
  starting: 'Pip is lighting the lamps…', voice: 'Warming up the British voice…', ears: 'Tuning Pip’s listening ears…',
  whisper: 'Nearly there…', warming: 'Polishing the door knockers…', ready: 'All set! The doors are ready.',
  error: 'The speech engine could not start. Please restart the app.',
};

// ---------- welcome ----------
/** Website without a class link: pick your class (one class → straight in). Returns true when it took over. */
async function classPicker(notFound = false) {
  let list = [];
  try { list = await api('/api/classes'); } catch {}
  if (!notFound && list.length === 1) { location.replace(`/c/${list[0].code}`); return true; }
  app.innerHTML = `
  <section class="screen welcome picker">
    ${logo('big')}
    <button class="key-btn" id="teacher-btn" title="Teacher and volunteer hub">${KEY_ICON}Teacher</button>
    <div class="pick-card">
      <span class="eyebrow">${notFound ? 'Hmm, that class link is not right…' : 'Lantern Lane, after dark…'}</span>
      <h1 class="title">Which <em>class</em> are you in?</h1>
      <div class="pick-grid">${list.map((c) => `<a class="pick-class" href="/c/${esc(c.code)}">🚪 ${esc(c.name)}</a>`).join('') || '<p class="lede">No classes yet — ask your teacher.</p>'}</div>
    </div>
  </section>`;
  $('#teacher-btn').onclick = () => openTeacher();
  return true;
}

export async function showWelcome() {
  if (IS_WEB && !CLASS_CODE && (await classPicker())) return;
  try { await loadState(); } catch (e) { if (e.status === 404 && IS_WEB) return classPicker(true); }
  const list = S.state?.list;
  const n = list?.words?.length || 0;
  const c = doorColour(0);
  app.innerHTML = `
  <section class="screen welcome">
    ${logo('big')}
    <button class="key-btn" id="teacher-btn" title="Teacher and volunteer hub">${KEY_ICON}Teacher</button>
    <div class="welcome-stage">
      <div class="welcome-street">
        ${lampPost()}
        <div class="doorway" id="w-door">${doorFrame(c, 1)}<div class="door-hole"><div class="door-inside">${sparkles()}</div><div class="door-leaf">${doorLeaf(c)}</div></div><div class="light-spill"></div></div>
        <div class="w-planter l">${planter()}</div><div class="w-planter r">${planter(true)}</div>
        <div class="w-pip">${pip('idle')}<span class="w-pip-say">Psst… I’m Pip!</span></div>
      </div>
      <div class="welcome-card">
        <span class="eyebrow">Lantern Lane, after dark…</span>
        <h1 class="title">The Magic<br/><em>Doors</em></h1>
        <p class="lede">Every door on this street is locked. Say its word clearly, the British way, and it swings open!</p>
        <form class="name-card" id="name-form" autocomplete="off">
          <label for="name">What’s your name, explorer?</label>
          <div class="name-row">
            <input id="name" maxlength="30" placeholder="Type your name" value="${esc(S.student)}" />
            <button class="btn btn-gold" id="go" ${n ? '' : 'disabled'}>Let’s go → <span class="enter-hint">↵ Enter</span></button>
          </div>
          <div class="today-tag">${n ? `<span class="dot"></span>${S.state?.className ? `${esc(S.state.className)} · ` : ''}Today: <b>${esc(list.name)}</b> · ${n} door${n > 1 ? 's' : ''}` : 'No words yet. Ask your teacher to add today’s words.'}</div>
        </form>
        <div class="engine-note" id="engine-note"></div>
      </div>
    </div>
  </section>`;
  $('#teacher-btn').onclick = () => openTeacher();
  document.onkeydown = null;
  pollNotices();
  const note = $('#engine-note');
  if (!engineReady)
    watchEngine((st) => {
      note.innerHTML = st.ready ? `✨ ${STAGE_TEXT.ready}`
        : st.stage === 'error' ? `<span class="engine-err">⚠️ Pip’s voice and ears could not start on this laptop.<br/><small>${esc(st.hint || '')} — Teacher → Settings → System check shows details.</small></span>`
        : `<span class="spinner"></span>${STAGE_TEXT[st.stage] || STAGE_TEXT.starting}`;
    });
  else note.innerHTML = `✨ ${STAGE_TEXT.ready}`;
  const door = $('#w-door');
  setTimeout(() => door.classList.add('knock'), 900);
  // the window may open without keyboard focus: take it, and keep the name box ready to type in
  window.focus();
  $('#name').focus();
  // Enter always goes in, even if the button is not reachable
  $('#name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#name-form').requestSubmit(); } };
  // a tidy name: "asha k" -> "Asha K"
  $('#name').onblur = () => { $('#name').value = $('#name').value.trim().replace(/\s+/g, ' ').replace(/(^|\s)(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase()); };
  let going = false;
  $('#name-form').onsubmit = async (e) => {
    e.preventDefault();
    if (going) return;
    if (!n) { toast('No words yet — ask your teacher to add today’s words.'); return; }
    $('#name').onblur();
    const name = $('#name').value.trim();
    if (!name) { $('#name').focus(); toast('Pop your name in first!'); return; }
    going = true;
    $('#go').classList.add('going');
    $('#go').innerHTML = 'Opening… ✨';
    S.student = name;
    audioCtx();
    const ok = await micReady();
    if (!ok) { going = false; $('#go').classList.remove('going'); $('#go').innerHTML = 'Let’s go → <span class="enter-hint">↵ Enter</span>'; return micBlocked(); }
    door.classList.add('open');
    $('#go').disabled = true;
    await wait(900);
    startGame();
  };
}

function micBlocked() {
  const m = document.createElement('div');
  m.className = 'modal-back';
  m.innerHTML = `<div class="modal mic-help"><h2>Pip can’t hear you yet</h2>
    <p>The microphone is turned off or not plugged in. Plug in a headset or check Windows Settings → Privacy &amp; security → Microphone, then try again.</p>
    <div class="row"><button class="btn btn-gold">Try again</button></div></div>`;
  document.body.appendChild(m);
  const close = () => { m.remove(); document.removeEventListener('keydown', k); $('#name')?.focus(); };
  const k = (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', k);
  $('button', m).onclick = close;
  $('button', m).focus();
}

// A class file dropped on this laptop while the welcome screen is open: say so and show the new words.
let noticeSince = Date.now();
let noticeTimer = null;
function pollNotices() {
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(async () => {
    if (!document.querySelector('.welcome')) return;
    try {
      const list = await api('/api/notices?since=' + noticeSince);
      if (list.length) {
        noticeSince = list.at(-1).at;
        toast('📬 ' + list.at(-1).msg, 4500);
        const typed = $('#name')?.value || '';
        await showWelcome();
        if ($('#name')) $('#name').value = typed;
        return;
      }
    } catch {}
    pollNotices();
  }, 4000);
}

// ---------- game ----------
async function startGame() {
  await loadState();
  const list = S.state.list;
  if (!list?.words?.length) return showWelcome();
  S.session = await api('/api/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ student: S.student, total: expandSteps(S.state.list.words).length }) }).catch(() => null);
  S.state.list.words = expandSteps(S.state.list.words);
  S.i = 0;
  S.wordsDone = 0;
  S.totalTries = 0;
  S.streak = 0;
  renderPlay();
  prefetch();
  await loadWord();
}
// Fetch the voice for the coming words in the background, one at a time.
async function prefetch() {
  const words = S.state.list.words;
  for (let k = 1; k < words.length; k++) {
    try { await loadSound(voiceUrl(words[k].text)); } catch {}
  }
}

function renderPlay() {
  testPanel.remove();
  app.innerHTML = `
  <section class="screen play" id="play">
    <header class="topbar">
      <div class="who">${logo('small')}<span class="explorer">Explorer <b>${esc(S.student)}</b></span></div>
      <div class="street-progress"><div class="label" id="door-label"></div><div class="row" id="mini-row"></div></div>
      <div class="right"><button class="btn btn-ghost btn-small" id="back" title="Go back one door and ask again">◀ Back a door</button><button class="btn btn-ghost btn-small" id="exit">Leave the street</button><button class="key-btn" id="teacher-btn">${KEY_ICON}Teacher</button></div>
    </header>
    <div class="stage">
      <aside class="pip-col">
        <div class="pip-wrap" id="pip">${pip('idle')}</div>
        <div class="pip-name">Pip</div>
        <div class="bubble" id="bubble" aria-live="polite">…</div>
        <div class="chips" id="chips"></div>
      </aside>
      <div class="scene" id="scene">
        <div class="wall"></div>
        ${lampPost()}
        <div class="planter l">${planter()}</div><div class="planter r">${planter(true)}</div>
        <div class="sign" id="sign"></div>
        <div id="door-slot"></div>
        <div class="pavement"></div>
      </div>
      <aside class="matcher" aria-live="polite">
        <h3>Voice Wave Matcher <span>🇬🇧 British</span></h3>
        <div class="wave-label target">Pip’s voice</div>
        <canvas class="wave" id="wave-target" width="560" height="120"></canvas>
        <div class="wave-label you">Your voice</div>
        <canvas class="wave" id="wave-you" width="560" height="120"></canvas>
        <div class="meter"><div class="bar"><div class="fill" id="fill"></div><div class="mark" id="mark"></div></div>
          <div class="nums"><span>Match <b id="pct">–</b></span><span id="need"></span></div></div>
        <div class="heard" id="heard"></div>
      </aside>
    </div>
    <div class="controls">
      <button class="ctl" id="hear">${EAR_ICON}Hear it<small>British voice</small></button>
      <div class="mic-wrap"><button class="mic" id="mic" aria-label="Tap and say the word">${MIC_ICON}<span class="ring"></span></button><div class="mic-hint" id="mic-hint" data-state="idle">Tap to speak</div></div>
      <button class="ctl" id="slow">${SNAIL_ICON}Slowly<small>one bit at a time</small></button>
    </div>
    <div class="keys-hint" aria-hidden="true"><span><kbd>Space</kbd> or <kbd>Enter</kbd> speak</span><span><kbd>H</kbd> hear</span><span><kbd>S</kbd> slowly</span><span><kbd>Esc</kbd> stop</span></div>
  </section>`;
  $('#exit').onclick = () => {
    if (S.i > 0 && S.i < S.state.list.words.length && !confirm(`Leave the street? ${S.student} has opened ${S.i} door${S.i === 1 ? '' : 's'} so far.`)) return;
    stopRec(); showWelcome();
  };
  $('#back').onclick = goBack;
  if (!testPanel.isConnected) mountTestPanel();
  $('#teacher-btn').onclick = () => { stopRec(); openTeacher(); };
  $('#hear').onclick = () => hear(1);
  $('#slow').onclick = () => hear(0.72);
  $('#mic').onclick = () => (S.rec ? stopRec() : listen());
  document.onkeydown = (e) => {
    if (!$('#play') || document.querySelector('.modal-back')) return;
    if (e.target.closest?.('input, textarea, select')) return; // typing in the test panel
    if ((e.code === 'Space' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); $('#mic').click(); }
    else if (e.key === 'Escape' && S.rec) { e.preventDefault(); stopRec(); }
    else if (e.key === 'h' || e.key === 'H') hear(1);
    else if (e.key === 's' || e.key === 'S') hear(0.72);
  };
}

const word = () => S.state.list.words[S.i];
const kind = (w = word()) => w?.type || 'word';
function expandSteps(items) {
  const out = [];
  for (const it of items) {
    if (it.type === 'pair' && it.pair) {
      out.push({ ...it, type: 'pair', twin: 1 }, { ...it, type: 'pair', text: it.pair, pair: it.text, twin: 2 });
    } else out.push(it);
  }
  return out;
}

// A teacher who is not satisfied with how a word went can step back a door and ask the student again.
// It never changes the first door, and a result already saved for the word is simply followed by a new one.
async function goBack() {
  if (S.busy || S.i <= 0) return;
  stopRec();
  stopPlayback();
  S.i--;
  S.wordsDone = Math.max(0, S.wordsDone - 1);
  document.querySelector('.cheer')?.remove();
  await loadWord();
}
function level() { return S.state.settings.level || 'intermediate'; }
const PASS = (lvl = level()) => S.state.settings.levels?.[lvl]?.pass ?? { beginner: 45, intermediate: 55, advanced: 65 }[lvl] ?? 55;
const ENG = () => S.state.settings.engine || {};

async function loadWord() {
  const w = word();
  S.tries = 0;
  S.best = 0;
  S.helped = false;
  const c = doorColour(S.i);
  $('#door-slot').innerHTML = `<div class="doorway" id="door">${doorFrame(c, S.i + 1)}<div class="door-hole"><div class="door-inside">${sparkles()}</div><div class="door-leaf">${doorLeaf(c)}</div></div><div class="light-spill"></div></div>`;
  renderProgress();
  const backBtn = $('#back');
  if (backBtn) backBtn.disabled = S.i === 0;
  $('#sign').className = `sign kind-${kind(w)}`;
  $('#sign').innerHTML = `<div class="word">${esc(w.text)}</div><div class="say">…</div>`;
  $('#sign').style.animation = 'none';
  void $('#sign').offsetWidth;
  $('#sign').style.animation = '';
  resetMatcher();
  const goal = S.i === 0 && S.state.list.goal ? `<br/><small>🎯 ${esc(S.state.list.goal)}</small>` : '';
  setPip('idle', (S.i === 0 ? say('hello') : kind(w) === 'pair' && w.twin === 1 ? say('twin') : kind(w) === 'sentence' ? say('sentence') : say('next')) + goal);
  setMic('thinking', 'Getting the word ready…');
  if (!engineReady) await watchEngine(() => {});
  try {
    S.info = kind(w) === 'sentence' ? null : await api('/api/word?w=' + encodeURIComponent(w.text));
  } catch (e) {
    S.info = null;
  }
  renderSign();
  renderChips();
  setMic('idle');
  // preload both speeds, then say it once
  loadSound(voiceUrl(w.text, '&speed=0.72')).catch(() => {});
  await hear(1);
}

function sparkles() {
  return Array.from({ length: 7 }, () => `<span class="inside-sparkle" style="left:${10 + Math.random() * 80}%;top:${10 + Math.random() * 70}%;animation-delay:${-Math.random() * 2}s">✦</span>`).join('');
}

function renderProgress() {
  const words = S.state.list.words;
  $('#door-label').textContent = `Door ${S.i + 1} of ${words.length}`;
  $('#mini-row').innerHTML = words.map((_, k) => miniDoor(k < S.i ? 'done' : k === S.i ? 'now' : 'later', doorColour(k))).join('');
}

function renderSign(weakIdx = -1) {
  const w = word();
  const info = S.info;
  let say = '';
  if (info?.syllables?.length) {
    say = '[ ' + info.syllables.map((s) => (s.stress === 2 && info.syllables.length > 1 ? `<b>${esc(s.say)}</b>` : esc(s.say))).join(' • ') + ' ]';
  }
  const k = kind(w);
  const badge = k === 'pair' ? `<span class="kind-badge">👯 Twin door ${w.twin} of 2</span>` : k === 'sentence' ? '<span class="kind-badge">📜 Read the whole sentence</span>' : '';
  const body = k === 'sentence'
    ? `<div class="word sentence">${(w.text.match(/\S+/g) || []).map((t, i) => `<span class="sw" data-i="${i}">${esc(t)}</span>`).join(' ')}</div>`
    : `<div class="word">${esc(w.text)}</div>`;
  $('#sign').innerHTML = `
    ${badge}
    ${info?.ipa && k !== 'sentence' ? `<span class="ipa">/${esc(info.ipa.replace(/\s+/g, ' '))}/</span>` : ''}
    ${body}
    ${k === 'pair' ? `<div class="not-twin">not <b>${esc(w.pair)}</b> <button class="mini-hear" id="hear-twin" title="Hear the twin">🔊</button></div>` : ''}
    ${say && k !== 'sentence' ? `<div class="say">${say}</div>` : ''}
    ${w.hint ? `<div class="hint">💡 ${esc(w.hint)}</div>` : ''}`;
  $('#hear-twin') && ($('#hear-twin').onclick = () => play(voiceUrl(w.pair)).catch(() => {}));
}

function renderChips(weak = null, weakWords = []) {
  const info = S.info;
  const el = $('#chips');
  if (kind() === 'sentence') {
    const ws = word().text.match(/[\p{L}']+/gu) || [];
    const weakSet = new Set(weakWords.map((x) => x.toLowerCase()));
    el.style.display = '';
    el.innerHTML = `<div class="cap">Tap a word to hear it</div>` + ws.map((t, k) => `<button class="chip ${weakSet.has(t.toLowerCase()) ? 'weak' : ''}" data-w="${esc(t)}">${esc(t)}</button>`).join('');
    el.querySelectorAll('.chip').forEach((b) => (b.onclick = () => { b.classList.add('playing'); play(voiceUrl(b.dataset.w), { onEnd: () => b.classList.remove('playing') }).catch(() => b.classList.remove('playing')); }));
    return;
  }
  if (!info?.syllables || info.syllables.length < 2) { el.style.display = 'none'; return; }
  el.style.display = '';
  el.innerHTML = `<div class="cap">Tap a piece to hear it</div>` + info.syllables.map((s, k) =>
    `<button class="chip ${s.stress === 2 ? 'stress' : ''} ${weak && weak.ipa === s.ipa ? 'weak' : ''}" data-k="${k}">${esc(s.say)}</button>`).join('');
  el.querySelectorAll('.chip').forEach((b) => (b.onclick = () => saySyllable(+b.dataset.k, b)));
}

async function saySyllable(k, btn) {
  const s = S.info.syllables[k];
  btn?.classList.add('playing');
  try {
    const ipa = (s.stress === 2 ? 'ˈ' : '') + s.ipa;
    await play(voiceUrl(ipa, '&ipa=1&speed=0.8'), { onEnd: () => btn?.classList.remove('playing') });
  } catch { btn?.classList.remove('playing'); }
}

let targetEnv = null;
async function hear(speed) {
  if (S.rec) return;
  const w = word();
  setPipMood('think');
  try {
    const buf = await play(voiceUrl(w.text, speed !== 1 ? `&speed=${speed}` : ''), { onEnd: () => setPipMood('idle') });
    if (speed === 1 || !targetEnv) {
      targetEnv = envelope(buf.getChannelData(0), 90);
      drawWave($('#wave-target'), targetEnv, '#ffcf5a', true);
    }
  } catch (e) {
    await explainEngineTrouble('Pip lost his voice for a second — try again.');
  }
}

function resetMatcher() {
  targetEnv = null;
  for (const c of [$('#wave-target'), $('#wave-you')]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  drawFlat($('#wave-you'));
  const pass = PASS();
  $('#mark').style.left = pass + '%';
  $('#need').textContent = `door opens at ${pass}%`;
  $('#fill').style.width = '0';
  $('#fill').classList.remove('pass');
  $('#pct').textContent = '–';
  $('#heard').innerHTML = '';
}

function drawFlat(cv) {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.strokeStyle = 'rgba(95, 211, 174, .35)';
  g.setLineDash([6, 10]);
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, cv.height / 2); g.lineTo(cv.width, cv.height / 2); g.stroke();
  g.setLineDash([]);
}

function drawWave(cv, env, color, glitter = false) {
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height, mid = H / 2;
  g.clearRect(0, 0, W, H);
  const n = env.length;
  const grad = g.createLinearGradient(0, 0, W, 0);
  if (glitter) { grad.addColorStop(0, '#f2a93b'); grad.addColorStop(0.5, '#ffe28a'); grad.addColorStop(1, '#f2a93b'); }
  else { grad.addColorStop(0, '#5fd3ae'); grad.addColorStop(0.5, '#8fd3ff'); grad.addColorStop(1, '#c58bff'); }
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0, mid);
  for (let i = 0; i < n; i++) g.lineTo((i / (n - 1)) * W, mid - env[i] * (mid - 6));
  for (let i = n - 1; i >= 0; i--) g.lineTo((i / (n - 1)) * W, mid + env[i] * (mid - 6));
  g.closePath();
  g.globalAlpha = 0.85;
  g.fill();
  g.globalAlpha = 1;
  if (glitter) {
    g.fillStyle = '#fff6cf';
    for (let i = 0; i < n; i += 3) {
      const x = (i / (n - 1)) * W, y = mid + (Math.random() - 0.5) * env[i] * (mid - 6) * 2;
      g.fillRect(x, y, 2, 2);
    }
  }
}

let recTimer = null;
const tapMode = () => S.state?.settings?.tapToStop !== false;
function setMic(state, hint) {
  const m = $('#mic');
  if (!m) return;
  clearInterval(recTimer);
  m.classList.toggle('listening', state === 'listening');
  m.classList.toggle('thinking', state === 'thinking');
  m.classList.toggle('ready', state === 'idle');
  m.innerHTML = (state === 'thinking' ? SPIN_ICON : state === 'listening' && tapMode() ? STOP_ICON : MIC_ICON) + '<span class="ring"></span>';
  m.setAttribute('aria-label', state === 'listening' ? 'Tap to stop recording' : 'Tap and say the word');
  const h = $('#mic-hint');
  h.dataset.state = state;
  if (state === 'listening' && tapMode() && !hint) {
    const t0 = Date.now();
    const tick = () => (h.innerHTML = `<b class="rec-dot"></b>Recording ${((Date.now() - t0) / 1000).toFixed(0)}s · <u>tap to stop</u>`);
    tick();
    recTimer = setInterval(tick, 500);
    return;
  }
  h.textContent = hint || (state === 'listening' ? 'Listening… say it now' : state === 'thinking' ? 'Pip is listening closely…' : 'Tap to speak');
}

function stopRec() {
  if (S.rec) S.rec.stop();
}

async function listen() {
  if (S.busy) return;
  S.busy = true;
  stopPlayback();
  setMic('listening');
  setPipMood('think');
  const live = [];
  const cv = $('#wave-you');
  const rec = record({
    // Tap mode: the student ends the recording, so a pause to think never cuts them off.
    // The long limits are only a safety net in case they forget to tap stop.
    quietMs: tapMode() ? 600000 : ENG().quietMs || 850,
    maxMs: tapMode() ? 12000 : ENG().maxMs || 6000,
    waitMs: tapMode() ? 12000 : 5000,
    onLevel: (l) => {
      $('#mic')?.style.setProperty('--lvl', 1 + l * 0.35);
      live.push(l);
      if (live.length > 90) live.shift();
      drawWave(cv, Float32Array.from(live.length < 90 ? [...Array(90 - live.length).fill(0), ...live] : live), '', false);
    },
  });
  S.rec = rec;
  let res;
  try { res = await rec.done; } catch (e) {
    S.rec = null; S.busy = false; setMic('idle');
    return micBlocked();
  }
  S.rec = null;
  if (!res.heardSpeech || res.pcm16k.length < 3200) {
    S.busy = false;
    setMic('idle');
    drawFlat(cv);
    setPip('think', say('quiet'));
    return;
  }
  setMic('thinking');
  drawWave(cv, envelope(res.pcm16k, 90), '', false);
  const w = word();
  const helped = S.state.settings.helpingHand && S.tries >= (ENG().helpAfter || 4);
  let r;
  try {
    const extra = kind(w) === 'sentence' ? '&type=sentence' : kind(w) === 'pair' ? `&contrast=${encodeURIComponent(w.pair)}` : '';
    r = await api(`/api/assess?word=${encodeURIComponent(w.text)}&level=${level()}${helped ? '&helped=1' : ''}${extra}&student=${encodeURIComponent(S.student)}`, {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: res.pcm16k.buffer,
    });
  } catch (e) {
    S.busy = false;
    setMic('idle');
    if (!(await explainEngineTrouble(null, e))) setPip('think', say('glitch'));
    return;
  }
  S.tries++;
  S.totalTries++;
  S.best = Math.max(S.best, r.score || 0);
  if (r.heardNothing) {
    S.busy = false;
    setMic('idle');
    setPip('think', say('quiet'));
    return;
  }
  showScore(r);
  if (r.passed) await success(r);
  else await retry(r, helped);
  S.busy = false;
}

function showScore(r) {
  const pass = r.pass ?? PASS();
  $('#mark').style.left = pass + '%';
  $('#need').textContent = r.pass < PASS() ? `helping hand: ${pass}%` : `door opens at ${pass}%`;
  $('#fill').classList.toggle('pass', !!r.passed);
  requestAnimationFrame(() => ($('#fill').style.width = Math.max(4, r.score) + '%'));
  countUp($('#pct'), r.score);
  // Only when the door stays shut: the word-writer is often wrong about a correct attempt, and telling a
  // child who just passed "I heard: best" would be confusing and unfair.
  if (r.asr) $('#heard').innerHTML = `<small>[${esc(r.asr)}]</small> heard: <q>${esc((r.text || '').replace(/[.!?]+$/, '')) || '…nothing'}</q>`; // test mode
  else $('#heard').innerHTML = r.text && !r.passed && ENG().whisper !== 'off' ? `I think I heard: <q>${esc(r.text.replace(/[.!?]+$/, ''))}</q>` : '';
}

function countUp(el, to) {
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 900);
    el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))) + '%';
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function success(r) {
  if (kind() === 'sentence') paintSentence(r);
  setMic('thinking', 'The door is opening!');
  const door = $('#door');
  S.streak = S.tries === 1 ? (S.streak || 0) + 1 : 0;
  setPip('cheer', S.streak >= 3 && S.streak % 3 === 0 && tamil() ? say('streak') : say('win'));
  door.classList.add('open');
  confetti(door);
  const cheer = document.createElement('div');
  cheer.className = 'cheer';
  cheer.textContent = say('shout');
  $('#scene').appendChild(cheer);
  chime();
  if (S.session) api(`/api/sessions/${S.session.id}/result`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ word: word().text, tries: S.tries, score: r.score }) }).catch(() => {});
  S.wordsDone++;
  if (S.test) { // TEST MODE: stay on this word so every model can be tried on it
    await wait(1500);
    cheer.remove();
    door.classList.remove('open');
    setPip('idle', 'Test mode: still on this word. Try again, or switch model above.');
    return;
  }
  await wait(1900);
  $('#play').classList.add('walk-through');
  const fl = document.createElement('div');
  fl.className = 'flash go';
  document.body.appendChild(fl);
  await wait(800);
  fl.remove();
  $('#play').classList.remove('walk-through');
  cheer.remove();
  S.i++;
  if (S.i >= S.state.list.words.length) return showFinale();
  await loadWord();
}

function paintSentence(r) {
  if (!r.words) return;
  const spans = [...document.querySelectorAll('#sign .sw')];
  // match scored words to the sign's words in order (punctuation stays on the sign)
  let j = 0;
  for (const sp of spans) {
    const plain = sp.textContent.replace(/[^\p{L}']/gu, '').toLowerCase();
    while (j < r.words.length && r.words[j].text.replace(/[^\p{L}']/gu, '').toLowerCase() !== plain) j++;
    const w = r.words[j++];
    if (!w) continue;
    sp.classList.remove('good', 'ok', 'weak');
    sp.classList.add(w.score >= 65 ? 'good' : w.score >= 45 ? 'ok' : 'weak');
    sp.title = `${w.score}%`;
  }
}

async function retry(r, helped) {
  setMic('idle');
  const door = $('#door');
  door.classList.remove('rattle');
  void door.offsetWidth;
  door.classList.add('rattle');
  if (kind() === 'sentence') {
    paintSentence(r);
    renderChips(null, r.weakWords || []);
    const ws = (r.weakWords || []).slice(0, 3);
    setPip('think', ws.length
      ? `Nearly! Practise ${ws.map((x) => `<b>“${esc(x)}”</b>`).join(', ')} — tap ${ws.length > 1 ? 'them' : 'it'} below — then read it all again.`
      : say(r.score >= r.pass - 10 ? 'close' : 'try'));
    if (S.tries === 2) setTimeout(() => !S.busy && hear(0.85), 1400);
    return;
  }
  if (kind() === 'pair' && r.unclearTwin) {
    setPip('think', `Hmm, it was in between <b>“${esc(word().text)}”</b> and <b>“${esc(word().pair)}”</b>. Make the difference bigger! 🔍`);
    if (S.tries <= 2) setTimeout(async () => { if (S.busy) return; await play(voiceUrl(word().text)).catch(() => {}); await wait(700); play(voiceUrl(word().pair)).catch(() => {}); }, 1300);
    return;
  }
  if (kind() === 'pair' && r.soundedLike) {
    setPip('think', `That sounded more like <b>“${esc(r.soundedLike)}”</b>. Listen to both, then make <b>“${esc(word().text)}”</b> clearly different.`);
    if (S.tries <= 2) setTimeout(async () => { if (S.busy) return; await play(voiceUrl(word().text)).catch(() => {}); await wait(700); play(voiceUrl(word().pair)).catch(() => {}); }, 1300);
    return;
  }
  renderChips(r.weakest);
  highlightWeak(r.weakest);
  const weak = r.weakest?.say;
  const close = r.score >= (r.pass ?? PASS()) - 10;
  let msg;
  if (S.tries === 3) {
    msg = say('slow');
    $('#slow').classList.add('glow');
    setTimeout(() => $('#slow')?.classList.remove('glow'), 3000);
  } else if (S.state.settings.helpingHand && S.tries === (ENG().helpAfter || 4)) {
    msg = say('helped');
  } else if (weak && S.tries % 2 === 1) {
    msg = close ? `So close! Just make <b>“${esc(weak)}”</b> a little clearer.` : `Good try! Tap <b>“${esc(weak)}”</b> to hear that bit, then say the whole word.`;
  } else msg = close ? say('close') : say('try');
  setPip('think', msg);
  if (S.tries === 2 || S.tries === 5) setTimeout(() => !S.busy && hear(0.85), 1200);
}

function highlightWeak(weak) {
  // underline the weakest syllable on the sign's "sounds like" line
  const say = $('#sign .say');
  if (!say || !S.info?.syllables) return;
  say.innerHTML = '[ ' + S.info.syllables.map((s) => {
    const t = s.stress === 2 && S.info.syllables.length > 1 ? `<b>${esc(s.say)}</b>` : esc(s.say);
    return weak && s.ipa === weak.ipa ? `<span style="color:var(--berry);text-decoration:underline wavy;text-underline-offset:6px">${t}</span>` : t;
  }).join(' • ') + ' ]';
}

function showFinale() {
  const words = S.state.list.words;
  document.onkeydown = null;
  app.innerHTML = `
  <section class="screen finale">
    ${badge()}
    <span class="eyebrow">${tamil() ? pick(['Ella door-um open aayiduchu!', 'Oorum blood-uh, 10000 wala! 💥', 'Whistle podu! Full street open!', 'Enjoy Enjaami — mission complete!']) : 'Every door on Lantern Lane is open'}</span>
    <h1 class="title">${tamil() ? pick(['Mass pannita', 'Pinnitta', 'Kalakkita', 'Vera level', 'Hukum']) : 'Well done'}, <em>${esc(S.student)}</em>!</h1>
    <div class="street-done">${words.map((_, k) => miniDoor('done', doorColour(k))).join('')}</div>
    <div class="stats">You opened <b>${words.length}</b> magic door${words.length > 1 ? 's' : ''} in <b>${S.totalTries}</b> tries. ${tamil() ? 'Neenga oru <b>Pronunciation Star</b> ⭐ — Pip is doing a happy dance just for you!' : 'You’ve earned the <b>Brave Voice</b> badge!'}</div>
    <div class="actions"><button class="btn btn-gold" id="next">Next explorer →</button><button class="btn btn-ghost" id="last">◀ Ask the last word again</button><button class="btn btn-ghost" id="again">Play again</button></div>
  </section>`;
  for (let k = 0; k < 4; k++) setTimeout(() => confetti($('.badge-svg')), k * 350);
  chime(true);
  $('#next').onclick = () => { S.student = ''; showWelcome(); };
  $('#next').focus();
  document.onkeydown = (e) => { if (e.key === 'Enter' && document.querySelector('.finale') && !document.querySelector('.modal-back')) { e.preventDefault(); $('#next').click(); } };
  $('#again').onclick = () => startGame();
  $('#last').onclick = async () => { S.i = words.length - 1; S.wordsDone = Math.max(0, S.wordsDone - 1); renderPlay(); await loadWord(); };
}

// ---------- Pip ----------
function setPip(mood, html) {
  setPipMood(mood);
  const b = $('#bubble');
  if (!b) return;
  b.innerHTML = html;
  b.style.animation = 'none';
  void b.offsetWidth;
  b.style.animation = '';
}
function setPipMood(mood) {
  const p = $('#pip');
  if (p && !p.querySelector(`.mood-${mood}`)) p.innerHTML = pip(mood);
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
/** When the speech engine itself is down, say so plainly (instead of "try again" forever). Returns true if it was. */
async function explainEngineTrouble(fallbackToast, err) {
  let st = null;
  try { st = await api('/api/status'); } catch {}
  const down = st?.stage === 'error' || /ENGINE_FAILED/.test(err?.message || '');
  const starting = !down && (st && !st.ready || /ENGINE_STARTING/.test(err?.message || ''));
  if (down) {
    setPip('think', `Oh no — my voice and ears are not working on this laptop. 🛠️<br/><small>Teacher: open <b>Teacher → Settings → System check</b>. ${esc(st?.hint || '')}</small>`);
    return true;
  }
  if (starting) { setPip('think', 'I am still waking up — give me a minute, then try again! ⏳'); return true; }
  if (fallbackToast) toast(fallbackToast);
  return false;
}
// ---------- cheers ----------
// Teens, not toddlers: warm and a little cheeky, never babyish. Two voices, chosen in Teacher > Settings:
// "tamil" (Tanglish, the default) and "british" (the original). {n} is the student's name.
// Every line lives here, in one place, so a teacher or a Tamil speaker can reword any of them.
const tamil = () => S.state?.settings?.cheers !== 'british';
const LINES = {
  tamil: {
    hello: [
      'Vanakkam, <b>{n}</b>! Muthalla kelunga, appuram mic-ai thattitu sollunga.',
      'Hi <b>{n}</b>! Listen to me first, then tap the mic and say it.',
      '<b>{n}</b> vandhaachu! 🔥 Show-va start pannalaamaa?',
      'Vaathi coming! 😎 <b>{n}</b>, ready-aa? Kelunga, appuram sollunga.',
      'Welcome <b>{n}</b>! Indha street-la ella door-um unga voice-ku dhaan wait pannudhu.',
    ],
    next: [
      'Adutha door! Kelunga, appuram try pannalam.', 'Next door, {n}! Take your time.', 'Idhu vera colour door! Listen carefully…',
      'Next level unlocked, {n}! 🎮', 'Adutha door ready, {n}. Plan panni pannanum! 😄', 'Inga innoru door, {n} — chill-a kelunga, appuram sollunga.',
    ],
    win: [
      'Mass panrenga {n}! 🔥 Door-ae thirandhuduchu!', 'Majaa! {n} pinnitta! 🎉', 'Semma, {n}! Clear-a sonna.', 'Kalakkita {n}! Adutha door-ku poalam!',
      'Vera level, {n}! Super-a sonna.', 'Oorum blood-uh, 10000 wala! 💥 {n} on fire!', 'Hukum! 👑 {n} ka hukum — door open!',
      'Whistle podu! 🥳 {n} sonnadhu perfect!', 'Arabic Kuthu level performance, {n}! 💃', 'Kaavaalaa vibe! 🕺 {n} nailed it!',
      'Enjoy Enjaami! 🎶 Door-um happy, naanum happy, {n}!', 'Gethu-u {n}! 😎 Pattaya kelappu!', 'Thara local mass, {n}! 🔥',
      'Theeya velai seiyyanum Kumaru — {n} seidhuttaanga! 💪', 'Vera maari, vera maari! {n} sonnadhu top-u!', 'Rowdy Baby step podu, {n}! 🎉',
      'Jolly O Gymkhana! 🎊 {n} rocked it!', 'Kolamass {n}! Pip-ae shock aayitaan! 😲', 'Thalaivar alappara! ✨ {n} is the boss!',
    ],
    streak: [
      '{n} hat-trick adichaachu! 🏏🔥 Moonu door, first try!', 'Ayyo, {n} unstoppable! 🚀 Streak continues!', 'Single take king/queen {n}! 👑',
      'Idhu dhaan da mass, {n}! First try-la ellam open! 💥', 'Comboooo! 🎮 {n} streak on fire!',
    ],
    shout: ['Mass!', 'Semma!', 'Vera level!', 'Kalakkita!', 'Majaa!', 'Gethu!', 'Hukum! 👑', 'Whistle podu!', 'Pinnitta!', '10000 wala! 💥', 'Kolamass!', 'Super!'],
    close: [
      'Konjam dhaan bakki, {n}! Innoru thadava.', 'Almost there! Konjam clear-a sollunga.', 'Door aadidhu! Innoru try, ungalaala mudiyum!',
      'Ennada nadakkudhu inga?! 😄 Door almost open, {n}!', 'Aaha… innum konjam dhaan, {n}! One more!', 'Goal post-la adichitta, {n}! ⚽ Next shot goal!',
    ],
    try: [
      'Parava illa, {n}! Innoru thadava try pannalam.', 'Nalla muyarchi! Listen once more, then say it slowly.', 'Bayame vendaam, unnala mudiyum, {n}!',
      'Adutha thadava pidichidalam! Copy me.', 'Chill {n}, Rome wasn’t built in one day. Innoru try! 😌', 'Plan panni pannanum, {n} — kelunga, appuram slow-a sollunga.',
      'Ellame practice dhaan, {n}. Next try namma dhaan! 💪', 'Hero entry konjam late aagum, {n}. Try again! 🎬',
    ],
    quiet: [
      'Sound konjam kammiya irukku. Mic kitta vandhu konjam sathama sollunga.', 'Onnum kekala. Tap the mic and say the word out loud.',
      'A little louder, {n}. I could barely hear that!', 'Enna, silent mode-la irukeengala {n}? 🤫 Sathama sollunga!', 'Volume-a yethunga, {n}! 🔊 Pip-ku konjam kaadhu chinnadhu.',
    ],
    glitch: ['Oops, something glitched on my side. Try once more?', 'Signal poyiduchu 😅 Innoru thadava, {n}?'],
    twin: ['Twin doors, {n}! 👯 Rendum kitta kitta irukkum — kelunga, difference pidinga.', 'Twin doors! Say this one so it is clearly NOT its twin, {n}.'],
    sentence: ['Sentence door, {n}! 📜 Ellaa word-um clear-a, nidhaanama padinga.', 'A whole sentence, {n}! Read it slowly and clearly. 📜'],
    slow: ['Slow-a poalam, {n}. Tap the <b>snail</b> and listen to every bit.', 'Snail mode on 🐌 — {n}, ovvoru bit-um kelunga.'],
    helped: ['I have made this door a tiny bit easier. Unnala mudiyum, {n}!', 'Konjam help panren, {n} — door ippo konjam easy. Go! 💪'],
  },
  british: {
    hello: ['Hello, <b>{n}</b>! Listen to me first, then tap the golden mic and say it.'],
    next: ['A new door! Have a listen first.', 'Next door! Hear it, then have a go.', 'Another door! Take your time.'],
    win: ['Brilliant! Listen to that door creak open!', 'Spot on! Clear as a bell.', 'Smashing! On to the next door!', 'Lovely and clear — the door heard you!', 'Splendid! You sound properly British!'],
    shout: ['Brilliant!', 'Spot on!', 'Smashing!', 'Splendid!', 'Top marks!', 'Lovely!'],
    close: ['Ooh, so close! One more go.', 'Nearly there! A little clearer this time.', 'The door wobbled! Try once more.'],
    try: ['Good try! Listen once more, then say it nice and slowly.', 'Nearly! Take a deep breath and have another go.', 'That’s okay — doors can be stubborn. Try again!', 'Listen to how I say it, then copy me.'],
    quiet: ['I didn’t quite hear you. Get a bit closer to the mic and say it loudly!', 'Hmm, it went very quiet. Tap the mic and say the word out loud.'],
    glitch: ['Oops, my ears got muddled. Try once more?'],
    twin: ['Twin doors! These two words are very alike. Say this one so it is clearly NOT the other.'],
    sentence: ['A sentence door! Read the whole line slowly and clearly.'],
    slow: ['Let’s slow down together. Tap the <b>snail</b> and listen to every bit.'],
    helped: ['I’ll hold my lantern a little higher — the door is a tiny bit easier now. You’ve got this!'],
  },
};
const lastLine = {};
const say = (k) => {
  const set = LINES[tamil() ? 'tamil' : 'british'][k] || LINES.british[k];
  let line = pick(set);
  for (let i = 0; i < 4 && set.length > 1 && line === lastLine[k]; i++) line = pick(set);
  lastLine[k] = line;
  return line.replaceAll('{n}', esc(S.student));
};

// ---------- effects ----------
function confetti(el) {
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const bits = ['✦', '★', '✧', '❤', '✦', '★'];
  const colours = ['#ffcf5a', '#ff7a6b', '#5fd3ae', '#8fd3ff', '#fff4dc', '#d9487a'];
  for (let i = 0; i < 34; i++) {
    const s = document.createElement('span');
    s.className = 'burst';
    s.textContent = pick(bits);
    const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 260;
    s.style.cssText = `left:${cx}px;top:${cy}px;color:${pick(colours)};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 80}px;--rot:${Math.random() * 360}deg;font-size:${14 + Math.random() * 20}px`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1400);
  }
}
function chime(big = false) {
  try {
    const c = audioCtx();
    const notes = big ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [659.25, 830.61, 987.77, 1318.5];
    notes.forEach((f, k) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      const t = c.currentTime + k * 0.09;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + 0.75);
    });
  } catch {}
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

showWelcome().then(() => { const t = new URLSearchParams(location.search).get('hub'); if (t) openTeacher(t); });


// ---------- TEST MODE (remove when model testing is done) ----------
// Pick the speech-to-text model and the word from dropdowns; a pass does not move to the next door.
const testPanel = document.createElement('div');
testPanel.id = 'test-panel';
async function mountTestPanel() {
  let info;
  try { info = await api('/api/asr'); } catch { return; } // only exists when the server runs in test mode
  S.test = true;
  ($('.pip-col') || document.body).appendChild(testPanel); // in the left column, clear of the mic controls
  const words = S.state?.list?.words || [];
  const draw = (i) => {
    testPanel.innerHTML = `<b>TEST MODE</b>
      <label>Model <select id="tp-model" ${i.switching ? 'disabled' : ''}>${i.choices.map((c) => `<option value="${c.id}" ${c.id === i.current ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
      <label>Word <select id="tp-word">${words.map((w, k) => `<option value="${k}" ${k === S.i ? 'selected' : ''}>${esc(w.text)}</option>`).join('')}</select></label>
      <span class="tp-state">${i.switching ? `⏳ loading ${esc(i.switching)}…` : i.error ? `⚠ ${esc(i.error.slice(0, 120))}` : `✓ using ${esc(i.current)}`}</span>`;
    $('#tp-model').onchange = async (e) => { draw(await api('/api/asr', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: e.target.value }) })); poll(); };
    $('#tp-word').onchange = async (e) => { S.i = +e.target.value; S.tries = 0; await loadWord(); };
  };
  const poll = async () => { for (;;) { await wait(1500); const n = await api('/api/asr').catch(() => null); if (!n) return; draw(n); if (!n.switching) return; } };
  draw(info);
  if (info.switching) poll();
}
