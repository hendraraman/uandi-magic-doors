// Phonetics helpers: turn espeak IPA into model tokens, syllables and kid-friendly "sounds like" spellings,
// and decide which sounds count as "the same" at each difficulty level.

// Target-side tokens (longest first). Composite r/l tokens the model also knows ("ɑːɹ", "əl") are deliberately
// left out so a British target is always made of single sounds.
const TARGET_TOKENS = [
  'aɪə', 'aʊə', 'tʃ', 'dʒ', 'aɪ', 'eɪ', 'ɔɪ', 'aʊ', 'əʊ', 'oʊ', 'ɪə', 'eə', 'ʊə', 'iː', 'uː', 'ɑː', 'ɔː', 'ɜː',
  'n', 's', 't', 'ə', 'l', 'a', 'i', 'k', 'd', 'm', 'ɛ', 'ɾ', 'e', 'ɪ', 'p', 'o', 'ɐ', 'z', 'ð', 'f', 'j', 'v',
  'b', 'ɹ', 'ʊ', 'r', 'w', 'ʌ', 'u', 'ɡ', 'æ', 'ʃ', 'h', 'ɔ', 'ŋ', 'ɚ', 'θ', 'ɜ', 'ʒ', 'ɒ', 'x', 'ʔ', 'ᵻ',
  'ɑ', 'ɫ', 'n̩', 'l̩',
];
const VOWEL_START = /^(aɪə|aʊə|aɪ|eɪ|ɔɪ|aʊ|əʊ|oʊ|ɪə|eə|ʊə|iː|uː|ɑː|ɔː|ɜː|[aeiouəɛɪɐʊʌæɔɚɜɒɑᵻ])/;
export const isVowel = (p) => VOWEL_START.test(p) || p === 'n̩' || p === 'l̩';

/** Clean espeak output: drop stress/length marks we do not score, word gaps and the tie bar. */
export function cleanIpa(ipa) {
  return ipa.replace(/[ˈˌ\s‿͡.]/g, '').replace(/ɡ/g, 'ɡ').replace(/g/g, 'ɡ').replace(/ɝ/g, 'ɜː').replace(/ɹ̩/g, 'ɚ');
}

/** Split IPA (with stress marks kept) into tokens, remembering stress for each vowel. */
export function tokenize(ipa, vocab) {
  const out = [];
  let stress = 0;
  let i = 0;
  const s = ipa.replace(/[\s‿͡]/g, '').replace(/g/g, 'ɡ').replace(/ɝ/g, 'ɜː');
  while (i < s.length) {
    const c = s[i];
    if (c === 'ˈ') { stress = 2; i++; continue; }
    if (c === 'ˌ') { stress = Math.max(stress, 1); i++; continue; }
    if (c === 'ː' || c === '.' || c === '-') { i++; continue; }
    let hit = null;
    for (const t of TARGET_TOKENS) if (s.startsWith(t, i) && (!vocab || vocab.has(t))) { hit = t; break; }
    if (!hit) { i++; continue; }
    const tok = { p: hit, stress: 0 };
    if (isVowel(hit)) { tok.stress = stress; stress = 0; }
    out.push(tok);
    i += hit.length;
  }
  return out;
}

