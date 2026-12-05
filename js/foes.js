// puzzle foes: written clues, hidden weaknesses (combos) and resistances, arena objects.
// rule for every foe: at least one solution works at starting stats, plus power routes that need training.
// resistText only exists for things the clues already hint at, so a loss never reveals a free weakness table.

const foeList = [
  {
    id: 'golem',
    name: 'Stone golem',
    hp: 40, atk: 6, attackEvery: 2, reward: 30,
    clues: [
      'A golem of cracked granite. Moss grows deep in the cracks.',
      'It is slow and heavy.',
      'It stands a few steps from the edge of a deep pit.',
    ],
    objects: ['A deep pit behind it', 'A bucket of water', 'Loose rocks'],
    targets: {
      cracks: ['crack', 'cracks', 'moss', 'seam', 'seams', 'gap', 'gaps'],
      edge: ['edge', 'pit', 'hole', 'ledge', 'cliff', 'brink', 'abyss'],
      foe: ['golem', 'golems', 'statue', 'giant'],
    },
    resist: { fire: 0.2, blunt: 0.3, sharp: 0.3 },
    resistText: {
      fire: 'Fire barely scorches the granite.',
      blunt: 'Stone against stone: your blows barely chip it.',
      sharp: 'Blades skid off the granite.',
    },
    noTrip: 'It is far too heavy to trip.',
    // solutions: lure + push (any stats), push from afar (strength 4), water + freeze in the cracks (magic 5)
    combos: [
      { actions: ['pour', 'soak', 'cast'], tagsAll: ['water'], targets: ['cracks'], set: 'soaked', text: 'Water seeps deep into the cracks.' },
      { tagsAny: ['cold'], status: 'soaked', kill: true, text: 'The water in the cracks freezes and expands. The golem bursts apart!' },
      { actions: ['lure', 'move'], targets: ['edge'], set: 'atEdge', text: 'The slow golem lumbers after you, right to the edge of the pit.' },
      { actions: ['push', 'kick', 'pull'], status: 'atEdge', kill: true, text: 'You shove the golem over the edge. It crashes into the pit!' },
      { actions: ['push'], targets: ['edge'], min: { skill: 'strength', level: 4 }, kill: true,
        text: 'You heave the golem across the floor and over the edge!',
        failText: 'It is too heavy to shove that far (strength {have}, needs {need}).' },
    ],
  },
  {
    id: 'bully',
    name: 'Village bully',
    hp: 24, atk: 4, attackEvery: 1, reward: 15, slow: true,
    clues: [
      'A big, strong farmhand who loves a fight. Slow on his feet.',
      'He always stands right under the tavern chandelier, which hangs from a single rope.',
      'A barrel of ale stands by the door. The floor is muddy.',
    ],
    objects: ['The chandelier above him, on one rope', 'A barrel of ale', 'A muddy floor'],
    targets: {
      rope: ['rope', 'ropes', 'chain', 'cord'],
      chandelier: ['chandelier', 'chandeliers', 'lamp'],
      barrel: ['barrel', 'barrels', 'keg', 'ale'],
      foe: ['bully', 'farmhand', 'man', 'guy', 'brute'],
    },
    resist: {},
    resistText: {},
    // solutions: chandelier rope, barrel, dodge + hit (slow on his feet), mud in the eyes (all at any stats); trip (agility 2); raw strength (~5)
    combos: [
      { actions: ['cut', 'stab', 'pull', 'throw', 'hit'], targets: ['rope', 'chandelier'], once: 'chandelier', damage: 14, down: true,
        text: 'The rope snaps. The chandelier crashes down on him!', usedText: 'The chandelier is already on the floor.' },
      { actions: ['push', 'kick', 'throw'], targets: ['barrel'], once: 'barrel', damage: 6, down: true,
        text: 'The barrel rolls into his legs and he goes down.', usedText: 'The barrel is already broken.' },
    ],
  },
];

// add a word -> target id lookup to each foe
for (const f of foeList) {
  f.targetByWord = new Map();
  for (const [id, words] of Object.entries(f.targets)) for (const w of words) f.targetByWord.set(w, id);
}

export const foes = Object.fromEntries(foeList.map((f) => [f.id, f]));
export const foeOrder = foeList.map((f) => f.id);
