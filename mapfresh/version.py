"""Versioned layers for the file map and the static website.

One atomic change to index.html commits the complete graph, including eager
script URLs and the lazy loader's route table. Never rewrite an open version.
"""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import stat
import time

from arcgis import physical_stage

HOME = Path(__file__).absolute().parent
PRIMARY = HOME.parent
TAG = '<script type="application/json" id="nm-version">'
END = '</script>'
EAGER = ('OSE-Overlay-QA/integrated-ose.js', 'data/facilities.js', 'data/facility-revisions.js',
         'data/well-revisions.js', 'data/status-counts.js', 'update-data/data-status.js',
         'sublayers/inventory.js')
ALLOWED = {*EAGER, 'OSE-Overlay-QA/coverage.json', 'data/wells-points.js', 'data/onrr-holding.js',
           'surface-ownership/blm-sma-lea-eddy.js',
           'state-leases/slo-oil-gas-leases-lea-eddy.js', 'OSE-Overlay-QA/ose-layer.js'}


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def encode(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'), allow_nan=False).replace('<', '\\u003c')


def atomic(path, data):
    path = Path(path)
    physical_stage(path.parent)
    tmp = path.with_name('.' + path.name + '-' + secrets.token_hex(8) + '.tmp')
    try:
        with tmp.open('xb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        for i in range(6):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if i == 5:
                    raise
                time.sleep(.12)
    finally:
        tmp.unlink(missing_ok=True)


EGG = "const CREDIT_TRIGGER"
EGG_SHA256 = "c0a88bdce2fbe35191a6c00cbdc0fdc4b8d5d37337a6678e41a777eab638762f"


def egg_text(body):
    at = body.find(EGG)
    if at < 0:
        raise ValueError("Easter egg missing")
    return body[at:]


def egg_digest(body):
    return hashlib.sha256(egg_text(body).encode("utf-8")).hexdigest()


def replace_file(path, data):
    """Atomic replace. The map tree may live on the lane drive; staging stays on C:."""
    path = Path(path)
    real_dir(path.parent)
    if path.exists() and (path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
                          or path.resolve() != path):
        raise ValueError("Redirected map file")
    tmp = path.with_name("." + path.name + "-" + secrets.token_hex(8) + ".tmp")
    try:
        with tmp.open("xb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def relative(s):
    p = PurePosixPath(s)
    if p.is_absolute() or '..' in p.parts or ':' in s or '\\' in s or not s:
        raise ValueError('Invalid layer path')
    return p.as_posix()


def real_dir(root):
    root = Path(root).absolute()
    if any(p.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
           for p in (*reversed(root.parents), root)) or root != root.resolve(strict=True):
        raise ValueError('Redirected map directory')
    return root


def public_root(root):
    """Reject other checkouts before looking at their files."""
    if Path(root) != PRIMARY:
        raise ValueError('Only this public checkout can be refreshed')
    real_dir(HOME)
    return PRIMARY


def public_file(rel):
    path = PRIMARY / relative(rel)
    real_dir(path.parent)
    if path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError('Redirected map file')
    return path


def manifest(body):
    if body.count(TAG) != 1:
        raise ValueError('Missing or ambiguous New Mexico version')
    m = json.loads(body.split(TAG)[1].split(END)[0])
    if m['schema'] != 1:
        raise ValueError('Unknown New Mexico version')
    return m


def bind(body, old, new):
    for rel in EAGER:
        token = '<script src="' + old['routes'].get(rel, rel) + '">'
        if body.count(token) != 1:
            raise ValueError('Missing eager layer ' + rel)
        body = body.replace(token, '<script src="' + new['routes'].get(rel, rel) + '">')
    prefix, rest = body.split(TAG)
    return prefix + TAG + encode(new) + END + rest.split(END, 1)[1]


class View:
    """Resolve each input through the same pinned edition, including lazy joins."""
    def __init__(self, root):
        self.root = public_root(root)
        self.index = public_file('index.html')
        self.body = self.index.read_bytes().decode('utf-8')
        self.meta = manifest(self.body)

    def __truediv__(self, rel):
        key = relative(str(rel).replace('\\', '/'))
        return public_file(self.meta['routes'].get(key, key))

    def check(self):
        for rel, check in self.meta['hashes'].items():
            path = self / rel
            if path != path.resolve(strict=True) or digest(path) != check:
                raise ValueError('Installed layer changed outside its manifest: ' + rel)

    def commit(self, outputs, pins, stage, verified):
        """All candidate files already passed the source-specific verification."""
        physical_stage(stage)
        physical_stage(self.root)
        if outputs.keys() != verified.keys():
            raise ValueError('Candidate file set changed after verification')
        self.check()
        if not outputs and pins == self.meta['pins']:
            return self.meta['id']
        meta = json.loads(encode(self.meta))
        edition = secrets.token_hex(12) if outputs else self.meta['id']
        if outputs:
            dest = real_dir(self.root / 'mapfresh') / 'versions'
            dest.mkdir(exist_ok=True)
            real_dir(dest)
            dest = dest / edition
            dest.mkdir()
            for rel, file in outputs.items():
                if rel not in ALLOWED:
                    raise ValueError('No pinned map loader for ' + rel)
                file = Path(file)
                if not file.resolve(strict=True).is_relative_to(stage) or file.resolve() != file:
                    raise ValueError('Untrusted staged file')
                key = digest(file)
                if verified[rel] != key:
                    raise ValueError('Staged layer changed after verification: ' + rel)
                if key == self.meta['hashes'].get(rel):
                    continue
                # These are FINAL immutable objects. No unverified staging on mirrors.
                item = dest / (key + Path(rel).suffix)
                data = file.read_bytes()
                with item.open('xb') as fp:
                    fp.write(data)
                    fp.flush()
                    os.fsync(fp.fileno())
                if digest(item) != key:
                    raise ValueError('Final object readback failed')
                meta['routes'][rel] = item.relative_to(self.root).as_posix()
                meta['hashes'][rel] = key
        meta.update(pins=pins, id=edition)
        content = bind(self.body, self.meta, meta)
        if manifest(content) != meta:
            raise ValueError('Version manifest readback failed')
        self.check()
        if self.index.read_bytes() != self.body.encode('utf-8'):
            raise ValueError('Concurrent map change, retry required')
        atomic(self.index, content.encode('utf-8'))
        return edition

    def publish_inplace(self, outputs, pins, stage, verified):
        """Install changed public files at their existing paths and refresh the manifest.

        Routes stay put, so the page keeps reading one copy of each layer. The
        Easter egg bytes are refused if they move. An unchanged payload returns
        the current edition and does not rewrite the index.
        """
        import depends
        stage = Path(stage).resolve()
        if depends.FEDERAL.intersection(outputs):
            raise ValueError("Federal layers were staged")
        self.check()
        if egg_digest(self.body) != EGG_SHA256:
            raise ValueError("Easter egg bytes do not match the preserved tail")
        backups = {}
        written = []
        try:
            changed = False
            for rel, file in outputs.items():
                file = Path(file)
                resolved = file.resolve(strict=True)
                if resolved != file or not resolved.is_relative_to(stage) or file.drive.upper() != "C:":
                    raise ValueError("Untrusted staged file")
                data = file.read_bytes()
                if digest(file) != verified[rel]:
                    raise ValueError("Staged layer changed after verification: " + rel)
                dest = public_file(rel)
                current = dest.read_bytes() if dest.exists() else None
                if current == data:
                    continue
                backups[rel] = current
                replace_file(dest, data)
                if dest.read_bytes() != data:
                    raise ValueError("Public layer readback failed: " + rel)
                written.append(rel)
                changed = True
            meta = json.loads(encode(self.meta))
            hashed = set(self.meta["hashes"]) | {"data/well-revisions.js", "data/facility-revisions.js"}
            for rel in outputs:
                if rel in hashed and meta["hashes"].get(rel) != verified[rel]:
                    meta["hashes"][rel] = verified[rel]
                    changed = True
            if not changed and pins == self.meta["pins"]:
                return self.meta["id"]
            meta["pins"] = pins
            meta["id"] = secrets.token_hex(12)
            content = bind(self.body, self.meta, meta)
            if egg_digest(content) != EGG_SHA256:
                raise ValueError("Easter egg bytes changed")
            if manifest(content)["hashes"] != meta["hashes"] or manifest(content)["id"] != meta["id"]:
                raise ValueError("Version manifest readback failed")
            backups["index.html"] = self.index.read_bytes()
            replace_file(self.index, content.encode("utf-8"))
            disk = self.index.read_bytes()
            if disk != content.encode("utf-8") or egg_digest(disk.decode("utf-8")) != EGG_SHA256:
                raise ValueError("Index readback failed")
            self.body = disk.decode("utf-8")
            self.meta = manifest(self.body)
            self.check()
            return meta["id"]
        except Exception:
            for rel, previous in backups.items():
                dest = self.index if rel == "index.html" else public_file(rel)
                if previous is None:
                    dest.unlink(missing_ok=True)
                else:
                    replace_file(dest, previous)
            self.body = self.index.read_bytes().decode("utf-8")
            self.meta = manifest(self.body)
            raise
