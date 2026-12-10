// Classroom data, one JSON file written safely.
//
//   device  (this laptop only, never shared): teacher PIN, listening-engine tuning, AI keys
//   classes (shareable as one .mdclass file):  name, word sets, today's set, level, voice, pass marks
//   sessions (stay on this laptop):            who played which class, results
//
// Version 1 files (one class, everything in settings) are migrated on load.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sanitize, engineSettings, levelSettings, setSettingsProvider } from './config.js';

const id = () => crypto.randomBytes(5).toString('hex');
const clean = (w) => String(w || '').replace(/[^\p{L}\p{M}' -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const okId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const cleanSentence = (t) => String(t || '').replace(/[’‘]/g, "'").replace(/[^\p{L}\p{M}' ,.?!;:-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 160);
/** One item of a lesson: a word (door), a sentence (sentence door) or a minimal pair (twin doors). */
export function cleanItem(w) {
  const type = ['word', 'sentence', 'pair'].includes(w?.type) ? w.type : 'word';
  const base = { id: okId(w?.id) ? w.id : id(), hint: String(w?.hint || '').slice(0, 160) };
  if (type === 'sentence') return { ...base, type, text: cleanSentence(w.text) };
  if (type === 'pair') {
    const a = clean(w.text), b = clean(w.pair);
    return a && b ? { ...base, type, text: a, pair: b } : { ...base, type: 'word', text: a || b };
  }
  return { ...base, text: clean(w?.text ?? w) };
}

// Settings that belong to a class (travel in the class file) vs to this device.
const CLASS_KEYS = ['level', 'voice', 'helpingHand', 'tapToStop', 'cheers', 'levels'];
const CLASS_DEFAULTS = { voice: 'bf_emma', level: 'intermediate', helpingHand: true, tapToStop: true, cheers: 'tamil' };

const starterLists = () => [
  { id: 'starter', name: 'Week 1 · Magic words', updatedAt: Date.now(), words: ['butterfly', 'umbrella', 'adventure', 'champion', 'beautiful', 'library'].map((text) => ({ id: id(), text })) },
  { id: 'tricky', name: 'Tricky British words', updatedAt: Date.now(), words: ['Wednesday', 'vegetable', 'comfortable', 'environment', 'thought', 'squirrel', 'rhythm', 'island'].map((text) => ({ id: id(), text })) },
];
const slug = (s) => String(s || 'class').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'class';
const newClass = (name, lists = []) => ({ id: id(), name, createdAt: Date.now(), updatedAt: Date.now(), settings: { ...CLASS_DEFAULTS }, lists, activeListId: lists[0]?.id || null });

const STARTER = () => {
  const c = newClass('English Class', starterLists());
  return { version: 2, device: { pin: '1234' }, classes: [c], activeClassId: c.id, sessions: [] };
};

function migrate(d) {
  if (d.version >= 2) return d;
  const s = d.settings || {};
  const c = newClass(s.className || 'English Class', d.lists || []);
  c.activeListId = d.activeListId || c.lists[0]?.id || null;
  for (const k of CLASS_KEYS) if (s[k] !== undefined) c.settings[k] = s[k];
  const device = { pin: s.pin || '1234' };
  if (s.engine) device.engine = s.engine;
  if (s.llm) device.llm = s.llm;
  return { version: 2, device, classes: [c], activeClassId: c.id, sessions: (d.sessions || []).map((x) => ({ ...x, classId: c.id })) };
}

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'classroom.json');
    fs.mkdirSync(dir, { recursive: true });
    let d;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {}
    if (d && !d.version || d?.version < 2) {
      try { fs.copyFileSync(this.file, this.file + '.before-classes'); } catch {}
    }
    this.data = d ? migrate(d) : STARTER();
    if (!this.data.classes.length) this.data.classes.push(newClass('English Class', starterLists()));
    // website: never run with the well-known first PIN — the server sets its own (deploy/setup.sh makes a random one)
    if (process.env.UANDI_ADMIN_PIN && /^\d{4,8}$/.test(process.env.UANDI_ADMIN_PIN) && this.data.device.pin === '1234') this.data.device.pin = process.env.UANDI_ADMIN_PIN;
    if (!this.data.device.attemptsOn) {
      this.data.device.attemptsOn = true; // recordings are kept by default from this version on
      if (this.data.device.engine) this.data.device.engine.saveAttempts = true;
    }
    this.save();
    // the engine reads the merged settings (device tuning + this class's pass marks)
    setSettingsProvider(() => this.settings());
  }
  save() {
    this.ensureCodes();
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  // ---------- classes ----------
  /** A short link code for a class, e.g. "class-11-a" — unique on this server. */
  ensureCodes() {
    const used = new Set();
    for (const c of this.data.classes) {
      let code = c.code && !used.has(c.code) ? c.code : slug(c.name);
      for (let n = 2; used.has(code); n++) code = `${slug(c.name)}-${n}`;
      c.code = code;
      used.add(code);
    }
  }
  /** Which class a request is about: its link code (web) — otherwise the laptop's current class (desktop). */
  classIdFor(code) {
    if (!code) return null;
    const c = this.data.classes.find((x) => x.code === String(code).toLowerCase() || x.id === code);
    return c ? c.id : null;
  }
  /** Run store calls for one class without changing the laptop's current class (safe: store calls are sync). */
  forClass(cid) {
    if (!cid) return this;
    return new Proxy(this, {
      get: (t, k) => {
        const v = t[k];
        if (typeof v !== 'function') return k === 'cls' ? (t._ctx = cid, (() => { try { return t.cls; } finally { t._ctx = null; } })()) : v;
        return (...a) => { const prev = t._ctx; t._ctx = cid; try { return v.apply(t, a); } finally { t._ctx = prev; } };
      },
    });
  }
  get cls() {
    if (this._ctx) { const c = this.data.classes.find((x) => x.id === this._ctx); if (c) return c; }
    return this.data.classes.find((c) => c.id === this.data.activeClassId) || this.data.classes[0];
  }
  touch(c = this.cls) { c.updatedAt = Date.now(); }
  /** Device settings + the active class's settings, flat (what the engine and game read). */
  settings() {
    const c = this.cls;
    return { ...this.data.device, ...CLASS_DEFAULTS, ...c.settings, className: c.name };
  }
  fullSettings() {
    const s = this.settings();
    const { pin, llm, ...rest } = s;
    return {
      ...rest,
      engine: engineSettings(s),
      levels: Object.fromEntries(['beginner', 'intermediate', 'advanced'].map((k) => [k, levelSettings(k, s)])),
      pinIsDefault: pin === '1234',
    };
  }
  classSummary() {
    return this.data.classes.map((c) => ({ id: c.id, code: c.code, name: c.name, sets: c.lists.length, updatedAt: c.updatedAt, importedAt: c.importedAt || null, active: c.id === this.cls.id }));
  }
  createClass(name) {
    const c = newClass(String(name || '').trim().slice(0, 60) || 'New class', []);
    const first = { id: id(), name: 'Week 1', updatedAt: Date.now(), words: [] };
    c.lists.push(first);
    c.activeListId = first.id;
    this.data.classes.push(c);
    this.data.activeClassId = c.id;
    this.save();
    return { ...this.teacherState(), created: c.code };
  }
  switchClass(cid) {
    if (!this.data.classes.some((c) => c.id === cid)) throw err('No such class', 404);
    this.data.activeClassId = cid;
    this.save();
    return this.teacherState();
  }
  renameClass(name) {
    this.cls.name = String(name || '').trim().slice(0, 60) || this.cls.name;
    this.touch();
    this.save();
    return this.teacherState();
  }
  deleteClass(cid) {
    if (this.data.classes.length <= 1) throw err('This is the only class on this laptop. Create another one first.');
    this.data.classes = this.data.classes.filter((c) => c.id !== cid);
    if (this.data.activeClassId === cid) this.data.activeClassId = this.data.classes[0].id;
    this.save();
    return this.teacherState();
  }

  // ---------- word sets (in the active class) ----------
  active() {
    const c = this.cls;
    return c.lists.find((l) => l.id === c.activeListId) || c.lists[0] || null;
  }
  publicState() {
    const { pinIsDefault, ...settings } = this.fullSettings();
    const a = this.active();
    return { settings, className: this.cls.name, classCode: this.cls.code, list: a ? { id: a.id, name: a.name, goal: a.goal || '', words: a.words } : null };
  }
  teacherState() {
    const c = this.cls;
    return {
      settings: this.fullSettings(),
      classId: c.id,
      className: c.name,
      classCode: c.code,
      classes: this.classSummary(),
      activeListId: c.activeListId,
      lists: [...c.lists].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
      sessions: this.data.sessions.filter((s) => !s.classId || s.classId === c.id).slice(-300).reverse(),
      ai: { configured: !!this.data.device.llm },
    };
  }
  saveList({ id: lid, name, words, goal }) {
    const c = this.cls;
    const list = {
      id: lid || id(),
      name: String(name || 'New list').trim().slice(0, 60) || 'New list',
      goal: String(goal || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      updatedAt: Date.now(),
      words: (words || []).map(cleanItem).filter((w) => w.text).slice(0, 40),
    };
    const i = c.lists.findIndex((l) => l.id === list.id);
    if (i >= 0) c.lists[i] = list;
    else c.lists.push(list);
    if (!c.activeListId) c.activeListId = list.id;
    this.touch();
    this.save();
    return this.teacherState();
  }
  copyList(lid) {
    const c = this.cls;
    const src = c.lists.find((l) => l.id === lid);
    if (!src) throw err('No such list', 404);
    c.lists.push({ ...src, id: id(), name: src.name + ' (copy)', updatedAt: Date.now(), words: src.words.map((w) => ({ ...w, id: id() })) });
    this.touch();
    this.save();
    return this.teacherState();
  }
  deleteList(lid) {
    const c = this.cls;
    c.lists = c.lists.filter((l) => l.id !== lid);
    if (c.activeListId === lid) c.activeListId = c.lists[0]?.id || null;
    this.touch();
    this.save();
    return this.teacherState();
  }
  setActive(lid) {
    const c = this.cls;
    if (!c.lists.some((l) => l.id === lid)) throw err('No such list', 404);
    c.activeListId = lid;
    this.touch();
    this.save();
    return this.teacherState();
  }

  // ---------- settings ----------
  saveSettings(s) {
    const c = this.cls;
    const cs = { ...c.settings };
    const dev = { ...this.data.device };
    if (['beginner', 'intermediate', 'advanced'].includes(s.level)) cs.level = s.level;
    if (typeof s.voice === 'string' && /^[ab][fm]_[a-z]+$/.test(s.voice)) cs.voice = s.voice;
    if (typeof s.helpingHand === 'boolean') cs.helpingHand = s.helpingHand;
    if (typeof s.tapToStop === 'boolean') cs.tapToStop = s.tapToStop;
    if (['tamil', 'british'].includes(s.cheers)) cs.cheers = s.cheers;
    if (typeof s.className === 'string' && s.className.trim()) c.name = s.className.trim().slice(0, 60);
    const san = sanitize(s, { ...dev, ...cs });
    if (san.engine) dev.engine = san.engine;
    if (san.levels) cs.levels = san.levels;
    if (s.resetEngine) { delete dev.engine; delete cs.levels; }
    if (s.pin !== undefined) {
      if (!/^\d{4,8}$/.test(String(s.pin))) throw err('The PIN must be 4 to 8 digits.');
      dev.pin = String(s.pin);
    }
    c.settings = cs;
    this.data.device = dev;
    this.touch();
    this.save();
    return this.teacherState();
  }
  /** AI provider settings (device only, never exported). */
  getLlm() { return this.data.device.llm || null; }
  setLlm(cfg) {
    this.data.device.llm = cfg;
    this.save();
  }
  checkPin(pin) { return String(pin) === String(this.data.device.pin); }

  // ---------- sessions ----------
  startSession({ student, total }) {
    const a = this.active();
    const s = {
      id: id(),
      classId: this.cls.id,
      student: String(student || 'Friend').trim().slice(0, 40) || 'Friend',
      listId: a?.id,
      listName: a?.name,
      level: this.settings().level,
      startedAt: Date.now(),
      total: Math.min(200, Number(total) || a?.words.length || 0),
      results: [],
    };
    this.data.sessions.push(s);
    if (this.data.sessions.length > 3000) this.data.sessions = this.data.sessions.slice(-3000);
    this.save();
    return s;
  }
  addResult(sid, { word, tries, score }) {
    const s = this.data.sessions.find((x) => x.id === sid);
    if (!s) throw err('No such session', 404);
    s.results = s.results.filter((r) => r.word !== cleanSentence(word));
    s.results.push({ word: cleanSentence(word), tries: Number(tries) || 1, score: Number(score) || 0, at: Date.now() });
    if (s.results.length >= s.total) s.finishedAt = Date.now();
    this.save();
    return { ok: true };
  }
  clearSessions() {
    const cid = this.cls.id;
    this.data.sessions = this.data.sessions.filter((s) => s.classId && s.classId !== cid);
    this.save();
    return this.teacherState();
  }

  // ---------- class files ----------
  /** The active class as one shareable object (no PIN, no keys, no student results). */
  exportClass() {
    const c = this.cls;
    return {
      format: 'magicdoors-class',
      version: 1,
      exportedAt: new Date().toISOString(),
      class: { id: c.id, name: c.name, createdAt: c.createdAt, updatedAt: c.updatedAt, settings: c.settings, activeListId: c.activeListId, lists: c.lists },
    };
  }
  /**
   * Add or update a class from a class file. The same class (same id) is updated in place: its word sets,
   * today's set and settings are replaced by the file's; this laptop's reports are kept.
   */
  importClass(d, { activate = true, source = 'file' } = {}) {
    // older exports (just word lists) still load: they become a class of their own
    if (d && !d.format && Array.isArray(d.lists)) d = { format: 'magicdoors-class', version: 1, class: { name: 'Imported words', lists: d.lists } };
    if (!d || d.format !== 'magicdoors-class' || !d.class) throw err('That file is not a Magic Doors class file.');
    if (d.version > 1) throw err('That class file was made by a newer Magic Doors. Please update this laptop.');
    const src = d.class;
    const lists = (Array.isArray(src.lists) ? src.lists : []).slice(0, 200).map((l) => ({
      id: okId(l?.id) ? l.id : id(),
      name: String(l?.name || 'Word set').trim().slice(0, 60) || 'Word set',
      goal: String(l?.goal || '').slice(0, 200),
      updatedAt: Number(l?.updatedAt) || Date.now(),
      words: (Array.isArray(l?.words) ? l.words : []).map((w) => cleanItem(typeof w === 'string' ? { text: w } : w)).filter((w) => w.text).slice(0, 40),
    }));
    if (!lists.length) throw err('That class file has no word sets.');
    const settings = { ...CLASS_DEFAULTS };
    const s = src.settings || {};
    if (['beginner', 'intermediate', 'advanced'].includes(s.level)) settings.level = s.level;
    if (typeof s.voice === 'string' && /^[ab][fm]_[a-z]+$/.test(s.voice)) settings.voice = s.voice;
    for (const k of ['helpingHand', 'tapToStop']) if (typeof s[k] === 'boolean') settings[k] = s[k];
    if (['tamil', 'british'].includes(s.cheers)) settings.cheers = s.cheers;
    const san = sanitize({ levels: s.levels || {} }, {});
    if (s.levels) settings.levels = san.levels;
    const cid = okId(src.id) ? src.id : id();
    let c = this.data.classes.find((x) => x.id === cid);
    const mode = c ? 'updated' : 'added';
    if (!c) {
      c = { id: cid, createdAt: Number(src.createdAt) || Date.now() };
      this.data.classes.push(c);
    }
    Object.assign(c, {
      name: String(src.name || 'Class').trim().slice(0, 60) || 'Class',
      settings, lists,
      activeListId: lists.some((l) => l.id === src.activeListId) ? src.activeListId : lists[0].id,
      updatedAt: Number(src.updatedAt) || Date.now(),
      importedAt: Date.now(),
      importedFrom: source,
    });
    if (activate) this.data.activeClassId = c.id;
    this.save();
    return { mode, name: c.name, code: c.code, sets: lists.length, words: lists.reduce((a, l) => a + l.words.length, 0), ...this.teacherState() };
  }
}
