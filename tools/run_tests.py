# runs all headless tests: serves the repo on a free port, opens tests/index.html in chrome
# (playwright), prints pass/fail per test, exits 1 if any test fails.
# usage: python tools/run_tests.py
import functools
import http.server
import socket
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent


def free_port():
    # ask the os for an unused port
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def serve(port):
    # quiet static file server for the repo folder
    class quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    handler = functools.partial(quiet, directory=str(root))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    port = free_port()
    srv = serve(port)
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(f"http://127.0.0.1:{port}/tests/index.html")
        pg.wait_for_function("window.__results", timeout=60000)
        results = pg.evaluate("window.__results")
        b.close()
    srv.shutdown()
    failed = 0
    for r in results:
        print(("PASS " if r["pass"] else "FAIL ") + r["name"] + ("" if r["pass"] else f"\n     {r.get('error')}"))
        failed += not r["pass"]
    for e in errors:
        print("PAGE ERROR", e)
    print(f"\n{len(results) - failed}/{len(results)} passed")
    sys.exit(1 if failed or errors else 0)


if __name__ == "__main__":
    main()
