// Teacher Hub: classes on this laptop and the one-file class share (.mdclass).
import { toast, withClass, IS_WEB } from './app.js';
import { goClass } from './teacher.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ago = (t) => {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function classesView(T, folder) {
  return `
  <div class="classes">
    <section class="paper">
      <h2>Classes on this laptop</h2>
      <p class="help">Each class has its own word sets, level and voice. The class marked <b>Now</b> is what the students play.</p>
      <ul class="class-list">${T.classes.map((c) => `
        <li class="${c.active ? 'on' : ''}">
          <div><b>${esc(c.name)}</b><small>${c.sets} word set${c.sets === 1 ? '' : 's'} · changed ${ago(c.updatedAt)}${c.importedAt ? ` · loaded from a file ${ago(c.importedAt)}` : ''}</small></div>
          ${IS_WEB ? `<button class="btn btn-ghost btn-small dark" data-link="${esc(c.code)}" title="Copy the link students open">📋 Student link</button>` : ''}
          ${c.active ? '<span class="today">Now</span>' : `<button class="btn btn-ghost btn-small dark" data-switch="${c.id}">${IS_WEB ? 'Open' : 'Use this class'}</button>`}
          ${!c.active && T.classes.length > 1 ? `<button class="icon del" data-delclass="${c.id}" title="Remove from this laptop">✕</button>` : ''}
        </li>`).join('')}</ul>
      <form class="inline mt" id="new-class"><input id="new-class-name" placeholder="New class name, e.g. Class 11 A" maxlength="60" class="grow-input"/><button class="btn btn-gold btn-small">+ New class</button></form>
      <div class="field mt"><label>Rename “${esc(T.className)}”</label><input id="rename-class" value="${esc(T.className)}" maxlength="60"/></div>
    </section>
    <section class="paper share">
      <h2>Share a class with other laptops</h2>
      <ol class="steps">
        <li><b>On this laptop</b>: save the class as one file.<div class="inline"><button class="btn btn-gold" id="share-class">⬇ Save “${esc(T.className)}” as a file</button></div>
          <small>Includes the word sets, today’s set, level, voice and pass marks. Never the PIN, AI keys or students’ results.</small></li>
        <li><b>Copy the file</b> to the other laptops (USB stick, WhatsApp, email, shared drive).</li>
        <li><b>On each laptop</b>, either:
          <ul>
            <li>put the file in the <b>Class files</b> folder (or next to the Magic Doors app) — it loads by itself in a few seconds, or</li>
            <li>open the Teacher Hub and press <b>Load a class file</b> — or just drag the file onto this window.</li>
          </ul>
          <div class="inline"><label class="btn btn-ghost btn-small dark">⬆ Load a class file<input type="file" id="load-class" accept=".mdclass,.json" hidden/></label></div>
        </li>
      </ol>
      <p class="help">Next week, save the file again and replace the old one: every laptop <b>updates</b> the same class (its own students’ reports stay).</p>
      ${folder ? `<p class="folder">📁 Class files folder:<br/><code>${esc(folder.folder)}</code></p>` : ''}
    </section>
  </div>`;
}

export function bindClasses(T, tapi, token, done) {
  document.querySelectorAll('[data-switch]').forEach((b) => (b.onclick = async () => {
    if (IS_WEB) return goClass(T.classes.find((c) => c.id === b.dataset.switch)?.code);
    done(await tapi('/api/teacher/class/switch', { method: 'POST', body: JSON.stringify({ id: b.dataset.switch }) }));
    toast('Switched class ✓');
  }));
  document.querySelectorAll('[data-link]').forEach((b) => (b.onclick = async () => {
    const link = `${location.origin}/c/${b.dataset.link}`;
    try { await navigator.clipboard.writeText(link); toast(`Copied: ${link} — share it with the class.`, 4000); } catch { prompt('Student link:', link); }
  }));
  document.querySelectorAll('[data-delclass]').forEach((b) => (b.onclick = async () => {
    const c = T.classes.find((x) => x.id === b.dataset.delclass);
    if (!confirm(`Remove “${c.name}” from this laptop? Its word sets go too (a class file of it can bring it back).`)) return;
    try { done(await tapi(`/api/teacher/class?id=${c.id}`, { method: 'DELETE' })); } catch (e) { toast(e.message); }
  }));
  $('#new-class').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#new-class-name').value.trim();
    if (!name) return $('#new-class-name').focus();
    const r = await tapi('/api/teacher/class/new', { method: 'POST', body: JSON.stringify({ name }) });
    if (IS_WEB && r.created) return goClass(r.created, 'words');
    done(r, 'words');
    toast(`“${name}” created. Add its first words!`);
  };
  $('#rename-class').onchange = async (e) => { done(await tapi('/api/teacher/class/rename', { method: 'POST', body: JSON.stringify({ name: e.target.value }) })); toast('Renamed ✓'); };
  $('#share-class').onclick = () => downloadClass(token, T.className);
  $('#load-class').onchange = async (e) => { const f = e.target.files[0]; if (f) await loadClassFile(f, tapi, done); };
}

export async function downloadClass(token, name) {
  const r = await fetch('/api/teacher/class/export', { headers: withClass({ 'x-teacher': token }) });
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${String(name || 'class').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.mdclass`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('Saved. Share this one file with the other laptops.', 3500);
}

export async function loadClassFile(f, tapi, done) {
  try {
    const data = JSON.parse(await f.text());
    const r = await tapi('/api/teacher/class/import', { method: 'POST', body: JSON.stringify(data) });
    if (IS_WEB && r.code) { toast(`${r.mode === 'added' ? 'Added' : 'Updated'} “${r.name}” ✓`); return goClass(r.code, 'words'); }
    done(r, 'words');
    toast(`${r.mode === 'added' ? 'Added' : 'Updated'} “${r.name}” — ${r.sets} word set${r.sets === 1 ? '' : 's'}, ${r.words} words ✓`, 4000);
  } catch (err) {
    toast('That file could not be loaded: ' + err.message, 4000);
  }
}

/** Drag a .mdclass file anywhere onto the hub to load it. */
export function enableDrop(tapi, done) {
  const hub = $('.hub');
  if (!hub) return;
  let depth = 0;
  hub.ondragenter = (e) => { if ([...e.dataTransfer.types].includes('Files')) { depth++; hub.classList.add('dropping'); } };
  hub.ondragleave = () => { if (--depth <= 0) { depth = 0; hub.classList.remove('dropping'); } };
  hub.ondragover = (e) => e.preventDefault();
  hub.ondrop = async (e) => {
    e.preventDefault();
    depth = 0;
    hub.classList.remove('dropping');
    const f = [...e.dataTransfer.files].find((x) => /\.(mdclass|json)$/i.test(x.name));
    if (!f) return toast('Drop a Magic Doors class file (.mdclass) here.');
    await loadClassFile(f, tapi, done);
  };
}
