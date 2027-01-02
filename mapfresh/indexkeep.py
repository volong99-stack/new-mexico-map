"""Kept source counts and key indexes for sources the refresh cannot update.

A count-and-index pass uses the lightest listing the service already returned.
It never marks a source fresh. Every run's index stays in the pull ledger.
A later full update fetches the keys that listing shows are missing.
"""
import json
from pathlib import Path

from version import PRIMARY, encode, replace_file


def disposition(status):
    if status == "UPDATED":
        return "updated"
    if status == "INDEXED":
        return "indexed"
    return "flagged"


def flag_reason(kind, detail=""):
    """Plain reason. kind is one of the four standing limits."""
    lead = {
        "no change signal": "no change signal.",
        "no count/IDs query": "no count/IDs query.",
        "pull failed": "pull failed.",
        "source unavailable": "source unavailable.",
    }[kind]
    detail = " ".join(str(detail or "").split())
    text = lead if not detail or detail.lower().startswith(lead[:12]) else lead + " " + detail
    if "not updated" not in text.lower():
        text += " This source was not updated."
    return text


def encode_ids(ids):
    return (json.dumps(list(ids), separators=(",", ":")) + "\n").encode("ascii")


def _load_ids(path):
    data = json.loads(Path(path).read_bytes())
    if not isinstance(data, list) or any(type(i) is not int for i in data):
        raise ValueError("Source key index is not a list of integer keys")
    return data


def _blob_ids(ledger, digest):
    if not ledger or not digest:
        return None
    path = ledger.blobs / digest
    if not path.is_file():
        return None
    try:
        return _load_ids(path)
    except (OSError, ValueError):
        return None


def compare(source, obs, pin, ledger):
    """Compare a stored source key index to the installed index.

    Returns None when this observation has no key index to keep.
    Key differences are omitted, not estimated, when the installed list
    is not in the kept history.
    """
    if not obs or not obs.get("idPath") or not obs.get("idsSha256") or obs.get("count") is None:
        return None
    pin = pin or {}
    installed_hash = pin.get("idsSha256") or source.get("idsSha256")
    installed_count = source.get("sourceCount")
    if pin.get("count") is not None:
        installed_count = pin.get("count")
    report = {
        "sourceCount": obs["count"],
        "installedCount": installed_count,
        "indexHash": obs["idsSha256"],
        "installedIndexHash": installed_hash,
    }
    if installed_count is not None:
        report["difference"] = obs["count"] - installed_count
    if installed_hash and obs["idsSha256"] == installed_hash:
        report["sourceNotInstalled"] = 0
        report["installedNotInSource"] = 0
        report["difference"] = 0
        report["missingKeys"] = []
        return report
    try:
        live = _load_ids(obs["idPath"])
    except (OSError, ValueError):
        report["sourceNotInstalled"] = None
        report["installedNotInSource"] = None
        report["limit"] = ("The source key index could not be read back. "
                           "Individual missing keys were not estimated.")
        return report
    installed = _blob_ids(ledger, installed_hash)
    if installed is None:
        report["sourceNotInstalled"] = None
        report["installedNotInSource"] = None
        if not installed_hash:
            report["limit"] = ("This source has no installed key hash. "
                               "Individual missing keys were not estimated.")
        else:
            report["limit"] = ("The installed key list is not in the kept index history, only its hash. "
                               "Individual missing keys were not estimated.")
        return report
    missing = sorted(set(live) - set(installed))
    retained = sorted(set(installed) - set(live))
    report["sourceNotInstalled"] = len(missing)
    report["installedNotInSource"] = len(retained)
    report["difference"] = len(missing)
    report["missingKeys"] = missing
    return report


def public_counts(report):
    keys = ("sourceCount", "installedCount", "indexHash", "installedIndexHash",
            "sourceNotInstalled", "installedNotInSource", "difference")
    out = {key: report.get(key) for key in keys if key in report}
    if report.get("limit"):
        out["indexLimit"] = report["limit"]
    return out


def history(ledger, source_id):
    """Every kept index for one source, oldest first. Nothing is dropped."""
    return [event for event in ledger.read()
            if event.get("source") == source_id and (event.get("indexHash") or event.get("idsBlob"))]


def keys_to_fetch(ledger, source_id, installed_hash):
    """Keys the latest kept source index holds that the installed index does not.

    A later full update fetches these keys. None means the key list is not
    on hand and must not be guessed.
    """
    latest = None
    for event in history(ledger, source_id):
        latest = event
    if not latest:
        return None
    counts = latest.get("counts") or {}
    if counts.get("missingKeysBlob"):
        found = _blob_ids(ledger, counts["missingKeysBlob"])
        if found is not None:
            return found
    if counts.get("sourceNotInstalled") == 0 and latest.get("indexHash") == installed_hash:
        return []
    live = _blob_ids(ledger, latest.get("idsBlob") or latest.get("indexHash"))
    installed = _blob_ids(ledger, installed_hash)
    if live is None or installed is None:
        return None
    return sorted(set(live) - set(installed))


def write_flags(state, sources, pins):
    """Publish the last run on the point detail and the source-status file."""
    out = {}
    for source in sources:
        row = (state.get("rows") or {}).get(source["id"])
        if not row:
            continue
        pin = pins.get(source["id"]) or {}
        counts = dict(row.get("counts") or {})
        counts.pop("missingKeys", None)
        status = row["status"]
        out[source["id"]] = {
            "disposition": row.get("disposition") or disposition(status),
            "status": status,
            "reason": row.get("reason") or "",
            "vintage": pin.get("vintage") or source.get("vintage") or "",
            "retrieved": pin.get("retrieved") or source.get("retrieved") or "",
            "checked": row.get("checked"),
            "added": counts.get("inserted"),
            "backfilled": counts.get("backfilled"),
            "corrected": counts.get("corrected"),
            "sourceCount": counts.get("sourceCount"),
            "installedCount": counts.get("installedCount"),
            "sourceNotInstalled": counts.get("sourceNotInstalled"),
            "installedNotInSource": counts.get("installedNotInSource"),
            "difference": counts.get("difference"),
            "indexHash": counts.get("indexHash") or (row.get("signal") or {}).get("idsSha256"),
            "signal": row.get("signal") or {},
            "counts": counts,
        }
    payload = {
        "schema": 1,
        "run": state.get("run"),
        "checked": state.get("completed"),
        "sources": out,
    }
    body = ("window.NM_SOURCE_FLAGS=" + encode(payload) + ";\n").encode("utf-8")
    replace_file(PRIMARY / "mapfresh" / "source-flags.js", body)
    replace_file(PRIMARY / "mapfresh" / "status.json", encode({
        "schema": state.get("schema"),
        "started": state.get("started"),
        "completed": state.get("completed"),
        "base": state.get("base"),
        "active": state.get("active"),
        "complete": state.get("complete"),
        "run": state.get("run"),
        "rows": state.get("rows") or {},
        "commitError": state.get("commitError"),
    }).encode("utf-8"))
