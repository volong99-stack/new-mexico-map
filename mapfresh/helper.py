"""Headless native helper, loopback only. No arbitrary file, URL or command interface."""
import argparse
import hashlib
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
from version import PRIMARY, View, atomic, encode, public_file, real_dir, replace_file


class LocalServer(ThreadingHTTPServer):
    # Windows allows two listeners on the very same address when both
    # request SO_REUSEADDR. A second launch must leave the active key alone.
    allow_reuse_address = False


class Checks:
    def __init__(self, run=runner.cycle):
        self.run = run
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.lock = threading.Lock()
        self.jobs, self.waiting = {}, {}

    def request(self, root, edition):
        # A reload during an active pass gets a successor pass. A queued
        # pass has contacted no source yet, so simultaneous requests can share it.
        with self.lock:
            if View(root).meta['id'] != edition:
                raise ValueError('Map edition mismatch')
            if (root, edition) in self.waiting:
                return self.jobs[(root, self.waiting[root, edition])]
            token = secrets.token_hex(12)
            active = edition
            state = dict(run=token, schema=1, base=active, active=active, rows={}, complete=False)
            self.waiting[root, edition] = token
            self.jobs[root, token] = state
            self.pool.submit(self.start, root, token, edition)
            return state

    def start(self, root, token, edition):
        def publish(state):
            with self.lock:
                self.jobs[root, token] = dict(state, run=token)
        with self.lock:
            del self.waiting[root, edition]
        try:
            result = self.run(root, progress=publish, edition=edition)
            # The runner writes the checked status and point flags before completion.
            publish(result)
        except Exception as e:
            publish(dict(failure=runner.short(e), complete=True))
        with self.lock:
            done = [k for k, v in self.jobs.items() if v.get('complete')]
            for k in done[:-24]:
                self.jobs.pop(k, None)


def settings_for_checkout():
    # The public file contains only the transport configuration. Never put
    # credentials in the tracked tree or expose them on a discovery endpoint.
    real_dir(PRIMARY / 'mapfresh')
    text = public_file('mapfresh/local.js').read_text('ascii').strip()
    config = json.loads(text.removeprefix('window.NMFreshLocal=').removesuffix(';'))
    if config != {'schema': 1, 'port': 49374}:
        raise ValueError('Invalid map check configuration')
    return dict(config, key=secrets.token_hex(32))


def serve(run=runner.cycle, opened=None):
    settings = settings_for_checkout()
    port, expected = settings['port'], settings['key']
    if type(port) is not int or not 1024 <= port <= 65535 or not re.fullmatch('[a-f0-9]{64}', expected):
        raise RuntimeError('Invalid local map settings')
    checks = Checks(run)
    # A different file copy must not try to read a session it doesn't have.
    # This identifier selects the checkout only. POST still requires its key.
    folder = '/' + PRIMARY.as_posix().lower() + '/'
    ready = '/ready/' + hashlib.sha256(folder.encode('utf8')).hexdigest()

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
                self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
                self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            if data:
                self.wfile.write(data)

        def do_GET(self):
            self.reply(204 if self.valid() and self.path == ready else 403)

        def do_OPTIONS(self):
            self.reply(204 if self.valid() else 403)

        def do_POST(self):
            if not self.valid() or self.headers.get('Content-Length') != '64':
                return self.reply(403)
            self.connection.settimeout(4)
            key = self.rfile.read(64).decode('ascii', 'ignore')
            if not secrets.compare_digest(key, expected):
                return self.reply(403)
            if re.fullmatch(r'/check/[0-9a-f]{24}', self.path):
                try:
                    state = checks.request(PRIMARY, self.path[7:])
                except ValueError:
                    return self.reply(409)
                return self.reply(200, state)
            if re.fullmatch(r'/state/[0-9a-f]{24}', self.path):
                with checks.lock:
                    state = checks.jobs.get((PRIMARY, self.path[7:]))
                return self.reply(200, state) if state else self.reply(404)
            self.reply(404)

    with LocalServer(('127.0.0.1', port), Handler) as server:
        # Write only after binding. A second launcher cannot invalidate an
        # already-running session. An orphaned key expires with its process.
        session = PRIMARY / 'mapfresh/session.js'
        replace_file(session, ('window.NMFreshSession=' + encode(expected) + ';\n').encode('ascii'))
        try:
            if opened:
                opened()
            server.serve_forever()
        finally:
            session.unlink(missing_ok=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--publish-manifest', action='store_true',
                   help='Refresh this static checkout and generate its same-origin status.json.')
    args = p.parse_args()
    if args.publish_manifest:
        result = runner.cycle(PRIMARY, scope="full")
        atomic(PRIMARY / 'mapfresh/status.json', encode(result).encode())
    else:
        serve()
