// headless tests for the engine (parser, word lists, fight rules, puzzle routes).
// run with: python tools/run_tests.py  (loads tests/index.html in chrome and reads window.__results)
import { parseTactic, parseMove, splitMoves } from '../js/parser.js?v=16';
import { resolveFight, winRate, startFight, takeTurn } from '../js/fight.js?v=16';
import { foes } from '../js/foes.js?v=16';
import { actionByWord } from '../js/lexicon.js?v=16';
import { config } from '../js/config.js?v=16';
import { newState, applyResult } from '../js/state.js?v=16';
import { buildFacts, checkNarration, tidy } from '../js/narrate.js?v=16';

const start = { ...config.startStats };
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const tac = (text, foe) => parseTactic(text, foes[foe]);
// a script of single actions, one per turn, repeating: "lure it to the edge, push it"
const script = (text, foe) => splitMoves(text).map((t) => parseMove(t, foes[foe]));
// a reactive policy: answer some tells with a set action, otherwise do the default
const policy = (foe, answers, dflt) => { const a = Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, parseMove(v, foes[foe])])); const d = script(dflt, foe); return (f) => a[f.intent.id] || d[f.turn % d.length]; };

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
  const m = parseMove('cast fire ice', foes.golem);
  ok(m.problems.some((p) => p.startsWith('One element')), 'two elements in one move must be flagged');
});
test('one action per turn', () => {
  const t = tac('lure it to the edge and push it', 'golem');
  ok(!t.ok); ok(t.problems.some((p) => p.startsWith('One action per turn')));
  ok(tac('jump', 'golem').ok, 'jump is an action');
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
  ok(parseMove('freeze the water in the cracks', foes.golem).ok, 'freeze the water');
  eq(parseMove('cast water into the cracks', foes.golem).difficulty, 2);
  ok(tac('push him back', 'bully').ok, 'push him back');
  const m = parseMove("lure it to the pit's edge", foes.golem);
  ok(m.ok, `possessive: ${m.problems}`); eq(m.target, 'edge');
});

// ---------- fight rules ----------
test('fireball fizzles at magic 1', () => {
  const r = resolveFight(tac('cast a fireball at it', 'golem').moves, start, foes.golem, 5);
  ok(!r.win); ok(r.log.find((l) => l.who === 'you').text.includes('fizzles'));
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
  ok(!r.win); ok(r.log.find((l) => l.who === 'you').text.includes('too heavy'));
});

// ---------- puzzle routes (win rates over many seeds) ----------
const rate = (text, foe, stats) => winRate(script(text, foe), stats, foes[foe]);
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
test('bully: partial clue routes work sometimes at start (barrel, mud, dodging his big swings: 20-75%)', () => {
  for (const t of ['kick the barrel at him, punch him', 'throw mud in his eyes, punch him, punch him']) {
    const w = rate(t, 'bully', start); ok(w >= 0.2 && w <= 0.75, `${t}: ${w}`);
  }
  const w = winRate(policy('bully', { haymaker: 'dodge' }, 'punch him'), start, foes.bully);
  ok(w >= 0.2 && w <= 0.75, `dodge haymakers: ${w}`);
});
test('bully: a dodged swing leaves him exposed (next hit x2)', () => {
  const r = resolveFight(policy('bully', { haymaker: 'dodge' }, 'punch him'), start, foes.bully, 3);
  const i = r.log.findIndex((l) => l.text.includes('wide open'));
  ok(i >= 0, 'no exposed line in log');
  const hit = r.log.slice(i + 1).find((l) => l.who === 'you' && l.text.includes('damage'));
  ok(hit, 'no hit after the exposed line');
  ok(hit.text.includes('8 damage'), `exposed hit should be x2: ${hit.text}`);
});

// ---------- turns ----------
test('turns: each turn shows a tell first, the foe varies its moves and never repeats one twice in a row', () => {
  const f = startFight(start, foes.golem, 11);
  ok(f.log[0].who === 'tell', 'first line is a tell');
  const seen = [f.intent.id];
  for (let i = 0; i < 10 && !f.result; i++) { takeTurn(f, parseMove('wait', foes.golem)); if (!f.result) seen.push(f.intent.id); }
  ok(new Set(seen).size >= 3, `golem used ${[...new Set(seen)]}`);
  for (let i = 1; i < seen.length; i++) ok(seen[i] !== seen[i - 1], `repeat at ${i}: ${seen}`);
});
test('turns: lure to the edge lasts only until the golem steps back', () => {
  const f = startFight({ ...start, agility: 10 }, foes.golem, 4);
  takeTurn(f, parseMove('lure it to the edge', foes.golem));
  ok(f.st.atEdge, 'at the edge after luring');
  takeTurn(f, parseMove('wait', foes.golem));
  ok(!f.st.atEdge || f.result, 'stepped back after two foe moves');
});
test('turns: reading tells beats ignoring them (bully, dodge haymakers vs only punching)', () => {
  const smart = winRate(policy('bully', { haymaker: 'dodge', grab: 'dodge' }, 'punch him'), start, foes.bully);
  const dumb = rate('punch him', 'bully', start);
  ok(smart >= dumb + 0.2, `smart ${smart} vs dumb ${dumb}`);
});
test('turns: jumping the golem sweep works better than dodging it', () => {
  const g = foes.golem.moves.find((m) => m.id === 'sweep');
  ok(g.avoid.jump > g.avoid.dodge);
});

