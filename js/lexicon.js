// word lists: exact words only (no prefix matching, so "spark" is never "spar").
// each word form is listed explicitly or made by verb()/noun() below. a word can carry several tags.
// the mock parser (puzzle gate) uses these directly; later the local llm extracts words and
// the game still maps them through these lists.

// verb forms: base, -s, -ing, plus irregular forms passed in
function verb(base, ...extra) {
  const s = /(s|sh|ch|x|z)$/.test(base) ? base + 'es' : base + 's';
  const ing = /[^e]e$/.test(base) ? base.slice(0, -1) + 'ing' : base + 'ing';
  const ed = /e$/.test(base) ? base + 'd' : base + 'ed';
  return [base, s, ing, ed, ...extra];
}
// noun forms: singular + plural
function noun(base, plural) { return [base, plural || base + 's']; }

// ---------- actions: what the move does ----------
// skill = stat used, diff = difficulty (skill must be >= diff to try), tags = what it is,
// objIsThing = the word after the verb is the thing used (throw a rock), not the target (cut the rope)
export const actions = {
  hit: { skill: 'strength', diff: 1, tags: ['blunt'], words: [...verb('punch'), ...verb('smash'), 'hit', 'hits', 'hitting', ...verb('strike', 'struck', 'striking'), ...verb('bash'), ...verb('slam', 'slamming', 'slammed'), ...verb('pound'), 'beat', 'beats', 'beating', ...verb('attack'), ...verb('headbutt')] },
  kick: { skill: 'strength', diff: 1, tags: ['blunt'], words: verb('kick') },
  throw: { skill: 'strength', diff: 1, tags: [], objIsThing: true, words: [...verb('throw', 'threw', 'thrown'), ...verb('toss'), ...verb('hurl'), ...verb('fling', 'flung'), ...verb('chuck'), ...verb('lob', 'lobbing', 'lobbed')] },
  cut: { skill: 'strength', diff: 1, tags: ['sharp'], words: ['cut', 'cuts', 'cutting', ...verb('slash'), ...verb('slice'), ...verb('chop', 'chopping', 'chopped'), ...verb('sever'), ...verb('saw')] },
  stab: { skill: 'strength', diff: 1, tags: ['sharp'], words: [...verb('stab', 'stabbing', 'stabbed'), ...verb('pierce'), ...verb('poke')] },
  push: { skill: 'strength', diff: 1, tags: ['push'], words: [...verb('push'), ...verb('shove'), ...verb('knock'), ...verb('ram', 'ramming', 'rammed'), ...verb('tackle'), ...verb('topple')] },
  pull: { skill: 'strength', diff: 1, tags: ['pull'], words: [...verb('pull'), ...verb('drag', 'dragging', 'dragged'), ...verb('yank')] },
  grab: { skill: 'strength', diff: 1, tags: ['grab'], words: [...verb('grab', 'grabbing', 'grabbed'), ...verb('seize'), ...verb('grapple'), ...verb('wrestle'), ...verb('twist')] },
  lure: { skill: 'agility', diff: 1, tags: ['lure'], words: [...verb('lure'), ...verb('taunt'), ...verb('bait'), ...verb('provoke'), ...verb('tease'), 'lead', 'leads', 'leading', 'led', ...verb('coax')] },
  move: { skill: 'agility', diff: 1, tags: ['move'], words: ['run', 'runs', 'running', 'ran', 'go', 'goes', 'going', 'went', ...verb('walk'), ...verb('step', 'stepping', 'stepped'), ...verb('retreat'), ...verb('move'), ...verb('circle')] },
  trip: { skill: 'agility', diff: 2, tags: ['trip'], words: [...verb('trip', 'tripping', 'tripped'), 'sweep', 'sweeps', 'sweeping', 'swept'] },
  dodge: { skill: 'agility', diff: 1, tags: ['dodge'], words: [...verb('dodge'), ...verb('evade'), ...verb('duck'), ...verb('sidestep'), ...verb('weave')] },
  jump: { skill: 'agility', diff: 1, tags: ['jump'], words: [...verb('jump'), ...verb('leap', 'leapt'), ...verb('hop', 'hopping', 'hopped'), ...verb('vault')] },
  block: { skill: 'strength', diff: 1, tags: ['block'], words: [...verb('block'), ...verb('parry', 'parries', 'parried'), ...verb('guard')] },
  pour: { skill: 'strength', diff: 1, tags: ['pour'], objIsThing: true, words: [...verb('pour'), ...verb('splash'), ...verb('spill'), ...verb('empty', 'empties', 'emptied')] },
  soak: { skill: 'strength', diff: 1, tags: ['pour', 'water'], words: [...verb('soak'), ...verb('drench'), ...verb('douse'), ...verb('wet', 'wetting', 'wetted'), ...verb('flood')] },
  freeze: { skill: 'magic', diff: 5, tags: ['cold'], words: [...verb('freeze', 'froze', 'frozen'), ...verb('chill'), ...verb('frost')] },
  ignite: { skill: 'magic', diff: 3, tags: ['fire'], words: [...verb('ignite'), ...verb('burn', 'burnt'), ...verb('torch'), ...verb('scorch')] },
  zap: { skill: 'magic', diff: 6, tags: ['lightning'], words: [...verb('zap', 'zapping', 'zapped'), ...verb('electrocute'), ...verb('shock')] },
  cast: { skill: 'magic', diff: 3, tags: [], objIsThing: true, words: ['cast', 'casts', 'casting', ...verb('conjure'), ...verb('summon'), 'shoot', 'shoots', 'shooting', 'shot', ...verb('launch'), ...verb('blast')] },
  wait: { skill: 'none', diff: 0, tags: ['wait'], words: [...verb('wait'), 'hide', 'hides', 'hiding', 'hid', ...verb('rest')] },
};

