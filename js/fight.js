// fight engine: turn based, no dom, seeded, so it runs headless in tests and sims.
// each turn: the foe shows a tell (what it is about to do), the player types one action,
// the player's action resolves, then the foe's telegraphed move, then the foe picks its next move.
// rules decide everything: skill vs difficulty, foe combos (puzzle solutions), resistances, statuses.
import { config } from './config.js?v=12';
import { makeRng } from './rng.js?v=12';
import { actions, things } from './lexicon.js?v=12';

const damaging = new Set(['hit', 'kick', 'throw', 'cut', 'stab', 'cast', 'ignite', 'freeze', 'zap', 'push', 'pull', 'grab']);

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

// pick one line from a list of text variants
function pick(f, list) { return list[Math.floor(f.rng() * list.length)]; }

// the foe's next move: weighted random from the moves it can do now, never the same twice in a row
function pickIntent(f) {
  let pool = f.foe.moves.filter((m) => !(m.needs && f.used.has(m.needs)));
  if (pool.length > 1 && f.intent) pool = pool.filter((m) => m.id !== f.intent.id);
  const total = pool.reduce((s, m) => s + m.weight, 0);
  let r = f.rng() * total;
  for (const m of pool) { r -= m.weight; if (r < 0) return m; }
  return pool[pool.length - 1];
}

// start a fight: returns the fight object that takeTurn() advances
export function startFight(stats, foe, seed = 1) {
  const f = {
    foe, stats: { ...stats }, rng: makeRng(seed),
    hp: playerMaxHp(stats), maxHp: playerMaxHp(stats), foeHp: foe.hp,
    st: {},              // foe statuses: soaked/atEdge (turns left), down, frozen (skip its move), exposed (next hit x2), blind (turns left)
    held: false,         // the player is held (bully grab): next action is harder, dodging fails
    used: new Set(),     // one-time arena objects already used
    turn: 0, intent: null, result: null, reasons: new Set(), log: [],
  };
  f.intent = pickIntent(f);
  f.log.push({ turn: 1, who: 'tell', text: pick(f, f.intent.tells) });
  return f;
}

