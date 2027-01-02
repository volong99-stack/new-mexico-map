"""One additive merge for keyed objects, GeoJSON features and positional rows."""

from __future__ import annotations


from copy import deepcopy
from datetime import datetime, timezone


def missing(value):
    return value is None or (isinstance(value, str) and not value.strip())


def instant(value):
    """Compare ISO dates and timestamps on one clock, including offset timestamps."""
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp.astimezone(timezone.utc)


def _stale(old, patch):
    if not isinstance(old, dict) or not isinstance(patch, dict):
        return False
    for name in ("date", "asOf", "as_of", "updated_at", "last_edited_on", "timestamp"):
        if not missing(patch.get(name)) and not missing(old.get(name)):
            if instant(patch[name]) < instant(old[name]):
                return True
    # An old facility edit must not change geometry outside its properties.
    return _stale(old.get("properties"), patch.get("properties"))


def _overlay(old, patch):
    """Return (value, change rank): 0 unchanged, 1 fill, 2 correction."""
    if missing(patch):
        return old, 0
    if missing(old):
        return deepcopy(patch), 1
    if isinstance(old, dict) and isinstance(patch, dict):
        result, rank = old.copy(), 0
        for field, value in patch.items():
            updated, kind = _overlay(old.get(field), value)
            if kind:
                result[field] = updated
                rank = max(rank, kind)
        return result, rank
    if isinstance(old, list) and isinstance(patch, list):
        result, rank = old.copy(), 0
        for index, value in enumerate(patch):
            updated, kind = _overlay(old[index] if index < len(old) else None, value)
            if kind:
                if index >= len(result):
                    result.extend([None] * (index + 1 - len(result)))
                result[index] = updated
                rank = max(rank, kind)
        return result, rank
    if isinstance(old, (dict, list)) or isinstance(patch, (dict, list)):
        raise TypeError("a patch cannot replace a structured field with a different shape")
    if old == patch and isinstance(old, bool) == isinstance(patch, bool):
        return old, 0
    return patch, 2


def join(old, new, *, versions=None, provenance=None, rejected=None):
    """Keep one current row per ID. Optionally collect only material revisions."""
    if not isinstance(old, dict) or not isinstance(new, dict):
        raise TypeError("keyed records required")
    merged = dict(old)
    inserted = 0
    for key in sorted(new, key=str):
        row = new[key]
        if missing(row):
            continue
        if key in old:
            if _stale(old[key], row):
                if rejected is not None:
                    rejected.append(key)
                continue
            value, rank = _overlay(old[key], row)
            if not rank:
                continue
            action = "corrected" if rank == 2 else "backfilled"
        else:
            value, action = deepcopy(row), "added"
            inserted += 1
        merged[key] = value
        if versions is not None:
            versions.append(deepcopy({
                "key": key, "action": action, "before": old.get(key),
                "after": value, "provenance": provenance,
            }))
    matched = len(old.keys() & new.keys())
    return merged, {
        "matched": matched,
        "inserted": inserted,
        "retained": len(old) - matched,
    }


def apply_delta(installed, incoming, **options):
    """Second call with the same incoming set inserts nothing more."""
    return join(installed, incoming, **options)


def self_test():
    old = {"a": [1], "b": [2]}
    new = {"b": [2, 9], "c": [3]}
    merged, stats = apply_delta(old, new)
    assert stats == {"matched": 1, "inserted": 1, "retained": 1}, stats
    assert merged["a"] == [1] and merged["a"] is old["a"]
    assert merged["c"] == [3]
    again, stats2 = apply_delta(merged, new)
    assert stats2["inserted"] == 0, stats2
    assert len(again) == 3
    empty, stats3 = apply_delta(old, {})
    assert stats3["inserted"] == 0 and stats3["retained"] == 2
    assert empty["a"] is old["a"] and empty["b"] is old["b"]
    return "merge self-test passed"
