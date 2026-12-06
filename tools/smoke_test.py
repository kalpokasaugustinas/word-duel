# smoke test: loads the game at pc (1280x720) and phone (390x844) size, drives the real ui
# (type a tactic, check the reading, fight, skip the log), checks errors, saves screenshots.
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
            # unknown word blocks the fight button
            pg.fill("#tactic", "drench him with a trebuchet")
            check(pg.is_disabled("#fight"), f"{name}: unknown word disables fight", fails)
            check("trebuchet" in pg.inner_text("#reading"), f"{name}: unknown word is shown", fails)
            # bully: the clue solution is read and confirmable
            pg.click("[data-foe=bully]")
            pg.fill("#tactic", "cut the rope, then punch him")
            check(not pg.is_disabled("#fight"), f"{name}: valid tactic enables fight", fails)
            check("Cut" in pg.inner_text("#reading") and "rope" in pg.inner_text("#reading"), f"{name}: reading shows cut -> rope", fails)
            pg.screenshot(path=str(out / f"{name}_reading.png"))
            day = pg.evaluate("window.__wordduel.state.day")
            pg.click("#fight")
            pg.wait_for_selector("#skip:not([hidden])")
            pg.click("#skip")
            pg.wait_for_selector("#result:not([hidden])")
            check(pg.evaluate("window.__wordduel.state.day") == day + 1, f"{name}: fight moves to the next day", fails)
            check(pg.locator("#log div").count() > 2, f"{name}: fight log has lines", fails)
            check("Fight #1" in pg.inner_text("#result"), f"{name}: result shows the fight counter", fails)
            check("#1" in pg.inner_text("#history"), f"{name}: history shows the fight counter", fails)
            check("Typed: \"cut the rope" in pg.evaluate("window.__wordduel.fightsText()"), f"{name}: copy text has the fight", fails)
            pg.wait_for_timeout(300)
            lines = playserve.log_file.read_text(encoding="utf-8").splitlines() if playserve.log_file.exists() else []
            check(any('"type": "fight"' in l and "cut the rope" in l for l in lines), f"{name}: fight record saved to the log file", fails)
            pg.screenshot(path=str(out / f"{name}_fight.png"), full_page=True)
            pg.close()
        b.close()
    srv.shutdown()
    for e in errors:
        print("ERROR", e)
    print(f"screenshots: {out}")
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
