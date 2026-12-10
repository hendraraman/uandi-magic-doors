// Teacher Hub: the AI helper (suggest words, or build a whole lesson), the lesson library, and the AI settings card.
import { toast } from './app.js';
import { play, audioCtx } from './audio.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const FOCUS = [['any', 'Any sounds'], ['th', '“th”'], ['vw', 'v / w'], ['vowels', 'Long & short vowels'], ['silent', 'Silent letters'], ['stress', 'Word stress'], ['r', 'British “r”'], ['clusters', 'Consonant clusters']];

let mode = 'lesson'; // 'lesson' (words + twin pairs + sentences) | 'words'
let form = { topic: '', chapter: '', count: 10, focus: 'any', note: '', words: 6, pairs: 3, sentences: 3 };
let result = null;
let busy = false;

function modal(cls) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${cls}" role="dialog"></div>`;
  document.body.appendChild(back);
  const box = $('.modal', back);
  const onKey = (e) => { if (e.key === 'Escape' && !busy) close(); };
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  back.onclick = (e) => { if (e.target === back && !busy) close(); };
  return { box, close };
}

/**
 * The AI helper. editing = the open word set; addItems(items, title) adds lesson items to it.
 */
export function openSuggest(T, editing, tapi, addItems) {
  const { box, close } = modal('ai-modal');
  const hearUrl = (t) => `/api/speak?text=${encodeURIComponent(t)}&voice=${T.settings.voice}`;
  const hear = async (b, ...texts) => {
    audioCtx(); const was = b.textContent; b.textContent = '⏳';
    try { for (const [i, t] of texts.entries()) { if (i) await new Promise((r) => setTimeout(r, 800)); await play(hearUrl(t)); } } catch { toast('The voice is still warming up.'); }
    b.textContent = was;
  };
  const have = () => new Set(editing.words.map((w) => w.text.toLowerCase()));
  const picked = () => {
    if (!result) return [];
    const h = have();
    const out = [];
    for (const w of result.words) if (w.pick && w.text && !h.has(w.text.toLowerCase())) out.push({ type: 'word', text: w.text, hint: w.hint });
    for (const p of result.pairs || []) if (p.pick && p.a && p.b) out.push({ type: 'pair', text: p.a, pair: p.b, hint: '' });
    for (const s of result.sentences || []) if (s.pick && s.text) out.push({ type: 'sentence', text: s.text, hint: s.hint });
    return out;
  };

  const render = () => {
    const h = have();
    const n = picked().length;
    box.innerHTML = `
      <button class="x" id="ai-x" aria-label="Close">✕</button>
      <h2>✨ AI helper</h2>
      <p class="sub">For “${esc(editing.name)}” · ${esc(T.settings.level)} level. Only what you type here is sent — nothing about your students.</p>
      <div class="seg" role="tablist">
        <button class="${mode === 'lesson' ? 'on' : ''}" data-mode="lesson">📚 Build a whole lesson<small>words · twin pairs · sentences</small></button>
        <button class="${mode === 'words' ? 'on' : ''}" data-mode="words">🚪 Just suggest words<small>a quick word list</small></button>
      </div>
      <form id="ai-form" class="ai-form">
        <label><span>Topic or chapter name</span><input id="ai-topic" value="${esc(form.topic)}" maxlength="160" placeholder="e.g. The Portrait of a Lady · Monsoon · Sports day"/></label>
        <details ${form.chapter ? 'open' : ''}><summary>📋 Paste text from the chapter (best results for a real lesson)</summary>
          <textarea id="ai-chapter" rows="5" maxlength="9000" placeholder="Paste a paragraph or the whole lesson — words and sentences are taken from it.">${esc(form.chapter)}</textarea></details>
        <div class="f-focus"><span>Sound to practise</span><div class="chips-row">${FOCUS.map(([k, l]) => `<button type="button" class="fchip ${form.focus === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div></div>
        ${mode === 'lesson' ? `
          <div class="f-counts">
            <label><span>🚪 Words</span><input id="ai-nw" type="number" min="3" max="12" value="${form.words}"/></label>
            <label><span>👯 Twin pairs</span><input id="ai-np" type="number" min="0" max="6" value="${form.pairs}"/></label>
            <label><span>📜 Sentences</span><input id="ai-ns" type="number" min="0" max="5" value="${form.sentences}"/></label>
          </div>` : `<label class="f-one"><span>How many words</span><input id="ai-count" type="number" min="3" max="25" value="${form.count}"/></label>`}
        <label><span>Anything else? (optional)</span><input id="ai-note" value="${esc(form.note)}" maxlength="300" placeholder="e.g. words from the exam list · nothing too long · add a tongue twister"/></label>
        <div class="inline"><button class="btn btn-gold" id="ai-go" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner dark"></span> Thinking…' : result ? '↻ Try again' : mode === 'lesson' ? '✨ Build the lesson' : '✨ Suggest words'}</button>
          <span class="help" style="margin:0">${busy ? 'Usually 3–15 seconds.' : result ? 'Untick anything you don’t want and edit freely.' : 'You can edit everything before adding.'}</span></div>
      </form>
      ${result ? `
      <div class="ai-results">
        <div class="ai-head"><b>${esc(result.title)}</b><span class="via">via ${esc(result.provider)} · ${esc(result.model)}</span></div>
        ${result.goal ? `<p class="ai-goal">🎯 ${esc(result.goal)}</p>` : ''}
        ${result.unsure ? '<p class="ai-unsure">🤔 The AI does not know this chapter well, so these follow its theme. Paste a paragraph of the real text above for words from the chapter.</p>' : ''}
        <h3>🚪 Words</h3>
        <ul>${result.words.map((w, i) => {
          const dup = h.has(w.text.toLowerCase());
          return `<li class="${w.pick && !dup ? 'on' : ''} ${dup ? 'dup' : ''}">
            <label class="pickbox"><input type="checkbox" data-k="words" data-i="${i}" ${w.pick && !dup ? 'checked' : ''} ${dup ? 'disabled' : ''}/></label>
            <div class="w"><input class="w-edit" data-k="words" data-f="text" data-i="${i}" value="${esc(w.text)}" maxlength="40"/>${w.known === false ? '<span class="flag" title="Not in the pronunciation dictionary — check the spelling">check spelling</span>' : ''}${dup ? '<span class="flag ok">already in the set</span>' : ''}${w.why ? `<small>${esc(w.why)}</small>` : ''}</div>
            <input class="h-edit" data-k="words" data-f="hint" data-i="${i}" value="${esc(w.hint)}" maxlength="120" placeholder="meaning"/>
            <button type="button" class="icon" data-hear="w${i}" title="Hear it">🔊</button>
          </li>`;
        }).join('')}</ul>
        ${result.pairs?.length ? `<h3>👯 Twin doors <small>each pair is checked: exactly one sound apart</small></h3>
        <ul>${result.pairs.map((p, i) => `<li class="${p.pick ? 'on' : ''}">
            <label class="pickbox"><input type="checkbox" data-k="pairs" data-i="${i}" ${p.pick ? 'checked' : ''}/></label>
            <div class="w pair"><input class="w-edit sm" data-k="pairs" data-f="a" data-i="${i}" value="${esc(p.a)}"/><span class="vs">vs</span><input class="w-edit sm" data-k="pairs" data-f="b" data-i="${i}" value="${esc(p.b)}"/></div>
            <span class="flag ${p.from === 'bank' ? 'ok' : 'good'}">${p.from === 'bank' ? 'from the pair bank' : '✓ true pair'}</span>
            <button type="button" class="icon" data-hear="p${i}" title="Hear both">🔊</button>
          </li>`).join('')}</ul>` : ''}
        ${result.sentences?.length ? `<h3>📜 Sentence doors</h3>
        <ul>${result.sentences.map((s, i) => `<li class="${s.pick ? 'on' : ''} sent">
            <label class="pickbox"><input type="checkbox" data-k="sentences" data-i="${i}" ${s.pick ? 'checked' : ''}/></label>
            <input class="w-edit wide" data-k="sentences" data-f="text" data-i="${i}" value="${esc(s.text)}" maxlength="160"/>
            <button type="button" class="icon" data-hear="s${i}" title="Hear it">🔊</button>
          </li>`).join('')}</ul>` : ''}
        <div class="inline end"><button class="btn btn-ghost btn-small dark" id="ai-close">Close</button><button class="btn btn-gold" id="ai-add" ${n ? '' : 'disabled'}>Add ${n} item${n === 1 ? '' : 's'} to the set</button></div>
      </div>` : ''}
      <div class="ai-err" id="ai-err"></div>`;
    bind();
  };
  const read = () => {
    form.topic = $('#ai-topic').value.trim();
    form.chapter = $('#ai-chapter').value.trim();
    form.note = $('#ai-note').value.trim();
    if (mode === 'lesson') { form.words = +$('#ai-nw').value || 6; form.pairs = +$('#ai-np').value || 0; form.sentences = +$('#ai-ns').value || 0; }
    else form.count = +$('#ai-count').value || 10;
  };
  const bind = () => {
    $('#ai-x').onclick = () => !busy && close();
    box.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { if (busy) return; read(); mode = b.dataset.mode; result = null; render(); }));
    box.querySelectorAll('.fchip').forEach((b) => (b.onclick = () => { read(); form.focus = b.dataset.f; render(); }));
    $('#ai-form').onsubmit = async (e) => {
      e.preventDefault();
      read();
      if (!form.topic && !form.chapter) { $('#ai-topic').focus(); return toast('Type a topic, or paste some chapter text.'); }
      busy = true;
      render();
      try {
        const avoid = [...editing.words.map((w) => w.text), ...(result ? result.words.map((w) => w.text) : [])];
        const input = { ...form, level: T.settings.level, avoid };
        const r = await tapi('/api/teacher/ai/run', { method: 'POST', body: JSON.stringify({ task: mode === 'lesson' ? 'lesson.create' : 'words.suggest', noCache: !!result, input }) });
        const v = r.value;
        result = {
          title: v.title, goal: v.goal || '', unsure: v.unsure, provider: r.provider, model: r.model,
          words: (v.words || []).map((w) => ({ ...w, pick: w.known !== false })),
          pairs: (v.pairs || []).map((p) => ({ ...p, pick: true })),
          sentences: (v.sentences || []).map((s) => ({ ...s, pick: true })),
        };
      } catch (err) {
        busy = false;
        render();
        $('#ai-err').innerHTML = `😕 ${esc(err.message)}<br/><small>You can always type words yourself, or use the 📚 Library.</small>`;
        return;
      }
      busy = false;
      render();
    };
    if (!result) return setTimeout(() => $('#ai-topic')?.focus(), 30);
    box.querySelectorAll('.pickbox input').forEach((c) => (c.onchange = () => { result[c.dataset.k][+c.dataset.i].pick = c.checked; render(); }));
    box.querySelectorAll('input[data-f]').forEach((i) => (i.onchange = () => { const it = result[i.dataset.k][+i.dataset.i]; it[i.dataset.f] = i.value.trim(); if (i.dataset.f === 'text') it.known = undefined; render(); }));
    box.querySelectorAll('[data-hear]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.hear[0], i = +b.dataset.hear.slice(1);
      if (k === 'w') hear(b, result.words[i].text);
      if (k === 'p') hear(b, result.pairs[i].a, result.pairs[i].b);
      if (k === 's') hear(b, result.sentences[i].text);
    }));
    $('#ai-close').onclick = close;
    $('#ai-add').onclick = async () => {
      const items = picked();
      if (!items.length) return toast('Tick at least one item.');
      items.goal = result.goal;
      await addItems(items, result.title);
      toast(`Added ${items.length} item${items.length === 1 ? '' : 's'} ✓`);
      result = null;
      close();
    };
  };
  render();
}

// ---------- Lesson library ----------
export async function openLibrary(T, tapi, onAdded) {
  const { box, close } = modal('lib-modal');
  box.innerHTML = '<h2>📚 Lesson library</h2><p class="sub">Loading…</p>';
  let list = [];
  try { list = await tapi('/api/teacher/library'); } catch (e) { box.innerHTML = `<p>${esc(e.message)}</p>`; return; }
  const lvl = { beginner: '🌱 Beginner', intermediate: '🌿 Intermediate', advanced: '🌳 Advanced' };
  box.innerHTML = `
    <button class="x" id="lib-x" aria-label="Close">✕</button>
    <h2>📚 Lesson library</h2>
    <p class="sub">A ready-made path through the sounds Indian learners find hardest. Add one to this class as a new word set, then change anything you like.</p>
    <div class="lib-grid">${list.map((l) => `
      <article class="lib-card">
        <div class="lib-emoji">${l.emoji}</div>
        <h3>${esc(l.name)}</h3>
        <span class="lib-lvl">${lvl[l.level] || l.level}</span>
        <p>${esc(l.goal)}</p>
        <div class="lib-counts">🚪 ${l.counts.word} · 👯 ${l.counts.pair} · 📜 ${l.counts.sentence}</div>
        <div class="lib-prev">${l.preview.map(esc).join(' · ')}…</div>
        <button class="btn btn-gold btn-small" data-add="${l.id}">+ Add to “${esc(T.className)}”</button>
      </article>`).join('')}</div>`;
  $('#lib-x').onclick = close;
  box.querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    b.textContent = 'Adding…';
    try {
      const st = await tapi(`/api/teacher/library/add?id=${b.dataset.add}`, { method: 'POST' });
      close();
      onAdded(st);
      toast('Lesson added as a new word set ✓ — press “Use this set for today’s class” to play it.', 4500);
    } catch (e) { toast(e.message); b.disabled = false; }
  }));
}

// ---------- AI helper settings card ----------
export function aiCardView(st) {
  if (!st) return `<section class="paper"><h2>AI helper</h2><p class="help">Loading…</p></section>`;
  const any = st.providers.some((p) => p.keys.length);
  const when = (r) => (r ? `resting until ${new Date(r.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} — ${esc(r.reason)}` : '');
  return `
  <section class="paper ai-card">
    <h2>AI helper</h2>
    <label class="toggle"><input type="checkbox" id="ai-on" ${st.enabled ? 'checked' : ''}/><span class="sw"></span>
      <span><b>Suggest words with AI</b><small>Adds “✨ Suggest words” to Word sets. Needs internet. Only what the teacher types is sent.</small></span></label>
    ${any ? st.providers.map((p) => `
      <div class="prov"><b>${esc(p.name)}</b> <small>${p.stats.ok} answered${p.stats.fail ? ` · ${p.stats.fail} failed` : ''}${p.stats.lastModel ? ` · last: ${esc(p.stats.lastModel)}` : ''}</small>
        <ul>${p.keys.map((k) => `<li class="${k.resting ? 'rest' : 'okk'}">${esc(k.label)} ${k.resting ? `<small>${when(k.resting)}</small>` : '<small>ready</small>'}${k.source === 'teacher' ? ` <button class="link" data-rmkey="${p.id}|${esc(k.label.slice(-4))}">remove</button>` : ''}</li>`).join('')}</ul>
      </div>`).join('') : '<p class="help">No AI keys on this laptop yet.</p>'}
    <form class="inline mt" id="ai-key-form">
      <select id="ai-prov">${st.known.map((k) => `<option value="${k.id}">${esc(k.name)}</option>`).join('')}</select>
      <input id="ai-key" type="password" placeholder="Paste your own API key" autocomplete="off" class="grow-input"/>
      <button class="btn btn-ghost btn-small dark">Add key</button>
    </form>
    <div class="inline mt"><button class="btn btn-gold btn-small" id="ai-test">Test the AI</button><span class="help" id="ai-test-out" style="margin:0"></span></div>
  </section>`;
}
export function bindAiCard(tapi, refresh) {
  $('#ai-on').onchange = async (e) => { await tapi('/api/teacher/ai/enabled', { method: 'POST', body: JSON.stringify({ on: e.target.checked }) }); refresh(); };
  $('#ai-key-form').onsubmit = async (e) => {
    e.preventDefault();
    try { await tapi('/api/teacher/ai/key', { method: 'POST', body: JSON.stringify({ provider: $('#ai-prov').value, key: $('#ai-key').value }) }); toast('Key saved on this laptop ✓'); refresh(); }
    catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-rmkey]').forEach((b) => (b.onclick = async () => {
    const [provider, tail] = b.dataset.rmkey.split('|');
    await tapi('/api/teacher/ai/key', { method: 'POST', body: JSON.stringify({ provider, remove: tail }) });
    refresh();
  }));
  $('#ai-test').onclick = async () => {
    const out = $('#ai-test-out');
    out.textContent = 'Asking…';
    const r = await tapi('/api/teacher/ai/test', { method: 'POST' });
    out.innerHTML = r.ok ? `✅ Working — ${esc(r.provider)} · ${esc(r.model)} (${(r.ms / 1000).toFixed(1)} s)` : `😕 ${esc(r.error)}`;
    if (!r.ok) refresh();
  };
}
