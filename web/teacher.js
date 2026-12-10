// Teacher & Volunteer Hub: PIN gate, word sets (one per week or day), class settings, report and backup.
import { api, toast, showWelcome, IS_WEB } from './app.js';
/** Website: a class is its link — open it (the hub reopens on `tab`). */
export const goClass = (code, tab = 'classes') => code && (location.href = `/c/${code}?hub=${tab}`);
import { play, audioCtx, record, micReady } from './audio.js';
import { engineView, bindEngine, voiceView, bindVoice } from './tuning.js';
import { classesView, bindClasses, enableDrop, downloadClass } from './classes.js';
import { openSuggest, aiCardView, bindAiCard, openLibrary } from './ai.js';
import { sysCardView, bindSysCard } from './syscheck.js';
/** One typed line -> lesson items. 'ship / sheep' = twin pair; 4+ words or ending . ? ! = sentence; else words split by commas. */
export function parseLines(raw) {
  const out = [];
  for (const line of String(raw).split(/\n+/).map((x) => x.trim()).filter(Boolean)) {
    const m = line.match(/^([\p{L}'-]+)\s*(?:\/|\bvs\.?\b|\||↔)\s*([\p{L}'-]+)$/iu);
    if (m) { out.push({ type: 'pair', text: m[1], pair: m[2] }); continue; }
    if (line.split(/\s+/).length >= 4 || /[.?!]$/.test(line)) { out.push({ type: 'sentence', text: line }); continue; }
    for (const w of line.split(/[,;]+/).map((x) => x.trim()).filter(Boolean)) out.push({ type: 'word', text: w });
  }
  return out;
}
const KIND = { word: ['🚪', 'Word door'], pair: ['👯', 'Twin doors'], sentence: ['📜', 'Sentence door'] };
let aiSt = null; // AI helper status (loaded once per hub visit)
let inboxInfo = null;
const loadAi = async () => { try { aiSt = await tapi('/api/teacher/ai/status'); } catch { aiSt = null; } };
import { logo } from './art.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let token = sessionStorage.getItem('teacher') || '';
let T = null; // teacher state
let editing = null; // list being edited (copy)
let tab = 'words';
let saveTimer = null;

const tapi = (url, opts = {}) => api(url, { ...opts, headers: { 'content-type': 'application/json', 'x-teacher': token, ...(opts.headers || {}) } });

export async function openTeacher(startTab) {
  if (startTab) tab = startTab;
  if (token) {
    try { T = await tapi('/api/teacher/state'); return render(); } catch { token = ''; }
  }
  pinModal();
}

