// fight engine: no dom, seeded, so it runs headless in tests and sims.
// the tactic's moves repeat in order each round until someone falls or the rounds run out.
// rules decide everything: skill vs difficulty, foe combos (puzzle solutions), resistances, statuses.
import { config } from './config.js?v=10';
import { makeRng } from './rng.js?v=10';
import { actions, things } from './lexicon.js?v=10';

const damaging = new Set(['hit', 'kick', 'throw', 'cut', 'stab', 'cast', 'ignite', 'freeze', 'zap', 'push', 'pull', 'grab']);
const verbText = { hit: 'hit', kick: 'kick', throw: 'throw', cut: 'cut', stab: 'stab', push: 'push', pull: 'pull', grab: 'grab',
  lure: 'lure', move: 'move', trip: 'trip', dodge: 'dodge', block: 'block', pour: 'pour', soak: 'soak', freeze: 'freeze',
  ignite: 'ignite', zap: 'zap', cast: 'cast', wait: 'wait' };

export function playerMaxHp(stats) { return config.hpBase + config.hpPerStrength * stats.strength; }

// success chance for a move: 0 if the skill is below the difficulty (it fizzles)
export function moveChance(move, stats, diff = move.difficulty, skill = move.skill) {
  if (skill === 'none') return 1;
  const have = stats[skill];
  if (have < diff) return 0;
  return Math.min(config.chanceMax, config.chanceBase + config.chancePerLevel * (have - diff));
}

// does a foe combo match this move in the current state?
function comboMatches(c, move, st) {
  if (c.actions && !c.actions.includes(move.action)) return false;
  if (c.targets && !c.targets.includes(move.target)) return false;
  if (c.tagsAll && !c.tagsAll.every((t) => move.tags.includes(t))) return false;
  if (c.tagsAny && !c.tagsAny.some((t) => move.tags.includes(t))) return false;
  if (c.status && !st[c.status]) return false;
  return true;
}

// damage multiplier from the foe's resistances, plus the resist lines to show
function resistOf(foe, move) {
  let mult = 1;
  const lines = [];
  for (const t of move.tags) {
    if (t in foe.resist) { mult *= foe.resist[t]; if (foe.resistText[t]) lines.push(foe.resistText[t]); }
  }
  return { mult, lines };
}

