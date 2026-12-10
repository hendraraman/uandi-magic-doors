// Build the Windows app. The project folder ("u&i") contains "&", which breaks Windows command shims, so the build
// runs from a clean copy in C:\Hendra\magicdoors-build and the results are copied back to C:\Hendra\u&i\dist.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = 'C:\\Hendra\\magicdoors-build';
const out = path.resolve(src, '..', 'dist');
const skip = new Set(['.cache', '.data', 'dist', 'scorer-build', 'scorer-dist']);

console.log('copying project to', work);
fs.rmSync(path.join(work, 'dist'), { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
for (const e of fs.readdirSync(src)) {
  if (skip.has(e)) continue;
  const from = path.join(src, e), to = path.join(work, e);
  if (e === 'node_modules' || e === 'models') {
    // big folders: robocopy mirrors quickly and skips unchanged files
    try { execFileSync('robocopy', [from, to, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1'], { stdio: 'inherit' }); } catch (err) { if (err.status >= 8) throw err; }
  } else fs.cpSync(from, to, { recursive: true, force: true });
}
// ---- the Pronunciada judge, frozen into a standalone exe (no Python needed on school PCs) ----
const py = process.env.MAGICDOORS_PYTHON || 'C:\\Hendra\\magicdoors-py\\Scripts\\python.exe';
const sb = path.join(work, 'scorer-build');
fs.mkdirSync(sb, { recursive: true });
fs.copyFileSync(path.join(src, 'scorer', 'service.py'), path.join(sb, 'service.py'));
console.log('freezing the pronunciation judge…');
execFileSync(py, ['-m', 'PyInstaller', '--noconfirm', '--onedir', '--console', '--name', 'magicdoors-scorer',
  '--collect-all', 'pronunciada', '--collect-binaries', 'onnxruntime', '--collect-all', 'soundfile',
  '--collect-binaries', 'kaldi_native_fbank', '--hidden-import', 'numpy', 'service.py'], { cwd: sb, stdio: 'inherit' });
// ---- self-contained: ship the Microsoft C++ runtime next to EVERY native engine ----
// ONNX Runtime (voice, Whisper, the judge), numpy and friends need msvcp140/vcruntime140. Many school PCs do not
// have the "Visual C++ Redistributable", so the app carries its own copy (Microsoft allows redistributing these).
// Windows looks first in the folder of the file being loaded, so a copy next to each engine always wins.
const RUNTIME = ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_2.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'concrt140.dll'];
const sysDir = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const missing = RUNTIME.filter((f) => !fs.existsSync(path.join(sysDir, f)));
if (missing.some((f) => f !== 'concrt140.dll')) throw new Error('This build PC lacks the C++ runtime files to bundle: ' + missing.join(', '));
const shipRuntime = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of RUNTIME) if (fs.existsSync(path.join(sysDir, f))) fs.copyFileSync(path.join(sysDir, f), path.join(dir, f));
};
// 1) the judge (PyInstaller): its main folder and next to its ONNX engine
const internal = path.join(sb, 'dist', 'magicdoors-scorer', '_internal');
shipRuntime(internal);
shipRuntime(path.join(internal, 'onnxruntime', 'capi'));
fs.rmSync(path.join(work, 'scorer-dist'), { recursive: true, force: true });
fs.cpSync(path.join(sb, 'dist', 'magicdoors-scorer'), path.join(work, 'scorer-dist'), { recursive: true });
// 2) Pip's voice + Whisper (onnxruntime-node): next to onnxruntime_binding.node / onnxruntime.dll
shipRuntime(path.join(work, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v3', 'win32', 'x64'));
// 3) and next to Magic Doors.exe itself (always searched first by Windows)
fs.rmSync(path.join(work, 'vcruntime'), { recursive: true, force: true });
shipRuntime(path.join(work, 'vcruntime'));
console.log('C++ runtime bundled next to every native engine');

const pkg = JSON.parse(fs.readFileSync(path.join(work, 'package.json'), 'utf8'));
// use the Electron runtime already in node_modules instead of downloading it from GitHub again
pkg.build.electronDist = 'node_modules/electron/dist';
pkg.build.extraFiles = [{ from: 'vcruntime', to: '.', filter: ['*.dll'] }];
pkg.build.extraResources = [
  { from: 'models', to: 'models', filter: ['**/*'] },
  { from: 'scorer-dist', to: 'scorer', filter: ['**/*'] },
];
// AI keys shipped with the app (optional): app/llm.json — see llm.example.json and scripts/llm-keys.mjs
fs.rmSync(path.join(work, 'llm.json'), { force: true });
if (fs.existsSync(path.join(src, 'ai.pack'))) {
  fs.copyFileSync(path.join(src, 'ai.pack'), path.join(work, 'ai.pack'));
  pkg.build.extraResources.push({ from: 'ai.pack', to: 'ai.pack' });
  console.log('AI keys: bundling ai.pack (encrypted)');
} else console.log('AI keys: no ai.pack — run scripts/llm-keys.mjs; otherwise the teacher must type a key');
pkg.build.directories.output = 'dist';
fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify(pkg, null, 2));

console.log('building…');
execFileSync(process.execPath, [path.join(work, 'node_modules', 'electron-builder', 'cli.js'), '--win', ...(process.argv.slice(2).length ? process.argv.slice(2) : ['dir', 'portable'])], { cwd: work, stdio: 'inherit' });

console.log('moving results to', out);
fs.mkdirSync(out, { recursive: true });
const built = path.join(work, 'dist');
for (const e of fs.readdirSync(built)) {
  // same drive: a rename is instant and needs no extra disk space
  if (e === 'win-unpacked') {
    const dest = path.join(out, 'Magic Doors');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(path.join(built, e), dest);
  } else if (e.endsWith('.exe')) {
    fs.rmSync(path.join(out, e), { force: true });
    fs.renameSync(path.join(built, e), path.join(out, e));
  }
}
console.log('done:', fs.readdirSync(out).join(', '));
