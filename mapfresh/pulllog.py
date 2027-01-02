"""Append-only pull history on physical C:.

Identical payloads share one blob. Events are never rewritten or deleted.
Incomplete payloads stay in this private ledger and are not map data.
"""
import hashlib
import json
import os
from pathlib import Path

from arcgis import physical_stage


class Ledger:
    def __init__(self, spool):
        self.root = physical_stage(Path(spool) / "pulls")
        self.blobs = physical_stage(self.root / "blobs")
        self.events = self.root / "events.jsonl"
        if self.events.exists() and (self.events.lstat().st_file_attributes & 1024
                                      or self.events.resolve() != self.events):
            raise ValueError("Redirected pull history refused")

    def store_bytes(self, data):
        if not isinstance(data, (bytes, bytearray)):
            raise ValueError("Pull payload must be bytes")
        digest = hashlib.sha256(data).hexdigest()
        dest = self.blobs / digest
        if dest.exists():
            if dest.lstat().st_file_attributes & 1024 or dest.resolve() != dest:
                raise ValueError("Redirected pull blob refused")
            if hashlib.sha256(dest.read_bytes()).hexdigest() != digest:
                raise ValueError("Pull blob does not match its name")
            return digest
        tmp = self.blobs / (digest + ".partial")
        with tmp.open("xb") as fp:
            fp.write(data)
            fp.flush()
            os.fsync(fp.fileno())
        os.replace(tmp, dest)
        if hashlib.sha256(dest.read_bytes()).hexdigest() != digest:
            raise ValueError("Pull blob failed readback")
        return digest

    def store_file(self, path):
        path = Path(path)
        digest = hashlib.sha256()
        with path.open("rb") as fp:
            for block in iter(lambda: fp.read(1024 * 1024), b""):
                digest.update(block)
        key = digest.hexdigest()
        dest = self.blobs / key
        if dest.exists():
            return key
        tmp = self.blobs / (key + ".partial")
        with path.open("rb") as src, tmp.open("xb") as out:
            while block := src.read(1024 * 1024):
                out.write(block)
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, dest)
        return key

    def add(self, event):
        """Append one event. A second call never edits the first line."""
        if not isinstance(event, dict) or not event.get("source") or not event.get("status"):
            raise ValueError("Pull event needs a source and a status")
        line = (json.dumps(event, sort_keys=True, separators=(",", ":"), ensure_ascii=True) + "\n").encode("utf-8")
        with self.events.open("ab") as fp:
            fp.write(line)
            fp.flush()
            os.fsync(fp.fileno())
        return line

    def read(self):
        if not self.events.exists():
            return []
        out = []
        with self.events.open("rb") as fp:
            for line in fp:
                if line.strip():
                    out.append(json.loads(line))
        return out

    def latest(self, source, *, full=False):
        found = None
        for event in self.read():
            if event.get("source") != source:
                continue
            if full and event.get("scope") != "full":
                continue
            found = event
        return found
