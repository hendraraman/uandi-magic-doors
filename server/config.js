// Every listening/scoring setting in one place, with safe defaults. The Teacher Hub edits these
// (Settings → Listening engine); store.js saves them in classroom.json.

export const ENGINE_DEFAULTS = {
  judge: 'pronunciada', // 'pronunciada' | 'classic' | 'both' (both must agree)
  precision: 'q4', // Pronunciada model: 'q4' (52 MB, bundled) | 'fp32' (260 MB, downloaded once)
  whisper: 'vote', // 'off' | 'show' (only the "I heard…" line) | 'vote' (a clearly different word can lower the score)
  whisperPenalty: 20, // full penalty in 'vote' mode; each level takes a share of it (see whisperWeight)
  saveAttempts: true, // keep each child's recording + scores in the data folder, for tuning (newest ~4,000 kept)
  quietMs: 850, // silence after speech that ends a recording
  maxMs: 6000, // longest recording
  helpAfter: 4, // tries on one word before the helping hand
  helpEase: 5, // how many points easier the helping hand makes the door
  twinMargin: 5, // twin doors: how clearly (in 0.1 units of sound evidence) the differing sound must be the target's
  classicPass: { beginner: 62, intermediate: 72, advanced: 80 }, // pass marks for the classic judge
};

// Per level: Pronunciada strictness (0–1), the pass mark (0–100 = chance a teacher would accept the word),
// and which pronunciations count: 'gb' British only, 'gb+us' British or American.
// whisperWeight: how much the speech-to-text "witness" counts. It often mis-writes a word that was said
// correctly (accents, short words, noise), so it must not fail a child by itself:
//   0    never takes points off (beginners)
//   0.5  half the penalty, and only when the attempt was borderline anyway (intermediate)
//   1    the full penalty (advanced, where exactness is the point)
// A genuinely wrong sound ("sheep" for "ship") is caught by the phoneme judge, not by this.
export const LEVEL_DEFAULTS = {
  beginner: { strictness: 0.3, pass: 45, accents: 'gb+us', whisperWeight: 0 },
  intermediate: { strictness: 0.5, pass: 55, accents: 'gb+us', whisperWeight: 0.5 },
  advanced: { strictness: 0.7, pass: 65, accents: 'gb', whisperWeight: 1 },
};

let provider = () => ({});
export function setSettingsProvider(fn) {
  provider = fn;
}
const clamp = (x, a, b, d) => (Number.isFinite(+x) ? Math.min(b, Math.max(a, +x)) : d);

export function engineSettings(s = provider()) {
  const e = { ...ENGINE_DEFAULTS, ...(s.engine || {}) };
  return {
    judge: ['pronunciada', 'classic', 'both'].includes(e.judge) ? e.judge : 'pronunciada',
    precision: ['q4', 'fp32'].includes(e.precision) ? e.precision : 'q4',
    whisper: ['off', 'show', 'vote'].includes(e.whisper) ? e.whisper : 'vote',
    whisperPenalty: clamp(e.whisperPenalty, 0, 60, 20),
    saveAttempts: e.saveAttempts !== false,
    quietMs: clamp(e.quietMs, 400, 2500, 850),
    maxMs: clamp(e.maxMs, 2000, 15000, 6000),
    helpAfter: clamp(e.helpAfter, 1, 20, 4),
    helpEase: clamp(e.helpEase, 0, 30, 5),
    twinMargin: clamp(e.twinMargin, 0, 40, 5),
    classicPass: { ...ENGINE_DEFAULTS.classicPass, ...(e.classicPass || {}) },
  };
}

export function levelSettings(level, s = provider()) {
  const base = LEVEL_DEFAULTS[level] || LEVEL_DEFAULTS.intermediate;
  const l = { ...base, ...((s.levels || {})[level] || {}) };
  return {
    strictness: clamp(l.strictness, 0, 1, base.strictness),
    pass: clamp(l.pass, 5, 99, base.pass),
    accents: l.accents === 'gb' ? 'gb' : 'gb+us',
    whisperWeight: clamp(l.whisperWeight, 0, 1, base.whisperWeight),
  };
}

/** Validate a settings patch from the Teacher Hub. Returns { engine, levels } to merge. */
export function sanitize(patch, cur) {
  const out = {};
  if (patch.engine && typeof patch.engine === 'object') out.engine = engineSettings({ engine: { ...(cur.engine || {}), ...patch.engine } });
  if (patch.levels && typeof patch.levels === 'object') {
    out.levels = {};
    for (const k of Object.keys(LEVEL_DEFAULTS))
      out.levels[k] = levelSettings(k, { levels: { [k]: { ...((cur.levels || {})[k] || {}), ...(patch.levels[k] || {}) } } });
  }
  return out;
}
