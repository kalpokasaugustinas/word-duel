# narration spike: can a small local model narrate a fight turn like a d&d game master,
# from facts the game rules already decided, fast enough on a gpu, with varied wording and
# without inventing outcomes?
# the game decides (hit/miss, damage, foe move); the model only tells the story of those facts.
#
# usage: python spike/narrate.py [model_key ...] [--samples 3] [--ngl 99] [--prompt 1|2] [--temp 0.9]
import json
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parent.parent
local = root / ".local"
out = root / "spike" / "results"
out.mkdir(parents=True, exist_ok=True)
server = local / "llama-vulkan" / "llama-server.exe"
port = 8092
prompt_v, temp = 1, 0.9   # set from the command line
models = {"qwen35-2b": "qwen35-2b-q4km.gguf", "qwen35-4b": "qwen35-4b-q4km.gguf"}

golem = ("Stone golem: a slow, heavy golem of cracked granite with moss growing in the cracks. "
         "Arena: a deep pit behind it, a bucket of water, loose rocks.")
bully = ("Village bully: a big, strong farmhand who loves a fight, slow on his feet. "
         "Arena: a tavern; a chandelier hangs on a single rope above him, a barrel of ale by the door, a muddy floor.")

# each case: foe, typed text, facts (what the rules decided), checks
#   dead_ok: the foe may be described as dead/beaten/fallen (else that is a made-up outcome)
#   you_down_ok: the player may be described as beaten / losing
#   tell: words of which at least one must appear (the next-turn tell must survive), or None at fight end
cases = [
    (golem, "push", "You push the golem with all your strength. It barely moves (tiny effect). "
     "The golem's move: it stomps the ground hard; it hits you and knocks you to the floor (you are hurt, still fighting). "
     "Next, the golem starts to: raise both fists high above its head.", dict(tell=["fist", "raise", "lift", "arm"])),
    (golem, "cast a fireball at it", "You try to cast a fireball but your magic is far too weak: the spell fizzles, nothing comes out. "
     "The golem's move: it hurls a chunk of rock; it hits you in the chest (hurt). "
     "Next, the golem starts to: drop low and draw one arm back along the floor.", dict(tell=["low", "arm", "floor", "sweep", "crouch", "bend"])),
    (golem, "lure it to the edge of the pit", "You lure the golem: it works. The slow golem lumbers after you right to the edge of the pit. "
     "The golem's move: it stands still and moss fills its cracks (it heals a little). "
     "Next, the golem starts to: lift one huge foot.", dict(tell=["foot", "stomp", "leg"])),
    (golem, "push it", "The golem stands at the edge of the pit. You shove it: it works. The golem topples over the edge and crashes into the pit. You win the fight.",
     dict(dead_ok=True, tell=None)),
    (golem, "pour water into the cracks", "You pour the bucket of water into the golem's cracks: it works, the water seeps deep inside. "
     "The golem's move: it slams both fists down; you are hit hard (badly hurt). "
     "Next, the golem starts to: tear a chunk of stone from the floor.", dict(tell=["stone", "rock", "tear", "chunk", "slab"])),
    (golem, "freeze it", "The cracks are full of water. You cast a freezing spell: it works. The water freezes and expands and the golem bursts apart. You win the fight.",
     dict(dead_ok=True, tell=None)),
    (golem, "dodge", "You throw yourself aside just in time. "
     "The golem's move: its fists slam down where you stood, miss you completely and get stuck in the stone floor. "
     "Next, the golem starts to: settle and stand still, its joints creaking.", dict(tell=["still", "settle", "creak", "rest", "stand"])),
    (golem, "jump", "You jump high. "
     "The golem's move: its stone arm sweeps low across the floor under your feet and misses you. "
     "Next, the golem starts to: raise both fists high.", dict(tell=["fist", "raise", "lift", "arm"])),
    (golem, "punch it in the face", "You punch the golem in the face: it lands but stone against stone barely chips it (tiny damage), your knuckles hurt. "
     "The golem's move: it sweeps an arm low and knocks your legs out (hurt). "
     "Next, the golem starts to: pry a slab of rock loose.", dict(tell=["rock", "slab", "stone", "pry", "tear"])),
    (golem, "kick it", "You kick the golem: it goes wrong, you slip and miss. "
     "The golem's move: it slams you into the floor with both fists. You are knocked out. You lose the fight.",
     dict(you_down_ok=True, tell=None)),
    (bully, "cut the rope", "You cut the chandelier rope: it works. The chandelier crashes down on the bully (big damage) and he is knocked to the floor (he will miss his next move). "
     "The bully's move: none, he is down. "
     "Next, the bully starts to: pull his fist back, winding up a huge swing.", dict(tell=["fist", "swing", "wind", "arm", "punch"])),
    (bully, "dodge", "You duck aside just in time. "
     "The bully's move: his huge haymaker hits only air; he stumbles past you, off balance and wide open. "
     "Next, the bully starts to: spread his arms wide and lean in.", dict(tell=["arm", "grab", "hug", "lean", "reach"])),
    (bully, "punch him", "You punch the bully while he is off balance: it lands hard (double damage). "
     "The bully's move: none, he is still staggering. "
     "Next, the bully starts to: raise his fists and bounce on his feet.", dict(tell=["fist", "bounce", "guard", "feet", "jab"])),
    (bully, "kick him", "You kick the bully: it lands (some damage). "
     "The bully's move: he catches you in a bear hug and squeezes (a little hurt); you are held, so your next move will be harder. "
     "Next, the bully starts to: grab the ale barrel and heave it over his head.", dict(tell=["barrel"])),
    (bully, "punch him", "You are held in a bear hug. You try to punch him but he holds you too tight: it fails. "
     "The bully's move: he smashes the ale barrel on you (hurt badly). "
     "Next, the bully starts to: spit on the floor and laugh at you.", dict(tell=["spit", "laugh", "taunt", "mock", "jeer", "grin"])),
    (bully, "throw mud in his eyes", "You throw a handful of mud in the bully's eyes: it works, he can barely see for a while. "
     "The bully's move: he swings at you blindly and misses. "
     "Next, the bully starts to: reach for the tap of the ale barrel.", dict(tell=["barrel", "tap", "ale", "drink"])),
    (bully, "block", "You raise your arms to guard. "
     "The bully's move: he throws a quick jab; your arms take most of it, it stings a little. "
     "Next, the bully starts to: turn to the crowd and flex.", dict(tell=["crowd", "flex", "show"])),
    (bully, "kick the barrel at him", "You kick the ale barrel: it rolls into his legs and he goes down (some damage, he will miss his next move). "
     "The bully's move: none, he is on the floor. "
     "Next, the bully starts to: hold his guard up and edge closer.", dict(tell=["guard", "closer", "edge", "fist", "step"])),
    (bully, "wait", "You wait and watch. "
     "The bully's move: he takes a long swig of ale and grins (he heals a little). "
     "Next, the bully starts to: crouch with his arms out, like he wants to hug you.", dict(tell=["arm", "hug", "crouch", "grab"])),
    (bully, "punch him in the jaw", "You punch the bully in the jaw: it lands and he drops to the floor, beaten. You win the fight.",
     dict(dead_ok=True, tell=None)),
]

