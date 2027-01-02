"""Authoritative ArcGIS observations for the New Mexico native refresh runner.

Each observation contains a sorted OBJECTID census and *all* returned attributes
and geometry in that exact order. A second full read must agree. No metadata
timestamp, row count, cached observation or partial page can certify freshness.
The caller reconciles these observations to installed, verified layer pins.
"""
from __future__ import annotations

import ctypes
import datetime as dt
import gzip
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from urllib import error, parse, request


class ArcUnavailable(RuntimeError):
    """No authoritative response could be retrieved."""


class ArcInvalid(RuntimeError):
    """A response is incomplete, inconsistent, or otherwise unsafe to use."""


def physical_stage(stage):
    """Check each path component before creating it; reject SUBST and junctions."""
    root = Path(stage)
    if (os.name != "nt" or not root.is_absolute() or root.drive.upper() != "C:"
            or ".." in root.parts or any(":" in s for s in root.parts[1:])):
        raise ArcInvalid("ArcGIS staging requires an absolute physical C: path")
    device = ctypes.create_unicode_buffer(1024)
    kernel = ctypes.windll.kernel32
    if (kernel.GetDriveTypeW(root.anchor) != 3
            or not kernel.QueryDosDeviceW(root.drive, device, len(device))
            or not device.value.lower().startswith("\\device\\harddiskvolume")):
        raise ArcInvalid("C: is not a fixed physical volume")
    part = Path(root.anchor)
    for name in root.parts[1:]:
        part = part / name
        part.mkdir(exist_ok=True)
        if part.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ArcInvalid("reparse point in staging path")
    if root.resolve(strict=True) != root:
        raise ArcInvalid("redirected staging path")
    return root


def _get(url, **params):
    req = request.Request(url + "?" + parse.urlencode({"f": "json", **params}),
                          headers={"User-Agent": "Mozilla/5.0 (compatible; New Mexico-Map/2.0)",
                                   "Cache-Control": "no-cache, no-store",
                                   "Pragma": "no-cache", "Accept-Encoding": "gzip"})
    for attempt in range(3):
        try:
            with request.urlopen(req, timeout=55) as reply:
                if parse.urlsplit(reply.geturl()).scheme != "https":
                    raise ArcInvalid("ArcGIS redirected away from HTTPS")
                body = reply.read()
                if reply.headers.get("Content-Encoding", "").lower() == "gzip":
                    body = gzip.decompress(body)
            break
        except (OSError, http.client.HTTPException, EOFError) as exc:
            if attempt == 2 or (isinstance(exc, error.HTTPError)
                                and exc.code not in (408, 429, 500, 502, 503, 504)):
                raise ArcUnavailable(f"ArcGIS request failed: {exc}") from exc
            time.sleep(1 + 2 * attempt)
    try:
        result = json.loads(body)
    except ValueError as exc:
        raise ArcInvalid("ArcGIS response is not valid JSON") from exc
    if not isinstance(result, dict):
        raise ArcInvalid("ArcGIS response must be an object")
    if "error" in result:
        msg = result["error"]
        if not isinstance(msg, dict):
            raise ArcInvalid("malformed ArcGIS error")
        raise ArcUnavailable(f"ArcGIS {msg.get('code')}: {msg.get('message')}")
    return result


def _encode(obj):
    try:
        return (json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                           allow_nan=False) + "\n").encode("utf-8")
    except (ValueError, TypeError) as exc:
        raise ArcInvalid("non-finite or malformed ArcGIS content") from exc


def _filters(source):
    if source.get("geometries"):
        # The packaged SMA source was selected with separate county envelopes.
        # Preserve that union, including features spanning both envelopes.
        return [_filters(dict(source, geometries=None, geometry=box))
                for box in source["geometries"]]
    args = {"where": source.get("where") or "1=1"}
    geometry = source.get("geometry")
    if geometry is not None:
        if isinstance(geometry, (list, tuple)):
            geometry = ",".join(map(str, geometry))
        elif isinstance(geometry, dict):
            geometry = json.dumps(geometry, separators=(",", ":"))
        args.update(geometry=geometry, geometryType=source.get("geometryType", "esriGeometryEnvelope"),
                    spatialRel=source.get("spatialRel", "esriSpatialRelIntersects"),
                    inSR=source.get("inSR", 4326))
    return args


