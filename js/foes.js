// puzzle foes: written clues, hidden weaknesses (combos) and resistances, arena objects.
// rule for every foe: at least one solution works at starting stats, plus power routes that need training.
// resistText only exists for things the clues already hint at, so a loss never reveals a free weakness table.

const foeList = [
  {
    id: 'golem',
    name: 'Stone golem',
    the: 'the golem', he: 'it', him: 'it',
    // what the narrator knows about the foe and the arena
    gm: 'Stone golem: a slow, heavy golem of cracked granite with moss growing in the cracks. Arena: a deep pit behind it, a bucket of water, loose rocks.',
    hp: 40, reward: 30,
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
    // what the golem does: each turn it shows a tell, you answer, then it does it
    moves: [
      { id: 'slam', weight: 3, dmg: 7, avoid: { dodge: 0.85, jump: 0.3 }, onMiss: 'stuck', cancel: 'its raised fists drop harmlessly',
        tells: ['The golem raises both fists high above its head.', 'Stone grinds as the golem lifts its arms over you.'],
        hits: ['The fists come down on you.', 'The golem slams you into the floor.'],
        misses: ['The fists smash the floor where you stood and get stuck in the stone.', 'It slams the empty floor; its fists are wedged in the rubble.'] },
      { id: 'sweep', weight: 2, dmg: 4, avoid: { dodge: 0.35, jump: 0.9 }, cancel: 'its sweep never starts',
        tells: ['The golem drops low and draws one arm back along the floor.', 'The golem bends down, its arm scraping the ground.'],
        hits: ['A stone arm sweeps your legs out.', 'The low swing knocks you off your feet.'],
        misses: ['The arm sweeps under your feet.', 'You hop over the scraping arm.'] },
      { id: 'hurl', weight: 2, dmg: 5, avoid: { dodge: 0.75, jump: 0.4 }, cancel: 'the stone slips from its hand',
        tells: ['The golem tears a chunk of stone from the floor.', 'The golem pries a slab of rock loose.'],
        hits: ['The rock hits you square in the chest.', 'The thrown slab clips your shoulder.'],
        misses: ['The rock flies past you and shatters.', 'The slab thuds into the wall behind you.'] },
      { id: 'stomp', weight: 1, dmg: 3, avoid: { dodge: 0.2, jump: 0.85 }, unblockable: true, cancel: 'its foot comes down on nothing',
        tells: ['The golem lifts one huge foot.', 'The golem shifts its weight onto one leg.'],
        hits: ['The stomp shakes the whole floor; you are thrown down.', 'The ground jumps under you.'],
        misses: ['The floor shakes, but you are in the air.', 'You jump as the stomp hits the ground.'] },
      { id: 'settle', weight: 2, heal: 3, cancel: 'it does nothing',
        tells: ['The golem stands still. The moss in its cracks twitches.', 'The golem settles, its joints creaking.'],
        done: ['Moss creeps over its cracks and fills them in.', 'Small stones grind back into place.'] },
    ],
    // solutions: lure + push (any stats), push from afar (strength 4), water + freeze in the cracks (magic 5)
    combos: [
      { actions: ['pour', 'soak', 'cast'], tagsAll: ['water'], targets: ['cracks'], set: 'soaked', lasts: 3, endText: 'The water drains out of the cracks.', text: 'Water seeps deep into the cracks.' },
      { tagsAny: ['cold'], status: 'soaked', kill: true, text: 'The water in the cracks freezes and expands. The golem bursts apart!' },
      { actions: ['lure', 'move'], targets: ['edge'], set: 'atEdge', lasts: 2, endText: 'The golem steps back from the edge.', text: 'The slow golem lumbers after you, right to the edge of the pit.' },
      { actions: ['push', 'kick', 'pull'], status: 'atEdge', kill: true, text: 'You shove the golem over the edge. It crashes into the pit!' },
      { actions: ['push'], targets: ['edge'], min: { skill: 'strength', level: 4 }, kill: true,
        text: 'You heave the golem across the floor and over the edge!',
        failText: 'It is too heavy to shove that far (strength {have}, needs {need}).' },
    ],
  },
  {
    id: 'bully',
    name: 'Village bully',
    the: 'the bully', he: 'he', him: 'him',
    gm: 'Village bully: a big, strong farmhand who loves a fight, slow on his feet. Arena: a tavern; a chandelier hangs on a single rope above him, a barrel of ale by the door, a muddy floor.',
    hp: 24, reward: 15,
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
    moves: [
      { id: 'haymaker', weight: 3, dmg: 6, avoid: { dodge: 0.9, jump: 0.3 }, onMiss: 'stuck', cancel: 'his big swing never comes',
        tells: ['He pulls his fist way back, winding up a huge swing.', 'He roars and cocks his arm back.'],
        hits: ['The haymaker catches you on the jaw.', 'His big fist slams into your ribs.'],
        misses: ['He swings, misses and stumbles past you, wide open.', 'His fist whistles past; he staggers and nearly falls, wide open.'] },
      { id: 'jab', weight: 2, dmg: 3, avoid: { dodge: 0.4, jump: 0.1 }, cancel: 'no jab comes',
        tells: ['He raises his fists and bounces on his feet.', 'He holds his guard up and edges closer.'],
        hits: ['A quick jab snaps into your face.', 'He pops you with a short punch.'],
        misses: ['You slip his jab.', 'The jab grazes air.'] },
      { id: 'grab', weight: 2, dmg: 2, avoid: { dodge: 0.8, jump: 0.2 }, holds: true, unblockable: true, cancel: 'his grab never comes',
        tells: ['He spreads his arms wide and leans in.', 'He crouches, arms out, like he wants to hug you.'],
        hits: ['He catches you in a bear hug and squeezes.', 'He grabs you by the collar and holds on.'],
        misses: ['You slip out of his reach.', 'His arms close on empty air.'] },
      { id: 'taunt', weight: 1, cancel: 'he stays down',
        tells: ['He spits on the floor and laughs at you.', 'He turns to the crowd and flexes.'],
        done: ['"Is that all you got?" he shouts. The crowd cheers.', 'He keeps showing off instead of fighting.'] },
      { id: 'barrel', weight: 1, needs: 'barrel', uses: 'barrel', dmg: 7, avoid: { dodge: 0.85, jump: 0.3 }, cancel: 'the barrel rolls away from him',
        tells: ['He grabs the ale barrel and heaves it over his head.'],
        hits: ['The barrel bursts on you. Ale and splinters everywhere.'],
        misses: ['The barrel smashes on the floor behind you.'] },
      { id: 'drink', weight: 1, needs: 'barrel', heal: 3, cancel: 'he never gets his drink',
        tells: ['He reaches for the tap of the ale barrel.'],
        done: ['He takes a long swig of ale and grins.'] },
    ],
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
