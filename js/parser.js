// mock parser for the puzzle gate: turns a typed tactic into 1-3 moves using only the word lists.
// later the local llm does the reading (typos, other languages) and hands its words to the same lists.
// interface stays: parseTactic(text, foe) -> { moves, problems, ok }
import { config } from './config.js?v=15';
import { actions, things, elements, howWords, howPhrases, fillers, actionByWord, thingByWord, bodyByWord, foePronouns } from './lexicon.js?v=15';

// words that make the next noun a target ("throw a rock AT his head")
const preps = new Set(['at', 'into', 'onto', 'on', 'to', 'toward', 'towards', 'under', 'over', 'in', 'near', 'against', 'off', 'inside']);

// split a tactic into move texts: commas, semicolons, full stops, "then", "and", "after that"
export function splitMoves(text) {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/[,;.!]|\band then\b|\bthen\b|\bafter that\b|\band\b/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// read one move text
export function parseMove(text, foe) {
  const move = { text, action: null, things: [], target: null, effort: 0, tags: [], skill: 'none', difficulty: 0, unknown: [], problems: [] };
  let rest = ` ${text} `;
  // multi-word how phrases first, then remove them so their words are not counted twice
  for (const [phrase, eff] of Object.entries(howPhrases)) {
    if (rest.includes(` ${phrase} `)) { move.effort += eff; rest = rest.replace(` ${phrase} `, ' '); }
  }
  // tokens: strip possessive 's and stray quotes ("pit's" -> pit)
  const words = (rest.match(/[a-z']+/g) || []).map((w) => w.replace(/'s$/, '').replace(/^'+|'+$/g, '')).filter(Boolean);
  const foeTargets = foe ? foe.targetByWord : new Map();
  let afterPrep = false;
  for (const w of words) {
    if (preps.has(w)) { afterPrep = true; continue; }
    if (fillers.has(w)) continue;
    if (w in howWords) { move.effort += howWords[w]; continue; }
    if (actionByWord.has(w)) {
      const id = actionByWord.get(w);
      if (!move.action) move.action = id;
      else if (move.action !== id) move.problems.push(config.maxMoves === 1 ? `One action per turn: "${w}" is a second action. Type only what you do now.` : `One action per move: "${w}" starts a new move (use "then" or a comma).`);
      continue;
    }
    if (foeTargets.has(w)) { move.target = foeTargets.get(w); afterPrep = false; continue; }
    if (bodyByWord.has(w)) { move.target = bodyByWord.get(w); afterPrep = false; continue; }
    if (foePronouns.includes(w)) { if (!move.target) move.target = 'foe'; afterPrep = false; continue; }
    if (thingByWord.has(w)) { const t = thingByWord.get(w); if (!move.things.includes(t)) move.things.push(t); afterPrep = false; continue; }
    move.unknown.push(w);
  }
  move.effort = Math.max(-2, Math.min(2, move.effort));

  // no verb: a lone element means "cast it" (e.g. "fireball")
  const elementThings = move.things.filter((t) => things[t].tags.some((g) => elements.includes(g)));
  if (!move.action) {
    if (elementThings.length) move.action = 'cast';
    else if (move.things.length) move.problems.push(`What do you do with the ${move.things[0]}? Add an action word.`);
    else if (!move.unknown.length) move.problems.push('No action word in this move.');
  }
  if (!move.action) return finish(move);

  const act = actions[move.action];
  const tags = new Set(act.tags);
  for (const t of move.things) for (const g of things[t].tags) tags.add(g);
  move.tags = [...tags];

  // one element per move (no "fire, ice and salt" shotgun)
  // an element verb (freeze, ignite, zap) acts on its thing: "freeze the water" is one element, not two
  const actEls = act.tags.filter((g) => elements.includes(g));
  const els = actEls.length ? actEls : move.tags.filter((g) => elements.includes(g));
  if (els.length > 1) move.problems.push(`One element per move (found ${els.join(', ')}).`);

  // needs a thing
  if (move.action === 'throw' && !move.things.length) move.problems.push('Throw what? Name the thing you throw.');
  if (move.action === 'pour' && !move.things.length) move.problems.push('Pour what? Name what you pour.');
  if (move.action === 'cast' && !elementThings.length) move.problems.push('Cast what? Name an element (fire, ice, lightning, water, light).');

  // skill and difficulty: magic verbs, or throwing/casting an element, use magic at the element's difficulty
  let skill = act.skill;
  let diff = act.diff;
  const elDiffs = elementThings.map((t) => things[t].diff || 1);
  if (move.action === 'cast' && elDiffs.length) diff = Math.max(...elDiffs);
  else if (act.skill === 'magic') diff = Math.max(diff, ...elDiffs);
  else if ((move.action === 'throw') && elementThings.some((t) => t !== 'water')) { skill = 'magic'; diff = Math.max(...elDiffs); }
  move.skill = skill;
  move.difficulty = skill === 'none' ? 0 : Math.max(1, diff + move.effort * config.effortDifficulty);
  if (!move.target && skill !== 'none' && !['dodge', 'jump', 'block', 'wait', 'move'].includes(move.action)) move.target = 'foe';
  return finish(move);
}

function finish(move) {
  if (move.unknown.length) move.problems.unshift(`Unknown word${move.unknown.length > 1 ? 's' : ''}: ${move.unknown.map((w) => `"${w}"`).join(', ')}. Try other words.`);
  move.ok = move.problems.length === 0;
  return move;
}

// read a whole tactic: 1-3 moves; any problem blocks confirming
export function parseTactic(text, foe) {
  const parts = splitMoves(text || '');
  const moves = parts.map((p) => parseMove(p, foe));
  const problems = [];
  if (!moves.length) problems.push('Type what you do, e.g. "throw a rock at his head".');
  if (moves.length > config.maxMoves) problems.push(config.maxMoves === 1 ? 'One action per turn: type only what you do now.' : `Max ${config.maxMoves} moves: shorten your tactic.`);
  const ok = !problems.length && moves.every((m) => m.ok);
  return { moves: moves.slice(0, config.maxMoves + 2), problems, ok };
}