def _census(query, filters, oid):
    if isinstance(filters, list):
        return sorted({i for one in filters for i in _census(query, one, oid)})
    # ArcGIS returnIdsOnly has no feature transfer cap. Independently check
    # returnCountOnly, then use the actual IDs (including gaps) to build pages.
    reply = _get(query, **filters, returnIdsOnly="true")
    ids = reply.get("objectIds")
    if (not isinstance(ids, list) or not ids or reply.get("exceededTransferLimit")
            or any(type(i) is not int for i in ids) or len(set(ids)) != len(ids)):
        raise ArcInvalid("empty, truncated, duplicate or non-integer ArcGIS ID census")
    if str(reply.get("objectIdFieldName", oid)).casefold() != oid.casefold():
        raise ArcInvalid("ArcGIS ID field changed during scan")
    count = _get(query, **filters, returnCountOnly="true").get("count")
    if type(count) is not int or count != len(ids):
        raise ArcInvalid(f"ArcGIS ID census has {len(ids)} rows, source reports {count}")
    return sorted(ids)


def _page(query, filters, oid, ids, options, required):
    # Range predicates avoid large objectIds URLs (some servers cap these at
    # 1,000 IDs). Comparing the exact set also catches inserts in an ID gap.
    if isinstance(filters, list):
        args = dict(where=filters[0]["where"], objectIds=",".join(map(str, ids)))
    else:
        args = dict(filters)
        args["where"] = f"({filters['where']}) AND {oid} >= {ids[0]} AND {oid} <= {ids[-1]}"
    reply = _get(query, **args, **options)
    rows = reply.get("features")
    if not isinstance(rows, list):
        raise ArcInvalid(f"missing ArcGIS features at {oid} {ids[0]}")
    if reply.get("exceededTransferLimit") and len(rows) < len(ids) and len(ids) > 1:
        mid = len(ids) // 2
        return (_page(query, filters, oid, ids[:mid], options, required)
                + _page(query, filters, oid, ids[mid:], options, required))
    if len(rows) != len(ids):
        raise ArcInvalid(f"{oid} {ids[0]}..{ids[-1]} returned {len(rows)} of {len(ids)}")
    sr = reply.get("spatialReference") or {}
    if sr.get("latestWkid", sr.get("wkid", 4326)) != 4326:
        raise ArcInvalid("unexpected coordinate system (expected WGS84)")
    ordered = {}
    for row in rows:
        if options.get("f") == "geojson":
            if not isinstance(row, dict) or row.get("type") != "Feature" or "geometry" not in row:
                raise ArcInvalid("Malformed GeoJSON feature")
            row = dict(attributes=row.get("properties"), geometry=row["geometry"])
        attrs = row.get("attributes") if isinstance(row, dict) else None
        if not isinstance(attrs, dict) or type(attrs.get(oid)) is not int:
            raise ArcInvalid("missing ArcGIS object ID in feature")
        if not required.issubset(attrs):
            raise ArcInvalid(f"{oid} {attrs[oid]} missing fields: {sorted(required - attrs.keys())[:4]}")
        if attrs[oid] in ordered:
            raise ArcInvalid(f"duplicate {oid} {attrs[oid]} in page")
        ordered[attrs[oid]] = row
    if sorted(ordered) != ids:
        raise ArcInvalid(f"ArcGIS ID mismatch in {oid} {ids[0]}..{ids[-1]}")
    return b"".join(_encode(ordered[i]) for i in ids)


def _scan(query, filters, oid, ids, options, required, size, output=None):
    digest = hashlib.sha256()
    # Bound the number of queued pages as well as concurrent requests. A large
    # polygon page must not cause all following pages to accumulate in memory.
    with ThreadPoolExecutor(max_workers=2) as pool:
        for base in range(0, len(ids), size * 2):
            futures = [pool.submit(_page, query, filters, oid, ids[i:i + size], options, required)
                       for i in range(base, min(base + size * 2, len(ids)), size)]
            for future in futures:
                page = future.result()
                digest.update(page)
                if output is not None:
                    output.write(page)
    return digest.hexdigest()


def _load_ids(path):
    ids = json.loads(Path(path).read_bytes())
    if not isinstance(ids, list) or any(type(i) is not int for i in ids):
        raise ArcInvalid("Stored object-ID list is unusable")
    return ids


def _exact_rows(query, oid, ids, options, required):
    ordered = {}
    for start in range(0, len(ids), 300):
        part = ids[start:start + 300]
        reply = _get(query, objectIds=",".join(str(i) for i in part), **options)
        rows = reply.get("features")
        if not isinstance(rows, list) or reply.get("exceededTransferLimit"):
            raise ArcInvalid("truncated ArcGIS incremental read")
        for row in rows:
            if options.get("f") == "geojson":
                if not isinstance(row, dict) or row.get("type") != "Feature":
                    raise ArcInvalid("Malformed GeoJSON feature")
                row = dict(attributes=row.get("properties"), geometry=row.get("geometry"))
            attrs = row.get("attributes") if isinstance(row, dict) else None
            if not isinstance(attrs, dict) or type(attrs.get(oid)) is not int:
                raise ArcInvalid("missing ArcGIS object ID in incremental feature")
            if not required.issubset(attrs):
                raise ArcInvalid("incremental feature is missing registered fields")
            if attrs[oid] in ordered:
                raise ArcInvalid(f"duplicate {oid} {attrs[oid]} in incremental read")
            ordered[attrs[oid]] = row
    if sorted(ordered) != list(ids):
        raise ArcInvalid("ArcGIS incremental ID mismatch")
    body = b"".join(_encode(ordered[i]) for i in ids)
    return hashlib.sha256(body).hexdigest(), body


