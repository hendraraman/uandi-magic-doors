// Hand-built SVG art: Georgian front doors, Pip the lantern, the gas lamp, the U&I mark and chalk doodles.

export const DOOR_COLOURS = [
  { name: 'pillar-box red', body: '#c43a32', dark: '#8f2621', light: '#de5a4e' },
  { name: 'racing green', body: '#2b6b52', dark: '#1b4a38', light: '#3f8a6c' },
  { name: 'robin blue', body: '#3a8bb5', dark: '#256487', light: '#5aa7cf' },
  { name: 'mustard', body: '#dca02c', dark: '#a8741a', light: '#f0bd4c' },
  { name: 'plum', body: '#7d3f72', dark: '#572a4f', light: '#9a5a8e' },
  { name: 'teal', body: '#1f7f7c', dark: '#145856', light: '#33a09c' },
  { name: 'navy', body: '#2f4796', dark: '#1f3070', light: '#4862b5' },
  { name: 'rose', body: '#d56c86', dark: '#a84962', light: '#ea8ea3' },
];
export const doorColour = (i) => DOOR_COLOURS[i % DOOR_COLOURS.length];

/** Stone surround + fanlight (static part of the doorway). */
export function doorFrame(c, number) {
  return `
<svg class="frame-svg" viewBox="0 0 320 470" aria-hidden="true">
  <defs>
    <linearGradient id="stone" x1="0" x2="1"><stop offset="0" stop-color="#d9cbb0"/><stop offset=".5" stop-color="#efe3c9"/><stop offset="1" stop-color="#cdbd9f"/></linearGradient>
    <radialGradient id="fan-glow" cx=".5" cy="1" r="1"><stop offset="0" stop-color="#fff2b8"/><stop offset=".55" stop-color="#ffc85a"/><stop offset="1" stop-color="#e98b2a"/></radialGradient>
  </defs>
  <!-- pilasters -->
  <rect x="14" y="128" width="34" height="300" rx="3" fill="url(#stone)"/>
  <rect x="272" y="128" width="34" height="300" rx="3" fill="url(#stone)"/>
  <g stroke="#b9a582" stroke-width="2" opacity=".7">
    <line x1="24" y1="140" x2="24" y2="418"/><line x1="31" y1="140" x2="31" y2="418"/><line x1="38" y1="140" x2="38" y2="418"/>
    <line x1="282" y1="140" x2="282" y2="418"/><line x1="289" y1="140" x2="289" y2="418"/><line x1="296" y1="140" x2="296" y2="418"/>
  </g>
  <rect x="8" y="118" width="46" height="14" rx="3" fill="#e9dcc0"/><rect x="266" y="118" width="46" height="14" rx="3" fill="#e9dcc0"/>
  <!-- arch -->
  <path d="M48 140 V128 A112 112 0 0 1 272 128 V140 Z" fill="url(#stone)"/>
  <path d="M64 140 V132 A96 96 0 0 1 256 132 V140 Z" fill="#2b2341"/>
  <!-- fanlight -->
  <path class="fanlight" d="M70 140 A90 90 0 0 1 250 140 Z" fill="url(#fan-glow)"/>
  <g stroke="${c.dark}" stroke-width="3.5" fill="none" stroke-linecap="round">
    <path d="M70 140 A90 90 0 0 1 250 140"/>
    <path d="M110 140 A50 50 0 0 1 210 140"/>
    <line x1="160" y1="140" x2="160" y2="50"/><line x1="160" y1="140" x2="96" y2="76"/><line x1="160" y1="140" x2="224" y2="76"/>
    <line x1="160" y1="140" x2="74" y2="112"/><line x1="160" y1="140" x2="246" y2="112"/>
  </g>
  <circle cx="160" cy="112" r="17" fill="${c.dark}" stroke="#ffe7a3" stroke-width="2"/>
  <text x="160" y="118" text-anchor="middle" font-family="Fraunces Variable, serif" font-weight="700" font-size="17" fill="#ffe7a3">${number}</text>
  <!-- keystone -->
  <path d="M148 22 h24 l-4 22 h-16 z" fill="#efe3c9" stroke="#b9a582" stroke-width="2"/>
  <!-- steps -->
  <rect x="30" y="428" width="260" height="20" rx="4" fill="#cfc0a2"/>
  <rect x="10" y="446" width="300" height="22" rx="5" fill="#bfae8e"/>
  <rect x="30" y="428" width="260" height="5" rx="2" fill="#e6d8bc"/>
  <rect x="10" y="446" width="300" height="5" rx="2" fill="#d8c8a8"/>
</svg>`;
}

