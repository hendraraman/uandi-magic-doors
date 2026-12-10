// Visual walk-through: welcome → play → teacher hub. Usage: node scripts/shots.mjs [wavForMic]
import { chromium } from 'file:///C:/Hendra/develop/feynman-learning-harness/node_modules/playwright/index.mjs';
const url = process.env.URL || 'http://127.0.0.1:5178/';
const wavFile = process.argv[2];
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
if (wavFile) args.push(`--use-file-for-fake-audio-capture=${wavFile}`);
const b = await chromium.launch({ args, executablePath: process.env.CHROME_PATH || undefined });
const p = await b.newPage({ viewport: { width: Number(process.env.W) || 1440, height: Number(process.env.H) || 900 } });
const logs = [];
p.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
const shot = (n) => p.screenshot({ path: `.cache/shots/${n}.png` });
await p.goto(url);
await p.waitForTimeout(1500);
await shot('1-welcome');
const step = process.env.STEP || 'all';
if (step === 'all' || step === 'play') {
  await p.waitForFunction(() => document.querySelector('#engine-note')?.textContent.includes('All set'), null, { timeout: 300000 });
  await p.fill('#name', 'Aanya');
  await p.click('#go');
  await p.waitForSelector('#play', { timeout: 20000 });
  await p.waitForTimeout(4500);
  await shot('2-play');
  if (wavFile) {
    await p.click('#mic');
    await p.waitForTimeout(900);
    await shot('3-listening');
    await p.waitForFunction(() => /%/.test(document.querySelector('#pct')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
    await p.waitForTimeout(1200);
    await shot('4-result');
    await p.waitForTimeout(3500);
    await shot('5-after');
  }
}
if (step === 'all' || step === 'teacher') {
  await p.goto(url);
  await p.waitForTimeout(800);
  await p.click('#teacher-btn');
  await p.waitForTimeout(400);
  await shot('6-pin');
  await p.fill('.pin-input', '1234');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(2500);
  await shot('7-hub-words');
  await p.click('[data-tab=report]');
  await p.waitForTimeout(500);
  await shot('8-hub-report');
  await p.click('[data-tab=settings]');
  await p.waitForTimeout(500);
  await shot('9-hub-settings');
}
console.log(logs.join('\n'));
await b.close();
