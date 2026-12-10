// Ready-made pronunciation lessons: a path through the sounds Indian learners of British English find hardest.
// Each mixes word doors, twin doors (minimal pairs) and sentence doors, ending with a tongue twister for fun.
// Teachers add a copy to their class (Word sets → Lesson library) and can change anything after.
const W = (text, hint = '') => ({ type: 'word', text, hint });
const P = (text, pair, hint = '') => ({ type: 'pair', text, pair, hint });
const S = (text, hint = '') => ({ type: 'sentence', text, hint });

export const LIBRARY = [
  {
    id: 'th', emoji: '👅', name: 'Lesson 1 · The “th” sounds', level: 'beginner',
    goal: 'Put the tongue lightly between the teeth: soft /θ/ in think, buzzing /ð/ in this — not “t” or “d”.',
    items: [
      W('think', 'tongue between the teeth, blow softly'), W('three'), W('thank'), W('mouth'), W('birthday'),
      W('this', 'same tongue, but buzz your voice'), W('mother'), W('weather'),
      P('three', 'tree', 'three has the tongue out, tree does not'), P('thin', 'tin'), P('they', 'day'),
      S('Thank you for the three thick books.'), S('My mother and father think this weather is lovely.'),
      S('Three thin thinkers thought about thirty things.', 'Tongue twister! Slowly first, then faster.'),
    ],
  },
  {
    id: 'vw', emoji: '🌊', name: 'Lesson 2 · “v” and “w”', level: 'beginner',
    goal: '“v”: top teeth touch the bottom lip. “w”: round the lips like a small “oo”, no teeth.',
    items: [
      W('very', 'teeth on the lip'), W('village'), W('vegetable'), W('voice'),
      W('water', 'round lips, no teeth'), W('window'), W('wonderful'), W('weekend'),
      P('vest', 'west'), P('vine', 'wine'), P('verse', 'worse'),
      S('We visited a very wet village in winter.'), S('The view from the window was wonderful.'),
      S('Vincent’s violin wobbled while Wendy waved.', 'Tongue twister!'),
    ],
  },
  {
    id: 'vowels', emoji: '🐑', name: 'Lesson 3 · Long and short vowels', level: 'intermediate',
    goal: 'Short sounds are quick and relaxed (ship, full); long sounds are held (sheep, fool).',
    items: [
      P('ship', 'sheep', 'ship is short and relaxed'), P('live', 'leave'), P('full', 'fool'), P('sit', 'seat'), P('cat', 'cut'),
      W('beach'), W('pool'), W('bird'), W('heart'),
      S('Please sit on this seat and eat your meal.'), S('The full moon was beautiful over the pool.'),
      S('She sees the sheep on the ship.', 'Tongue twister!'),
    ],
  },
  {
    id: 'silent', emoji: '🤫', name: 'Lesson 4 · Silent letters', level: 'intermediate',
    goal: 'Some letters are written but never said: the s in island, the d in Wednesday, the k in knife.',
    items: [
      W('island', 'the s is silent: EYE-land'), W('Wednesday', 'WENZ-day'), W('knife'), W('knee'), W('listen'),
      W('castle'), W('answer'), W('half'), W('calm'), W('honest'), W('comb'), W('doubt'),
      S('I listen to the knight in the castle on Wednesday.'), S('Be honest: did you doubt the answer?'),
    ],
  },
  {
    id: 'stress', emoji: '🥁', name: 'Lesson 5 · Word stress', level: 'intermediate',
    goal: 'One part of every long word is louder and longer. Move it and the word changes: PHOtograph, phoTOgraphy.',
    items: [
      W('photograph', 'PHO-to-graph'), W('photographer', 'pho-TO-gra-pher'), W('photographic', 'pho-to-GRA-phic'),
      W('banana', 'ba-NA-na'), W('computer'), W('hotel', 'ho-TEL'), W('important'), W('education'),
      W('mathematics'), W('comfortable', 'COMF-ta-ble'), W('vegetable', 'VEJ-ta-ble'), W('development'),
      S('My photographer took an important photograph at the hotel.'),
    ],
  },
  {
    id: 'r', emoji: '🚗', name: 'Lesson 6 · The British “r”', level: 'advanced',
    goal: 'In British English the “r” is NOT said after a vowel: car = “kah”, water = “waw-tuh”. Say it only before a vowel: red, very.',
    items: [
      W('car', 'no r at the end'), W('park'), W('water'), W('teacher'), W('bird'), W('word'), W('hair'), W('four'),
      W('red', 'here the r IS said'), W('very'), W('carry'),
      S('The teacher parked her car near the river.'), S('Four birds were sitting on the garden wall.'),
    ],
  },
  {
    id: 'ed', emoji: '⏮️', name: 'Lesson 7 · “-ed” endings', level: 'intermediate',
    goal: '-ed sounds like /t/ (walked), /d/ (played) or /ɪd/ (wanted). Only after t or d is it an extra syllable.',
    items: [
      W('walked', 'sounds like “walkt”'), W('watched'), W('laughed'), W('played', 'sounds like “playd”'), W('cleaned'), W('called'),
      W('wanted', 'want-id: an extra syllable'), W('needed'), W('decided'),
      S('She walked home, cleaned her room and wanted to rest.'), S('We played cricket and laughed until we needed water.'),
    ],
  },
  {
    id: 'clusters', emoji: '🧗', name: 'Lesson 8 · Consonant clusters', level: 'advanced',
    goal: 'Say groups of consonants together, without adding a vowel: “school”, not “iss-cool”; “strength”, not “sterength”.',
    items: [
      W('school', 'no “i” before the s'), W('street'), W('spring'), W('strength'), W('twelfth'), W('months'),
      W('clothes'), W('texts'), W('crisps'), W('splash'),
      S('Twelve strong students splashed in the spring stream.'), S('Six slippery snails slid slowly seaward.', 'Tongue twister!'),
    ],
  },
];

// Hand-checked minimal pairs (British English), used to top up AI lessons whose pairs fail the sound check.
export const PAIR_BANK = {
  th: [['three', 'tree'], ['thin', 'tin'], ['they', 'day'], ['thank', 'tank'], ['both', 'boat'], ['then', 'den'], ['thought', 'taught']],
  vw: [['vest', 'west'], ['vine', 'wine'], ['verse', 'worse'], ['vet', 'wet'], ['veil', 'whale'], ['vile', 'while']],
  vowels: [['ship', 'sheep'], ['live', 'leave'], ['full', 'fool'], ['sit', 'seat'], ['cat', 'cut'], ['hat', 'heart'], ['pull', 'pool']],
  clusters: [['sport', 'spot'], ['bring', 'ring'], ['play', 'pay'], ['slip', 'sip'], ['stick', 'tick']],
  any: [['ship', 'sheep'], ['three', 'tree'], ['vest', 'west'], ['full', 'fool'], ['thin', 'tin'], ['vine', 'wine'], ['cat', 'cut']],
};

export const librarySummary = () =>
  LIBRARY.map((l) => ({
    id: l.id, emoji: l.emoji, name: l.name, level: l.level, goal: l.goal,
    counts: { word: l.items.filter((i) => i.type === 'word').length, pair: l.items.filter((i) => i.type === 'pair').length, sentence: l.items.filter((i) => i.type === 'sentence').length },
    preview: l.items.slice(0, 6).map((i) => (i.type === 'pair' ? `${i.text} / ${i.pair}` : i.text)),
  }));
