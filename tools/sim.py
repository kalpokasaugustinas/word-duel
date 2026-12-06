# fight sims: win rate of typed tactics vs a foe at given stats, plus one sample fight log.
# a tactic is a script of single actions, one per turn, repeating: "cut the rope, punch him"
# usage: python tools/sim.py bully "cut the rope, then punch him" [--stats 1,1,1] [--log]
import functools
import http.server
import json
import socket
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    foe, tactics = args[0], args[1:]
    stats = [1, 1, 1]
    if "--stats" in sys.argv:
        stats = [int(x) for x in sys.argv[sys.argv.index("--stats") + 1].split(",")]
        tactics = [t for t in tactics if t != sys.argv[sys.argv.index("--stats") + 1]]
    show_log = "--log" in sys.argv

    # quiet static server on a free port
    class quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    js = """async ([foe, tactics, stats, showLog]) => {
      const { parseMove, splitMoves } = await import('/js/parser.js');
      const { resolveFight, winRate } = await import('/js/fight.js');
      const { foes } = await import('/js/foes.js');
      const st = { strength: stats[0], agility: stats[1], magic: stats[2] };
      return tactics.map((t) => {
        const moves = splitMoves(t).map((x) => parseMove(x, foes[foe]));
        const out = { tactic: t, ok: moves.every((m) => m.ok), problems: [].concat(...moves.map((m) => m.problems)),
          moves: moves.map((m) => `${m.action}->${m.target} ${m.skill} ${m.difficulty}`), win: winRate(moves, st, foes[foe], 500) };
        if (showLog) { const r = resolveFight(moves, st, foes[foe], 42); out.log = r.log.map((l) => `${l.turn} ${l.who}: ${l.text}`); out.reasons = r.reasons; }
        return out;
      });
    }"""
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.goto(f"http://127.0.0.1:{port}/tests/index.html")
        res = pg.evaluate(js, [foe, tactics, stats, show_log])
        b.close()
    srv.shutdown()
    for r in res:
        print(f"{r['win']*100:5.1f}%  {r['tactic']}  {r['moves']}{'' if r['ok'] else '  PROBLEMS: ' + str(r['problems'])}")
        for line in r.get("log", []):
            print("        " + line)
        if r.get("reasons"):
            print("        reasons:", r["reasons"])


if __name__ == "__main__":
    main()
