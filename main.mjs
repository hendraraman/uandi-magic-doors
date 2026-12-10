// Electron shell: starts the local speech server and opens the Magic Doors window. Everything runs offline.
import { app, BrowserWindow, session, Menu, shell, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
if (!app.requestSingleInstanceLock()) app.quit();

// Where classroom data lives. The portable app keeps it next to the .exe (so a USB stick carries the word lists);
// if that folder is read-only it falls back to the user's AppData.
function dataDir() {
  const candidates = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'Magic Doors Data'));
  if (app.isPackaged) candidates.push(path.join(path.dirname(process.execPath), 'Magic Doors Data'));
  else candidates.push(path.join(here, '.data'));
  candidates.push(path.join(app.getPath('userData'), 'data'));
  for (const d of candidates) {
    try {
      fs.mkdirSync(d, { recursive: true });
      const probe = path.join(d, '.write-test');
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return d;
    } catch {}
  }
  return candidates.at(-1);
}
const modelsDir = app.isPackaged ? path.join(process.resourcesPath, 'models') : path.join(here, 'models');

let win;
async function boot() {
  const logFile = path.join(app.getPath('userData'), 'magic-doors.log');
  const log = (...a) => { try { fs.appendFileSync(logFile, new Date().toISOString() + ' ' + a.map((x) => (x && x.stack) || String(x)).join(' ') + '\n'); } catch {} };
  log('start', app.getVersion(), process.platform, process.arch, 'packaged=' + app.isPackaged);
  const { start } = await import('./server/index.js');
  const srv = await start({ port: 0, dataDir: dataDir(), modelsDir, resources: app.isPackaged ? process.resourcesPath : null, log, logFile, appVersion: app.getVersion() });

  // The microphone is the whole point: allow it for our own page only.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const ok = (details.requestingUrl || wc.getURL()).startsWith(srv.url);
    cb(ok && (perm === 'media' || perm === 'audioCapture' || perm === 'speaker-selection'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => (origin || '').startsWith(srv.url.slice(0, -1)) && (perm === 'media' || perm === 'audioCapture'));

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Magic Doors', submenu: [
      { role: 'togglefullscreen', accelerator: 'F11' },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => win?.reload() },
      { label: 'Open data folder', click: () => shell.openPath(srv.store.dir) },
      { type: 'separator' },
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', accelerator: 'CmdOrCtrl+Shift+I' }]),
      { role: 'quit' },
    ] },
    { role: 'editMenu' },
  ]));

  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, backgroundColor: '#0f1330', show: false,
    title: 'U&I · The Magic Doors', autoHideMenuBar: true,
    icon: path.join(here, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, devTools: !app.isPackaged },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); win.focus(); win.webContents.focus(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(srv.url)) e.preventDefault(); });
  await win.loadURL(srv.url);
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(boot).catch((e) => {
  dialog.showErrorBox('Magic Doors could not start', String(e?.stack || e));
  app.quit();
});
app.on('window-all-closed', () => app.quit());
