// headless tests for the engine (parser, word lists, fight rules, puzzle routes).
// run with: python tools/run_tests.py  (loads tests/index.html in chrome and reads window.__results)
import { parseTactic, parseMove } from '../js/parser.js?v=10';
import { resolveFight, winRate } from '../js/fight.js?v=10';
import { foes } from '../js/foes.js?v=10';
import { actionByWord } from '../js/lexicon.js?v=10';
import { config } from '../js/config.js?v=10';
import { newState, applyResult } from '../js/state.js?v=10';

const start = { ...config.startStats };
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const tac = (text, foe) => parseTactic(text, foes[foe]);

// ---------- word lists ----------
test('exact words only: spark is fire, not spar/hit; rune is unknown', () => {
  eq(actionByWord.get('spark'), undefined);
  const m = parseMove('throw a spark', foes.golem);
  ok(m.tags.includes('fire'), 'spark should be fire');
  const r = parseMove('draw a rune', foes.golem);
  ok(r.unknown.includes('rune'), 'rune should be unknown');
});
test('verb forms: threw, thrown, throwing all mean throw', () => {
  for (const w of ['threw', 'thrown', 'throwing', 'throws']) eq(actionByWord.get(w), 'throw', w);
});

// ---------- parser ----------
test('tactic splits into moves on commas and then', () => {
  const t = tac('dodge, then pour water into the cracks and freeze it', 'golem');
  eq(t.moves.map((m) => m.action), ['dodge', 'pour', 'freeze']);
  eq(t.moves[1].target, 'cracks');
  ok(t.moves[1].tags.includes('water'));
});
test('targets: body parts and foe objects', () => {
  eq(parseMove('throw a rock at his head', foes.bully).target, 'head');
  eq(parseMove('kick his knees', foes.bully).target, 'legs');
  eq(parseMove('cut the rope', foes.bully).target, 'rope');
  eq(parseMove('lure it to the edge of the pit', foes.golem).target, 'edge');
});
test('unknown words block confirming', () => {
  const t = tac('drench him with a trebuchet', 'golem');
  ok(!t.ok, 'should not be ok');
  ok(t.moves[0].unknown.includes('trebuchet'));
});
test('one element per move', () => {
  const t = tac('throw fire and ice', 'golem');   // "and" splits: two moves, fine
  ok(t.ok, 'split moves are fine');
  const m = parseMove('cast fire ice', foes.golem);
  ok(m.problems.some((p) => p.startsWith('One element')), 'two elements in one move must be flagged');
});
test('max 3 moves', () => {
  ok(!tac('dodge, kick him, dodge, kick him', 'bully').ok);
});
test('effort raises difficulty', () => {
  eq(parseMove('throw a fireball', foes.golem).difficulty, 3);
  eq(parseMove('throw a huge fireball', foes.golem).difficulty, 4);
  eq(parseMove('freeze it', foes.golem).difficulty, 5);
});
test('lone element means cast', () => {
  const m = parseMove('fireball', foes.golem);
  eq(m.action, 'cast'); eq(m.skill, 'magic');
});

test('review fixes: foe names, freeze the water, cast water diff 2, push him back, possessives', () => {
  ok(tac('push the golem into the pit', 'golem').ok, 'golem name');
  ok(tac('punch the bully', 'bully').ok, 'bully name');
  ok(tac('pour water into the cracks, then freeze the water in the cracks', 'golem').ok, 'freeze the water');
  eq(parseMove('cast water into the cracks', foes.golem).difficulty, 2);
  ok(tac('push him back', 'bully').ok, 'push him back');
  const m = parseMove("lure it to the pit's edge", foes.golem);
  ok(m.ok, `possessive: ${m.problems}`); eq(m.target, 'edge');
});

// ---------- fight rules ----------
test('fireball fizzles at magic 1', () => {
  const r = resolveFight(tac('cast a fireball at it', 'golem').moves, start, foes.golem, 5);
  ok(!r.win); ok(r.log[0].text.includes('fizzles'));
});
test('fire is resisted by the golem, with a clue line', () => {
  const r = resolveFight(tac('cast a fireball at it', 'golem').moves, { ...start, magic: 5 }, foes.golem, 5);
  ok(r.log.some((l) => l.text.includes('barely scorches')));
});
test('golem cannot be tripped', () => {
  const r = resolveFight(tac('trip it', 'golem').moves, { ...start, agility: 3 }, foes.golem, 5);
  ok(r.reasons.includes(foes.golem.noTrip));
});
test('push from afar needs strength 4', () => {
  const r = resolveFight(tac('push it into the pit', 'golem').moves, start, foes.golem, 5);
  ok(!r.win); ok(r.log[0].text.includes('too heavy'));
});

