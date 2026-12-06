# smoke test: loads the game at pc (1280x720) and phone (390x844) size, drives the real ui
# (start a fight, type one action per turn, check the reading and the log), checks errors, saves screenshots.
# usage: python tools/smoke_test.py [screenshot folder]
import http.server
import socket
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "dist" / "shots"
out.mkdir(parents=True, exist_ok=True)


sys.path.insert(0, str(root / "tools"))
import playserve  # noqa: e402  (same handler the player uses, so /log posts are tested too)

playserve.log_file = out / "fights_test.jsonl"


def serve():
    # quiet play server on a free port; fight records go to a test log in the screenshot folder
    if playserve.log_file.exists():
        playserve.log_file.unlink()

    class quiet(playserve.handler):
        def log_message(self, *a):
            pass
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), quiet)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def fake_llm():
    # stand-in for llama-server: /health is ok, chat answers stream as server-sent events.
    # a turn typed "wait" gets a bad narration (a made-up death) that the game must drop.
    import json as _json

    class fake(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"status":"ok"}')

        def do_POST(self):
            body = _json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            user = body['messages'][-1]['content']
            text = 'The bully dies on the spot.' if 'typed: "wait"' in user else 'You swing hard and catch the bully on the chin. He roars and shoves you back across the mud.'
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            try:
                self.stream(text)
            except OSError:
                pass   # the game stopped reading early (it has all its sentences)

        def stream(self, text):
            for w in text.split(' '):
                chunk = {'choices': [{'delta': {'content': w + ' '}}]}
                self.wfile.write(f'data: {_json.dumps(chunk)}\n\n'.encode())
                self.wfile.flush()
            self.wfile.write(b'data: [DONE]\n\n')

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def check(cond, msg, fails):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def main():
    srv, port = serve()
    fails, errors = [], []
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, size in {"pc": (1280, 720), "phone": (390, 844)}.items():
            pg = b.new_page(viewport={"width": size[0], "height": size[1]})
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            pg.goto(f"http://127.0.0.1:{port}/index.html")
            pg.evaluate("localStorage.clear()")
            pg.reload()
            pg.wait_for_function("window.__wordduel")
            # bully: start a fight, the first tell shows, typing is enabled
            pg.click("[data-foe=bully]")
            pg.click("#start")
            check(pg.locator("#log .tell").count() == 1, f"{name}: first foe tell is shown", fails)
            check(not pg.is_visible("#start"), f"{name}: start button hidden during the fight", fails)
            # unknown word and two actions block the turn
            pg.fill("#tactic", "drench him with a trebuchet")
            check(pg.is_disabled("#act"), f"{name}: unknown word disables the turn", fails)
            check("trebuchet" in pg.inner_text("#reading"), f"{name}: unknown word is shown", fails)
            pg.fill("#tactic", "cut the rope and punch him")
            check(pg.is_disabled("#act") and "One action per turn" in pg.inner_text("#reading"), f"{name}: two actions are blocked", fails)
            # one action: read, confirmed with enter, a turn happens
            pg.fill("#tactic", "cut the rope")
            check(not pg.is_disabled("#act"), f"{name}: one valid action enables the turn", fails)
            check("Cut" in pg.inner_text("#reading") and "rope" in pg.inner_text("#reading"), f"{name}: reading shows cut -> rope", fails)
            pg.screenshot(path=str(out / f"{name}_reading.png"))
            day = pg.evaluate("window.__wordduel.state.day")
            pg.press("#tactic", "Enter")
            check(pg.locator("#log .turn").count() == 1, f"{name}: turn 1 is logged", fails)
            check("Turn 2/" in pg.inner_text("#status"), f"{name}: status moves to turn 2", fails)
            # punch until the fight ends (max 15 turns)
            for _ in range(20):
                if pg.is_visible("#result"):
                    break
                pg.fill("#tactic", "punch him")
                pg.press("#tactic", "Enter")
            check(pg.is_visible("#result"), f"{name}: fight ends with a result", fails)
            check(pg.evaluate("window.__wordduel.state.day") == day + 1, f"{name}: fight moves to the next day", fails)
            check(pg.locator("#log .tell").count() >= 2, f"{name}: several tells shown", fails)
            check("Fight #1" in pg.inner_text("#result"), f"{name}: result shows the fight counter", fails)
            check("#1" in pg.inner_text("#history"), f"{name}: history shows the fight counter", fails)
            check('typed "cut the rope"' in pg.evaluate("window.__wordduel.fightsText()"), f"{name}: copy text has the turns", fails)
            pg.wait_for_timeout(300)
            lines = playserve.log_file.read_text(encoding="utf-8").splitlines() if playserve.log_file.exists() else []
            check(any('"type": "fight"' in l and '"typed": "cut the rope"' in l and '"tell"' in l for l in lines), f"{name}: fight record with turns saved to the log file", fails)
            pg.screenshot(path=str(out / f"{name}_fight.png"), full_page=True)
            # leaving mid-fight (reload) counts as a loss and costs the day
            day = pg.evaluate("window.__wordduel.state.day")
            pg.click("#start")
            pg.reload()
            pg.wait_for_function("window.__wordduel")
            check(pg.evaluate("window.__wordduel.state.day") == day + 1, f"{name}: reload mid-fight costs the day", fails)
            check("left mid-fight" in pg.inner_text("#history"), f"{name}: history shows the left fight", fails)
            pg.close()
        # game master narration through the play server's /llm proxy, with a fake model
        fsrv, fport = fake_llm()
        playserve.llm_url = f"http://127.0.0.1:{fport}"
        pg = b.new_page(viewport={"width": 1280, "height": 720})
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.goto(f"http://127.0.0.1:{port}/index.html")
        pg.evaluate("localStorage.clear()")
        pg.reload()
        try:
            pg.wait_for_function("window.__wordduel && window.__wordduel.narrator.status === 'on'", timeout=8000)
        except Exception:
            print("narrator status:", pg.evaluate("window.__wordduel && window.__wordduel.narrator.status"), pg.evaluate("location.href"))
            raise
        check("on" in pg.inner_text("#narrator"), "narrator: badge shows on", fails)
        pg.click("[data-foe=bully]")
        pg.click("#start")
        pg.fill("#tactic", "punch him")
        pg.press("#tactic", "Enter")
        pg.wait_for_function("!window.__wordduel.narrating")
        check("catch the bully on the chin" in pg.inner_text("#log .gm"), "narrator: the turn is told by the game master", fails)
        check(pg.locator("#log .rules").count() >= 1, "narrator: rules lines stay below, small", fails)
        if not pg.is_visible("#result"):
            pg.fill("#tactic", "wait")
            pg.press("#tactic", "Enter")
            pg.wait_for_function("!window.__wordduel.narrating")
            check(pg.locator("#log .gm").count() == 1 and "dies" not in pg.inner_text("#log"), "narrator: a made-up death is dropped", fails)
            check(pg.locator("#log .turn").count() == 2, "narrator: dropped turn still logged", fails)
            rec = pg.evaluate("window.__wordduel.fightsText()")
        pg.screenshot(path=str(out / "pc_narrator.png"), full_page=True)
        pg.click("#giveup")
        txt = pg.evaluate("window.__wordduel.fightsText()")
        check("gm (" in txt and "gm dropped (made-up win" in txt, "narrator: copy text has the narration and the dropped one", fails)
        pg.close()
        fsrv.shutdown()
        b.close()
    srv.shutdown()
    for e in errors:
        print("ERROR", e)
    print(f"screenshots: {out}")
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
