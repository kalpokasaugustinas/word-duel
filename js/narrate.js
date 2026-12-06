// game-master narration: a local llm (qwen3.5 4b in llama-server, reached through the play server at /llm)
// retells each turn like a d&d game master. the rules already decided everything; the model only
// tells the story of those facts. every narration is checked; a bad one (made-up kill, numbers,
// copied fact text) is thrown away and the plain rules lines are shown instead.
// no dom here except fetch, so buildFacts / checkNarration run in the headless tests.

// prompt v3 from the narration spike (spike/narrate.py, spike/RESULTS.md): ~90% facts right on the 4b.
// in the game the foe's next move is not narrated, so there are at most 2 lines and no third sentence
// (in the live test a third sentence was where the model made things up)
export const systemPrompt = `You are the game master of a gritty fantasy duel, like a Dungeons & Dragons game master at the table.
You get the facts of one turn as numbered lines. Write exactly one vivid sentence for each line, in the same order, and nothing more:
sentence 1 tells line 1 (what the player does and whether it works), sentence 2 tells line 2 (what the foe does and whether it hurts).
- Never add a sentence about what happens after the facts.
- Second person ("you"), present tense. Show how it happens with physical detail, but keep every fact exactly as given.
- Do not add actions, weapons, injuries or results that are not in the facts. The foe only falls or dies if a line says so.
- At most 20 words per sentence. No numbers, no HP, no words like "damage", "turn" or "move".
- Retell each line in your own words, never copy it. Never write "The golem's move", "Next," or text in brackets.
- Vary your wording; avoid stock phrases.`;

// the turn's engine lines -> numbered fact lines: 1. what you did, 2. what the foe did (+ the end of the fight)
// the foe's next tell is not narrated: it stays a fixed line in the log, so the puzzle never depends on the model
export function buildFacts(foe, lines) {
  const fact = (l) => l.fact || l.text;
  const you = lines.filter((l) => l.who === 'you').map(fact).join(' ');
  const them = lines.filter((l) => l.who === 'foe' || l.who === 'end').map(fact).join(' ');
  const out = [];
  if (you) out.push(you);
  if (them) out.push(`${cap(foe.the || foe.name)}'s move: ${them}`);
  return out.map((x, i) => `${i + 1}. ${x}`).join('\n');
}

// words that claim an outcome; only allowed when the facts say so
const winWords = /\b(dies|died|dead|death|killed|slain|lifeless|defeated|beaten|victory|victorious|you win|you won|bursts apart|into the pit|over the edge)\b/i;
const loseWords = /\b(you lose|you lost|you are defeated|knocked out|black(s)? out|darkness takes you|unconscious|you fall dead|you die)\b/i;
// game words, numbers and copied fact text
const gameWords = /\d|\bhp\b|\bdamage\b|'s move\b|^next,|\bnext,|[()[\]]/im;

// check a narration (partial while streaming, or final). outcome = { win, lose } from the rules.
// returns '' when fine, else the reason it was rejected
export function checkNarration(text, outcome, final = true) {
  // the end of a fight frees the other side's words: a won turn may say the foe is "knocked out", a lost one "beaten"
  const end = outcome.win || outcome.lose;
  if (!end && winWords.test(text)) return `made-up win: "${text.match(winWords)[0]}"`;
  if (!end && loseWords.test(text)) return `made-up loss: "${text.match(loseWords)[0]}"`;
  if (outcome.lose && /\b(you win|you won|victory|victorious)\b/i.test(text)) return 'made-up win';
  if (outcome.win && /\b(you lose|you lost|you die|you fall dead)\b/i.test(text)) return 'made-up loss';
  if (gameWords.test(text)) return `game words: "${text.match(gameWords)[0]}"`;
  const n = text.split(/\s+/).filter(Boolean).length;
  if (n > 75) return `too long (${n} words)`;
  if (final && n < 4) return 'empty';
  return '';
}

// ---------- connection to the local model ----------
export const narrator = { status: 'off', base: '/llm' };   // status: off | loading | on

// narration only runs where the play server is (localhost / lan), and not with ?narrator=off
function allowed() {
  if (typeof location === 'undefined') return false;
  if (new URLSearchParams(location.search).get('narrator') === 'off') return false;
  const h = location.hostname;
  return h === 'localhost' || h.startsWith('127.') || h.startsWith('192.168.') || h.startsWith('10.');
}