function pinModal() {
  const m = document.createElement('div');
  m.className = 'modal-back';
  m.innerHTML = `<form class="modal" autocomplete="off">
    <h2>Teacher’s key 🔑</h2>
    <p>Enter the class PIN to open the Teacher &amp; Volunteer Hub.</p>
    <input class="pin-input" type="password" inputmode="numeric" maxlength="8" autofocus />
    <div class="row"><button type="button" class="btn btn-ghost btn-small" id="cancel">Back</button><button class="btn btn-gold btn-small">Unlock</button></div>
    <div class="tip">First time? The PIN is <b>1234</b>. Change it in Settings.</div>
  </form>`;
  document.body.appendChild(m);
  const inp = $('.pin-input', m);
  setTimeout(() => inp.focus(), 50);
  $('#cancel', m).onclick = () => m.remove();
  m.onkeydown = (e) => { if (e.key === 'Escape') m.remove(); };
  m.onclick = (e) => { if (e.target === m) m.remove(); };
  $('form', m).onsubmit = async (e) => {
    e.preventDefault();
    let r;
    try {
      r = await api('/api/teacher/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: inp.value }) });
    } catch {
      inp.classList.remove('bad'); void inp.offsetWidth; inp.classList.add('bad'); inp.value = ''; inp.focus();
      return;
    }
    token = r.token;
    sessionStorage.setItem('teacher', token);
    T = r.state;
    m.remove();
    render();
  };
}

let aiTried = false;
function render() {
  document.onkeydown = null;
  if (!aiTried) { aiTried = true; loadAi().then(() => (tab === 'words' || tab === 'settings') && $('.hub') && render()); }
  if (!editing || !T.lists.some((l) => l.id === editing.id)) editing = clone(T.lists.find((l) => l.id === T.activeListId) || T.lists[0] || null);
  const app = $('#app');
  app.innerHTML = `
  <section class="screen hub">
    <header class="hub-top">
      <div class="hub-brand"><button class="back-doors" id="back-doors" title="Back to the doors (Esc)">◀ <span>Back</span></button>${logo('small')}<div><div class="hub-title">Teacher &amp; Volunteer Hub</div><button class="class-pick" id="class-pick" title="Switch or share classes">${esc(T.className || T.settings.className || 'English Class')} <span>▾</span></button></div></div>
      <nav class="tabs" role="tablist">
        ${[['words', 'Word sets'], ['classes', 'Classes'], ['report', 'Report'], ['voice', 'Voice check'], ['engine', 'Listening'], ['settings', 'Settings']].map(([k, l]) => `<button role="tab" class="tab ${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}
      </nav>
      <div class="hub-actions"><button class="btn btn-ghost btn-small" id="lock">Lock</button><button class="btn btn-gold" id="open-doors">Open the doors! <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 22V9a7 7 0 0 1 14 0v13z" fill="#3b2604"/><path d="M7 22V9.5L11 11v11z" fill="#c43a32"/><circle cx="10" cy="16" r="1" fill="#ffd56b"/></svg></button></div>
    </header>
    <div class="hub-body">${tab === 'words' ? wordsView() : tab === 'classes' ? classesView(T, inboxInfo) : tab === 'report' ? reportView() : tab === 'voice' ? voiceView(T) : tab === 'engine' ? engineView(T) : settingsView()}</div>
  </section>`;
  app.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
  $('#lock').onclick = () => { token = ''; sessionStorage.removeItem('teacher'); showWelcome(); };
  $('#open-doors').onclick = async () => { await flushSave(); showWelcome(); };
  $('#back-doors').onclick = async () => { await flushSave(); showWelcome(); };
  // Esc = back to the doors (unless a dialog or menu is open, or the teacher is typing)
  document.onkeydown = (e) => {
    if (e.key !== 'Escape' || document.querySelector('.modal-back, .class-menu')) return;
    if (e.target.closest?.('input, textarea, select')) { e.target.blur(); return; }
    $('#back-doors')?.click();
  };
  const done = (nt, goTab) => { T = nt; if (goTab) tab = goTab; editing = null; render(); };
  enableDrop(tapi, done);
  $('#class-pick').onclick = (e) => classMenu(e.currentTarget, done);
  if (tab === 'classes') {
    bindClasses(T, tapi, token, done);
    if (!inboxInfo) tapi('/api/teacher/class/inbox').then((x) => { inboxInfo = x; if (tab === 'classes') render(); }).catch(() => {});
  }
  if (tab === 'words') bindWords();
  if (tab === 'report') bindReport();
  if (tab === 'settings') bindSettings();
  if (tab === 'engine') bindEngine(T, tapi, (nt) => { T = nt; render(); });
  if (tab === 'voice') bindVoice(T, tapi, (nt) => { T = nt; render(); });
}

const clone = (x) => (x ? JSON.parse(JSON.stringify(x)) : null);
const fmtDate = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const fmtTime = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// ---------- word sets ----------
function wordsView() {
  const l = editing;
  return `
  <div class="sets">
    <aside class="set-list">
      <div class="set-head"><h2>Word sets</h2><button class="btn btn-gold btn-small" id="new-set">+ New set</button></div>
      <p class="help">Make one set for each week or day. The one marked <b>Today</b> is what the children play.</p>
      <ul>${T.lists.map((s) => `
        <li><button class="set ${editing && s.id === editing.id ? 'sel' : ''}" data-id="${s.id}">
          <span class="set-name">${esc(s.name)}</span>
          <span class="set-meta">${s.words.length} word${s.words.length === 1 ? '' : 's'} · ${fmtDate(s.updatedAt || Date.now())}</span>
          ${s.id === T.activeListId ? '<span class="today">Today</span>' : ''}
        </button></li>`).join('')}</ul>
    </aside>
    ${l ? `
    <section class="paper editor">
      <div class="ed-head">
        <input class="set-title" id="set-name" value="${esc(l.name)}" maxlength="60" aria-label="Set name" />
        <span class="saved" id="saved">All changes saved</span>
      </div>
      <input class="set-goal" id="set-goal" value="${esc(l.goal || '')}" maxlength="200" placeholder="🎯 Lesson goal (optional) — Pip says it at the first door, e.g. “Tongue between the teeth for th.”"/>
      <form class="add-row" id="add-form" autocomplete="off">
        <input id="add-word" placeholder="Add: a word · twin pair like  ship / sheep  · or a whole sentence. Paste many lines at once." />
        <button class="btn btn-gold btn-small">Add</button>
        <button type="button" class="btn btn-ghost btn-small dark" id="lib-open" title="Ready-made pronunciation lessons">📚 Library</button>
        ${aiSt?.enabled && aiSt.providers.some((p) => p.keys.length) ? '<button type="button" class="btn btn-ghost btn-small dark ai-btn" id="ai-suggest">✨ AI helper</button>' : ''}
      </form>
      <ol class="words" id="words">
        ${l.words.map((w, k) => {
          const t = w.type || 'word';
          const main = t === 'pair'
            ? `<span class="w-pair"><input class="w-text" value="${esc(w.text)}" maxlength="40" aria-label="Twin 1"/><span class="vs">vs</span><input class="w-pairtext" value="${esc(w.pair)}" maxlength="40" aria-label="Twin 2"/></span>`
            : t === 'sentence'
              ? `<input class="w-text w-sentence" value="${esc(w.text)}" maxlength="160" aria-label="Sentence ${k + 1}"/>`
              : `<input class="w-text" value="${esc(w.text)}" maxlength="40" aria-label="Word ${k + 1}" />`;
          return `
          <li class="wrow kind-${t}" data-k="${k}">
            <span class="num" title="${KIND[t][1]}">${KIND[t][0]}</span>
            ${main}
            ${t === 'sentence' ? '' : `<span class="w-say" data-say="${esc(w.text)}">…</span>`}
            <input class="w-hint" value="${esc(w.hint || '')}" maxlength="120" placeholder="${t === 'pair' ? 'Tip, e.g. ship is short' : 'Optional hint'}" />
            <span class="w-tools">
              <button class="icon" data-act="hear" title="Hear it">🔊</button>
              <button class="icon" data-act="up" title="Move up" ${k === 0 ? 'disabled' : ''}>↑</button>
              <button class="icon" data-act="down" title="Move down" ${k === l.words.length - 1 ? 'disabled' : ''}>↓</button>
              <button class="icon del" data-act="del" title="Remove">✕</button>
            </span>          </li>`;
        }).join('') || `<li class="empty">No words yet. Add today’s words above ✏️</li>`}
      </ol>
      <div class="ed-foot">
        ${l.id === T.activeListId ? `<span class="is-today">⭐ The children are playing this set</span>` : `<button class="btn btn-gold" id="use-today">Use this set for today’s class</button>`}
        <span class="grow"></span>
        <button class="btn btn-ghost btn-small dark" id="dup">Duplicate</button>
        <button class="btn btn-ghost btn-small dark danger" id="del-set">Delete set</button>
      </div>
    </section>` : `<section class="paper editor"><p class="help">Create your first word set →</p></section>`}
  </div>`;
}

function bindWords() {
  $('#new-set').onclick = async () => {
    await flushSave();
    const n = T.lists.length + 1;
    const name = `Week ${n} · ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
    T = await tapi('/api/teacher/lists', { method: 'POST', body: JSON.stringify({ name, words: [] }) });
    editing = clone(T.lists.find((l) => l.name === name));
    render();
    $('#add-word')?.focus();
  };
  document.querySelectorAll('.set').forEach((b) => (b.onclick = async () => {
    await flushSave();
    editing = clone(T.lists.find((l) => l.id === b.dataset.id));
    render();
  }));
  if (!editing) return;
  $('#set-name').oninput = (e) => { editing.name = e.target.value; queueSave(); };
  $('#set-goal').oninput = (e) => { editing.goal = e.target.value; queueSave(); };
  $('#ai-suggest') && ($('#ai-suggest').onclick = async () => {
    await flushSave();
    openSuggest(T, editing, tapi, async (words, title) => {
      if (title && editing.words.length === 0 && /^(Week \d+|New set|New list)$/i.test(editing.name)) editing.name = title;
      if (!editing.goal && words.goal) editing.goal = words.goal;
      editing.words.push(...words.slice(0, 40 - editing.words.length));
      await saveNow();
      render();
    });
  });
  $('#add-form').onsubmit = (e) => {
    e.preventDefault();
    const items = parseLines($('#add-word').value);
    if (!items.length) return;
    const key = (w) => `${w.type || 'word'}:${w.text.toLowerCase()}:${(w.pair || '').toLowerCase()}`;
    const have = new Set(editing.words.map(key));
    let added = 0;
    for (const it of items) if (!have.has(key(it)) && editing.words.length < 40) { editing.words.push(it); have.add(key(it)); added++; }
    $('#add-word').value = '';
    if (added < items.length) toast(added ? `Added ${added}. Skipped repeats.` : 'That word is already in the set.');
    saveNow().then(() => { render(); $('#add-word').focus(); });
  };
  $('#add-word').onpaste = (e) => {
    const text = e.clipboardData.getData('text');
    if (/\n/.test(text.trim())) { e.preventDefault(); $('#add-word').value = text; $('#add-form').requestSubmit(); }
  };
  document.querySelectorAll('.wrow').forEach((row) => {
    const k = +row.dataset.k;
    $('.w-text', row).oninput = (e) => { editing.words[k].text = e.target.value; queueSave(); };
    $('.w-text', row).onchange = () => editing.words[k].type !== 'sentence' && sayLine(row, editing.words[k].text);
    $('.w-pairtext', row) && ($('.w-pairtext', row).oninput = (e) => { editing.words[k].pair = e.target.value; queueSave(); });
    $('.w-hint', row).oninput = (e) => { editing.words[k].hint = e.target.value; queueSave(); };
    row.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
      const a = b.dataset.act;
      if (a === 'hear') {
        audioCtx(); b.textContent = '⏳';
        const it = editing.words[k];
        try {
          await play(`/api/speak?text=${encodeURIComponent(it.text)}&voice=${T.settings.voice}`);
          if (it.type === 'pair') { await new Promise((r) => setTimeout(r, 900)); await play(`/api/speak?text=${encodeURIComponent(it.pair)}&voice=${T.settings.voice}`); }
        } catch { toast('Voice is still warming up — try in a moment.'); }
        b.textContent = '🔊'; return;
      }
      if (a === 'up' && k > 0) [editing.words[k - 1], editing.words[k]] = [editing.words[k], editing.words[k - 1]];
      if (a === 'down' && k < editing.words.length - 1) [editing.words[k + 1], editing.words[k]] = [editing.words[k], editing.words[k + 1]];
      if (a === 'del') editing.words.splice(k, 1);
      await saveNow();
      render();
    }));
    if (editing.words[k].type !== 'sentence') sayLine(row, editing.words[k].text);
  });
  $('#lib-open').onclick = async () => { await flushSave(); openLibrary(T, tapi, (st) => { T = st; editing = clone(T.lists.find((x) => x.id === st.addedId)); render(); }); };
  $('#use-today') && ($('#use-today').onclick = async () => {
    await flushSave();
    T = await tapi('/api/teacher/active', { method: 'POST', body: JSON.stringify({ id: editing.id }) });
    toast('Done! The children will see this set.');
    render();
  });
  $('#dup').onclick = async () => {
    await flushSave();
    T = await tapi(`/api/teacher/lists/${editing.id}?copy=1`, { method: 'POST' });
    editing = clone(T.lists[0]);
    toast('Copied. Rename it for next week!');
    render();
    $('#set-name').select();
  };
  $('#del-set').onclick = async () => {
    if (!confirm(`Delete “${editing.name}”? This cannot be undone.`)) return;
    T = await tapi(`/api/teacher/lists/${editing.id}`, { method: 'DELETE' });
    editing = null;
    render();
  };
}

