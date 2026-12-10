// Teacher Hub → Settings: "System check" — is every part working on THIS laptop? One click copies a report.
import { toast } from './app.js';
import { micReady, audioCtx, play } from './audio.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let last = null; // { d, mic, voice }

export function sysCardView() {
  const row = (ok, name, detail) => `<li class="${ok === true ? 'ok' : ok === false ? 'bad' : 'wait'}"><b>${name}</b><small>${detail}</small></li>`;
  if (!last) return `<section class="paper sys-card"><h2>System check</h2><p class="help">Checks that voice, listening, the judge, the microphone and the AI helper work on this laptop.</p><button class="btn btn-gold btn-small" id="sys-run">Run the check</button></section>`;
  const { d, mic, voice } = last;
  const e = d.engine || {};
  return `<section class="paper sys-card">
    <h2>System check</h2>
    <ul class="sys-list">
      ${row(e.ready ? true : e.stage === 'error' ? false : null, 'Pip’s voice & listening', e.ready ? 'working' : e.stage === 'error' ? esc(e.hint || 'not working') : 'still starting…')}
      ${row(voice, 'Voice test', voice === true ? 'Pip spoke a test word' : voice === false ? 'could not make a sound' : '—')}
      ${row(d.judge?.ready ? true : d.judge?.error ? false : null, 'Pronunciation judge', d.judge?.ready ? 'working' : esc(d.judge?.error || 'starting…'))}
      ${row(mic, 'Microphone', mic ? 'found and allowed' : 'not found or blocked — plug in a mic; Windows Settings → Privacy → Microphone')}
      ${row(d.ai?.length ? d.ai.some((p) => p.keys - p.resting > 0) : null, 'AI helper', d.ai?.length ? d.ai.map((p) => `${esc(p.name)}: ${p.keys - p.resting}/${p.keys} keys ready`).join(' · ') : 'no keys')}
      ${row(d.ramGb >= 3.5, 'Memory', `${d.ramGb} GB (${d.freeRamGb} GB free) — 4 GB minimum`)}
      ${row(d.diskFreeGb == null ? null : d.diskFreeGb >= 1, 'Disk space', d.diskFreeGb == null ? '—' : `${d.diskFreeGb} GB free`)}
    </ul>
    <p class="help">${esc(d.os)} · ${esc(d.cpu || '')} · app ${esc(d.app)}</p>
    <div class="inline"><button class="btn btn-gold btn-small" id="sys-run">Check again</button><button class="btn btn-ghost btn-small dark" id="sys-copy">📋 Copy report</button></div>
  </section>`;
}

export function bindSysCard(tapi, refresh) {
  $('#sys-run') && ($('#sys-run').onclick = async () => {
    $('#sys-run').textContent = 'Checking…';
    audioCtx();
    const d = await tapi('/api/teacher/diagnostics').catch((e) => ({ engine: { stage: 'error', hint: e.message } }));
    const mic = await micReady();
    let voice = null;
    if (d.engine?.ready) { try { await play(`/api/speak?text=${encodeURIComponent('Hello!')}&voice=bf_emma`); voice = true; } catch { voice = false; } }
    last = { d, mic, voice };
    refresh();
  });
  $('#sys-copy') && ($('#sys-copy').onclick = async () => {
    const { d, mic, voice } = last;
    const report = ['Magic Doors — system check', new Date().toString(), `app ${d.app} · ${d.os} · ${d.cpu} · ${d.cores} cores · RAM ${d.ramGb} GB (${d.freeRamGb} free) · disk ${d.diskFreeGb} GB free`,
      `engine: ${JSON.stringify({ ready: d.engine?.ready, stage: d.engine?.stage, hint: d.engine?.hint })}`, `engine error: ${d.engine?.error || '-'}`,
      `judge: ${JSON.stringify(d.judge)}`, `mic: ${mic} · voice test: ${voice}`, `ai: ${JSON.stringify(d.ai)}`, `data: ${d.dataDir}`, `log: ${d.logFile}`, '--- log (last lines) ---', d.logTail || ''].join('\n');
    try { await navigator.clipboard.writeText(report); toast('Report copied — paste it into WhatsApp or email.'); }
    catch { toast('Could not copy. The log file is at: ' + d.logFile, 6000); }
  });
}