test('review fixes: tells carry the coming turn number; two action words give the one-action hint', () => {
  const r = resolveFight(script('wait', 'golem'), start, foes.golem, 9);
  const tells = r.log.filter((l) => l.who === 'tell').map((l) => l.turn);
  for (let i = 0; i < tells.length; i++) eq(tells[i], i + 1, `tell ${i}`);
  ok(parseMove('dodge kick', foes.bully).problems.some((p) => p.startsWith('One action per turn')));
});
test('review fixes: a blind foe missing does not stagger (only a real dodge does)', () => {
  let staggers = 0;
  for (let seed = 1; seed < 200; seed++) {
    const f = startFight(start, foes.bully, seed);
    f.st.blind = 5;
    for (let i = 0; i < 6 && !f.result; i++) { takeTurn(f, parseMove('wait', foes.bully)); if (f.st.down) staggers++; }
  }
  eq(staggers, 0, 'waiting while he is blind never stuns him');
});

// ---------- narration facts and checks ----------
test('narration facts: no numbers or hp in any fact, over many fights and both foes', () => {
  for (const id of ['golem', 'bully']) {
    for (let seed = 1; seed < 60; seed++) {
      const moves = script('punch it, dodge, jump, block, throw mud in his eyes, cut the rope, cast a fireball, wait, lure it to the edge, push it', id);
      const f = startFight(start, foes[id], seed);
      while (!f.result) {
        const lines = takeTurn(f, moves[f.turn % moves.length]);
        const facts = buildFacts(foes[id], lines);
        ok(!/\d|\bhp\b|damage/i.test(facts.replace(/^\d\. /gm, '')), `${id} seed ${seed} turn ${f.turn}: ${facts}`);   // line numbers are the only digits allowed
        ok(facts.startsWith('1. '), `numbered: ${facts}`);
      }
    }
  }
});
test('narration facts: a dodge says if it worked, the end of the fight is in the facts', () => {
  let worked = 0, failed = 0;
  for (let seed = 1; seed < 200; seed++) {
    const f = startFight(start, foes.bully, seed);
    if (f.intent.id !== 'haymaker') continue;
    const facts = buildFacts(foes.bully, takeTurn(f, parseMove('dodge', foes.bully)));
    if (facts.includes('just in time')) worked++;
    if (facts.includes('too slow')) failed++;
  }
  ok(worked > 0 && failed > 0, `worked ${worked}, failed ${failed}`);
  const w = startFight(start, foes.bully, 3);
  w.foeHp = 1;
  ok(buildFacts(foes.bully, takeTurn(w, parseMove('punch him', foes.bully))).includes('You win the fight'), 'win is a fact');
  const l = startFight(start, foes.bully, 5);
  l.hp = 1;
  let lines = [];
  while (!l.result) lines = takeTurn(l, parseMove('wait', foes.bully));
  ok(l.result !== 'lose' || buildFacts(foes.bully, lines).includes('You lose the fight'), 'loss is a fact');
});
test('narration check: drops made-up kills, losses, numbers and copied fact text; keeps a good line', () => {
  const mid = { win: false, lose: false };
  eq(checkNarration('You shove the golem with all your might, but it barely shifts. Its stomp throws you to the dirt.', mid), '');
  ok(checkNarration('You punch him and he falls dead.', mid).startsWith('made-up win'));
  ok(checkNarration('The golem crushes you and you are knocked out.', mid).startsWith('made-up loss'));
  eq(checkNarration('The golem topples over the edge into the pit, and you stand victorious.', { win: true, lose: false }), '');
  ok(checkNarration('You hit for 7 points of pain.', mid).startsWith('game words'));
  ok(checkNarration("The golem's move: it stomps.", mid).startsWith('game words'));
  ok(checkNarration('You punch him (some damage).', mid).startsWith('game words'));
  eq(checkNarration('You punch', mid, false), '', 'partial text is not too short yet');
  eq(checkNarration('', mid), 'empty');
  eq(checkNarration('Your fist lands and the bully crashes down, knocked out cold.', { win: true, lose: false }), '', 'a won turn may knock the foe out');
  eq(tidy('You swing and catch him on the chin. He slams a fist into your ribs', 2), 'You swing and catch him on the chin. He slams a fist into your ribs', 'last sentence without a full stop is kept');
  eq(tidy('You punch him.\nHe staggers back!  He swings again.', 2), 'You punch him. He staggers back!', 'one sentence per fact line');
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