/** The swinging door leaf. */
export function doorLeaf(c) {
  const panel = (x, y, w, h) => `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${c.dark}"/>
    <rect x="${x + 7}" y="${y + 7}" width="${w - 14}" height="${h - 14}" rx="3" fill="${c.light}" opacity=".55"/>
    <rect x="${x + 7}" y="${y + 7}" width="${w - 14}" height="${h - 14}" rx="3" fill="none" stroke="${c.dark}" stroke-width="2"/>`;
  return `
<svg class="leaf-svg" viewBox="0 0 208 290" preserveAspectRatio="none" aria-hidden="true">
  <rect x="0" y="0" width="208" height="290" rx="4" fill="${c.body}"/>
  <rect x="0" y="0" width="208" height="290" rx="4" fill="none" stroke="${c.dark}" stroke-width="5"/>
  ${panel(18, 16, 76, 74)}${panel(114, 16, 76, 74)}
  ${panel(18, 104, 76, 92)}${panel(114, 104, 76, 92)}
  ${panel(18, 210, 76, 66)}${panel(114, 210, 76, 66)}
  <!-- knocker -->
  <g class="knocker">
    <circle cx="104" cy="66" r="9" fill="#e8b54a" stroke="#9a6d17" stroke-width="2"/>
    <path class="ring" d="M90 72 a14 14 0 1 0 28 0" fill="none" stroke="#e8b54a" stroke-width="5" stroke-linecap="round"/>
  </g>
  <!-- letterbox -->
  <rect x="78" y="150" width="52" height="13" rx="3" fill="#e8b54a" stroke="#9a6d17" stroke-width="2"/>
  <line x1="84" y1="156.5" x2="124" y2="156.5" stroke="#9a6d17" stroke-width="2"/>
  <!-- knob -->
  <g class="knob"><circle cx="180" cy="160" r="9" fill="#f0c25c" stroke="#9a6d17" stroke-width="2"/><circle cx="177" cy="157" r="3" fill="#fff3c4"/></g>
  <!-- keyhole -->
  <path d="M180 178 a4 4 0 1 1 0.1 0 l3 10 h-6 z" fill="#3b2a12"/>
  <!-- sheen -->
  <rect x="6" y="6" width="18" height="278" rx="3" fill="#fff" opacity=".06"/>
</svg>`;
}

