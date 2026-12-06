// game state: plain serializable object (save = json in localStorage).
// attempt cost: a loss pays nothing and you wake up the next day; a win pays the foe's reward.
import { config } from './config.js?v=16';
import { foes } from './foes.js?v=16';

export const saveVersion = 1;
const key = 'wordduel.save';

export function newState() {
  return { saveVersion, day: 1, money: 0, stats: { ...config.startStats }, attempts: {}, solved: {}, firstTry: {} };
}

// apply a fight result: time always moves to the next day; only a win pays
export function applyResult(state, foeId, result) {
  const foe = foes[foeId];
  const tries = (state.attempts[foeId] || 0) + 1;
  state.attempts[foeId] = tries;
  state.day += 1;
  if (!result.win) return { paid: 0, firstTry: false };
  const firstTry = tries === 1 && !state.solved[foeId];
  const paid = Math.round(foe.reward * (firstTry ? 1 + config.firstTryBonus : 1));
  state.money += paid;
  state.solved[foeId] = true;
  if (firstTry) state.firstTry[foeId] = true;
  return { paid, firstTry };
}

export function save(state) {
  try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* storage blocked: play without saving */ }
}

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(key));
    if (s && s.saveVersion === saveVersion) return s;
  } catch { /* corrupt or missing save */ }
  return newState();
}