// ---------- puzzle routes (win rates over many seeds) ----------
const rate = (text, foe, stats) => winRate(tac(text, foe).moves, stats, foes[foe]);
test('golem: lure + push wins at starting stats (>= 60%)', () => {
  const w = rate('lure it to the edge, then push it', 'golem', start); ok(w >= 0.6, `win rate ${w}`);
});
test('golem: water + freeze wins at magic 5 (>= 70%), fails at magic 1', () => {
  const t = 'pour water into the cracks, then freeze it';
  const hi = rate(t, 'golem', { ...start, magic: 5 }); ok(hi >= 0.7, `magic 5: ${hi}`);
  eq(rate(t, 'golem', start), 0, 'magic 1');
});
test('golem: brute force punching loses at start (<= 5%) and even at strength 6 (<= 20%)', () => {
  const lo = rate('punch it', 'golem', start); ok(lo <= 0.05, `start: ${lo}`);
  const hi = rate('punch it', 'golem', { ...start, strength: 6 }); ok(hi <= 0.2, `str 6: ${hi}`);
});
test('golem: push into the pit wins at strength 4 (>= 60%)', () => {
  const w = rate('push it into the pit', 'golem', { ...start, strength: 4 }); ok(w >= 0.6, `win rate ${w}`);
});
test('bully: chandelier rope + punches wins at starting stats (>= 60%)', () => {
  const w = rate('cut the rope, then punch him', 'bully', start); ok(w >= 0.6, `win rate ${w}`);
});
test('bully: brute force loses at start (<= 25%), wins at strength 5 (>= 60%)', () => {
  const lo = rate('punch him', 'bully', start); ok(lo <= 0.25, `start: ${lo}`);
  const hi = rate('punch him', 'bully', { ...start, strength: 5 }); ok(hi >= 0.6, `str 5: ${hi}`);
});
test('bully: chandelier is the strong clue solution (>= 85% at start)', () => {
  const w = rate('cut the rope, then punch him', 'bully', start); ok(w >= 0.85, `win rate ${w}`);
});
test('bully: partial clue routes work sometimes at start (barrel, dodge, mud: 30-70%)', () => {
  for (const t of ['kick the barrel at him, then punch him', 'dodge, then punch him', 'throw mud in his eyes, kick the barrel at him, punch him']) {
    const w = rate(t, 'bully', start); ok(w >= 0.3 && w <= 0.7, `${t}: ${w}`);
  }
});
test('bully: a dodged swing leaves him exposed (next hit x2)', () => {
  const r = resolveFight(tac('dodge, then punch him', 'bully').moves, start, foes.bully, 3);
  const i = r.log.findIndex((l) => l.text.includes('wide open'));
  ok(i >= 0, 'no exposed line in log');
  const hit = r.log.slice(i + 1).find((l) => l.who === 'you' && l.text.includes('damage'));
  ok(hit, 'no hit after the exposed line');
  ok(hit.text.includes('8 damage'), `exposed hit should be x2: ${hit.text}`);
});

// ---------- state: attempt cost ----------
test('loss: no money, next day; win: money, first-try bonus', () => {
  const s = newState();
  applyResult(s, 'bully', { win: false });
  eq(s.day, 2); eq(s.money, 0); eq(s.attempts.bully, 1);
  applyResult(s, 'bully', { win: true });
  eq(s.day, 3); eq(s.money, foes.bully.reward);
  const s2 = newState();
  applyResult(s2, 'golem', { win: true });
  eq(s2.money, Math.round(foes.golem.reward * (1 + config.firstTryBonus)));
  ok(s2.firstTry.golem);
});

// ---------- run all ----------
const results = [];
for (const t of tests) {
  try { t.fn(); results.push({ name: t.name, pass: true }); }
  catch (e) { results.push({ name: t.name, pass: false, error: e.message }); }
}
window.__results = results;