// play one turn with one parsed move; returns the log lines of this turn
export function takeTurn(f, move) {
  if (f.result) return [];
  f.turn += 1;
  const lines = [];
  const say = (who, text) => { const l = { turn: f.turn, who, text }; lines.push(l); f.log.push(l); };
  const { foe, st, stats } = f;
  const name = move.action;
  let react = null;   // 'dodge' | 'jump' | 'block' when the player's defence worked

  // ---------- player action ----------
  let combo = foe.combos.find((c) => comboMatches(c, move, st));
  if (combo && combo.once && f.used.has(combo.once)) {
    // the arena object is used up: the move turns into a normal attack on the foe
    say('you', combo.usedText);
    combo = null;
  }
  let chance = moveChance(move, stats);
  if (f.held) {
    // held: dodging is impossible, everything else is harder
    if (move.action === 'dodge' || move.action === 'jump') chance = 0;
    else chance *= config.heldPenalty;
  }
  if (combo && combo.min && stats[combo.min.skill] < combo.min.level) {
    // a power route the character is not strong enough for yet
    const t = combo.failText.replace('{have}', stats[combo.min.skill]).replace('{need}', combo.min.level);
    say('you', t);
    f.reasons.add(t);
  } else if (moveChance(move, stats) === 0) {
    say('you', `Your ${name} fizzles: ${move.skill} ${stats[move.skill]}, needs ${move.difficulty}.`);
    f.reasons.add(`${cap(name)} needs ${move.skill} ${move.difficulty} (you have ${stats[move.skill]}). Train it, or find another way.`);
  } else if (f.rng() >= chance) {
    say('you', f.held ? `He holds you too tight: your ${name} goes nowhere.` : `You try to ${name}, but it goes wrong.`);
  } else if (combo) {
    // a puzzle solution step
    say('you', combo.text);
    if (combo.once) f.used.add(combo.once);
    if (combo.set) st[combo.set] = combo.lasts || 99;
    if (combo.kill) f.foeHp = 0;
    if (combo.damage) f.foeHp -= combo.damage;
    if (combo.down) { st.down = true; st.exposed = true; }
  } else {
    // generic effect of the action
    const skill = stats[move.skill] || 0;
    if (move.action === 'dodge') { react = 'dodge'; say('you', 'You stay light on your feet, ready to dodge.'); }
    else if (move.action === 'jump') { react = 'jump'; say('you', 'You crouch, ready to jump.'); }
    else if (move.action === 'block') { react = 'block'; say('you', 'You raise your guard.'); }
    else if (move.action === 'wait') say('you', 'You wait and watch.');
    else if (move.action === 'lure' || move.action === 'move') say('you', 'You move around, but nothing comes of it.');
    else if (move.action === 'pour' || move.action === 'soak') say('you', 'You splash water on it. It drips off.');
    else if (move.action === 'trip') {
      if (foe.noTrip) { say('you', foe.noTrip); f.reasons.add(foe.noTrip); }
      else { st.down = true; st.exposed = true; say('you', 'You sweep his legs. He crashes to the floor!'); }
    } else if (move.action === 'throw' && move.things.includes('mud') && move.target === 'eyes') {
      st.blind = config.blindTurns; say('you', 'Mud in the eyes! It can barely see.');
    } else if (damaging.has(move.action)) {
      const { mult, lines: rl } = resistOf(foe, move);
      let dmg = (config.dmgBase + skill + move.effort) * mult;
      if (st.exposed) { dmg *= config.downBonus; st.exposed = false; }
      dmg = Math.max(0, Math.round(dmg));
      f.foeHp -= dmg;
      say('you', `Your ${name} lands: ${dmg} damage.${rl.length ? ' ' + rl.join(' ') : ''}`);
      for (const l of rl) f.reasons.add(l);
      if (move.tags.includes('cold')) st.frozen = true;
    } else {
      say('you', `You ${name}. Nothing much happens.`);
    }
  }
  f.held = false;
  if (f.foeHp <= 0) { f.result = 'win'; return lines; }

  // ---------- foe move (the one it telegraphed) ----------
  const m = f.intent;
  if (st.down) { say('foe', `${foe.name} is down: ${m.cancel || 'its move never comes'}.`); st.down = false; }
  else if (st.frozen) { say('foe', `${foe.name} is frozen stiff: ${m.cancel || 'its move never comes'}.`); st.frozen = false; }
  else if (m.dmg) {
    // an attack: dodge / jump give a miss chance per move, block cuts damage, blindness adds misses
    const avoid = react === 'dodge' || react === 'jump' ? (m.avoid[react] || 0) : 0;
    const miss = st.blind ? Math.max(avoid, config.blindMiss) : avoid;
    const roll = f.rng();
    if (roll < miss) {
      say('foe', pick(f, m.misses));
      // only a real dodge / jump leaves the foe exposed or stuck, not a blind swing
      if (roll >= avoid) { /* missed because blind: no stagger */ }
      else if (m.onMiss === 'exposed') st.exposed = true;
      else if (m.onMiss === 'stuck') { st.down = true; st.exposed = true; }   // stuck / stumbled: skips its next move, your next hit x2
    } else {
      const cut = react === 'block' && !m.unblockable ? config.blockCut : 1;
      const dmg = Math.round(m.dmg * cut);
      f.hp -= dmg;
      say('foe', `${pick(f, m.hits)} -${dmg} HP${cut < 1 ? ' (blocked half)' : ''}, ${Math.max(0, f.hp)} left.`);
      if (m.holds) f.held = true;
    }
    if (m.uses) f.used.add(m.uses);
  } else {
    // no attack: rest, heal, taunt
    if (m.heal) f.foeHp = Math.min(foe.hp, f.foeHp + m.heal);
    say('foe', pick(f, m.done) + (m.heal ? ` (+${m.heal} HP)` : ''));
    if (m.uses) f.used.add(m.uses);
  }
  if (st.blind) st.blind -= 1;
  // timed statuses run out (e.g. the golem steps back from the edge)
  for (const c of foe.combos) {
    if (c.set && c.lasts && st[c.set]) {
      st[c.set] -= 1;
      if (!st[c.set]) { delete st[c.set]; if (c.endText) say('foe', c.endText); }
    }
  }
  if (f.hp <= 0) { f.result = 'lose'; return lines; }
  if (f.turn >= config.maxTurns) {
    f.result = 'lose';
    f.reasons.add(`You run out of strength after ${config.maxTurns} turns.`);
    return lines;
  }

  // ---------- next tell ----------
  f.intent = pickIntent(f);
  const tell = { turn: f.turn + 1, who: 'tell', text: pick(f, f.intent.tells) };   // the tell belongs to the coming turn
  lines.push(tell); f.log.push(tell);
  return lines;
}

// summary of a finished fight (same shape the ui and the record use)
export function fightResult(f) {
  const reasons = new Set(f.reasons);
  if (f.result === 'lose' && f.hp <= 0 && !reasons.size) reasons.add('Your moves were not enough. Read the clues and the foe\'s tells again.');
  return { win: f.result === 'win', rounds: f.turn, hp: Math.max(0, f.hp), foeHp: Math.max(0, f.foeHp), log: f.log, reasons: [...reasons] };
}

// whole fight for tests and sims. script = array of moves (used in turn, repeating)
// or a function (fight) => move, which can react to the foe's tell (fight.intent.id)
export function resolveFight(script, stats, foe, seed = 1) {
  const f = startFight(stats, foe, seed);
  while (!f.result) {
    const move = typeof script === 'function' ? script(f) : script[f.turn % script.length];
    takeTurn(f, move);
  }
  return fightResult(f);
}

// win rate over many seeds (for sims and tests)
export function winRate(script, stats, foe, n = 300) {
  let w = 0;
  for (let i = 1; i <= n; i++) if (resolveFight(script, stats, foe, i * 7919).win) w++;
  return w / n;
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }
export { actions, things };
