// Little delights: things on the street react to the mouse. Visual on hover; a soft sound only on click.
// Everything is delegated from the document, so it works on every screen without re-binding.
import { audioCtx } from './audio.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const QUIPS = ['Hehe, that tickles!', 'Hello there! 👋', 'I’m all glowy!', 'Ready when you are!', 'Psst… say it slowly!', 'Boop!', 'You’re doing great!'];

function tone(freqs, { type = 'sine', vol = 0.06, len = 0.25, gap = 0.07 } = {}) {
  try {
    const c = audioCtx();
    freqs.forEach((f, k) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.value = f;
      const t = c.currentTime + k * gap;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + len + 0.02);
    });
  } catch {}
}
const knock = () => tone([110, 95], { type: 'triangle', vol: 0.22, len: 0.12, gap: 0.16 });
const tink = () => tone([1568, 2093], { vol: 0.05, len: 0.35, gap: 0.05 });
const boop = () => tone([523, 784], { type: 'triangle', vol: 0.06, len: 0.18, gap: 0.08 });

function quip(x, y, text) {
  if (reduce) return;
  const q = document.createElement('div');
  q.className = 'quip';
  q.textContent = text;
  q.style.left = x + 'px';
  q.style.top = y + 'px';
  document.body.appendChild(q);
  setTimeout(() => q.remove(), 1900);
}
function moth(el) {
  if (reduce || document.querySelectorAll('.moth').length > 1) return;
  const r = el.getBoundingClientRect();
  const m = document.createElement('div');
  m.className = 'moth';
  m.style.left = r.left + r.width * 0.45 + 'px';
  m.style.top = r.top + r.height * 0.12 + 'px';
  document.body.appendChild(m);
  setTimeout(() => m.remove(), 2700);
}
const once = (el, cls, ms) => { el.classList.remove(cls); void el.getBoundingClientRect(); el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms); };

// ---------- Pip: hover faces + eyes that follow the mouse ----------
const FACES = ['giggle', 'wink', 'starry'];
document.addEventListener('mouseover', (e) => {
  const w = e.target.closest?.('.pip-wrap, .w-pip');
  if (!w || w.classList.contains('hovering')) return;
  let f = pick(FACES);
  if (f === w.dataset.hface) f = pick(FACES); // a different face most times
  w.dataset.hface = f;
  w.classList.add('hovering');
});
document.addEventListener('mouseout', (e) => {
  const w = e.target.closest?.('.pip-wrap, .w-pip');
  if (w && !w.contains(e.relatedTarget)) w.classList.remove('hovering'); // back to the normal face
});
let eyeFrame = 0, mouse = null;
function lookAtMouse() {
  eyeFrame = 0;
  for (const svg of document.querySelectorAll('.pip-svg')) {
    const g = svg.querySelector('.pupils');
    if (!g) continue;
    const r = svg.getBoundingClientRect();
    if (!r.width) continue;
    // the eyes sit at about (65, 73) in Pip's 130×170 drawing
    const ex = r.left + (65 / 130) * r.width, ey = r.top + (73 / 170) * r.height;
    const dx = mouse.x - ex, dy = mouse.y - ey;
    const d = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, d / 260); // looks further the further away the mouse is
    g.style.transform = `translate(${((dx / d) * 2.8 * reach).toFixed(2)}px, ${((dy / d) * 2.4 * reach).toFixed(2)}px)`;
  }
}
document.addEventListener('mousemove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  if (!eyeFrame) eyeFrame = requestAnimationFrame(lookAtMouse);
}, { passive: true });
// when the mouse leaves the window, Pip looks back to the front
document.addEventListener('mouseleave', () => document.querySelectorAll('.pip-svg .pupils').forEach((g) => (g.style.transform = '')));

let lastHover = null;
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest?.('.lamp-svg, .pip-wrap, .w-pip');
  if (!t || t === lastHover) return;
  lastHover = t;
  setTimeout(() => (lastHover = null), 1500);
  if (t.classList.contains('lamp-svg')) moth(t);
  else if (Math.random() < 0.5) { const r = t.getBoundingClientRect(); quip(r.right - 10, r.top + 10, pick(QUIPS)); }
});

document.addEventListener('click', (e) => {
  const lamp = e.target.closest?.('.lamp-svg');
  if (lamp) { once(lamp, 'pop', 700); tink(); moth(lamp); return; }
  const p = e.target.closest?.('.pip-wrap, .w-pip');
  if (p) {
    const svg = p.querySelector('.pip-svg');
    if (svg) once(svg, 'boing', 600);
    boop();
    const r = p.getBoundingClientRect();
    quip(r.right - 10, r.top + 10, pick(QUIPS));
    return;
  }
  const pl = e.target.closest?.('.planter-svg');
  if (pl) { once(pl, 'bloom', 500); tone([880, 1175], { vol: 0.035, len: 0.2 }); return; }
  const kn = e.target.closest?.('.knocker');
  if (kn) {
    const d = kn.closest('.doorway');
    knock();
    if (d && !d.classList.contains('open')) { d.classList.add('knock'); once(d, 'peek', 900); setTimeout(() => d.classList.remove('knock'), 900); }
  }
});

// the moon lights up when the mouse comes near; a few sparkles follow the mouse across the night sky
let lastSpark = 0;
document.addEventListener('mousemove', (e) => {
  const moon = document.querySelector('.moon');
  if (moon) {
    const r = moon.getBoundingClientRect();
    const near = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < r.width * 0.9;
    moon.classList.toggle('lit', near);
  }
  if (reduce || e.timeStamp - lastSpark < 70) return;
  // only over empty sky, never over cards, buttons or the paper hub
  const over = document.elementFromPoint(e.clientX, e.clientY);
  if (!over || !(over.matches('.screen, .welcome-stage, .stage, #app, .welcome, .finale') || over.closest('#sky'))) return;
  lastSpark = e.timeStamp;
  const s = document.createElement('div');
  s.className = 'spark';
  s.style.left = e.clientX - 3 + (Math.random() * 10 - 5) + 'px';
  s.style.top = e.clientY - 3 + (Math.random() * 10 - 5) + 'px';
  document.body.appendChild(s);
  setTimeout(() => s.remove(), 950);
}, { passive: true });