/** Pip the lantern. mood: idle | happy | think | cheer | sleepy */
export function pip(mood = 'idle') {
  const eyes =
    mood === 'happy' || mood === 'cheer'
      ? `<path d="M47 74 q6 -8 12 0" stroke="#3a2412" stroke-width="3.5" fill="none" stroke-linecap="round"/>
         <path d="M71 74 q6 -8 12 0" stroke="#3a2412" stroke-width="3.5" fill="none" stroke-linecap="round"/>`
      : mood === 'sleepy'
        ? `<path d="M47 74 q6 5 12 0" stroke="#3a2412" stroke-width="3" fill="none" stroke-linecap="round"/>
           <path d="M71 74 q6 5 12 0" stroke="#3a2412" stroke-width="3" fill="none" stroke-linecap="round"/>`
        : `<g class="pip-eyes"><ellipse cx="53" cy="73" rx="6.5" ry="8" fill="#fff7e0" opacity=".55"/><ellipse cx="77" cy="73" rx="6.5" ry="8" fill="#fff7e0" opacity=".55"/>
           <g class="pupils"><ellipse cx="53" cy="73" rx="5.5" ry="7" fill="#3a2412"/><ellipse cx="77" cy="73" rx="5.5" ry="7" fill="#3a2412"/>
           <circle cx="55" cy="70" r="2" fill="#fff"/><circle cx="79" cy="70" r="2" fill="#fff"/></g></g>`;
  const mouth =
    mood === 'think'
      ? `<ellipse cx="65" cy="89" rx="4.5" ry="5.5" fill="#8a2f2a"/>`
      : mood === 'cheer'
        ? `<path d="M56 86 q9 12 18 0 z" fill="#8a2f2a"/>`
        : `<path d="M57 87 q8 8 16 0" stroke="#3a2412" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  return `
<svg class="pip-svg mood-${mood}" viewBox="0 0 130 170" aria-hidden="true">
  <defs>
    <radialGradient id="pip-glass" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#fff6c9"/><stop offset=".55" stop-color="#ffd36b"/><stop offset="1" stop-color="#f1a03a"/></radialGradient>
    <radialGradient id="pip-halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd76a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient>
  </defs>
  <circle class="pip-halo" cx="65" cy="85" r="64" fill="url(#pip-halo)"/>
  <!-- handle -->
  <path d="M45 26 q20 -26 40 0" fill="none" stroke="#7b5a2c" stroke-width="6" stroke-linecap="round"/>
  <!-- cap -->
  <path d="M30 42 q35 -22 70 0 v6 h-70z" fill="#8a6232"/>
  <rect x="26" y="44" width="78" height="10" rx="5" fill="#a77a3d"/>
  <!-- glass -->
  <path d="M32 54 h66 q6 46 -4 78 h-58 q-10 -32 -4 -78z" fill="url(#pip-glass)" stroke="#7b5a2c" stroke-width="4"/>
  <line x1="65" y1="56" x2="65" y2="60" stroke="#7b5a2c" stroke-width="3"/>
  <!-- face: the mood the game asked for -->
  <g class="face-normal">${eyes}${mouth}</g>
  <!-- faces on hover (one picked at random each time the mouse arrives) -->
  <g class="face-hover hf-giggle">
    <path d="M46 75 q7 -9 14 0" stroke="#3a2412" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    <path d="M70 75 q7 -9 14 0" stroke="#3a2412" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    <path d="M54 85 q11 15 22 0 z" fill="#8a2f2a"/><path d="M59 90 q6 4 12 0" fill="#ff8f7a"/>
  </g>
  <g class="face-hover hf-wink">
    <ellipse cx="53" cy="73" rx="5.5" ry="7" fill="#3a2412"/><circle cx="55" cy="70" r="2" fill="#fff"/>
    <path d="M70 74 q7 -6 14 0" stroke="#3a2412" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    <path d="M57 87 q9 9 18 -1" stroke="#3a2412" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M70 90 q3 7 7 0" fill="#ff6f8a"/>
  </g>
  <g class="face-hover hf-starry">
    <path d="M53 65 l2.4 5 5.4 .6 -4 3.7 1.1 5.3 -4.9 -2.7 -4.9 2.7 1.1 -5.3 -4 -3.7 5.4 -.6z" fill="#f2a92a" stroke="#8a5a12" stroke-width="1.2"/>
    <path d="M77 65 l2.4 5 5.4 .6 -4 3.7 1.1 5.3 -4.9 -2.7 -4.9 2.7 1.1 -5.3 -4 -3.7 5.4 -.6z" fill="#f2a92a" stroke="#8a5a12" stroke-width="1.2"/>
    <ellipse cx="65" cy="90" rx="6" ry="6.5" fill="#8a2f2a"/>
  </g>
  <ellipse class="cheek" cx="44" cy="86" rx="7" ry="4.5" fill="#ff8f7a" opacity=".55"/><ellipse class="cheek" cx="86" cy="86" rx="7" ry="4.5" fill="#ff8f7a" opacity=".55"/>
  <!-- base -->
  <rect x="28" y="130" width="74" height="12" rx="6" fill="#a77a3d"/>
  <path d="M36 142 h58 l-6 14 h-46z" fill="#8a6232"/>
</svg>`;
}

export function lampPost() {
  return `
<svg class="lamp-svg" viewBox="0 0 120 520" aria-hidden="true">
  <defs><radialGradient id="lamp-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe9a6" stop-opacity=".9"/><stop offset=".4" stop-color="#ffc966" stop-opacity=".35"/><stop offset="1" stop-color="#ffc966" stop-opacity="0"/></radialGradient></defs>
  <circle class="lamp-halo" cx="60" cy="70" r="70" fill="url(#lamp-glow)"/>
  <path d="M38 40 h44 l-8 56 h-28z" fill="#ffe7a0" stroke="#1d2238" stroke-width="5" stroke-linejoin="round"/>
  <line x1="60" y1="40" x2="60" y2="96" stroke="#1d2238" stroke-width="3"/>
  <path d="M32 40 h56 l-10 -16 h-36z" fill="#1d2238"/>
  <circle cx="60" cy="18" r="6" fill="#1d2238"/>
  <rect x="44" y="96" width="32" height="10" rx="2" fill="#1d2238"/>
  <rect x="54" y="106" width="12" height="360" fill="#1d2238"/>
  <path d="M40 150 h40" stroke="#1d2238" stroke-width="6" stroke-linecap="round"/>
  <path d="M42 466 h36 l10 40 h-56z" fill="#1d2238"/>
</svg>`;
}

export function logo(size = 'big') {
  return `
<div class="logo logo-${size}" aria-label="U and I, Be The Change">
  <svg viewBox="0 0 64 56" class="logo-heart" aria-hidden="true">
    <path d="M32 52 C10 38 2 28 2 17 C2 8 9 2 17 2 C24 2 29 6 32 11 C35 6 40 2 47 2 C55 2 62 8 62 17 C62 28 54 38 32 52Z" fill="#f2c230"/>
    <path d="M32 52 C10 38 2 28 2 17 C2 8 9 2 17 2 C24 2 29 6 32 11 Z" fill="#e4433a"/>
    <path d="M14 30 q8 -8 18 -4 q8 3 16 -2" fill="none" stroke="#fff6dc" stroke-width="4" stroke-linecap="round"/>
    <path d="M22 36 q6 -4 12 -1" fill="none" stroke="#fff6dc" stroke-width="3" stroke-linecap="round"/>
  </svg>
  <div class="logo-text"><b>U&amp;I</b><small>Be The Change</small></div>
</div>`;
}

/** Chalky doodles that float in the night sky. */
export function doodles() {
  const s = 'stroke="#ffe7a3" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
  const star = (x, y, r, rot = 0) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      pts.push(`${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`);
    }
    return `<polygon points="${pts.join(' ')}" ${s} transform="rotate(${rot} ${x} ${y})"/>`;
  };
  return `
<svg class="doodles" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <g opacity=".42">
    ${star(110, 140, 20, 8)}${star(1060, 820, 14, -12)}${star(1240, 700, 22, 14)}${star(190, 760, 14, -6)}
    ${star(1390, 420, 11)}
    <!-- paper plane -->
    <g transform="translate(1110 210) rotate(-12)"><path d="M0 20 L70 0 L30 40 Z M30 40 L34 22 L70 0" ${s}/><path d="M-60 40 q30 -30 50 -12" ${s} stroke-dasharray="5 8"/></g>
    <g transform="translate(260 300) rotate(16) scale(.7)"><path d="M0 20 L70 0 L30 40 Z M30 40 L34 22 L70 0" ${s}/></g>
    <!-- swirls -->
    <path d="M60 470 q40 -60 90 -20 t80 10" ${s} stroke-dasharray="4 9"/>
    <path d="M1300 560 c-30 30 -10 70 30 60 c30 -8 20 -50 -10 -40" ${s}/>
    <!-- little hearts -->
    <path d="M1180 820 c-10 -14 -30 -4 -20 12 l20 18 l20 -18 c10 -16 -10 -26 -20 -12z" ${s}/>
    <path d="M330 90 c-6 -9 -19 -3 -13 8 l13 12 l13 -12 c6 -11 -7 -17 -13 -8z" ${s}/>
    <!-- sparkles -->
    <path d="M940 120 v20 M930 130 h20" ${s}/><path d="M80 620 v16 M72 628 h16" ${s}/><path d="M1400 260 v14 M1393 267 h14" ${s}/>
  </g>
</svg>`;
}

export function moon() {
  return `<svg class="moon" viewBox="0 0 100 100" aria-hidden="true">
    <defs><radialGradient id="moon-g" cx=".4" cy=".4"><stop offset="0" stop-color="#fffbe8"/><stop offset="1" stop-color="#f6df9c"/></radialGradient></defs>
    <circle cx="50" cy="50" r="46" fill="#ffe9a8" opacity=".12"/>
    <path d="M62 12 a38 38 0 1 0 26 58 a30 30 0 1 1 -26 -58z" fill="url(#moon-g)"/>
  </svg>`;
}

export function miniDoor(state, c) {
  // state: done (open and glowing) | now (the door you are at) | later (still dark)
  if (state === 'done')
    return `<svg viewBox="0 0 40 52" class="mini-door done" aria-hidden="true">
      <path d="M4 50 V18 A16 16 0 0 1 36 18 V50 Z" fill="#1c2142"/>
      <path d="M7 50 V19 A13 13 0 0 1 33 19 V50 Z" fill="#ffd56b"/>
      <path d="M7 50 V19 L14 22 V50 Z" fill="${c.body}"/>
      <path d="M22 16 l1.6 3.4 3.6.4 -2.7 2.4.8 3.6 -3.3-1.9 -3.3 1.9.8-3.6 -2.7-2.4 3.6-.4z" fill="#fff6cf"/>
    </svg>`;
  const fill = state === 'later' ? '#3a4170' : c.body;
  return `<svg viewBox="0 0 40 52" class="mini-door ${state}" aria-hidden="true">
    <path d="M4 50 V18 A16 16 0 0 1 36 18 V50 Z" fill="#1c2142"/>
    <path d="M7 50 V19 A13 13 0 0 1 33 19 V50 Z" fill="${fill}"/>
    <circle cx="28" cy="34" r="2" fill="${state === 'later' ? '#6b74a8' : '#f0c25c'}"/>
  </svg>`;
}

export function badge() {
  return `<svg viewBox="0 0 200 240" class="badge-svg" aria-hidden="true">
    <path d="M70 150 L50 232 L80 214 L96 240 L104 160Z" fill="#e4433a"/><path d="M130 150 L150 232 L120 214 L104 240 L96 160Z" fill="#c43a32"/>
    <g transform="translate(100 100)">
      ${Array.from({ length: 16 }, (_, i) => `<path d="M0 -92 L10 -70 L-10 -70Z" fill="#f2c230" transform="rotate(${i * 22.5})"/>`).join('')}
      <circle r="74" fill="#f2c230"/><circle r="62" fill="#fff4dc"/><circle r="62" fill="none" stroke="#e7a92a" stroke-width="3" stroke-dasharray="3 6"/>
      <path d="M0 -36 L10 -12 L36 -12 L15 4 L23 30 L0 14 L-23 30 L-15 4 L-36 -12 L-10 -12Z" fill="#f2a92a" stroke="#c97f12" stroke-width="3" stroke-linejoin="round"/>
    </g>
  </svg>`;
}

/** Terracotta pot with a round topiary and little flowers. */
export function planter(flip = false) {
  return `<svg class="planter-svg" viewBox="0 0 90 130" aria-hidden="true" ${flip ? 'style="transform:scaleX(-1)"' : ''}>
    <circle cx="45" cy="46" r="34" fill="#2f6b4c"/><circle cx="34" cy="38" r="20" fill="#3c8460"/><circle cx="56" cy="52" r="18" fill="#2a5e43"/>
    <g fill="#ff8fa6"><circle cx="30" cy="30" r="4"/><circle cx="58" cy="36" r="4"/><circle cx="44" cy="60" r="4"/><circle cx="64" cy="58" r="3.5"/></g>
    <g fill="#ffe08a"><circle cx="30" cy="30" r="1.6"/><circle cx="58" cy="36" r="1.6"/><circle cx="44" cy="60" r="1.6"/></g>
    <rect x="43" y="76" width="4" height="16" fill="#6a4a2a"/>
    <path d="M20 90 h50 l-6 36 h-38z" fill="#c8673f"/><rect x="16" y="86" width="58" height="10" rx="3" fill="#da7a4f"/>
    <path d="M28 104 q17 6 34 0" stroke="#a9502e" stroke-width="2" fill="none"/>
  </svg>`;
}
