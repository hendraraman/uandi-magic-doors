// Bridge to the Pronunciada scoring service (scorer/service.py, or the bundled magicdoors-scorer.exe).
// Starts it once, restarts it if it dies, and forwards scoring requests over localhost.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let proc = null;
let port = 0;
let starting = null;
let lastError = null;
let opts = {};

/** Where the service lives: the packaged exe if present, else the dev venv + script. */
function command() {
  const { resources, appDir } = opts;
  const exe = resources && path.join(resources, 'scorer', 'magicdoors-scorer.exe');
  if (exe && fs.existsSync(exe)) return { cmd: exe, args: ['0'], cwd: path.dirname(exe), cache: path.join(resources, 'models', 'pronunciada') };
  const py = process.env.MAGICDOORS_PYTHON || 'C:/Hendra/magicdoors-py/Scripts/python.exe';
  return { cmd: py, args: [path.join(appDir, 'scorer', 'service.py'), '0'], cwd: appDir, cache: path.join(appDir, 'models', 'pronunciada') };
}

export function configure(o) {
  opts = { ...opts, ...o };
}

export function status() {
  return { ready: !!port, error: lastError };
}

export function start(precision = opts.precision || 'q4') {
  if (port && opts.precision === precision) return Promise.resolve(port);
  if (starting) return starting;
  if (proc && opts.precision !== precision) stop();
  opts.precision = precision;
  starting = new Promise((resolve, reject) => {
    const c = command();
    const p = spawn(c.cmd, c.args, {
      cwd: c.cwd,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PRONUNCIADA_CACHE: c.cache, MAGICDOORS_PRECISION: precision },
    });
    proc = p;
    let err = '';
    const timer = setTimeout(() => reject(new Error('The pronunciation judge took too long to start. ' + err.slice(-400))), 180000);
    p.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m && !port) {
        port = +m[1];
        lastError = null;
        clearTimeout(timer);
        resolve(port);
      }
    });
    p.stderr.on('data', (d) => { err += String(d); if (err.length > 8000) err = err.slice(-4000); });
    p.on('exit', (code) => {
      clearTimeout(timer);
      if (proc === p) { proc = null; port = 0; }
      lastError = code ? `The pronunciation judge stopped (code ${code}). ${err.slice(-400)}` : null;
      reject(new Error(lastError || 'stopped'));
    });
    p.on('error', (e) => { lastError = e.message; reject(e); });
  }).finally(() => { starting = null; });
  return starting;
}

export function stop() {
  if (proc) try { proc.kill(); } catch {}
  proc = null;
  port = 0;
}

/**
 * Score one word. pcm: Float32Array 16 kHz. Returns { best, all, ms }.
 * @param {{ word: string, gb?: string[], accents?: string[], strictness?: number, precision?: string }} q
 */
export async function score(pcm, q) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = await start(q.precision);
    try {
      const r = await fetch(`http://127.0.0.1:${p}/score`, {
        method: 'POST',
        body: JSON.stringify({ ...q, audio: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64') }),
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      return j;
    } catch (e) {
      if (attempt === 1 || proc) throw e; // the service died: start it again once
    }
  }
}

/** Which words are in the pronunciation dictionary (true/false each). */
export async function check(words) {
  const p = await start(opts.precision);
  const r = await fetch(`http://127.0.0.1:${p}/check`, { method: 'POST', body: JSON.stringify({ words }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.known;
}

process.on('exit', stop);
