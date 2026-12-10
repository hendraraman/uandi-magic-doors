// Refuse to publish secrets or private data. Run before every push: node scripts/secret-scan.mjs
// Checks every file git would commit (tracked + staged): API keys, tokens, key files, student data, huge files.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const PATTERNS = [
  [/gsk_[A-Za-z0-9]{20,}/, 'Groq API key'],
  [/sk-or-v1-[0-9a-f]{20,}/, 'OpenRouter API key'],
  [/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/, 'GitHub token'],
  [/sk-ant-[A-Za-z0-9-]{20,}/, 'Anthropic key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
];
const problems = [];
for (const f of files) {
  const base = f.split('/').pop();
  if (['ai.pack', 'llm.json', '.env'].includes(base)) problems.push(`${f}: secrets file must not be published`);
  if (/^\.data\/|(^|\/)attempts\/|\.wav$|\.mdclass$/.test(f)) problems.push(`${f}: student data / recordings`);
  let st;
  try { st = fs.statSync(f); } catch { continue; }
  if (st.size > 50e6) { problems.push(`${f}: ${(st.size / 1e6).toFixed(0)} MB — too big for git`); continue; }
  if (st.size > 5e6) continue; // skip scanning big binaries' contents (fonts, icons)
  const text = fs.readFileSync(f, 'latin1');
  for (const [re, what] of PATTERNS) if (re.test(text)) problems.push(`${f}: contains a ${what}`);
}
console.log(`${files.length} files checked, ${problems.length} problems`);
for (const p of problems) console.log('  ✗ ' + p);
process.exit(problems.length ? 1 : 0);
