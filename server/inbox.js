// Class files dropped into a folder are picked up automatically (no clicks on that laptop).
// Watched places: "<data>/Class files" and the folder the app itself lives in. A file is imported again when it
// changes (a teacher overwrites it with next week's version), never twice for the same content.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const EXT = '.mdclass';

export function startInbox({ store, dataDir, extraDirs = [], log = () => {}, onImport = () => {} }) {
  const inbox = path.join(dataDir, 'Class files');
  try {
    fs.mkdirSync(inbox, { recursive: true });
    const readme = path.join(inbox, 'READ ME.txt');
    if (!fs.existsSync(readme))
      fs.writeFileSync(readme, 'Put a Magic Doors class file (.mdclass) in this folder.\r\nThe app adds the class (or updates it) by itself within a few seconds, even while it is open.\r\nTo share a class: Teacher Hub -> Classes -> "Share this class as a file".\r\n');
  } catch (e) { log('inbox folder', e.message); }
  const seenFile = path.join(dataDir, 'imported-files.json');
  let seen = {};
  try { seen = JSON.parse(fs.readFileSync(seenFile, 'utf8')); } catch {}
  const notices = [];

  function scan() {
    for (const dir of [inbox, ...extraDirs]) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (!n.toLowerCase().endsWith(EXT)) continue;
        const f = path.join(dir, n);
        let hash = '';
        try {
          const raw = fs.readFileSync(f);
          hash = crypto.createHash('sha1').update(raw).digest('hex');
          if (seen[f] === hash) continue;
          const r = store.importClass(JSON.parse(raw.toString('utf8')), { activate: true, source: n });
          seen[f] = hash;
          fs.writeFileSync(seenFile, JSON.stringify(seen));
          const msg = `Class “${r.name}” ${r.mode === 'added' ? 'added' : 'updated'} from ${n}`;
          notices.push({ at: Date.now(), msg });
          if (notices.length > 20) notices.shift();
          log(msg);
          onImport(r);
        } catch (e) {
          // half-copied file or not a class file: try again next time only if it changes
          if (e instanceof SyntaxError) continue;
          log('class file skipped', n, e.message);
          seen[f] = hash; // a bad file is not retried until it changes
          try { fs.writeFileSync(seenFile, JSON.stringify(seen)); } catch {}
        }
      }
    }
  }
  scan();
  const t = setInterval(scan, 5000);
  t.unref?.();
  return { inbox, notices: (since = 0) => notices.filter((x) => x.at > since), scan };
}
