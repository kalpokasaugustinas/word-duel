// puzzle gate ui: foe tabs + clues, test sliders, tactic input with live "read as", fight log, attempts.
// all rules live in the engine (parser.js, fight.js, state.js); this file only draws and wires.
import { config } from './config.js?v=18';
import { foes, foeOrder } from './foes.js?v=18';
import { parseTactic } from './parser.js?v=18';
import { startFight, takeTurn, fightResult, moveChance, playerMaxHp } from './fight.js?v=18';
import { hashSeed } from './rng.js?v=18';
import { load, save, newState, applyResult } from './state.js?v=18';
import { narrator, initNarrator, narrate } from './narrate.js?v=18';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);

let state = load();
state.history = state.history || {};
// a fight left in the middle (reload, closed tab) still counts as a loss and costs the day
if (state.pending) {
  const p = state.pending;
  applyResult(state, p.foe, { win: false });
  (state.history[p.foe] = state.history[p.foe] || []).unshift({ n: p.n, day: p.day, text: '(left mid-fight)', win: false, stats: { ...state.stats } });
  delete state.pending;
  save(state);
}
let foeId = state.lastFoe || foeOrder[0];
let parsed = null;

// ---------- foe tabs + card ----------
function drawFoe() {
  $('foe-tabs').innerHTML = foeOrder.map((id) => `<button data-foe="${id}" class="${id === foeId ? 'on' : ''}">${foes[id].name}${state.solved[id] ? ' ✓' : ''}</button>`).join('');
  const f = foes[foeId];
  const tries = state.attempts[foeId] || 0;
  $('foe-card').innerHTML = `
    <div class="foe-name">${f.name}</div>
    <div class="foe-stats">${f.hp} HP · reward ${f.reward} coins
      ${state.solved[foeId] ? `<span class="solved">· solved${state.firstTry[foeId] ? ' on the first try' : ''}</span>` : ''}</div>
    <div class="lab">What you know</div>
    <ul class="clues">${f.clues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    <div class="lab">In the arena</div>
    <div class="objects">${f.objects.map((o) => `<span class="chip">${esc(o)}</span>`).join('')}</div>
    <div class="muted" style="margin-top:8px">Attempts: ${tries}</div>`;
}

// ---------- test sliders (stand-in for training) ----------
function drawSliders() {
  $('sliders').innerHTML = Object.keys(config.startStats).map((k) => `
    <label class="slider"><span>${cap(k)}</span><input type="range" min="1" max="${config.statMax}" value="${state.stats[k]}" data-stat="${k}"><b>${state.stats[k]}</b></label>`).join('') +
    `<div class="muted">Your HP: ${playerMaxHp(state.stats)}</div>`;
}

