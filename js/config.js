// all balance numbers in one place. tuning = editing this file.
export const config = {
  // character
  startStats: { strength: 1, agility: 1, magic: 1 },
  statMax: 10,
  hpBase: 15,            // player hp = hpBase + hpPerStrength * strength
  hpPerStrength: 3,

  // moves
  // a move can only be tried when skill >= its difficulty (else it fizzles: power routes need training).
  // success chance then = chanceBase + chancePerLevel * (skill - difficulty), capped.
  chanceBase: 0.75,
  chancePerLevel: 0.08,
  chanceMax: 0.95,
  dmgBase: 3,            // damage on success = (dmgBase + skill + effort) * foe multiplier
  effortDifficulty: 1,   // each effort step (+1 "huge", -1 "gently") changes difficulty by this
  maxTurns: 15,          // one typed action per turn; after this many turns you collapse (= loss)
  maxMoves: 1,           // actions per typed line (one action per turn)
  heldPenalty: 0.5,      // while held (bully grab) your action's chance is multiplied by this; dodge/jump fail

  // statuses
  downBonus: 2,          // a downed foe takes x2 from the next hit and skips its move
  // dodge / jump miss chances are per foe move (foes.js: avoid), so reading the tell matters
  blockCut: 0.5,         // block halves the hit (not vs unblockable moves)
  blindTurns: 3,
  blindMiss: 0.6,

  // economy (the puzzle gate only shows it)
  firstTryBonus: 0.5,    // +50% money for solving a foe on the first attempt
};