export function resolveFight(moves, stats, foe, seed = 1) {
  const rng = makeRng(seed);
  const log = [];
  const reasons = new Set();
  const say = (who, text) => log.push({ who, text });
  const st = {};                     // foe statuses: soaked, atEdge, down (skips attack), exposed (next hit x2), frozen, blind (rounds left)
  const used = new Set();            // one-time arena objects already used
  let hp = playerMaxHp(stats);
  let foeHp = foe.hp;
  let round = 0;
  let result = null;

  while (!result && round < config.maxRounds) {
    round += 1;
    const move = moves[(round - 1) % moves.length];
    let dodging = false;
    let blocking = false;
    const name = verbText[move.action] || move.action;

    // ---------- player move ----------
    let combo = foe.combos.find((c) => comboMatches(c, move, st));
    if (combo && combo.once && used.has(combo.once)) {
      // the arena object is used up: the move turns into a normal attack on the foe
      say('you', combo.usedText);
      combo = null;
    }
    if (combo && combo.min && stats[combo.min.skill] < combo.min.level) {
      // a power route the character is not strong enough for yet
      const t = combo.failText.replace('{have}', stats[combo.min.skill]).replace('{need}', combo.min.level);
      say('you', t);
      reasons.add(t);
    } else {
      const chance = moveChance(move, stats);
      if (chance === 0) {
        const t = `Your ${name} fizzles: ${move.skill} ${stats[move.skill]}, needs ${move.difficulty}.`;
        say('you', t);
        reasons.add(`${cap(name)} needs ${move.skill} ${move.difficulty} (you have ${stats[move.skill]}). Train it, or find another way.`);
      } else if (rng() >= chance) {
        say('you', `You try to ${name}, but it goes wrong.`);
      } else if (combo) {
        // a puzzle solution step
        say('you', combo.text);
        if (combo.once) used.add(combo.once);
        if (combo.set) st[combo.set] = true;
        if (combo.kill) foeHp = 0;
        if (combo.damage) foeHp -= combo.damage;
        if (combo.down) { st.down = true; st.exposed = true; }
      } else {
        // generic effect of the action
        const skill = stats[move.skill] || 0;
        if (move.action === 'dodge') { dodging = true; say('you', 'You stay light on your feet, ready to dodge.'); }
        else if (move.action === 'block') { blocking = true; say('you', 'You raise your guard.'); }
        else if (move.action === 'wait') say('you', 'You wait and watch.');
        else if (move.action === 'lure' || move.action === 'move') say('you', 'You move around, but nothing comes of it.');
        else if (move.action === 'pour' || move.action === 'soak') say('you', 'You splash water on it. It drips off.');
        else if (move.action === 'trip') {
          if (foe.noTrip) { say('you', foe.noTrip); reasons.add(foe.noTrip); }
          else { st.down = true; st.exposed = true; say('you', 'You sweep his legs. He crashes to the floor!'); }
        } else if (move.action === 'throw' && move.things.includes('mud') && move.target === 'eyes') {
          st.blind = config.blindRounds; say('you', 'Mud in the eyes! It can barely see.');
        } else if (damaging.has(move.action)) {
          const { mult, lines } = resistOf(foe, move);
          let dmg = (config.dmgBase + skill + move.effort) * mult;
          if (st.exposed) { dmg *= config.downBonus; st.exposed = false; }
          dmg = Math.max(0, Math.round(dmg));
          foeHp -= dmg;
          say('you', `Your ${name} lands: ${dmg} damage.${lines.length ? ' ' + lines.join(' ') : ''}`);
          for (const l of lines) reasons.add(l);
          if (move.tags.includes('cold')) st.frozen = true;
        } else {
          say('you', `You ${name}. Nothing much happens.`);
        }
      }
    }
    if (foeHp <= 0) { result = 'win'; break; }

    // ---------- foe turn ----------
    if (st.down) { say('foe', `${foe.name} is down and can't strike back.`); st.down = false; }
    else if (st.frozen) { say('foe', `${foe.name} is frozen stiff for a moment.`); st.frozen = false; }
    else if (round % foe.attackEvery !== 0) { say('foe', `${foe.name} gathers itself slowly.`); }
    else {
      let miss = 0;
      if (dodging) miss = Math.max(miss, foe.slow ? config.dodgeMissSlow : config.dodgeMiss);
      if (st.blind) { miss = Math.max(miss, config.blindMiss); st.blind -= 1; }
      if (rng() < miss) {
        // a slow foe that misses a dodge stumbles past you: your next hit counts double
        if (dodging && foe.slow) { st.exposed = true; say('foe', `${foe.name} lunges, misses and stumbles past you, wide open.`); }
        else say('foe', `${foe.name} swings and misses.`);
      }
      else {
        const dmg = Math.round(foe.atk * (blocking ? config.blockCut : 1));
        hp -= dmg;
        say('foe', `${foe.name} hits you: -${dmg} HP (${Math.max(0, hp)} left).`);
      }
    }
    if (hp <= 0) result = 'lose';
  }
  if (!result) { result = 'lose'; reasons.add(`You run out of strength after ${config.maxRounds} rounds.`); }
  if (result === 'lose' && foeHp > 0 && hp <= 0 && !reasons.size) reasons.add('Your moves were not enough. Read the clues again.');
  return { win: result === 'win', rounds: round, hp: Math.max(0, hp), foeHp: Math.max(0, foeHp), log, reasons: [...reasons] };
}

// win rate of a tactic over many seeds (for sims and tests)
export function winRate(moves, stats, foe, n = 300) {
  let w = 0;
  for (let i = 1; i <= n; i++) if (resolveFight(moves, stats, foe, i * 7919).win) w++;
  return w / n;
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }
export { actions, things };
