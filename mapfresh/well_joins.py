"""NMTOOLS2 joins for existing idle and bottom records. No derived locations."""
import json
import re
from pathlib import Path

from merge import missing

_JOIN_KEY = re.compile(rb'"(\d{2}-\d{3}-\d{5}|\d{10})"\s*:\s*(?=\{)')


def _check_separation(api, row, changed):
    surface = row["surface"]
    for index, field in ((0, "longitude"), (1, "latitude")):
        if index in changed and surface[field] != changed[index]:
            raise ValueError(f"{api}: moving a linked surface requires a bottom-hole distance rebuild")
    if 11 in changed and row.get("distanceFeet") is not None:
        exceeds = row["distanceFeet"] > changed[11]
        if exceeds != row.get("separationExceedsMeasuredDepth"):
            raise ValueError(f"{api}: changed depth requires review of the recorded separation flag")


def well_joins(data: Path, versions: list[dict]) -> dict[str, bytes]:
    """Refresh only fields supplied by the well roster on existing linked records."""
    changes = {}
    for name, fields in (
        ("data/bottom-holes.js", {3: "wellName", 7: "county", 8: "surfaceSection", 13: "directionFlag"}),
        ("data/idle-wells.js", {5: "status", 7: "county"}),
    ):
        bottom = name == "data/bottom-holes.js"
        indices = set(fields) | ({0, 1, 11} if bottom else set())
        patches = {}
        for version in versions:
            key, old, new = version["key"], version["before"], version["after"]
            changed = {i: new[i] for i in indices
                       if not missing(new[i]) and (old is None or new[i] != old[i])}
            if changed:
                patches[key if bottom else key.replace("-", "")] = changed
        if not patches:
            continue

        # Scan the compact script once. Bound each selected JSON object by the
        # next API key rather than decoding the entire 83 MB bottom-hole tree.
        raw = (data / name).read_bytes()
        view, parts, cursor = memoryview(raw), [], 0
        for match in _JOIN_KEY.finditer(raw):
            key = match[1].decode()
            if key not in patches:
                continue
            start = match.end()
            following = _JOIN_KEY.search(raw, start)
            fragment = raw[start:following.start() if following else None].decode("utf-8")
            row, length = json.JSONDecoder().raw_decode(fragment)
            changed = patches[key]
            if bottom:
                _check_separation(key, row, changed)
            patch = {fields[i]: value for i, value in changed.items() if i in fields}
            if all(row.get(k) == v for k, v in patch.items()):
                continue
            row.update(patch)
            parts.extend((view[cursor:start], json.dumps(row, separators=(",", ":")).encode()))
            cursor = start + len(fragment[:length].encode("utf-8"))
        if parts:
            parts.append(view[cursor:])
            changes[name] = b"".join(parts)
    return changes
