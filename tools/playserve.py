# local play server: serves the game with no-cache headers and saves every fight the game
# posts to /log as one json line in .local/fights.jsonl (gitignored), so claude can read
# exactly what was typed, how it was read and the whole fight log.
# usage: python tools/playserve.py [port]   (default 8123)
import json
import socket
import sys
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parent.parent
log_file = root / '.local' / 'fights.jsonl'


class handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        # serve files from the repo root, whatever the current folder is
        super().__init__(*args, directory=str(root), **kwargs)

    def end_headers(self):
        # no caching, so a new build shows on a plain reload
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        if self.path != '/log':
            self.send_error(404)
            return
        size = min(int(self.headers.get('Content-Length', 0)), 200_000)  # cap body size
        body = self.rfile.read(size)
        try:
            record = json.loads(body)
        except ValueError:
            self.send_error(400)
            return
        record['saved'] = datetime.now().isoformat(timespec='seconds')
        log_file.parent.mkdir(exist_ok=True)
        with log_file.open('a', encoding='utf-8') as f:
            f.write(json.dumps(record, ensure_ascii=False) + '\n')
        self.send_response(204)
        self.end_headers()

    def log_message(self, fmt, *args):
        # only print fight posts, not every file request
        if 'POST' in (args[0] if args else ''):
            super().log_message(fmt, *args)


def lan_ip():
    # the pc's lan address (no traffic is sent, connect on udp only picks a route)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    print(f'pc:    http://localhost:{port}/')
    print(f'phone: http://{lan_ip()}:{port}/')
    print(f'log:   {log_file}')
    ThreadingHTTPServer(('0.0.0.0', port), handler).serve_forever()