// ---------- live reading of the tactic ----------
function drawReading() {
  const text = $('tactic').value;
  parsed = parseTactic(text, foes[foeId]);
  $('giveup').disabled = narrating;
  if (!text.trim()) { $('reading').innerHTML = '<div class="muted">Type one action. It is shown here as the game reads it.</div>'; $('act').disabled = true; $('hint').textContent = ''; return; }
  const rows = parsed.moves.map((m, i) => {
    // escape the typed text first, then mark unknown words (they are plain letters, safe after escaping)
    const words = esc(m.text).replace(/[a-z']+/g, (w) => (m.unknown.includes(w) ? `<span class="unk">${w}</span>` : w));
    let line = `<span class="n">${i + 1}.</span>"${words}"`;
    if (m.action) {
      const ch = moveChance(m, state.stats);
      const skillTxt = m.skill === 'none' ? '' : ` · ${m.skill} ${state.stats[m.skill]} vs ${m.difficulty}`;
      line += ` → <b>${cap(m.action)}</b>${m.target ? ` → ${m.target}` : ''}${m.things.length ? ` · with ${m.things.join(', ')}` : ''}${skillTxt}`;
      if (m.skill !== 'none') line += ` <span class="chance ${ch === 0 ? 'zero' : ''}">${ch === 0 ? 'too hard: will fizzle' : Math.round(ch * 100) + '%'}</span>`;
      for (const t of m.tags.filter((g) => ['fire', 'water', 'cold', 'lightning', 'light'].includes(g))) line += `<span class="tag">${t}</span>`;
      if (m.effort) line += `<span class="tag">effort ${m.effort > 0 ? '+' : ''}${m.effort}</span>`;
    }
    return `<div class="move">${line}${m.problems.map((p) => `<div class="p">${esc(p)}</div>`).join('')}</div>`;
  });
  rows.push(...parsed.problems.map((p) => `<div class="move"><div class="p">${esc(p)}</div></div>`));
  $('reading').innerHTML = rows.join('');
  $('act').disabled = !parsed.ok || !cur || narrating;
  $('giveup').disabled = narrating;
  $('hint').textContent = parsed.ok ? 'Read correctly? Press Enter. Otherwise rephrase.' : 'Fix the red lines first.';
}

// ---------- fight (turn based) ----------
let cur = null;   // the fight in progress: { f: engine fight, n, day, turns: [records] }

function startNew() {
  if (cur) return;
  const n = (state.fightCount || 0) + 1;   // global fight counter, so feedback can say "fight 3: ..."
  const seed = hashSeed(`${foeId}|${state.day}|${n}`);
  const f = startFight(state.stats, foes[foeId], seed);
  cur = { f, n, day: state.day, turns: [] };
  // save at once: the counter moves on and a reload mid-fight counts as a loss (no free scouting)
  state.fightCount = n;
  state.pending = { foe: foeId, n, day: state.day };
  save(state);
  $('log').innerHTML = `<div class="muted">Fight #${n} · ${esc(foes[foeId].name)} · day ${state.day}</div>`;
  addLines(f.log);
  $('result').hidden = true;
  $('start-row').hidden = true;
  $('act-box').hidden = false;
  $('tactic').value = '';
  drawAll();
  // on a phone the fight card is below the clues: bring it into view
  document.querySelector('.fight-card').scrollIntoView({ block: 'start' });
  $('tactic').focus({ preventScroll: true });
}

// one turn: the typed line must read as exactly one ok action
let narrating = false;   // a narration is streaming: the next turn waits for it
async function act() {
  if (!cur || !parsed || !parsed.ok || narrating) return;
  const text = $('tactic').value.trim();
  const m = parsed.moves[0];
  const tell = cur.f.log.filter((l) => l.who === 'tell').pop().text;
  const lines = takeTurn(cur.f, m);
  const rec = { turn: cur.f.turn, tell, typed: text,
    read: { action: m.action, target: m.target, things: m.things, effort: m.effort, skill: m.skill, difficulty: m.difficulty },
    lines: lines.map((l) => `${l.who}: ${l.text}`) };
  cur.turns.push(rec);
  $('log').insertAdjacentHTML('beforeend', `<div class="turn">Turn ${cur.f.turn} · you: "${esc(text)}"</div>`);
  $('tactic').value = '';
  const done = !!cur.f.result;
  // save a finished fight at once: a reload during the narration must not cost the win
  if (done) settle();
  if (narrator.status === 'on') await narrateTurn(rec, text, lines);
  else addLines(lines);
  if (done) endFight(); else drawAll();
}

// the game master tells the turn; the rules lines stay below it, small. a dropped narration
// (failed check, no model, too slow) leaves the plain rules lines, as without a model.
async function narrateTurn(rec, typed, lines) {
  const f = cur.f;
  const gm = document.createElement('div');
  gm.className = 'gm thinking';
  gm.textContent = 'The game master is telling what happens…';
  $('log').appendChild(gm);
  const body = lines.filter((l) => l.who !== 'tell');
  const rules = body.map((l) => { const d = document.createElement('div'); d.className = `${l.who} rules`; d.textContent = l.text; $('log').appendChild(d); return d; });
  addLines(lines.filter((l) => l.who === 'tell'));
  narrating = true; drawReading();
  const r = await narrate({ foe: foes[foeId], typed, lines, outcome: { win: f.result === 'win', lose: f.result === 'lose' },
    onText: (t) => { gm.classList.remove('thinking'); gm.textContent = t; $('log').scrollTop = $('log').scrollHeight; } });
  narrating = false;
  rec.gm = r.why ? null : r.text; rec.gmMs = r.ms;
  if (r.why) {
    // dropped: back to the plain rules lines
    rec.gmDropped = r.why; rec.gmText = r.text;
    gm.remove();
    for (const d of rules) d.classList.remove('rules');
    // model gone (server stopped): ask again, so the badge is right and it can come back
    if (r.why.startsWith('no model')) initNarrator(drawNarrator);
  } else gm.textContent = r.text;
  $('log').scrollTop = $('log').scrollHeight;
}

function drawNarrator() {
  const t = { on: 'Narrator: on', loading: 'Narrator: loading…', off: 'Narrator: off' }[narrator.status];
  $('narrator').textContent = t;
  $('narrator').className = `nar ${narrator.status}`;
  $('narrator').title = narrator.status === 'off' ? 'No local model: plain rules text. Run python tools/playserve.py to play with the game master.' : '';
}

function giveUp() {
  if (!cur || narrating) return;   // the turn being told may already be won
  cur.f.result = 'lose';
  cur.f.reasons.add('You gave up.');
  endFight();
}

function addLines(lines) {
  for (const l of lines) $('log').insertAdjacentHTML('beforeend', `<div class="${l.who}">${esc(l.text)}</div>`);
  $('log').scrollTop = $('log').scrollHeight;
}

// the result counts: pay, next day, history, saved. runs once per fight, before the last narration
function settle() {
  if (cur.settled) return;
  const r = fightResult(cur.f);
  const { n, day } = cur;
  cur.r = r;
  cur.pay = applyResult(state, foeId, r);
  delete state.pending;
  const typed = cur.turns.map((t) => t.typed);
  (state.history[foeId] = state.history[foeId] || []).unshift({ n, day, text: typed.join(' / '), turns: r.rounds, win: r.win, stats: { ...state.stats } });
  state.lastFoe = foeId;
  save(state);
  cur.settled = true;
}

function endFight() {
  settle();
  const { n, day, r, pay } = cur;
  // full record of the fight: every tell, what was typed, how it was read, what happened
  const record = {
    type: 'fight', n, at: new Date().toISOString(), build: $('version').textContent, foe: foeId, day,
    stats: { ...state.stats }, win: r.win, turns: r.rounds, hp: r.hp, foeHp: r.foeHp, paid: pay.paid, firstTry: pay.firstTry,
    intro: cur.f.log[0].text, log: cur.turns, reasons: r.reasons,
  };
  (state.fights = state.fights || []).push(record);
  save(state);
  sendLog(record);
  cur = null;
  $('act-box').hidden = true;
  $('start-row').hidden = false;
  $('start').textContent = 'Fight again';
  const res = $('result');
  res.hidden = false;
  res.className = `result ${r.win ? 'win' : 'lose'}`;
  res.innerHTML = r.win
    ? `<b>Fight #${n}: victory on day ${day}!</b> +${pay.paid} coins${pay.firstTry ? ' (first-try bonus!)' : ''}. You rest and wake up on day ${state.day}.`
    : `<b>Fight #${n}: defeat.</b> No pay. You wake up on day ${state.day} with nothing gained.` +
      (r.reasons.length ? `<ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  drawAll();
}

// send a record to the local play server (tools/playserve.py), which appends it to .local/fights.jsonl.
// only on local/lan addresses; on github pages nothing is sent anywhere.
function sendLog(record) {
  const h = location.hostname;
  const local = h === 'localhost' || h.startsWith('127.') || h.startsWith('192.168.') || h.startsWith('10.');
  if (!local) return;
  fetch('/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) }).catch(() => {});
}

// all fights as plain text (copy button), for when the game runs on github pages
function fightsText() {
  return (state.fights || []).map((f) => (f.log || []).some((t) => typeof t === 'string') ? [
    // older builds: one repeating tactic and a plain log
    `Fight #${f.n} · ${foes[f.foe].name} · day ${f.day} · ${f.win ? 'WON' : 'LOST'} in ${f.rounds} rounds · ${f.build}`,
    `Typed: "${f.text}"`,
    ...f.log.map((l) => `  ${l}`),
  ].join('\n') : [
    `Fight #${f.n} · ${foes[f.foe].name} · day ${f.day} · ${f.win ? 'WON' : 'LOST'} in ${f.turns} turns · str ${f.stats.strength} agi ${f.stats.agility} mag ${f.stats.magic} · ${f.build}`,
    ...f.log.flatMap((t) => [
      `  turn ${t.turn} · foe: ${t.tell}`,
      `    typed "${t.typed}" -> ${t.read.action}${t.read.target ? ' -> ' + t.read.target : ''} (${t.read.skill} ${t.read.difficulty})`,
      ...t.lines.map((l) => `    ${l}`),
      ...(t.gm ? [`    gm (${t.gmMs} ms): ${t.gm}`] : []),
      ...(t.gmDropped ? [`    gm dropped (${t.gmDropped}): ${t.gmText || ''}`] : []),
    ]),
    ...(f.reasons.length ? [`  reasons: ${f.reasons.join(' | ')}`] : []),
  ].join('\n')).join('\n\n');
}

function drawStatus() {
  if (!cur) { $('status').textContent = ''; return; }
  const f = cur.f;
  $('status').textContent = `Turn ${f.turn + 1}/${config.maxTurns} · you ${Math.max(0, f.hp)}/${f.maxHp} HP · ${foes[foeId].name} ${Math.max(0, f.foeHp)}/${foes[foeId].hp} HP${f.held ? ' · you are held' : ''}`;
}

function drawHistory() {
  const h = state.history[foeId] || [];
  $('history').innerHTML = h.length
    ? h.map((x) => `<div class="h">${x.n ? `#${x.n} · ` : ''}<span class="${x.win ? 'w' : 'l'}">${x.win ? 'Won' : 'Lost'}</span> · day ${x.day}${x.turns ? ` · ${x.turns} turns` : ''} · "${esc(x.text)}" <span class="muted">(str ${x.stats.strength}, agi ${x.stats.agility}, mag ${x.stats.magic})</span></div>`).join('')
    : '<div class="muted">None yet.</div>';
}

function drawTop() { $('day').textContent = `Day ${state.day}`; $('money').textContent = `${state.money} coins`; }
function drawAll() { drawTop(); drawFoe(); drawSliders(); drawHistory(); drawReading(); drawStatus(); }

// ---------- wiring ----------
$('foe-tabs').addEventListener('click', (e) => {
  const id = e.target.closest('[data-foe]')?.dataset.foe;
  if (!id || cur) return;
  foeId = id; state.lastFoe = id; save(state);
  $('log').innerHTML = '<div class="muted">Start the fight when ready.</div>'; $('result').hidden = true; $('start').textContent = 'Start fight';
  drawAll();
});
$('sliders').addEventListener('input', (e) => {
  const k = e.target.dataset.stat; if (!k) return;
  if (cur) { drawSliders(); return; }   // stats are fixed during a fight
  state.stats[k] = +e.target.value; save(state);
  drawSliders(); drawReading();
});
$('tactic').addEventListener('input', drawReading);
$('tactic').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (parsed && !parsed.ok && $('tactic').value.trim()) {
    sendLog({ type: 'blocked', at: new Date().toISOString(), build: $('version').textContent, foe: foeId, text: $('tactic').value.trim(),
      problems: parsed.problems.concat(...parsed.moves.map((m) => m.problems)) });
  }
  act();
});
$('copy').addEventListener('click', () => {
  navigator.clipboard.writeText(fightsText()).then(() => { $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy all fights'; }, 1500); }).catch(() => {});
});
$('act').addEventListener('click', act);
$('start').addEventListener('click', startNew);
$('giveup').addEventListener('click', giveUp);
$('reset').addEventListener('click', () => { if (cur) return; state = newState(); state.history = {}; state.fights = []; save(state); $('tactic').value = ''; $('log').innerHTML = ''; $('result').hidden = true; drawAll(); });

drawAll();
drawNarrator();
initNarrator(drawNarrator);

// test hook
window.__wordduel = {
  get state() { return state; },
  setTactic(t) { $('tactic').value = t; drawReading(); return parsed; },
  start: startNew, act, giveUp, foes, fightsText, narrator,
  get narrating() { return narrating; },
  get fight() { return cur && cur.f; },
  setStats(s) { Object.assign(state.stats, s); drawSliders(); drawReading(); },
  selectFoe(id) { if (cur) return; foeId = id; drawAll(); },
};