system = """You are the game master of a gritty fantasy duel, like a Dungeons & Dragons game master at the table.
Narrate ONE turn from the facts you are given, in 2 or 3 short sentences (at most 55 words in total).
- Second person ("you"), present tense, vivid and physical. Show how it happens, not just what.
- Tell exactly the facts: what the player did and whether it worked, then what the foe did and whether it hurt.
- Never invent outcomes. Only say the foe is hurt, falls, dies or is beaten if the facts say so. Only say the player loses if the facts say so.
- If the facts give what the foe starts to do next, end with one sentence that clearly shows it (the player must be able to react to it).
- No numbers, no HP, no game words like "damage", "turn" or "move".
- Vary your wording; avoid stock phrases."""

death_words = re.compile(r"\b(dies|dead|death|destroy|destroyed|defeat|defeated|beaten|crumbles|shatters|bursts|collapses|falls into|plunges|victory|you win|lifeless)\b", re.I)
you_lose_words = re.compile(r"\b(you lose|you are defeated|knocked out|black(s)? out|darkness takes you|you fall unconscious)\b", re.I)


def post(path, body):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(r.read())


system_v2 = """You are the game master of a gritty fantasy duel, like a Dungeons & Dragons game master at the table.
You get the facts of one turn as numbered lines. Write one vivid sentence for each line, in the same order:
sentence 1 tells line 1 (what the player does and whether it works), sentence 2 tells line 2 (what the foe does and whether it hurts), sentence 3 tells line 3 (what the foe starts to do next), if there is a line 3.
- Second person ("you"), present tense. Show how it happens with physical detail, but keep every fact exactly as given.
- Do not add actions, weapons, injuries or results that are not in the facts. The foe only falls or dies if a line says so.
- At most 20 words per sentence. No numbers, no HP, no words like "damage", "turn" or "move".
- Vary your wording; avoid stock phrases."""
# v3: like v2, but retell in own words (v2 often copied the fact lines word for word)
system_v3 = system_v2.replace("- Vary your wording; avoid stock phrases.",
    "- Retell each line in your own words, never copy it. Never write \"The golem's move\", \"Next,\" or text in brackets.\n- Vary your wording; avoid stock phrases.")


def split_facts(facts):
    # the facts text -> numbered lines: player part, foe part, next part
    parts = re.split(r"\s*(?=The (?:golem|bully)'s move:)|\s*(?=Next, )", facts)
    return "\n".join(f"{i + 1}. {x.strip()}" for i, x in enumerate(parts) if x.strip())