// ---------- syllables (maximal onset) ----------
const ONSETS = new Set(
  ('p b t d k ɡ f v θ ð s z ʃ ʒ h tʃ dʒ m n l ɹ r w j ' +
    'pl pɹ pj bl bɹ bj tɹ tj tw dɹ dj dw kl kɹ kw kj ɡl ɡɹ ɡw fl fɹ fj θɹ θw ʃɹ vj mj nj hj lj sj ' +
    'sp st sk sm sn sl sw sf spl spɹ stɹ skɹ skw skj spj stj pr br tr dr kr ɡr fr θr spr str skr').split(' '),
);
/** Group tokens into syllables. Returns [{ tokens:[indices], stress }]. */
export function syllabify(tokens) {
  const nuclei = tokens.map((t, i) => (isVowel(t.p) ? i : -1)).filter((i) => i >= 0);
  if (!nuclei.length) return [{ idx: tokens.map((_, i) => i), stress: 2 }];
  const bounds = [0];
  for (let n = 1; n < nuclei.length; n++) {
    const a = nuclei[n - 1];
    const b = nuclei[n];
    // consonants between a and b: give the longest legal onset to the next syllable
    let split = b; // index where next syllable starts
    for (let k = a + 1; k <= b; k++) {
      const onset = tokens.slice(k, b).map((t) => t.p).join('');
      if (k === b || ONSETS.has(onset)) { split = k; break; }
    }
    bounds.push(split);
  }
  bounds.push(tokens.length);
  // English stressed short ("checked") vowels cannot end a syllable: "but-ter" not "bu-tter", "brel-la" not "bre-lla".
  const CHECKED = new Set(['ʌ', 'æ', 'a', 'ɛ', 'e', 'ɪ', 'ɒ', 'ʊ']);
  for (let n = 1; n < bounds.length - 1; n++) {
    const prevNuc = nuclei[n - 1];
    if (bounds[n] === prevNuc + 1 && CHECKED.has(tokens[prevNuc].p) && tokens[prevNuc].stress >= 1) {
      const next = tokens[bounds[n]];
      if (next && !isVowel(next.p) && next.p !== 'ɹ' && next.p !== 'j' && next.p !== 'w' && bounds[n] < nuclei[n]) bounds[n]++;
    }
  }
  const out = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const idx = [];
    for (let k = bounds[i]; k < bounds[i + 1]; k++) idx.push(k);
    const stress = Math.max(0, ...idx.map((k) => tokens[k].stress));
    out.push({ idx, stress });
  }
  return out;
}

// ---------- kid-friendly respelling ----------
const RESPELL_V = {
  'ʌ': 'u', 'æ': 'a', 'a': 'a', 'ɛ': 'e', 'e': 'e', 'ɪ': 'i', 'ᵻ': 'i', 'ɒ': 'o', 'ɔ': 'o', 'ʊ': 'oo',
  'ə': 'uh', 'ɐ': 'uh', 'ɚ': 'uh', 'iː': 'ee', 'i': 'ee', 'uː': 'oo', 'u': 'oo', 'ɑː': 'ah', 'ɑ': 'ah',
  'ɔː': 'aw', 'ɜː': 'ur', 'ɜ': 'ur', 'eɪ': 'ay', 'aɪ': 'eye', 'ɔɪ': 'oy', 'əʊ': 'oh', 'oʊ': 'oh', 'o': 'oh',
  'aʊ': 'ow', 'ɪə': 'eer', 'eə': 'air', 'ʊə': 'oor', 'aɪə': 'eye-uh', 'aʊə': 'ow-uh', 'n̩': 'n', 'l̩': 'l',
};
const OPEN_V = { 'ʌ': 'uh', 'ɛ': 'eh', 'e': 'eh', 'æ': 'a', 'a': 'a', 'ɪ': 'i', 'ɒ': 'o' };
const RESPELL_C = {
  'tʃ': 'ch', 'dʒ': 'j', 'ʃ': 'sh', 'ʒ': 'zh', 'θ': 'th', 'ð': 'th', 'ŋ': 'ng', 'j': 'y', 'ɹ': 'r', 'r': 'r',
  'ɡ': 'g', 'ɾ': 't', 'x': 'k', 'ʔ': 't', 'ɫ': 'l',
};
export function respellSyllable(tokens, syl, isFirst) {
  let s = '';
  syl.idx.forEach((k, j) => {
    const p = tokens[k].p;
    if (isVowel(p)) {
      const closed = j < syl.idx.length - 1;
      let v = closed ? RESPELL_V[p] : OPEN_V[p] || RESPELL_V[p];
      if (p === 'aɪ' && (closed || j > 0)) v = closed ? 'i' : 'y';
      if (p === 'aɪ' && closed) v = 'eye';
      s += v ?? p;
    } else s += RESPELL_C[p] ?? p;
  });
  s = s.replace(/yy/g, 'y');
  if (s === 'y' && isFirst) s = 'eye';
  return s;
}

