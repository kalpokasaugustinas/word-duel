# v3 idea: the model only extracts plain english words (actions, things, how), and the game
# maps them to concept tags, skill and effort with fixed word lists. this keeps the rules
# deterministic and puts the model on the job it is good at: fixing typos, translating,
# picking out the verb and object.
# note: written by claude next to the test sentences, so it is biased toward them.

# word -> concept tags (matched on word stems, so "throwing", "threw" also hit "throw")
words = {
    # physical actions
    "throw": ["throw"], "threw": ["throw"], "toss": ["throw"], "hurl": ["throw"], "fling": ["throw"], "juggl": ["throw"],
    "hit": ["hit"], "punch": ["hit"], "smash": ["hit", "crush"], "strike": ["hit"], "spar": ["hit"], "bash": ["hit"], "slap": ["hit"],
    "kick": ["kick"], "cut": ["cut"], "chop": ["cut"], "slash": ["cut"], "slice": ["cut"], "stab": ["stab"], "pierce": ["stab"],
    "crush": ["crush"], "grab": ["grab"], "twist": ["grab"], "hold": ["lift"], "tie": ["trap"], "net": ["trap"],
    "push": ["push"], "shove": ["push"], "pull": ["pull"], "lift": ["lift"], "carry": ["carry"], "climb": ["climb"],
    "run": ["run"], "sprint": ["run"], "jog": ["run"], "jump": ["jump"], "leap": ["jump"], "dodge": ["dodge"], "evade": ["dodge"],
    "block": ["block"], "parry": ["block"], "hide": ["hide"], "wait": ["wait"], "sneak": ["sneak"], "trip": ["trip"],
    "slip": ["trip"], "trap": ["trap"], "scare": ["scare"], "shout": ["sound", "scare"], "scream": ["sound", "scare"],
    "distract": ["distract"], "balanc": ["balance"],
    # magic actions
    "cast": ["cast"], "summon": ["summon"], "conjure": ["summon"], "focus": ["focus"], "stare": ["focus"], "concentrat": ["focus"],
    "meditat": ["meditate"], "chant": ["chant"], "recite": ["chant"], "sing": ["sound"], "lullaby": ["sound"], "song": ["sound"],
    "heal": ["heal"], "shield": ["shield"], "wall": ["shield"], "freez": ["cold"], "zap": ["lightning"], "shine": ["light"],
    "read": ["focus"], "spell": ["cast"],
    # elements and things
    "fire": ["fire"], "flame": ["fire"], "candle": ["fire"], "spark": ["fire"], "burn": ["fire"], "fuego": ["fire"], "torch": ["fire"],
    "water": ["water"], "waterfall": ["water"], "rain": ["water"], "pour": ["water"], "puddle": ["water"],
    "ice": ["cold"], "icy": ["cold"], "frost": ["cold"], "cold": ["cold"], "snow": ["cold"],
    "lightning": ["lightning"], "thunder": ["lightning"], "wind": ["wind"], "gust": ["wind"],
    "light": ["light"], "sun": ["light"], "stone": ["earth"], "earth": ["earth"], "mud": ["earth"],
    "poison": ["poison"], "venom": ["poison"], "salt": ["salt"], "dark": ["dark"], "shadow": ["dark"],
}

# concept -> skill it trains / uses
skill_of = {
    **{c: "strength" for c in ["hit", "crush", "cut", "stab", "grab", "push", "pull", "lift", "carry", "block", "throw", "kick"]},
    **{c: "agility" for c in ["run", "jump", "dodge", "climb", "hide", "sneak", "trip", "balance"]},
    **{c: "magic" for c in ["cast", "summon", "focus", "meditate", "chant", "heal", "shield", "fire", "water", "cold",
                            "lightning", "wind", "light", "earth", "dark", "salt", "sound"]},
}
# verbs that just "apply" a thing: the skill comes from the thing, not the verb
generic_verbs = {"pour", "make", "draw", "raise", "light", "use", "set", "put", "create", "turn", "do", "try"}
# verbs that are physical even with an element thing (carry water = strength, not magic)
physical_first = {"throw", "carry", "lift", "hit", "kick", "push", "pull", "hold", "run", "climb", "chop", "cut", "stab", "grab", "tie", "juggle"}

# how-words -> effort change
effort_words = {
    "gentl": -1, "slow": -1, "soft": -1, "tiny": -1, "small": -1, "pebble": -1, "careful": -1,
    "fast": 1, "hard": 1, "heavy": 1, "big": 1, "boulder": 1, "long": 1, "blindfold": 1, "one leg": 1,
    "all morning": 1, "until": 1, "as fast as": 1, "as hard as": 1, "as long as": 1, "with all": 1, "max": 1,
}


def concepts_of(word):
    # all concept tags whose key is a prefix of (or equal to) the word
    w = word.lower().strip()
    out = []
    for k, cs in words.items():
        if w.startswith(k) or k == w:
            out += cs
    return out


def interpret(got):
    # turn the model's extracted words into concepts, skill and effort with fixed rules
    actions = [a.lower() for a in got.get("actions", [])]
    things = [t.lower() for t in got.get("things", [])]
    how = " ".join(got.get("how", [])).lower() + " " + " ".join(things)
    tags = []
    for w in actions + things:
        for piece in w.split():
            for c in concepts_of(piece):
                if c not in tags:
                    tags.append(c)
    # skill: first action decides, unless it is a generic verb; then the things decide
    skill = "none"
    first = actions[0].split()[0] if actions else ""
    if first and first not in generic_verbs:
        cs = concepts_of(first)
        if cs:
            skill = skill_of.get(cs[0], "none")
        if first in physical_first and skill == "none":
            skill = "strength"
    if skill == "none":
        for c in tags:
            if c in skill_of:
                skill = skill_of[c]
                break
    effort = max(-2, min(2, sum(v for k, v in effort_words.items() if k in how)))
    return tags, skill, effort