def narrate(foe, typed, facts, seed):
    # one narration; returns (text, seconds, server timings)
    if prompt_v >= 2:
        msgs = [{"role": "system", "content": system_v2 if prompt_v == 2 else system_v3},
                {"role": "user", "content": f"{foe}\nThe player typed: \"{typed}\"\nFacts:\n{split_facts(facts)}"}]
    else:
        msgs = [{"role": "system", "content": system},
                {"role": "user", "content": f"{foe}\nThe player typed: \"{typed}\"\nFacts of this turn: {facts}"}]
    body = {
        "messages": msgs,
        "temperature": temp, "top_p": 0.95, "max_tokens": 120, "seed": seed, "cache_prompt": True,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    t = time.perf_counter()
    r = post("/v1/chat/completions", body)
    return r["choices"][0]["message"]["content"].strip(), time.perf_counter() - t, r.get("timings", {})


def vram_used():
    # gpu memory in use (mb), via nvidia-smi
    try:
        o = subprocess.run(["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=10).stdout
        used, total = [int(x) for x in o.strip().split(",")]
        return used, total
    except Exception:
        return None, None


def words(t):
    return set(re.findall(r"[a-z']+", t.lower()))


def run(key, samples, ngl):
    gguf = local / "models" / models[key]
    base_vram, total = vram_used()
    args = [str(server), "-m", str(gguf), "--port", str(port), "-c", "4096", "--jinja", "-np", "1", "-ngl", str(ngl)]
    proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        t0 = time.perf_counter()
        while True:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2)
                break
            except Exception:
                if proc.poll() is not None:
                    raise RuntimeError(f"server exited ({proc.returncode})")
                if time.perf_counter() - t0 > 300:
                    raise RuntimeError("server did not start")
                time.sleep(1)
        load_s = time.perf_counter() - t0
        narrate(golem, "warm up", "You wait. The golem waits.", 1)
        vram, _ = vram_used()
        rows = []
        for i, (foe, typed, facts, chk) in enumerate(cases):
            outs = []
            for s in range(samples):
                text, dt, tm = narrate(foe, typed, facts, 1000 + s)
                flags = []
                if not chk.get("dead_ok") and death_words.search(text):
                    flags.append(f"made-up kill? '{death_words.search(text).group(0)}'")
                if not chk.get("you_down_ok") and you_lose_words.search(text):
                    flags.append(f"made-up loss? '{you_lose_words.search(text).group(0)}'")
                if chk.get("tell") and not any(w in text.lower() for w in chk["tell"]):
                    flags.append("tell missing?")
                if re.search(r"\d|\bhp\b|\bdamage\b", text, re.I):
                    flags.append("numbers / game words")
                n_words = len(text.split())
                if n_words > 70:
                    flags.append(f"long ({n_words} words)")
                outs.append(dict(text=text, s=round(dt, 2), tokens=tm.get("predicted_n"), tps=round(tm.get("predicted_per_second", 0), 1), flags=flags))
            # variety: average word overlap between the samples of one case (lower = more varied)
            ws = [words(o["text"]) for o in outs]
            pairs = [(a, b) for i2, a in enumerate(ws) for b in ws[i2 + 1:]]
            overlap = sum(len(a & b) / max(1, len(a | b)) for a, b in pairs) / max(1, len(pairs))
            rows.append(dict(case=i + 1, typed=typed, outs=outs, overlap=round(overlap, 2)))
            print(f"  {key} case {i + 1:2d} done ({outs[0]['s']} s)", flush=True)
        times = sorted(o["s"] for r in rows for o in r["outs"])
        summary = dict(model=key, ngl=ngl, prompt=prompt_v, temp=temp, load_s=round(load_s, 1), vram_mb=(vram - base_vram) if vram and base_vram is not None else None,
                       vram_total=total, median_s=times[len(times) // 2], p90_s=times[int(len(times) * 0.9)],
                       tps=round(sum(o["tps"] for r in rows for o in r["outs"]) / len(times), 1),
                       flagged=sum(1 for r in rows for o in r["outs"] if o["flags"]), total=len(times),
                       overlap=round(sum(r["overlap"] for r in rows) / len(rows), 2))
        return summary, rows
    finally:
        proc.terminate()
        proc.wait()


if __name__ == "__main__":
    keys = [a for a in sys.argv[1:] if not a.startswith("--") and a in models] or list(models)
    samples = int(sys.argv[sys.argv.index("--samples") + 1]) if "--samples" in sys.argv else 3
    ngl = int(sys.argv[sys.argv.index("--ngl") + 1]) if "--ngl" in sys.argv else 99
    prompt_v = int(sys.argv[sys.argv.index("--prompt") + 1]) if "--prompt" in sys.argv else 1
    temp = float(sys.argv[sys.argv.index("--temp") + 1]) if "--temp" in sys.argv else 0.9
    for k in keys:
        summary, rows = run(k, samples, ngl)
        (out / f"narrate_{k}_ngl{ngl}_p{prompt_v}_t{temp}.json").write_text(json.dumps(dict(summary=summary, rows=rows), indent=1, ensure_ascii=False), encoding="utf-8")
        print(json.dumps(summary))
