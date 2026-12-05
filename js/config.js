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
  maxRounds: 12,         // the tactic repeats until someone falls or rounds run out (= you collapse)
  maxMoves: 3,

  // statuses
  downBonus: 2,          // a downed foe takes x2 from the next hit and skips its attack
  dodgeMiss: 0.7,        // chance the foe misses while you are dodging
  dodgeMissSlow: 0.9,    // vs slow foes; a dodged swing also leaves a slow foe exposed (next hit x2)
  blockCut: 0.5,         // block halves the next hit
  blindRounds: 2,
  blindMiss: 0.6,

  // economy (the puzzle gate only shows it)
  firstTryBonus: 0.5,    // +50% money for solving a foe on the first attempt
};