// ---------- sound classes per level ----------
// Pairs inside one group are treated as the same sound. Groups are cumulative: medium includes strict.
// Groups are NOT transitive: ɪ~i and i~iː does not make ɪ~iː (so "ship" never passes as "sheep").
const STRICT = [
  ['ɹ', 'r'], ['ə', 'ɐ'], ['ɛ', 'e'], ['a', 'æ'], ['ɑː', 'ɑ'], ['ɔː', 'ɔ'], ['iː', 'i'], ['uː', 'u'], ['i', 'ɪ'],
  ['əʊ', 'oʊ'], ['ɜː', 'ɜ'], ['l', 'ɫ'], ['ɪ', 'ᵻ'], ['t', 'ɾ'],
];
const MEDIUM = [
  ['ə', 'ɐ', 'ʌ', 'ɚ'], ['ʊ', 'u'], ['ɒ', 'ɔ', 'ɑ'], ['ɔː', 'ɔ', 'oː'], ['ɑː', 'ɑ', 'aː'], ['eɪ', 'eː', 'e'],
  ['əʊ', 'oʊ', 'oː', 'o'], ['t', 'ʔ'], ['ɪə', 'iə'], ['eə', 'ɛː'], ['θ', 't̪'], ['ð', 'd̪'], ['ɜː', 'ɚ', 'ɜ'],
  ['a', 'æ', 'aː'], ['l', 'əl'], ['n', 'n̩'], ['ɹ', 'ɾ'], ['ɪ', 'ᵻ', 'ə'],
];
const BROAD = [
  ['v', 'w', 'ʋ', 'β'], ['θ', 't', 't̪'], ['ð', 'd', 'd̪'], ['ɹ', 'ɻ', 'ʁ', 'ɾ'], ['z', 's'], ['dʒ', 'ʒ', 'z'],
  ['æ', 'ɛ', 'e', 'a'], ['ɜː', 'ɚ', 'ə', 'ɐ'], ['ʃ', 'ʂ'], ['ɪ', 'iː'], ['ʊ', 'uː'], ['ɒ', 'ɔː', 'ɑː', 'ɔ'],
];
export const LEVELS = {
  beginner: { groups: [...STRICT, ...MEDIUM, ...BROAD], pass: 62, variants: ['en', 'en-us'] },
  intermediate: { groups: [...STRICT, ...MEDIUM], pass: 72, variants: ['en', 'en-us'] },
  advanced: { groups: [...STRICT], pass: 80, variants: ['en'] },
};

/** Build "same sound" lookup: for each token, the set of vocab ids counted as correct. */
export function classMap(level, vocab) {
  const groups = LEVELS[level].groups;
  const same = new Map(); // phone -> Set(phone)
  const add = (a, b) => {
    if (!same.has(a)) same.set(a, new Set([a]));
    same.get(a).add(b);
  };
  for (const g of groups) for (const a of g) for (const b of g) add(a, b);
  // rhotic composite tokens count for their vowel when the level allows r-colouring (not advanced)
  if (level !== 'advanced')
    for (const [comp, base] of [['ɑːɹ', 'ɑː'], ['ɔːɹ', 'ɔː'], ['ɛɹ', 'eə'], ['ɪɹ', 'ɪə'], ['ʊɹ', 'ʊə'], ['oːɹ', 'ɔː'], ['aɪɚ', 'aɪə'], ['aɪə', 'aɪ']]) {
      if (!same.has(base)) same.set(base, new Set([base]));
      same.get(base).add(comp);
    }
  return (p) => {
    const set = same.get(p) || new Set([p]);
    const ids = [];
    for (const q of set) if (vocab.has(q)) ids.push(vocab.get(q));
    if (!ids.length && vocab.has(p)) ids.push(vocab.get(p));
    return ids;
  };
}

/** Split composite tokens the model may emit into single sounds, for the edit-distance check. */
export function splitHeard(p) {
  const m = { 'ɑːɹ': ['ɑː', 'ɹ'], 'ɔːɹ': ['ɔː', 'ɹ'], 'oːɹ': ['ɔː', 'ɹ'], 'ɛɹ': ['eə', 'ɹ'], 'ɪɹ': ['ɪə', 'ɹ'], 'ʊɹ': ['ʊə', 'ɹ'], 'əl': ['ə', 'l'], 'aɪɚ': ['aɪə', 'ɹ'] };
  return m[p] || [p];
}

/** British phones for Pronunciada: one entry per sound, primary stress "1", secondary "2" on vowels. */
export function zipaPhones(ipa) {
  return tokenize(ipa).map((t) => {
    let p = t.p === 'ɫ' ? 'l' : t.p === 'r' ? 'ɹ' : t.p === 'ᵻ' ? 'ɪ' : t.p;
    if (isVowel(t.p)) p += t.stress === 2 ? '1' : t.stress === 1 ? '2' : '';
    return p;
  });
}
