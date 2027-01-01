"""Headless native helper, loopback only. No arbitrary file, URL or command interface."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import os
import secrets
import sys
import threading

sys.dont_write_bytecode = True
import runner
from version import PRIMARY, View, atomic, encode, public_file, physical_stage


class Checks:
    def __init__(self, run=runner.cycle):
        self.run = run
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.lock = threading.Lock()
        self.jobs, self.waiting = {}, {}

    def request(self, root):
        # A reload during an active pass gets a successor pass. A queued
        # pass has contacted no source yet, so simultaneous requests can share it.
        with self.lock:
            if root in self.waiting:
                return self.jobs[(root, self.waiting[root])]
            token = secrets.token_hex(12)
            active = View(root).meta['id']
            state = dict(run=token, schema=1, base=active, active=active, rows={}, complete=False)
            self.waiting[root] = token
            self.jobs[root, token] = state
            self.pool.submit(self.start, root, token)
            return state

    def start(self, root, token):
        def publish(state):
            with self.lock:
                self.jobs[root, token] = dict(state, run=token)
        with self.lock:
            del self.waiting[root]
        try:
            result = self.run(root, progress=publish)
            publish(result)
            atomic(root / 'mapfresh/status.json', encode(result).encode())
        except Exception as e:
            publish(dict(failure=runner.short(e), complete=True))
        with self.lock:
            done = [k for k, v in self.jobs.items() if v.get('complete')]
            for k in done[:-24]:
                self.jobs.pop(k, None)


def settings_for_checkout():
    # Public copies ship a null placeholder, never a shared loopback secret.
    directory = physical_stage(PRIMARY / 'mapfresh')
    cfg = directory / 'local.js'
    if os.path.lexists(cfg):
        text = public_file('mapfresh/local.js').read_text('ascii').strip()
        if text != 'window.NMFreshLocal=null;':
            return json.loads(text.split('=', 1)[1].strip().rstrip(';'))
    settings = {'port': 49374, 'key': secrets.token_hex(32)}
    atomic(cfg, ('window.NMFreshLocal=' + encode(settings) + ';\n').encode('ascii'))
    return settings


def serve(run=runner.cycle):
    settings = settings_for_checkout()
    port, expected = settings['port'], settings['key']
    if type(port) is not int or not 1024 <= port <= 65535 or not re.fullmatch('[a-f0-9]{64}', expected):
        raise RuntimeError('Invalid local map settings')
    checks = Checks(run)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def valid(self):
            return (self.headers.get('Host') == '127.0.0.1:' + str(port)
                    and self.headers.get('Origin') == 'null')

        def reply(self, status, obj=None):
            data = encode(obj).encode('utf8') if obj is not None else b''
            self.send_response(status)
            self.send_header('Cache-Control', 'no-store')
            if self.valid():
                self.send_header('Access-Control-Allow-Origin', 'null')
                self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
                self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            if data:
                self.wfile.write(data)

        def do_OPTIONS(self):
            self.reply(204 if self.valid() else 403)

        def do_POST(self):
            if not self.valid() or self.headers.get('Content-Length') != '64':
                return self.reply(403)
            self.connection.settimeout(4)
            key = self.rfile.read(64).decode('ascii', 'ignore')
            if not secrets.compare_digest(key, expected):
                return self.reply(403)
            if self.path == '/check':
                return self.reply(200, checks.request(PRIMARY))
            if re.fullmatch(r'/state/[0-9a-f]{24}', self.path):
                with checks.lock:
                    state = checks.jobs.get((PRIMARY, self.path[7:]))
                return self.reply(200, state) if state else self.reply(404)
            self.reply(404)

    with ThreadingHTTPServer(('127.0.0.1', port), Handler) as server:
        server.serve_forever()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--publish-manifest', action='store_true',
                   help='Refresh this static checkout and generate its same-origin status.json.')
    args = p.parse_args()
    if args.publish_manifest:
        result = runner.cycle(PRIMARY)
        atomic(PRIMARY / 'mapfresh/status.json', encode(result).encode())
    else:
        serve()