const sayCache = new Map();
async function sayLine(row, text) {
  const el = $('.w-say', row);
  if (!text.trim()) { el.textContent = ''; return; }
  try {
    let info = sayCache.get(text);
    if (!info) { info = await api('/api/word?w=' + encodeURIComponent(text)); sayCache.set(text, info); }
    el.innerHTML = info.syllables.map((s) => (s.stress === 2 && info.syllables.length > 1 ? `<b>${esc(s.say)}</b>` : esc(s.say))).join(' · ');
    el.title = '/' + info.ipa + '/';
  } catch { el.textContent = ''; }
}

function queueSave() {
  $('#saved') && ($('#saved').textContent = 'Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}
async function flushSave() { if (saveTimer) { clearTimeout(saveTimer); await saveNow(); } }
async function saveNow() {
  saveTimer = null;
  if (!editing) return;
  T = await tapi('/api/teacher/lists', { method: 'POST', body: JSON.stringify(editing) });
  const fresh = T.lists.find((l) => l.id === editing.id);
  if (fresh) editing.words.forEach((w, i) => (w.id = fresh.words[i]?.id));
  $('#saved') && ($('#saved').textContent = 'All changes saved ✓');
}

// ---------- report ----------
function reportView() {
  const ss = T.sessions;
  const tough = new Map();
  for (const s of ss) for (const r of s.results) {
    const t = tough.get(r.word) || { word: r.word, tries: 0, n: 0 };
    t.tries += r.tries; t.n++;
    tough.set(r.word, t);
  }
  const hard = [...tough.values()].map((t) => ({ ...t, avg: t.tries / t.n })).sort((a, b) => b.avg - a.avg).slice(0, 8);
  return `
  <div class="report">
    <section class="paper">
      <h2>Who played</h2>
      ${ss.length ? `<table class="tbl"><thead><tr><th>Explorer</th><th>Word set</th><th>When</th><th>Doors opened</th><th>Tries</th><th>Trickiest word</th></tr></thead><tbody>
        ${ss.map((s) => {
          const tries = s.results.reduce((a, r) => a + r.tries, 0);
          const worst = [...s.results].sort((a, b) => b.tries - a.tries)[0];
          return `<tr><td><b>${esc(s.student)}</b></td><td>${esc(s.listName || '')}</td><td>${fmtTime(s.startedAt)}</td>
            <td><span class="pill ${s.results.length >= s.total ? 'ok' : ''}">${s.results.length} / ${s.total}</span></td><td>${tries}</td>
            <td>${worst && worst.tries > 1 ? `${esc(worst.word)} <small>(${worst.tries} tries)</small>` : '—'}</td></tr>`;
        }).join('')}</tbody></table>` : `<p class="help">No one has played yet. When children play, their progress appears here.</p>`}
    </section>
    <section class="paper side">
      <h2>Words to practise together</h2>
      <p class="help">Average tries before the door opened.</p>
      ${hard.length ? `<ul class="hard">${hard.map((h) => `<li><span>${esc(h.word)}</span><span class="bar"><i style="width:${Math.min(100, h.avg * 16)}%"></i></span><b>${h.avg.toFixed(1)}</b></li>`).join('')}</ul>` : '<p class="help">Nothing yet.</p>'}
      ${ss.length ? `<button class="btn btn-ghost btn-small dark danger" id="clear">Clear the report</button>` : ''}
    </section>
  </div>`;
}
function bindReport() {
  $('#clear') && ($('#clear').onclick = async () => {
    if (!confirm('Clear the whole class report?')) return;
    T = await tapi('/api/teacher/sessions', { method: 'DELETE' });
    render();
  });
}

// ---------- settings ----------
const VOICES = [
  ['bf_emma', 'Emma', 'Warm, clear — best for children'], ['bf_isabella', 'Isabella', 'Bright and friendly'],
  ['bm_george', 'George', 'Calm, deeper voice'], ['bm_fable', 'Fable', 'Storyteller'], ['bm_lewis', 'Lewis', 'Gentle'], ['bf_alice', 'Alice', 'Soft'],
];
function settingsView() {
  const s = T.settings;
  return `
  <div class="settings">
    <section class="paper">
      <h2>How strict are the doors?</h2>
      <div class="levels">
        ${[['beginner', 'Beginner', '🌱', 'Opens for a clear try. Accent-friendly (v/w, rolled r are fine).'], ['intermediate', 'Intermediate', '🌿', 'Every sound must be right. Recommended for most classes.'], ['advanced', 'Advanced', '🌳', 'Close to British (RP) pronunciation, sound by sound.']]
          .map(([k, l, e, d]) => `<button class="lvl ${s.level === k ? 'on' : ''}" data-lvl="${k}"><span class="e">${e}</span><b>${l}</b><small>${d}</small></button>`).join('')}
      </div>
      <label class="toggle"><input type="checkbox" id="tap" ${s.tapToStop !== false ? 'checked' : ''}/><span class="sw"></span>
        <span><b>Tap to start, tap to stop</b><small>Students press the mic to record and press it again when done, so a pause never cuts them off. Turn off for automatic stopping.</small></span></label>
      <label class="toggle"><input type="checkbox" id="tamil" ${s.cheers !== 'british' ? 'checked' : ''}/><span class="sw"></span>
        <span><b>Tamil cheers</b><small>“Mass pannura!”, “Semma!” and other encouragement in Tanglish. Off gives the original British lines.</small></span></label>
      <label class="toggle"><input type="checkbox" id="helping" ${s.helpingHand ? 'checked' : ''}/><span class="sw"></span>
        <span><b>Helping hand</b><br/><small>After 4 tries on one word, the door gets a tiny bit easier, so nobody gets stuck and upset.</small></span></label>
    </section>
    <section class="paper">
      <h2>Pip’s British voice</h2>
      <div class="voices">${VOICES.map(([id, n, d]) => `<div class="voice ${s.voice === id ? 'on' : ''}" data-v="${id}"><button class="pick" data-v="${id}"><b>${n}</b><small>${d}</small></button><button class="icon" data-try="${id}" title="Listen">🔊</button></div>`).join('')}</div>
      <h2 style="margin-top:22px">Class</h2>
      <div class="field"><label>Class name</label><input id="class-name" value="${esc(s.className || '')}" maxlength="60"/></div>
      <form class="field" id="pin-form"><label>Change teacher PIN</label><div class="inline"><input id="new-pin" type="password" inputmode="numeric" maxlength="8" placeholder="4–8 digits"/><button class="btn btn-gold btn-small">Save PIN</button></div></form>
    </section>
    <div class="col">
    ${sysCardView()}
    ${aiCardView(aiSt)}
    <section class="paper">
      <h2>Tips for the session</h2>
      <ul class="tips">
        <li>Use a headset microphone if you can — it hears children far better in a noisy classroom.</li>
        <li>Students can play with the keyboard: <kbd>Enter</kbd> or <kbd>Space</kbd> to speak, <kbd>H</kbd> to hear, <kbd>S</kbd> slowly, <kbd>Esc</kbd> to stop.</li>
        <li>New words each week? Edit the set here, then <b>Classes → Save as a file</b> and share that one file with the other laptops.</li>
      </ul>
    </section>
    </div>
  </div>`;
}
function bindSettings() {
  const save = async (patch, msg = 'Saved ✓') => { T = await tapi('/api/teacher/settings', { method: 'POST', body: JSON.stringify(patch) }); toast(msg); render(); };
  document.querySelectorAll('.lvl').forEach((b) => (b.onclick = () => save({ level: b.dataset.lvl })));
  $('#helping').onchange = (e) => save({ helpingHand: e.target.checked });
  $('#tap').onchange = (e) => save({ tapToStop: e.target.checked });
  $('#tamil').onchange = (e) => save({ cheers: e.target.checked ? 'tamil' : 'british' });
  document.querySelectorAll('.pick').forEach((b) => (b.onclick = () => save({ voice: b.dataset.v }, 'Pip will use this voice.')));
  document.querySelectorAll('[data-try]').forEach((b) => (b.onclick = async () => {
    audioCtx(); b.textContent = '⏳';
    try { await play(`/api/speak?text=${encodeURIComponent('Hello! Say the magic word: butterfly.')}&voice=${b.dataset.try}`); } catch { toast('Voice is still warming up.'); }
    b.textContent = '🔊';
  }));
  $('#class-name').onchange = (e) => save({ className: e.target.value });
  $('#pin-form').onsubmit = async (e) => {
    e.preventDefault();
    try { await save({ pin: $('#new-pin').value }, 'New PIN saved. Don’t forget it!'); } catch (err) { toast(err.message); }
  };
  bindSysCard(tapi, () => render());
  if (aiSt) bindAiCard(tapi, async () => { await loadAi(); render(); });
  else loadAi().then(() => tab === 'settings' && render());
}

// ---------- class switcher menu ----------
function classMenu(anchor, done) {
  document.querySelector('.class-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'class-menu';
  const r = anchor.getBoundingClientRect();
  m.style.left = r.left + 'px';
  m.style.top = r.bottom + 8 + 'px';
  m.innerHTML = `${T.classes.map((c) => `<button data-c="${c.id}" class="${c.active ? 'on' : ''}">${c.active ? '● ' : ''}${esc(c.name)}<small>${c.sets} sets</small></button>`).join('')}
    <hr/><button data-act="share">⬇ Share this class as a file</button><button data-act="classes">⚙ Manage classes…</button>`;
  document.body.appendChild(m);
  const off = (e) => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc1); } };
  const esc1 = (e) => { if (e.key === 'Escape') { m.remove(); document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc1); } };
  setTimeout(() => { document.addEventListener('mousedown', off); document.addEventListener('keydown', esc1); }, 0);
  m.querySelectorAll('[data-c]').forEach((b) => (b.onclick = async () => {
    m.remove();
    if (b.classList.contains('on')) return;
    if (IS_WEB) return goClass(T.classes.find((c) => c.id === b.dataset.c)?.code, 'words');
    done(await tapi('/api/teacher/class/switch', { method: 'POST', body: JSON.stringify({ id: b.dataset.c }) }));
    toast('Switched class ✓');
  }));
  m.querySelector('[data-act=share]').onclick = () => { m.remove(); downloadClass(token, T.className); };
  m.querySelector('[data-act=classes]').onclick = () => { m.remove(); done(T, 'classes'); };
}