// ---------- things: objects and elements a move uses ----------
// elements raise the difficulty of a magic move to their own diff
export const things = {
  rock: { tags: ['blunt', 'solid'], words: [...noun('rock'), ...noun('stone'), ...noun('pebble'), ...noun('boulder'), ...noun('brick')] },
  water: { tags: ['water'], diff: 2, words: ['water', ...noun('bucket'), 'rain', ...noun('wave')] },
  ice: { tags: ['cold'], diff: 5, words: ['ice', 'frost', 'snow', ...noun('icicle'), ...noun('snowball')] },
  fire: { tags: ['fire'], diff: 3, words: ['fire', ...noun('flame'), ...noun('fireball'), ...noun('ember'), ...noun('spark'), 'firebolt'] },
  lightning: { tags: ['lightning'], diff: 6, words: ['lightning', 'thunder', ...noun('thunderbolt')] },
  light: { tags: ['light'], diff: 3, words: ['light', 'sunlight', 'candlelight', 'radiance'] },
  mud: { tags: ['mud'], words: ['mud', 'dirt', 'sand', 'dust', 'ash'] },
  sword: { tags: ['sharp', 'solid'], words: [...noun('sword'), ...noun('knife', 'knives'), ...noun('dagger'), ...noun('axe'), ...noun('blade')] },
  // body parts like knee/foot are targets (bodyTargets), so they are not listed here
  fist: { tags: ['blunt'], words: [...noun('fist'), ...noun('elbow'), ...noun('staff', 'staves'), ...noun('stick'), ...noun('club')] },
};
export const elements = ['fire', 'water', 'cold', 'lightning', 'light'];

// ---------- body-part targets (every foe has these) ----------
export const bodyTargets = {
  head: [...noun('head'), ...noun('face'), ...noun('jaw'), ...noun('nose')],
  eyes: [...noun('eye')],
  legs: [...noun('leg'), ...noun('knee'), ...noun('ankle'), ...noun('shin')],
  arms: [...noun('arm'), ...noun('hand'), ...noun('wrist')],
  body: ['chest', 'belly', 'stomach', 'body', 'gut'],
};
export const foePronouns = ['him', 'it', 'her', 'them', 'he', 'she', 'foe', 'enemy', 'opponent'];

// ---------- how words: effort ----------
export const howWords = {
  gently: -1, softly: -1, slowly: -1, carefully: -1, lightly: -1, tiny: -1, small: -1, little: -1,
  hard: 1, harder: 1, hardest: 1, huge: 1, giant: 1, massive: 1, mighty: 1, powerful: 1, big: 1, bigger: 1,
  strong: 1, stronger: 1, fast: 1, quickly: 1, fiercely: 1,
};
export const howPhrases = { 'as hard as': 1, 'with all my': 1, 'full force': 1, 'all my might': 1 };

// ---------- filler words: ignored, never "unknown" ----------
export const fillers = new Set(('a an the this that these those his her its their my your our me i im i\'m you we ' +
  'into onto on in at to toward towards from with without so then and or but until while when as of up down over off out ' +
  'around behind near next by about against under above through across again once more just try tries trying use uses using ' +
  'make makes making let get gets getting got can will would should could do does did be is are was were been being ' +
  'very really quite all some any every one two three first after before away there here what if not no ' +
  'fall falls falling fell tired till back himself itself myself while whole own other each both s').split(/\s+/));
// note: "edge" is a foe target word, handled by the foe's own list

// ---------- lookup tables built once ----------
function index(table) {
  const map = new Map();
  for (const [id, entry] of Object.entries(table)) {
    for (const w of entry.words || entry) map.set(w, id);
  }
  return map;
}
export const actionByWord = index(actions);
export const thingByWord = index(things);
export const bodyByWord = index(bodyTargets);
