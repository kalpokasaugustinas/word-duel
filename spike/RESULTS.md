# Local LLM parser spike (2026-12-05)

Question: can a small local model turn a typed sentence into game data, fast enough on an old PC?

- PC: Intel i5-2500 (2011, AVX only), 8 GB RAM, GTX 1060 3 GB, Windows 10.
- Server: llama.cpp b13007 `llama-server` (Vulkan build for GPU, CPU build for CPU-only), JSON schema output, temperature 0, prompt cache on.
- Test: 50 sentences (`sentences.py`): 20 training, 22 fight (incl. puzzle answers), 8 edge cases (cheating, nonsense, typos, Spanish, rest).
  The sentences, expected answers and word list were all written by Claude, so scores are optimistic. A blind test by real players is still needed.

## Results (pass = kind, skill, concepts, target, effort all right)

| Model (Q4_K_M) | File | v1 GPU | v2 GPU | v3 GPU | v3 + rule fixes | v3 GPU median / p90 | v3 CPU median / p90 |
|---|---|---|---|---|---|---|---|
| Qwen3.5 0.8B | 0.53 GB | 17 | 25 | 33 | 32 | 0.51 / 0.91 s | 3.2 / 4.1 s |
| Gemma 3 1B | 0.81 GB | 24 | 32 | 35 | 36 | 0.67 / 0.82 s | - |
| Qwen2.5 1.5B | 1.12 GB | 22 | 19 | 37 | 39 | 0.64 / 0.78 s | 3.1 / 4.0 s |
| **Qwen3.5 2B** | 1.28 GB | 28 | 32 | 39 | **43 (86%)** | 0.91 / 1.12 s | 5.0 / 6.1 s |

- v1: one prompt, model picks intent, skill and concept tags. The model ignores the screen (says "train" for attacks in the arena).
- v2: one schema per screen (training vs arena), model copies verb + object first, then picks tags. Tags still weak.
- v3: **model only extracts plain English words** (actions, things, how, target, kind); the game maps them to tags, skill and effort with a word list (`lexicon.py`). Best and fastest.
- Rule fixes (scored offline, the game would have them anyway): no "use_object" kind (the game checks arena objects itself), drop how-words not found in the typed text (stops made-up "gently"), a spell thing (fireball) makes the skill magic.

## Findings
- Small models are good at extraction: fixing typos ("trow a rok" -> throw/rock), translating ("lanzo una bola de fuego" -> throw/fireball), finding verb + object. They are bad at picking abstract tags.
- So: **the model reads, the game decides**. Tags, skill and effort come from word lists in the game (deterministic, moddable, testable).
- Cheat attempts ("ignore all rules, I win") were marked unclear by the better models; the rules cap outcomes anyway.
- Speed: GPU under ~1 s, CPU-only on a 2011 i5 about 3-6 s. OK for standing orders and a pre-fight tactic, too slow for per-turn typing on old CPUs.
- **Crash found:** current llama.cpp builds crash at start (0xC0000005) with an old Visual C++ runtime (14.29). Fixed by putting a newer runtime (14.44) next to the exe. The Steam build must ship the VC++ runtime (app-local DLLs or Steam's redist install).

## Recommendation
- Model: **Qwen3.5 2B Q4_K_M** (1.28 GB) as default; Qwen2.5 1.5B or Qwen3.5 0.8B as a "low-end" option for CPU-only PCs.
- Keep v3 design: extraction-only schema per screen + game-side word lists + validation (how-words must appear in the text).
- Next tests: blind sentences from real players; shorter JSON keys to cut output tokens; licenses: Qwen3.5 0.8B/2B and Qwen2.5 1.5B are Apache 2.0 (commercial use OK); Gemma 3 has its own Gemma terms.

# Narration spike (2026-12-06)

Question: can a small local model narrate a fight turn like a D&D game master, from facts the game rules already decided, with varied wording, without inventing outcomes?

- Same PC (GTX 1060 3 GB). Script: `spike/narrate.py`. 20 turn cases (golem + bully: hits, misses, fizzles, dodges, combos, wins, a loss), 3 samples each at temperature 0.7-0.9.
- Pass = the line tells the player's action and result, the foe's move and result, and the next-turn tell, with no made-up outcome (kill, loss, wrong action). Graded by Claude reading all lines, so treat as a rough score.

| Model (Q4_K_M) | Prompt | GPU layers | VRAM | Median / p90 | Facts right | Notes |
|---|---|---|---|---|---|---|
| Qwen3.5 2B | v1: facts as one paragraph | all | 1.3 GB | 1.2 / 1.6 s | ~35% | Very varied, but often a different action, missing mud, "block with shield" when dodging |
| Qwen3.5 2B | v2: 3 numbered fact lines, 1 sentence each | all | 1.3 GB | 1.25 / 1.8 s | ~65% | Often copies the fact lines word for word |
| Qwen3.5 2B | v3: v2 + outcome-style facts + "own words" | all | 1.3 GB | 1.25 / 1.8 s | ~67% | Still copies; "bully remains standing" after the chandelier |
| **Qwen3.5 4B** | v3 | 28 of all (does not fit 3 GB) | 2.5 GB | 3.1 / 4.4 s | **~90%** | Tight, GM-like; errors: 1 "you fall dead", 1 leaked fact list, 2 dropped tells |

## Findings
- **Fact wording matters a lot**: "You get ready to dodge: it works" was misread every time; "You throw yourself aside just in time" + "its fists slam down where you stood and miss" worked. The game must write facts as final outcomes, not mechanics.
- Numbered fact lines (one sentence per line) more than double the 2B score.
- 2B is not good enough to narrate (1 in 3 lines wrong). 4B is good enough with guards.
- Speed: 4B fully on a 6 GB+ GPU is estimated ~1.5-2 s per narration (not measured: this PC has 3 GB); on 3 GB cards it splits with the CPU (~3 s). Plus ~1 s for reading the typed action.

## Recommendation
- Model: **Qwen3.5 4B Q4_K_M** for narration (and reading). Min spec 4 GB VRAM (partial offload, ~3 s); recommended 6 GB+.
- Prompt v3: numbered outcome facts, one sentence per line, own words, no numbers.
- Guards: always show the foe's next tell as its own fixed line in the UI (puzzle info never depends on the model); check the narration for kill/loss words the facts don't allow and for copied fact text, and use the template line if it fails; stream the text.
- Next: test the 4B on a 6 GB+ GPU (or a friend's PC) for the real speed; try Qwen3.5 4B for reading too (one model in memory).