def _incremental(source, root, query, filters, oid, ids, options, required, size, fields, pin, prior_ids):
    """Census, and only the changed partition. Never a second copy of the whole layer."""
    checked = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    encoded = _encode(ids)
    ids_hash = hashlib.sha256(encoded).hexdigest()
    folder = Path(tempfile.mkdtemp(prefix=source["id"] + "-inc-", dir=root))
    id_file = folder / "ids.json"
    with id_file.open("xb") as out:
        out.write(encoded)
        out.flush()
        os.fsync(out.fileno())
    limit = ("No editingInfo cursor is published for this layer. The incremental transfer is the "
             "object-ID census only. Attributes of existing IDs were not read and this pass is not "
             "marked fresh. A full reconciliation reads every attribute. Reassigned object IDs alone "
             "are not a data change.")
    pin = pin or {}
    names = {f.get("name") for f in fields}
    wanted = []
    cursor_note = ""
    if source.get("id") == "facilities" and "last_edited_on" in names and isinstance(filters, dict):
        cursor = str(pin.get("retrieved") or source.get("retrieved") or "")[:10]
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", cursor):
            where = f"({filters.get('where') or '1=1'}) AND last_edited_on >= timestamp '{cursor}'"
            reply = _get(query, where=where, returnIdsOnly="true")
            edited = reply.get("objectIds") or []
            if reply.get("exceededTransferLimit") or any(type(i) is not int for i in edited):
                raise ArcInvalid("facility edit cursor was truncated")
            edited = sorted(set(edited))
            cursor_note = f" last_edited_on on or after {cursor} selected {len(edited)} object IDs."
            cursor_note += " The date includes the cursor day."
            wanted.extend(edited)
    prior = _load_ids(prior_ids) if prior_ids else []
    if prior:
        wanted.extend(sorted(set(ids) - set(prior)))
        limit = ("Incremental transfer uses the stored object-ID census"
                 + (" and the facility last_edited_on cursor." if cursor_note else ".")
                 + cursor_note + " Attributes of object IDs already in that census were not re-read"
                 " unless the cursor selected them. A full reconciliation reads every attribute.")
    elif cursor_note:
        limit = "Incremental transfer uses the facility last_edited_on cursor." + cursor_note + " Other attributes were not re-read."
    wanted = sorted(set(wanted) & set(ids))
    base = dict(idsSha256=ids_hash, idPath=str(id_file), oidField=oid, count=len(ids),
                fullReads=0, incremental=True, scope="incremental", checked=checked, pageSize=size,
                coverage=limit)
    installed = pin.get("idsSha256") or source.get("idsSha256")
    if not prior and installed and ids_hash != installed:
        base["censusChanged"] = True
        base["coverage"] = ("The object-ID census differs from the installed pin and no stored prior "
                            "ID list is available. The full layer was not downloaded. A full "
                            "reconciliation is required. This pass is not marked fresh.")
        return base
    if len(wanted) > max(500, len(ids) // 20):
        base["coverage"] = (f"The incremental partition has {len(wanted):,} object IDs, which is too "
                            "large to treat as a delta. The full layer was not downloaded. A full "
                            "reconciliation is required. This pass is not marked fresh.")
        return base
    if not wanted:
        return base
    first, body = _exact_rows(query, oid, wanted, options, required)
    second, again = _exact_rows(query, oid, wanted, options, required)
    if first != second or body != again:
        raise ArcInvalid("ArcGIS incremental rows changed between reads")
    rows_file = folder / "features.jsonl"
    with rows_file.open("xb") as out:
        out.write(body)
        out.flush()
        os.fsync(out.fileno())
    if hashlib.sha256(rows_file.read_bytes()).hexdigest() != first:
        raise ArcInvalid("staged incremental rows failed readback")
    base.update(path=str(rows_file), sha256=first, delta=True, deltaCount=len(wanted), fullReads=2,
                coverage=limit + f" Transferred {len(wanted):,} changed or new object IDs twice.")
    return base


def collect(source, stage, scope="full", pin=None, prior_ids=None):
    """Return a verified observation, never a decision about installed data."""
    root = physical_stage(stage)
    name = source["id"]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}", name):
        raise ArcInvalid("unsafe source id")
    url = source["url"].rstrip("/")
    if not re.fullmatch(r"https://[^?#]+/(?:FeatureServer|MapServer)/\d+", url, re.I):
        raise ArcInvalid("expected a pinned ArcGIS HTTPS layer endpoint")
    query = url + "/query"
    filters = _filters(source)
    metadata = _get(url)
    fields = metadata.get("fields") or []
    oid = (metadata.get("objectIdField") or metadata.get("objectIdFieldName")
           or next((f["name"] for f in fields if f["type"] == "esriFieldTypeOID"), ""))
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*", oid):
        raise ArcInvalid("ArcGIS schema lacks a valid object ID field")
    required = {f["name"] for f in fields if f["type"] not in
                ("esriFieldTypeGeometry", "esriFieldTypeBlob", "esriFieldTypeRaster")}
    size = max(1, min(int(metadata.get("maxRecordCount") or 1000),
                      int(source.get("pageSize", 2000)), 6000))
    if isinstance(filters, list):
        size = min(size, 64)
    options = dict(outFields="*", returnGeometry="true", outSR=4326)
    if "geometryPrecision" in source:
        options["geometryPrecision"] = source["geometryPrecision"]
    geojson = source.get("format") == "geojson"
    if geojson:
        # Match the original statewide MLRS, PLSS, surface and Census pulls.
        # Their pinned representation is GeoJSON, including null geometries.
        options.update(f="geojson", outFields=source["outFields"])
        if options["outFields"] != "*":
            selected = set(options["outFields"].split(","))
            if oid not in selected or not selected.issubset(required):
                raise ArcInvalid("A field from the packaged GeoJSON projection is missing")
            required = selected
    for dim in (() if geojson else ("M", "Z")):
        if metadata.get("has" + dim):
            options["return" + dim] = "true"
    if source.get("maxAllowableOffset") is not None:
        options["maxAllowableOffset"] = source["maxAllowableOffset"]
    ids = _census(query, filters, oid)
    if scope == "incremental":
        obs = _incremental(source, root, query, filters, oid, ids, options, required, size, fields, pin, prior_ids)
        clock = (metadata.get("editingInfo") or {}).get("dataLastEditDate")
        if clock and not obs.get("delta") and not obs.get("censusChanged"):
            obs["dataLastEditDate"] = clock
            obs["coverage"] = ("The layer publishes a layer-wide edit time, without a pinned "
                               "row edit cursor. Only the count and object IDs were checked.")
        if name == "grid_counties":
            # Resolve the 33 transient IDs to the keys actually present on the map.
            reply = _get(query, **filters, outFields=oid + ",GEOID", returnGeometry="false")
            keys = [f["attributes"] for f in reply["features"]]
            if (reply.get("exceededTransferLimit") or sorted(k[oid] for k in keys) != ids
                    or len({k["GEOID"] for k in keys}) != len(ids)):
                raise ArcInvalid("Incomplete or ambiguous county key listing")
            obs["countyKeys"] = sorted(k["GEOID"] for k in keys)
            obs["coverage"] = "County GEOIDs were compared. Boundaries were not re-read."
        return obs
    folder = Path(tempfile.mkdtemp(prefix=name + "-", dir=root))
    id_file, rows_file = folder / "ids.json", folder / "features.jsonl"
    encoded = _encode(ids)
    with id_file.open("xb") as out:
        out.write(encoded)
        out.flush()
        os.fsync(out.fileno())
    scan = (query, filters, oid, ids, options, required, size)
    with rows_file.open("xb") as out:
        content = _scan(*scan, output=out)
        out.flush()
        os.fsync(out.fileno())
    if ids != _census(query, filters, oid):
        raise ArcInvalid("ArcGIS ID set changed during first full read")
    if _scan(*scan) != content:
        raise ArcInvalid("ArcGIS row content changed between full reads")
    if ids != _census(query, filters, oid):
        raise ArcInvalid("ArcGIS ID set changed during confirmation")
    with rows_file.open("rb") as inp:
        if hashlib.file_digest(inp, "sha256").hexdigest() != content:
            raise ArcInvalid("staged ArcGIS rows failed readback")
    if id_file.read_bytes() != encoded:
        raise ArcInvalid("staged ArcGIS IDs failed readback")
    return dict(idsSha256=hashlib.sha256(encoded).hexdigest(), sha256=content,
                path=str(rows_file), idPath=str(id_file), oidField=oid,
                count=len(ids), fullReads=2, pageSize=size, scope="full",
                maxAllowableOffset=options.get("maxAllowableOffset"),
                checked=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"))
