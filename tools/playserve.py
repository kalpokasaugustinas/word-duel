# local play server: serves the game with no-cache headers and saves every fight the game
# posts to /log as one json line in .local/fights.jsonl (gitignored), so claude can read
# exactly what was typed, how it was read and the whole fight log.
# it also starts the game master: llama-server with qwen3.5 4b (from .local/), and passes /llm/* to it,
# so the game can narrate each turn. without the model files the game falls back to plain rules text.
# usage: python tools/playserve.py [port] [--no-llm] [--ngl N]   (default port 8123, ngl picked from gpu memory)
import atexit
import json
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parent.parent
log_file = root / '.local' / 'fights.jsonl'
llm_server = root / '.local' / 'llama-vulkan' / 'llama-server.exe'
llm_model = root / '.local' / 'models' / 'qwen35-4b-q4km.gguf'
llm_port = 8091
llm_url = None   # set when the model server runs (tests point it at a fake server)


class handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        # serve files from the repo root, whatever the current folder is
        super().__init__(*args, directory=str(root), **kwargs)

    def end_headers(self):
        # no caching, so a new build shows on a plain reload
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.path.startswith('/llm/'):
            self.proxy()
        else:
            super().do_GET()

    def proxy(self):
        # pass /llm/<path> to the model server and stream the answer back as it comes (narration streams)
        if not llm_url:
            # no model: say so plainly (a 404 would show as an error in the browser console)
            data = b'{"status":"off"}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        size = int(self.headers.get('Content-Length', 0) or 0)
        if size > 200_000:
            self.send_error(413)   # too big: never forward a cut-off body
            return
        body = self.rfile.read(size) if size else None
        req = urllib.request.Request(llm_url + self.path[4:], data=body, method=self.command,
                                     headers={'Content-Type': self.headers.get('Content-Type', 'application/json')})
        try:
            r = urllib.request.urlopen(req, timeout=120)
        except urllib.error.HTTPError as e:
            r = e   # e.g. 503 while the model loads: pass the status on
        except OSError:
            self.send_error(502, 'model server not reachable')
            return
        self.send_response(r.status if hasattr(r, 'status') else r.code)
        self.send_header('Content-Type', r.headers.get('Content-Type', 'application/json'))
        self.end_headers()
        try:
            while True:
                chunk = r.read1(4096) if hasattr(r, 'read1') else r.read(4096)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()
        except OSError:
            pass   # the page stopped reading (a narration was dropped)
        finally:
            r.close()

    def do_POST(self):
        if self.path.startswith('/llm/'):
            self.proxy()
            return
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
        if 'POST /log' in str(args[0] if args else ''):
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


def gpu_layers():
    # how many model layers go on the gpu: all of them with 4+ gb, else 28 (fits a 3 gb card)
    try:
        o = subprocess.run(['nvidia-smi', '--query-gpu=memory.total', '--format=csv,noheader,nounits'],
                           capture_output=True, text=True, timeout=10).stdout
        return 99 if int(o.strip().splitlines()[0]) >= 4500 else 28
    except Exception:
        return 99


def start_llm(ngl):
    # start llama-server with the 4b model in the background; it is stopped when this script ends
    global llm_url
    if not (llm_server.exists() and llm_model.exists()):
        print(f'narrator: off (missing {llm_server.name if not llm_server.exists() else llm_model.name})')
        return
    args = [str(llm_server), '-m', str(llm_model), '--port', str(llm_port), '--host', '127.0.0.1',
            '-c', '4096', '--jinja', '-np', '1', '-ngl', str(ngl)]
    proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    atexit.register(proc.terminate)
    llm_url = f'http://127.0.0.1:{llm_port}'
    print(f'narrator: qwen3.5 4b, {ngl} gpu layers, loading in the background ({llm_url})')


if __name__ == '__main__':
    # the port is the first bare number that is not the value of --ngl
    argv = sys.argv[1:]
    pos = [a for i, a in enumerate(argv) if a.isdigit() and (i == 0 or argv[i - 1] != '--ngl')]
    port = int(pos[0]) if pos else 8123
    if '--no-llm' not in sys.argv:
        i = sys.argv.index('--ngl') + 1 if '--ngl' in sys.argv else 0
        ngl = int(sys.argv[i]) if i and i < len(sys.argv) and sys.argv[i].isdigit() else gpu_layers()
        start_llm(ngl)
    print(f'pc:    http://localhost:{port}/')
    print(f'phone: http://{lan_ip()}:{port}/')
    print(f'log:   {log_file}')
    ThreadingHTTPServer(('0.0.0.0', port), handler).serve_forever()
