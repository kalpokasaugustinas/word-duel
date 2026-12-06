# Word duel (working name)

A fantasy training and fighting game where you **type what your character does**. Foes are puzzles: read the clues, find the weakness, and out-think them, or train until you can overpower them.

This build is the **puzzle gate**: a plain test build of the fight puzzles. Parsing uses word lists only (no AI yet) and sliders stand in for training.

- Play: https://kalpokasaugustinas.github.io/word-duel/
- Mockups: https://kalpokasaugustinas.github.io/word-duel/mockups/

## How it plays
1. Pick a foe and read what you know about it and what is in the arena.
2. Type a tactic of 1-3 moves (max 100 characters), e.g. `dodge, then throw a rock at his head`. Moves are split on commas, "then" and "and".
3. Check how each move was read (action, target, skill vs difficulty, success chance). Unknown words and problems block the fight: rephrase.
4. Confirm. The moves repeat in order each round until someone falls or 12 rounds pass.
5. A win pays the foe's reward (+50% on the first try). A loss pays nothing, and you wake up the next day.

## Rules (numbers in `js/config.js`)
- A move needs skill >= its difficulty, or it fizzles. Then success = 75% + 8% per level above the difficulty (max 95%).
- Damage on success = (3 + skill + effort) x foe resistance. Effort words ("huge", "as hard as") add +1 effort and +1 difficulty; "gently" does the opposite.
- One element per move (fire, water, cold, lightning, light). Throwing or casting an element uses magic at the element's difficulty (fire 3, cold 5, lightning 6, water 2, light 3).
- Player HP = 15 + 3 x strength.
- Down: the foe skips its next attack and your next hit deals x2. Against slow foes, a dodged swing leaves them exposed (next hit x2).
- Every foe has at least one solution that works at starting stats, plus power routes that need training.

## Foes (puzzle gate)
- **Stone golem**: cracked granite, slow, near a pit. Resists fire and weapons.
- **Village bully**: strong, slow on his feet, stands under a chandelier.

## Code map
- `js/config.js`: all balance numbers
- `js/lexicon.js`: word lists (actions, things, targets, effort, filler words); exact words only
- `js/parser.js`: mock parser: tactic -> moves (action, things, target, effort, skill, difficulty, problems)
- `js/foes.js`: foe data: clues, arena objects, targets, resistances, puzzle combos
- `js/fight.js`: fight engine (no DOM, seeded)
- `js/state.js`: save state, attempt cost
- `js/rng.js`: seeded random numbers
- `js/main.js`: greybox UI
- `spike/`: local LLM parser spike (llama.cpp, see `spike/RESULTS.md`)
- `mockups/`: design mockups

## Run and test
- Play locally: `python -m http.server` in this folder, open http://localhost:8000
- Engine tests: `python tools/run_tests.py`
- UI smoke test + screenshots: `python tools/smoke_test.py [folder]`
- Playtest with fight logging: `python tools/playserve.py` -> http://localhost:8123/ (fights saved to `.local/fights.jsonl`)
- Fight sims: `python tools/sim.py bully "cut the rope, then punch him" --stats 1,1,1 --log`
