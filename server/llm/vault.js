// The AI keys shipped with the app live in "ai.pack": the provider list, encrypted with AES-256-GCM.
// The unlocking key is derived (scrypt) from pieces kept apart — part here, part in the pack's random salt — so
// the keys are never readable in the app's files and never appear in logs, the UI or the local web pages.
//
// Honest limit: any app that can use a key can, with enough effort, be made to reveal it. This stops casual
// copying (opening files, searching for "gsk_" / "sk-or", reading the web pages or the network panel).
// Real protection = a small proxy server that holds the keys (see README "AI keys"). Keep free-tier keys with
// spending limits in here, so a leaked key cannot cost money.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAGIC = Buffer.from('MDAI1');
// pieces of the passphrase (joined at runtime; together with the per-pack salt)
const P = ['L4ntern', 'Lane', String.fromCharCode(0x55, 0x26, 0x49), 'pip-glows', (0x6d2 * 7).toString(36)];
const keyFor = (salt) => crypto.scryptSync(P.join('·') + P.slice().reverse().join(''), salt, 32, { N: 1 << 14, r: 8, p: 1 });

export function seal(obj) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(salt), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}
export function open(buf) {
  if (!buf.subarray(0, 5).equals(MAGIC)) throw new Error('not an ai.pack');
  const salt = buf.subarray(5, 21), iv = buf.subarray(21, 33), tag = buf.subarray(33, 49);
  const d = crypto.createDecipheriv('aes-256-gcm', keyFor(salt), iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(buf.subarray(49)), d.final()]).toString('utf8'));
}
/** ai.pack if present (shipped), else llm.json (development). */
export function readPack(dirs) {
  for (const d of dirs.filter(Boolean)) {
    const f = path.join(d, 'ai.pack');
    try { return { ...open(fs.readFileSync(f)), _file: f }; } catch {}
  }
  return null;
}
/** Remove anything that looks like a key from text going to logs or screens. */
export const redact = (s) => String(s ?? '').replace(/(gsk_|sk-or-v1-|sk-)[\w-]{8,}/g, (m) => m.slice(0, 4) + '…' + m.slice(-4));