// ask the play server if the model is up; keep asking while it loads. onChange(status) redraws the badge
export async function initNarrator(onChange = () => {}) {
  if (!allowed()) { narrator.status = 'off'; onChange('off'); return; }
  try {
    // llama-server: 200 {"status":"ok"} when ready, 503 while loading; the play server says {"status":"off"} without a model
    const r = await fetch(`${narrator.base}/health`, { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    narrator.status = r.status === 503 ? 'loading' : r.ok && j.status === 'ok' ? 'on' : 'off';
  } catch { narrator.status = 'off'; }
  onChange(narrator.status);
  if (narrator.status === 'on') warmUp();
  if (narrator.status === 'loading') setTimeout(() => initNarrator(onChange), 3000);
}

// one tiny request right after the model comes up: the first answer of a fresh server is slow
// (gpu warm-up + reading the system prompt), and in the live test it ran past the timeout
let warmed = false;
function warmUp() {
  if (warmed) return;
  warmed = true;
  fetch(`${narrator.base}/v1/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: 'Facts:\n1. You wait.' }],
      max_tokens: 1, cache_prompt: true, chat_template_kwargs: { enable_thinking: false } }),
  }).catch(() => {});
}

// narrate one turn. streams text into onText(textSoFar); stops early when a check fails or time runs out.
// returns { text, why, ms }: why = '' when the narration is good, else why it was dropped
export async function narrate({ foe, typed, lines, outcome, onText = () => {}, timeoutMs = 20000 }) {
  const t0 = performance.now();
  const facts = buildFacts(foe, lines);
  const nFacts = facts.split('\n').length;   // one sentence per fact line
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort('timeout'), timeoutMs);
  let text = '', why = '';
  try {
    const r = await fetch(`${narrator.base}/v1/chat/completions`, {
      method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // foe description first: it stays the same all fight, so the server reuses its cached prompt
        messages: [{ role: 'system', content: systemPrompt },
          { role: 'user', content: `${foe.gm || foe.name}\nThe player typed: "${typed}"\nFacts:\n${facts}` }],
        // 90 tokens: 2 sentences of up to 20 words fit easily
        temperature: 0.7, top_p: 0.95, max_tokens: 90, stream: true, cache_prompt: true,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!r.ok) { why = `model error: http ${r.status}`; throw new Error(why); }
    // server-sent events: lines "data: {json}" with choices[0].delta.content, ending with "data: [DONE]"
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split('\n');
      buf = parts.pop();
      for (const p of parts) {
        const d = p.trim();
        if (!d.startsWith('data:') || d === 'data: [DONE]') continue;
        let j; try { j = JSON.parse(d.slice(5)); } catch { continue; }
        text += j.choices?.[0]?.delta?.content || '';
      }
      // only the kept sentences count: an extra sentence is cut, so a bad one there drops nothing
      const kept = tidy(text, nFacts);
      // leave out the last word while it may still be growing ("dead" + "ly")
      why = checkNarration(kept.replace(/\S*$/, ''), outcome, false);
      if (why) { ctrl.abort('check'); break; }
      onText(kept);
      // all sentences are in: stop generating the extra ones
      if ((text.match(/[.!?]["']?(\s|$)/g) || []).length >= nFacts) { ctrl.abort('done'); break; }
    }
    text = tidy(text, nFacts);
    if (!why) why = checkNarration(text, outcome, true);
  } catch (e) {
    if (!why) why = ctrl.signal.aborted ? `${ctrl.signal.reason || 'aborted'}` : `no model: ${e.message || e}`;
  } finally {
    clearTimeout(timer);
  }
  return { text, why, ms: Math.round(performance.now() - t0) };
}

// one paragraph, at most one sentence per fact line (extra sentences are where the model invents things)
export function tidy(text, n) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const sentences = flat.match(/[^.!?]+[.!?]+["']?/g) || [];
  // a last sentence without its full stop still counts (the model forgot it, or ran out of tokens)
  const rest = flat.slice(sentences.join('').length).trim();
  if (rest && sentences.length < n) sentences.push(rest);
  return sentences.slice(0, n).join(' ').replace(/\s+/g, ' ').trim();
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }
