// puzzle gate ui: foe tabs + clues, test sliders, tactic input with live "read as", fight log, attempts.
// all rules live in the engine (parser.js, fight.js, state.js); this file only draws and wires.
import { config } from './config.js?v=10';
import { foes, foeOrder } from './foes.js?v=10';
import { parseTactic } from './parser.js?v=10';
import { resolveFight, moveChance, playerMaxHp } from './fight.js?v=10';
import { hashSeed } from './rng.js?v=10';
import { load, save, newState, applyResult } from './state.js?v=10';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);

let state = load();
state.history = state.history || {};
let foeId = state.lastFoe || foeOrder[0];
let parsed = null;
let playing = null;   // timer of the fight log animation

// ---------- foe tabs + card ----------
function drawFoe() {
  $('foe-tabs').innerHTML = foeOrder.map((id) => `<button data-foe="${id}" class="${id === foeId ? 'on' : ''}">${foes[id].name}${state.solved[id] ? ' ✓' : ''}</button>`).join('');
  const f = foes[foeId];
  const tries = state.attempts[foeId] || 0;
  $('foe-card').innerHTML = `
    <div class="foe-name">${f.name}</div>
    <div class="foe-stats">${f.hp} HP · hits for ${f.atk}${f.attackEvery > 1 ? ` every ${f.attackEvery} rounds` : ' each round'} · reward ${f.reward} coins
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
  if (!text.trim()) { $('reading').innerHTML = '<div class="muted">Type your tactic. Each move is shown here as the game reads it.</div>'; $('fight').disabled = true; $('hint').textContent = ''; return; }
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
  $('fight').disabled = !parsed.ok || !!playing;
  $('hint').textContent = parsed.ok ? 'Read correctly? Then fight. Otherwise rephrase.' : 'Fix the red lines to fight.';
}

// ---------- fight ----------
function fight() {
  if (!parsed || !parsed.ok || playing) return;
  const text = $('tactic').value.trim();
  const seed = hashSeed(`${foeId}|${state.day}|${text}`);
  const r = resolveFight(parsed.moves, state.stats, foes[foeId], seed);
  const day = state.day;
  const pay = applyResult(state, foeId, r);
  const n = (state.fightCount || 0) + 1;   // global fight counter, so feedback can say "fight 3: ..."
  state.fightCount = n;
  (state.history[foeId] = state.history[foeId] || []).unshift({ n, day, text, win: r.win, stats: { ...state.stats } });
  // full record of the fight: what was typed, how it was read, the whole log
  const record = {
    type: 'fight', n, at: new Date().toISOString(), build: $('version').textContent, foe: foeId, day, text,
    stats: { ...state.stats }, win: r.win, rounds: r.rounds, paid: pay.paid, firstTry: pay.firstTry,
    moves: parsed.moves.map((m) => ({ text: m.text, action: m.action, target: m.target, things: m.things, effort: m.effort, skill: m.skill, difficulty: m.difficulty })),
    log: r.log.map((l) => `${l.who}: ${l.text}`), reasons: r.reasons,
  };
  (state.fights = state.fights || []).push(record);
  state.lastFoe = foeId;
  save(state);
  sendLog(record);
  playLog(r, pay, day, n);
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
  return (state.fights || []).map((f) => [
    `Fight #${f.n} · ${foes[f.foe].name} · day ${f.day} · ${f.win ? 'WON' : 'LOST'} in ${f.rounds} rounds · str ${f.stats.strength} agi ${f.stats.agility} mag ${f.stats.magic} · ${f.build}`,
    `Typed: "${f.text}"`,
    ...f.moves.map((m, i) => `  read ${i + 1}: "${m.text}" -> ${m.action} -> ${m.target} ${m.skill} ${m.difficulty}`),
    ...f.log.map((l) => `  ${l}`),
    ...(f.reasons.length ? [`  reasons: ${f.reasons.join(' | ')}`] : []),
  ].join('\n')).join('\n\n');
}

function playLog(r, pay, day, n) {
  $('log').innerHTML = `<div class="muted">Fight #${n} · ${esc(foes[foeId].name)}</div>`;
  $('result').hidden = true;
  $('skip').hidden = false;
  $('fight').disabled = true;
  let i = 0;
  const step = () => {
    if (i < r.log.length) {
      const l = r.log[i++];
      $('log').insertAdjacentHTML('beforeend', `<div class="${l.who}">${esc(l.text)}</div>`);
      $('log').scrollTop = $('log').scrollHeight;
      playing = setTimeout(step, 380);
    } else finishLog(r, pay, day, n);
  };
  playing = setTimeout(step, 100);
  $('skip').onclick = () => {
    clearTimeout(playing);
    for (; i < r.log.length; i++) $('log').insertAdjacentHTML('beforeend', `<div class="${r.log[i].who}">${esc(r.log[i].text)}</div>`);
    finishLog(r, pay, day, n);
  };
}

function finishLog(r, pay, day, n) {
  playing = null;
  $('skip').hidden = true;
  const res = $('result');
  res.hidden = false;
  res.className = `result ${r.win ? 'win' : 'lose'}`;
  res.innerHTML = r.win
    ? `<b>Fight #${n}: victory on day ${day}!</b> +${pay.paid} coins${pay.firstTry ? ' (first-try bonus!)' : ''}. You rest and wake up on day ${state.day}.`
    : `<b>Fight #${n}: defeat.</b> No pay. You wake up on day ${state.day} with nothing gained.` +
      (r.reasons.length ? `<ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  drawAll();
}

function drawHistory() {
  const h = state.history[foeId] || [];
  $('history').innerHTML = h.length
    ? h.map((x) => `<div class="h">${x.n ? `#${x.n} · ` : ''}<span class="${x.win ? 'w' : 'l'}">${x.win ? 'Won' : 'Lost'}</span> · day ${x.day} · "${esc(x.text)}" <span class="muted">(str ${x.stats.strength}, agi ${x.stats.agility}, mag ${x.stats.magic})</span></div>`).join('')
    : '<div class="muted">None yet.</div>';
}

function drawTop() { $('day').textContent = `Day ${state.day}`; $('money').textContent = `${state.money} coins`; }
function drawAll() { drawTop(); drawFoe(); drawSliders(); drawHistory(); drawReading(); }

// ---------- wiring ----------
$('foe-tabs').addEventListener('click', (e) => {
  const id = e.target.closest('[data-foe]')?.dataset.foe;
  if (!id || playing) return;
  foeId = id; state.lastFoe = id; save(state);
  $('log').innerHTML = '<div class="muted">The fight log appears here.</div>'; $('result').hidden = true;
  drawAll();
});
$('sliders').addEventListener('input', (e) => {
  const k = e.target.dataset.stat; if (!k) return;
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
  fight();
});
$('copy').addEventListener('click', () => {
  navigator.clipboard.writeText(fightsText()).then(() => { $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy all fights'; }, 1500); }).catch(() => {});
});
$('fight').addEventListener('click', fight);
$('reset').addEventListener('click', () => { if (playing) return; state = newState(); state.history = {}; state.fights = []; save(state); $('tactic').value = ''; $('log').innerHTML = ''; $('result').hidden = true; drawAll(); });

drawAll();

// test hook
window.__wordduel = {
  get state() { return state; },
  setTactic(t) { $('tactic').value = t; drawReading(); return parsed; },
  fight, foes, fightsText,
  setStats(s) { Object.assign(state.stats, s); drawSliders(); drawReading(); },
  selectFoe(id) { foeId = id; drawAll(); },
};
