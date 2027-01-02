"""New Mexico source projections. All writes are private staged candidates.

Well and facility joins no longer require the pulled key set to equal the
installed key set. A validated new key is inserted. A key the pull does not
carry stays, unchanged. A blank in the pull does not erase a stated value.
A changed stated value keeps its prior version in the record history, and the
layer shows the latest value once. Status counts and the other roster
dependencies are rebuilt in the same pass. A well's type and direction are the
database labels. A horizontal label is never stored as vertical because a
bottom hole is absent.
"""
from collections import Counter, defaultdict
import csv
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import re
import uuid
import zipfile
from xml.etree import ElementTree as ET

import depends
import merge
import well_joins

WELLS = "data/wells-points.js"
COUNTS = "data/status-counts.js"
FAC = "data/facilities.js"
WELL_REVISIONS = "data/well-revisions.js"
FAC_REVISIONS = "data/facility-revisions.js"
WELL_FIELDS = ("longitude", "latitude", "api", "name", "type", "status", "operator", "county",
               "ulstr", "spud", "year", "measured_depth", "true_vertical_depth", "directional_status")
FAC_FIELDS = ("name", "type_code", "type", "status", "ogrid", "ogrid_name", "district", "district_code",
              "ulstr", "latitude", "longitude", "effective_date", "last_edited_on")
OSE = "OSE-Overlay-QA/ose-layer.js"
SLO = "state-leases/slo-oil-gas-leases-lea-eddy.js"
SMA = "surface-ownership/blm-sma-lea-eddy.js"
ONRR = "data/onrr-holding.js"
EPOCH = dt.datetime(1970, 1, 1)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def _physical(path):
    path = Path(path).absolute()
    require(os.name == "nt" and path.drive.upper() == "C:" and path.resolve(strict=True) == path,
            "A physical C: staging path is required")
    for part in (path, *path.parents):
        require(not part.lstat().st_file_attributes & 1024, "Staging reparse point refused")
    return path


def _read(path, name):
    text = path.read_text(encoding="utf-8-sig")
    prefix, equal, raw = text.partition("=")
    require(equal and re.sub(r"/\*.*?\*/", "", prefix, flags=re.S).strip() == "window." + name,
            f"{path.name}: missing window.{name} assignment")
    return json.loads(raw.strip().removesuffix(";"))


def _save(stage, name, value):
    out = stage / (uuid.uuid4().hex + ".js")
    with out.open("x", encoding="utf-8", newline="\n") as fp:
        fp.write("window." + name + "=")
        json.dump(value, fp, separators=(",", ":"), ensure_ascii=True, allow_nan=False)
        fp.write(";\n")
        fp.flush()
        os.fsync(fp.fileno())
    require(_read(out, name) == value, f"{name}: staged data failed readback")
    return str(out)


def _coverage(reason, obs):
    note = obs.get("coverage")
    if note and note not in reason:
        return reason + " " + note
    return reason


def _result(counts, files=None, reason=None, verified=True):
    return {"changed": bool(files), "files": files or {}, "counts": counts, "verified": verified,
            "reason": reason or "Full source projection verified against all installed rows and joins."}


def _stage_bytes(stage, data, suffix):
    path = stage / (uuid.uuid4().hex + suffix)
    with path.open("xb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    require(path.read_bytes() == data, "Candidate readback failed")
    return str(path)


def _features(observation):
    # Independently verify ordered IDs and exact fetched bytes while projecting.
    path = _physical(observation["path"])
    if observation.get("delta"):
        digest = hashlib.sha256()
        count = 0
        with path.open("rb") as stream:
            for line in stream:
                digest.update(line)
                feature = json.loads(line)
                count += 1
                yield feature["attributes"], feature.get("geometry") or {}
        require(count == observation["count"] or count == observation.get("deltaCount"),
                "Staged delta count is incomplete")
        require(digest.hexdigest() == observation["sha256"], "Staged delta digest mismatch")
        return
    ids = []
    digest = hashlib.sha256()
    oid = observation["oidField"]
    with path.open("rb") as stream:
        for line in stream:
            digest.update(line)
            feature = json.loads(line)
            key = feature["attributes"][oid]
            require(type(key) is int and (not ids or ids[-1] < key), "Duplicate or unordered source ID")
            ids.append(key)
            yield feature["attributes"], feature.get("geometry") or {}
    require(ids and len(ids) == observation["count"], "Staged source count is incomplete")
    require(digest.hexdigest() == observation["sha256"], "Staged content digest mismatch")
    encoded = (json.dumps(ids, separators=(",", ":")) + "\n").encode("ascii")
    require(hashlib.sha256(encoded).hexdigest() == observation["idsSha256"], "Staged ID digest mismatch")
    require(_physical(observation["idPath"]).read_bytes() == encoded, "Staged ID manifest mismatch")


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _xy(x, y, key, *, local=True):
    bounds = (-109.1, 31.2, -102.9, 37.01) if local else (-180, -90, 180, 90)
    require(_number(x) and _number(y) and bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3],
            f"{key}: coordinates outside bounds ({x!r}, {y!r})")
    return x, y


def _date(ms):
    if ms is None:
        return None
    require(_number(ms), "Expected UTC epoch milliseconds")
    return (EPOCH + dt.timedelta(milliseconds=ms)).date().isoformat()


def _stated(value):
    return not merge.missing(value)


def _provenance(obs, source):
    return {"source": source, "sha256": obs.get("sha256"), "checked": obs.get("checked"),
            "vintage": obs.get("modified") or obs.get("checked")}


def _apply_row(prior, stated, fields, provenance):
    """Keep a stated installed value when the pull is blank. Backfill a blank.
    A different stated value becomes the latest row and the prior value is history.
    """
    latest = list(prior)
    events = []
    for index, field in enumerate(fields):
        new = stated[index] if index < len(stated) else None
        old = prior[index] if index < len(prior) else None
        if field in ("api", "id"):
            require(new == old, f"{field} changed inside one record")
            continue
        if not _stated(new):
            continue
        if field == "type":
            require(isinstance(new, str), "type must be the database label")
        if field == "directional_status":
            new = str(new).strip() or None
            if not _stated(new):
                continue
        if not _stated(old):
            kind = "backfill"
        elif old != new:
            kind = "correction"
        else:
            continue
        latest[index] = new
        events.append({"field": field, "prior": old, "value": new, "kind": kind, **provenance})
    if len(latest) > 13 and str(latest[13] or "").strip().upper() in {"H", "HORIZONTAL"}:
        require(latest[13] not in {"V", "VERTICAL"}, "A horizontal well was stored as vertical")
    return latest, events


def _tally(history):
    backfilled = corrected = 0
    for events in history.values():
        kinds = {event["kind"] for event in events}
        if "correction" in kinds:
            corrected += 1
        elif "backfill" in kinds:
            backfilled += 1
    return backfilled, corrected


def _joined(old, new, layer):
    """Join on keys present. Insert validated new keys. Keep keys the pull no longer carries.

    `new` holds the caller's reconciled records. One key is one record. An
    absent key keeps the installed object.
    """
    require(isinstance(old, dict) and isinstance(new, dict), f"{layer}: keyed records required")
    merged, stats = merge.apply_delta(old, new)
    retained = old.keys() - new.keys()
    require(len(merged) == len(set(old) | set(new)), f"{layer}: join double-counted a key")
    require(set(old).issubset(merged) and set(new).issubset(merged), f"{layer}: join dropped a key")
    for key in retained:
        require(merged[key] is old[key], f"{layer}: an absent key was rewritten")
    return merged, stats


def _revisions(root, path, name, history):
    """Append to each prior field history, including keys absent from this delta."""
    existing = _read(root / path, name)
    for key, events in history.items():
        existing.setdefault(key, []).extend(events)
    return existing


def _counties(root):
    result = {}
    for f in _read(root / "data/counties.js", "NM_COUNTIES")["features"]:
        props = f["properties"]
        name = props["name"].removesuffix(" County")
        require(re.fullmatch(r"35\d{3}", props["geoid"]), "Invalid New Mexico county GEOID")
        result[name] = (props["geoid"][2:], f["geometry"])
    require(len(result) == len({v[0] for v in result.values()}) == 33,
            "Missing or duplicate New Mexico county")
    return result


def _grid_counties(root, stage, obs):
    old = _counties(root)
    seen = set()
    for a, g in _features(obs):
        name = a["NAME"].removesuffix(" County")
        require(name in old and name not in seen and a["GEOID"] == "35" + old[name][0],
                "County identifiers or names changed")
        require(g == old[name][1], f"{name}: county geometry changed. Rebuild spatial assignments together.")
        seen.add(name)
    require(seen == old.keys(), "County coverage changed")
    return _result({"data/counties.js": len(seen)})


def _project_well(attrs, geometry, counties):
    """Project one agency feature. Type and direction stay the database labels."""
    api = attrs["id"]
    require(isinstance(api, str) and re.fullmatch(r"30-\d{3}-\d{5}", api), f"Bad API {api!r}")
    county = attrs["county"].replace("Dona Ana", "Do\u00f1a Ana")
    require(county in counties and counties[county][0] == api[3:6], f"{api}: invalid county join")
    x, y = _xy(geometry.get("x"), geometry.get("y"), api)
    spud = _date(attrs["spud_date"])
    year = str(attrs["year_spudded"] or "")
    year = int(year) if year.isdigit() and int(year) not in (1900, 9999) else None
    depths = []
    for key in ("measured_vertical_depth", "true_vertical_depth"):
        value = attrs[key]
        require(value is None or (_number(value) and int(value) == value), f"{api}: invalid depth")
        depths.append(None if value in (None, 0, 99999) else int(value))
    direction = (attrs["directional_status"] or "").strip() or None
    require(attrs["type"] is None or isinstance(attrs["type"], str), f"{api}: type must be the database label")
    row = [round(x, 5), round(y, 5), api, attrs["name"], attrs["type"], attrs["status"], attrs["ogrid_name"],
           county, attrs["ulstr"], spud if spud and spud[:4] not in ("1900", "9999") else None,
           year, *depths, direction]
    require(row[4] == attrs["type"] and row[13] == direction, f"{api}: type or direction was rewritten")
    if str(attrs["directional_status"] or "").strip().upper() in {"H", "HORIZONTAL"}:
        require(row[13] in {"H", "HORIZONTAL"}, f"{api}: horizontal database label stored as vertical")
    return row


def _wells(root, stage, obs):
    root = depends._root(root)
    installed = _read(root / WELLS, "NM_WELLS_POINTS")
    old = {r[2]: r for r in installed}
    require(len(old) == len(installed) and all(len(r) == 14 for r in installed) and len(installed) >= 100000,
            "Installed well schema or API uniqueness failed")
    if obs.get("incremental") and not obs.get("path"):
        return _result({WELLS: len(installed), "inserted": 0, "backfilled": 0, "corrected": 0,
                        "retained": len(installed)},
                       reason=obs.get("coverage") or "Incremental well census did not read attributes.",
                       verified=False)
    counties = _counties(root)
    provenance = _provenance(obs, obs.get("url") or "https://gis.emnrd.nm.gov/arcgis/rest/services/OCDView/Wells_Public/FeatureServer/0")
    rows, rejected = {}, []
    for attrs, geometry in _features(obs):
        try:
            row = _project_well(attrs, geometry, counties)
            api = row[2]
            if api in rows:
                require(rows[api] == row, f"{api}: conflicting duplicate API in source")
                continue
            rows[api] = row
        except ValueError as error:
            if "conflicting duplicate" in str(error):
                raise
            rejected.append(str(error))
    require(rows, "Wells: the pull produced no valid rows")
    if len(rejected) > max(50, len(rows) // 20):
        raise ValueError("Wells: too many rows failed validation. First rejection: " + rejected[0])
    reconciled, history = {}, {}
    for api, row in rows.items():
        if api in old:
            latest, events = _apply_row(old[api], row, WELL_FIELDS, provenance)
            require(latest[2] == api and len(latest) == 14, f"{api}: reconciled well left the schema")
            require(latest[4] == row[4] or not _stated(row[4]), f"{api}: type was not the database label")
            reconciled[api] = latest if events else old[api]
            if events:
                history[api] = events
        else:
            require(len(row) == 14, f"{api}: new well failed the installed schema")
            reconciled[api] = row
    merged, stats = _joined(old, reconciled, "Wells")
    roster = [merged[row[2]] for row in installed]
    roster.extend(merged[api] for api in sorted(merged) if api not in old)
    require(len({row[2] for row in roster}) == len(roster) == len(merged), "Merged roster dropped or duplicated a well")
    require(all(len(row) == 14 for row in roster), "Merged well roster left the 14-column schema")
    backfilled, corrected = _tally(history)
    summary = {WELLS: len(roster), "inserted": stats["inserted"], "backfilled": backfilled,
               "corrected": corrected, "retained": stats["retained"], "matched": stats["matched"],
               "rejected": len(rejected)}
    inserted_keys = [api for api in merged if api not in old]
    reason = (f"Wells: inserted {stats['inserted']:,}, backfilled {backfilled:,}, "
              f"corrected {corrected:,}, retained {stats['retained']:,}, rejected {len(rejected):,}.")
    if inserted_keys:
        reason += " First new keys: " + ", ".join(inserted_keys[:8]) + "."
    if rejected:
        reason += " First rejection: " + rejected[0]
    reason = _coverage(reason, obs)
    changed = roster != installed or bool(history)
    if not changed:
        return _result(summary, reason=reason + " Installed roster unchanged.",
                       verified=not obs.get("incremental"))
    files = {WELLS: _save(stage, "NM_WELLS_POINTS", roster)}
    versions = [{"key": key, "before": old.get(key), "after": merged[key]}
                for key in [*history, *inserted_keys]]
    for rel, data in well_joins.well_joins(root, versions).items():
        files[rel] = _stage_bytes(stage, data, ".js")
    if history:
        files[WELL_REVISIONS] = _save(stage, "NM_WELL_REVISIONS",
                                      _revisions(root, WELL_REVISIONS, "NM_WELL_REVISIONS", history))
    facilities = _read(root / FAC, "NM_FACILITIES")["features"]
    for rel, data in depends.rebuild(root, roster, facilities, wells_changed=True, facilities_changed=False,
                                     checked=obs.get("checked"), old_well_count=len(installed),
                                     old_facility_count=len(facilities)).items():
        files[rel] = _stage_bytes(stage, data, Path(rel).suffix)
    return _result(summary, files, reason + " Status counts and roster dependencies were rebuilt in this pass.")


def _project_facility(attrs, geometry, *, county, county_code, status_code, districts):
    key = attrs["id"]
    require(isinstance(key, str) and re.fullmatch(r"[Ff][A-Za-z0-9]+", key), f"Bad facility id {key!r}")
    raw_type = attrs.get("type")
    require(raw_type is None or isinstance(raw_type, str), f"{key}: type must be the database label")
    label = raw_type.strip() if isinstance(raw_type, str) else raw_type
    x, y = _xy(attrs["longitude"], attrs["latitude"], key)
    gx, gy = _xy(geometry.get("x"), geometry.get("y"), key)
    require(abs(gx - x) < .001 and abs(gy - y) < .001, f"{key}: geometry disagrees with published point")
    x, y = round(x, 6), round(y, 6)
    match = re.search(r"\(([A-Za-z0-9]+)\)\s*$", label or "")
    district = attrs["district"]
    if district is not None and district not in districts:
        raise ValueError(f"{key}: unknown district {district!r}")
    edited = _date(attrs["last_edited_on"])
    if (edited or "")[:4] in ("1900", "9999"):
        edited = None
    props = {"id": key, "name": attrs["name"], "type_code": match.group(1) if match else None,
             "type": label, "status": attrs["status"], "status_code": status_code,
             "ogrid": str(attrs["ogrid"]) if attrs["ogrid"] is not None else None,
             "ogrid_name": attrs["ogrid_name"], "district": district,
             "district_code": districts.get(district), "county": county, "county_code": county_code,
             "ulstr": attrs["ulstr"], "latitude": y, "longitude": x,
             "effective_date": _date(attrs["effective_date"]), "last_edited_on": edited}
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [x, y]}, "properties": props}


def _apply_facility(prior, stated, provenance):
    # Reject an older edit as a unit before recording changes to any field.
    candidate, _ = merge.apply_delta({0: prior}, {0: stated})
    stated = candidate[0]
    latest = dict(prior)
    events = []
    for field in FAC_FIELDS:
        new = stated.get(field)
        old = prior.get(field)
        if not _stated(new):
            continue
        if field == "type":
            require(isinstance(new, str) and new.strip(), "type must be the database label")
        if not _stated(old):
            kind = "backfill"
        elif old != new:
            kind = "correction"
        else:
            continue
        latest[field] = new
        events.append({"field": field, "prior": old, "value": new, "kind": kind, **provenance})
    return latest, events


def _facilities(root, stage, obs):
    root = depends._root(root)
    installed = _read(root / FAC, "NM_FACILITIES")
    old = {f["properties"]["id"]: f for f in installed["features"]}
    require(len(old) == len(installed["features"]) and len(old) >= 5000, "Installed facility ID uniqueness failed")
    if obs.get("incremental") and not obs.get("path"):
        return _result({FAC: len(old), "inserted": 0, "backfilled": 0, "corrected": 0, "retained": len(old)},
                       reason=obs.get("coverage") or "Incremental facility census did not read attributes.",
                       verified=False)
    counties = _counties(root)
    locate = depends.county_lookup(root)
    districts = {"Hobbs": "01", "Artesia": "02", "Aztec": "03", "Santa Fe": "04"}
    provenance = _provenance(obs, obs.get("url") or "https://gis.emnrd.nm.gov/arcgis/rest/services/OCDView/Facilities_Public/FeatureServer/0")
    fresh, rejected = {}, []
    for attrs, geometry in _features(obs):
        key = attrs.get("id")
        try:
            if key in old:
                original = old[key]["properties"]
                county, county_code = original["county"], original["county_code"]
                status_code = original["status_code"]
            else:
                x, y = _xy(attrs["longitude"], attrs["latitude"], key)
                county = locate(x, y) or "CHECK"
                county_code = counties[county][0][-2:] if county != "CHECK" else None
                status_code = None
            item = _project_facility(attrs, geometry, county=county, county_code=county_code,
                                     status_code=status_code, districts=districts)
            if key in fresh:
                require(fresh[key] == item, f"{key}: conflicting duplicate facility in source")
                continue
            fresh[key] = item
        except ValueError as error:
            if "conflicting duplicate" in str(error):
                raise
            rejected.append(str(error))
    require(fresh, "Facilities: the pull produced no valid rows")
    if len(rejected) > max(50, len(fresh) // 20):
        raise ValueError("Facilities: too many rows failed validation. First rejection: " + rejected[0])
    reconciled, history = {}, {}
    for key, item in fresh.items():
        if key not in old:
            reconciled[key] = item
            continue
        latest, events = _apply_facility(old[key]["properties"], item["properties"], provenance)
        if not events:
            reconciled[key] = old[key]
            continue
        geometry = {"type": "Point", "coordinates": [latest["longitude"], latest["latitude"]]}
        reconciled[key] = {"type": "Feature", "geometry": geometry, "properties": latest}
        history[key] = events
    merged, stats = _joined(old, reconciled, "Facilities")
    features = [merged[feature["properties"]["id"]] for feature in installed["features"]]
    features.extend(merged[key] for key in sorted(merged) if key not in old)
    require(len({f["properties"]["id"] for f in features}) == len(features) == len(merged),
            "Merged facilities dropped or duplicated an id")
    backfilled, corrected = _tally(history)
    summary = {FAC: len(features), "inserted": stats["inserted"], "backfilled": backfilled,
               "corrected": corrected, "retained": stats["retained"], "matched": stats["matched"],
               "rejected": len(rejected)}
    inserted_keys = [key for key in merged if key not in old]
    reason = (f"Facilities: inserted {stats['inserted']:,}, backfilled {backfilled:,}, "
              f"corrected {corrected:,}, retained {stats['retained']:,}, rejected {len(rejected):,}.")
    if inserted_keys:
        reason += " First new keys: " + ", ".join(inserted_keys[:8]) + "."
    if rejected:
        reason += " First rejection: " + rejected[0]
    reason = _coverage(reason, obs)
    changed = features != installed["features"] or bool(history)
    if not changed:
        return _result(summary, reason=reason + " Installed facilities unchanged.",
                       verified=not obs.get("incremental"))
    value = {**installed, "features": features}
    files = {FAC: _save(stage, "NM_FACILITIES", value)}
    if history:
        files[FAC_REVISIONS] = _save(stage, "NM_FACILITY_REVISIONS",
                                     _revisions(root, FAC_REVISIONS, "NM_FACILITY_REVISIONS", history))
    wells = _read(root / WELLS, "NM_WELLS_POINTS")
    for rel, data in depends.rebuild(root, wells, features, wells_changed=False, facilities_changed=True,
                                     checked=obs.get("checked"), old_well_count=len(wells),
                                     old_facility_count=len(installed["features"])).items():
        files[rel] = _stage_bytes(stage, data, Path(rel).suffix)
    return _result(summary, files, reason + " Facility dependencies were rebuilt in this pass.")





def shared_files(view, stage, candidates, observations, shared):
    """Derive shared files once from the two accepted, staged rosters."""
    wells = _read(Path(candidates[WELLS]), "NM_WELLS_POINTS")
    facilities = _read(Path(candidates[FAC]), "NM_FACILITIES")["features"]
    checked = max(observations[k]["checked"] for k in ("wells", "facilities"))
    combined = depends.rebuild(view, wells, facilities, wells_changed=True, facilities_changed=True,
                               checked=checked, old_well_count=len(_read(view / WELLS, "NM_WELLS_POINTS")),
                               old_facility_count=len(_read(view / FAC, "NM_FACILITIES")["features"]))
    return {k: _stage_bytes(stage, v, Path(k).suffix) for k, v in combined.items() if k in shared}


def _date_label(value):
    names = "January February March April May June July August September October November December".split()
    return f"{names[value.month-1]} {value.day}, {value.year}"


def _text_candidate(stage, value, suffix):
    path = stage / (uuid.uuid4().hex + suffix)
    raw = value.encode("utf-8")
    with path.open("xb") as stream:
        stream.write(raw)
        stream.flush()
        os.fsync(stream.fileno())
    require(path.read_bytes() == raw, "Candidate readback failed")
    return str(path)


def _shapely():
    try:
        import shapely
        if not hasattr(shapely, "contains_xy"):
            raise ImportError
        return shapely
    except ImportError as exc:
        raise NotImplementedError("Shapely 2 is required for the statewide spatial comparison.") from exc


def _ose(root, stage, obs):
    # The statewide edition stores 16-column arrays and maps them to objects
    # in JS. Preserve its exact projection and export schema for new editions.
    shp = _shapely()
    text = (root / OSE).read_text(encoding="utf-8-sig")
    head = "window.OSE_LOCAL="
    require(text.startswith(head), "Unknown OSE assignment")
    installed, end = json.JSONDecoder().raw_decode(text, len(head))
    suffix = text[end:]
    require(suffix.startswith(".map(([objectid,pod_file,pod_rec_nb,"), "Unknown OSE projection")
    del text
    counties = _counties(root)
    codes = "BE CA CH CI CO CU DB DA ED GR GU HA HI LE LI LA LU MK MO OT QU RA RO SJ SM SA SF SI SO TA TO UN VA"
    names = dict(zip(codes.split(), sorted(counties), strict=True))
    shapes = {k: shp.geometry.shape(v[1]) for k, v in counties.items()}
    for shape in shapes.values():
        shp.prepare(shape)
    info = "OSE-Overlay-QA/coverage.json"
    coverage = json.loads((root / info).read_text(encoding="utf-8-sig"))
    require(len(installed) == coverage["included"] == 275176, "Invalid OSE installed count")
    require(len(coverage["dumpDates"]) == 1, "OSE mixed installed vintages")
    previous = next(iter(coverage["dumpDates"]))
    excluded, kept, dates = Counter(), Counter(), Counter()
    index = 0
    for a, g in _features(obs):
        name = names.get(a["county"])
        if not name or g.get("x") is None:
            excluded["no location or county"] += 1
            continue
        x, y = _xy(g["x"], g["y"], a["FID"], local=False)
        if not shp.contains_xy(shapes[name], x, y):
            excluded["county conflict"] += 1
            continue
        _xy(x, y, a["FID"])
        stamp = _date(a["dump_date"])
        record = [str(a["FID"]), a["pod_file"], str(a["pod_rec_nb"]), name.upper(),
                  a["use_of_wel"], a["pod_status"], a["datum"], a["utm_zone"],
                  a["easting"], a["northing"], a["xy_source"], a["xy_accurac"],
                  a["utm_accura"], previous, round(x, 8), round(y, 8)]
        require(index < len(installed) and installed[index] == record,
                f"OSE {a['FID']}: mapped attributes, ID or coordinates changed")
        dates[stamp] += 1
        kept[name] += 1
        index += 1
    require(index == len(installed) and obs["count"] == coverage["sourceRows"]
            and kept == coverage["counties"] and excluded == coverage["excluded"],
            "Statewide OSE counts, county joins or exclusion reasons changed")
    counts = {OSE: index, info: sum(excluded.values())}
    if dates == coverage["dumpDates"]:
        return _result(counts)
    require(len(dates) == 1, "Mixed OSE snapshot dates")
    stamp = next(iter(dates))
    before, after = dt.date.fromisoformat(previous), dt.date.fromisoformat(stamp)
    require(after > before, "OSE snapshot date regressed")
    code = "OSE-Overlay-QA/integrated-ose.js"
    script = (root / code).read_text(encoding="utf-8-sig")
    previous_label, label = _date_label(before), _date_label(after)
    require(script.count(previous_label) >= 4, "OSE date labels incomplete")
    script = script.replace(previous_label, label)
    link = "coverage.href='" + info + "'"
    replacement = "coverage.href=window.NMFreshPath('" + info + "')"
    require(link in script or replacement in script, "OSE coverage link missing")
    script = script.replace(link, replacement)
    coverage.update(dumpDates=dict(dates), source_jsonl_sha256=obs["sha256"])
    for row in installed:
        row[13] = stamp
    payload = head + json.dumps(installed, separators=(",", ":"), allow_nan=False) + suffix
    result = _result(counts, {OSE: _text_candidate(stage, payload, ".js"),
                            code: _text_candidate(stage, script, ".js"),
                            info: _text_candidate(stage, json.dumps(coverage, indent=2) + "\n", ".json")},
                   f"OSE snapshot {label}. All {index:,} POD joins and county totals verified.")
    return dict(result, period=stamp, vintage="Dump " + stamp)


def _rings(geometry):
    require(geometry["type"] in ("Polygon", "MultiPolygon"), "Expected polygon geometry")
    groups = geometry["coordinates"]
    return groups if geometry["type"] == "Polygon" else [r for poly in groups for r in poly]


def _boundary(ring, digits):
    # Independent of ring start, winding or order; retain every mapped vertex.
    points = []
    for coord in ring:
        x, y = _xy(*coord[:2], "Polygon vertex", local=False)
        pt = round(x, digits), round(y, digits)
        if not points or pt != points[-1]:
            points.append(pt)
    require(len(points) >= 4 and points[0] == points[-1], "Unclosed or collapsed polygon")
    points.pop()
    require(len(set(points)) >= 3, "Degenerate polygon")
    smallest = min(points)
    return min(tuple(order[i:] + order[:i]) for order in (points, points[::-1])
               for i, p in enumerate(order) if p == smallest)


def _polygon_key(attrs, rings, digits):
    return json.dumps(attrs, sort_keys=True, allow_nan=False), tuple(sorted(_boundary(r, digits) for r in rings))


def _state_leases(root, stage, obs):
    installed = _read(root / SLO, "NM_STATE_LEASES")["features"]
    # The statewide release is uncut. Keep repeated UNIQUEKEY tracts and
    # compare every ring at the six-decimal precision of the release.
    old = Counter(_polygon_key(f["properties"], _rings(f["geometry"]), 6) for f in installed)
    new = Counter()
    for a, g in _features(obs):
        rings = g["rings"]
        require(rings and a["UNIQUEKEY"], "SLO invalid tract")
        attrs = {"id":a["UNIQUEKEY"], "status":a["STATUS"], "acres":a["LSE_ACRG"],
                 "eff":_date(a["VEREFF_DTE"]), "lessee":a["OGRID_NAM"], "ogrid":a["OGRID_CDE"]}
        require(_number(attrs["acres"]) and attrs["acres"] >= 0, "SLO acreage invalid")
        require((_date(a["VERTRM_DTE"]) or "").startswith("9999-12-31"), "SLO termination convention changed")
        new[_polygon_key(attrs, rings, 6)] += 1
    require(sum(new.values()) == len(installed) == 5845, f"SLO {sum(new.values())} vs {len(installed)} tracts")
    require(old == new, "SLO tract joins, geometry or lease listings changed. Rebuild dependent layers together.")
    return _result({SLO:len(installed)})


def _surface(root, stage, obs):
    # Reproduce the statewide release's Census clip and even-odd geometry.
    shp = _shapely()
    border = shp.union_all([shp.geometry.shape(v[1]) for v in _counties(root).values()])
    border = border.simplify(.00008, preserve_topology=True)
    shp.prepare(border)
    def polyitems(g):
        if g.geom_type == "Polygon":
            for r in (g.exterior, *g.interiors):
                coords = [[round(x, 5), round(y, 5)] for x, y in r.coords]
                if len({tuple(x) for x in coords}) >= 3:
                    yield coords
        elif g.geom_type in ("MultiPolygon", "GeometryCollection"):
            for part in g.geoms:
                yield from polyitems(part)
    def clip(ring):
        if len(ring) < 4 or not any(-109.065 <= x <= -102.98 and 31.30 <= y <= 37.02 for x, y in ring):
            return []
        p = shp.geometry.Polygon(ring)
        if shp.contains_properly(border, p):
            return [ring]
        if not p.is_valid:
            p = shp.make_valid(p)
        if not shp.intersects(border, p):
            return []
        return list(polyitems(shp.intersection(p, border)))
    categories = {"BLM":"BLM", "ST":"State", "STATE":"State", "SLO":"State", "PVT":"Private",
                  "USFS":"USFS", "NPS":"NPS", "DOD":"DoD", "USBR":"USBR", "BIA":"BIA",
                  "UND":"Undetermined", "TRIB":"Tribal", "LG":"Local", "LOC":"Local"}
    original = _read(root / SMA, "NM_SURFACE_OWNERSHIP")
    require(original["fillRule"] == "evenodd", "SMA fill rule changed")
    def key(attributes, rings):
        # The released display contains tiny, occasionally collapsed
        # fragments from the state clip. Require their exact coordinates,
        # sequence and multiplicity rather than simplifying them again.
        return json.dumps([attributes, rings], sort_keys=True, separators=(",", ":"), allow_nan=False)
    old = Counter(key(f["properties"], _rings(f["geometry"])) for f in original["features"])
    new = Counter()
    for a, g in _features(obs):
        props = {key:a[key] for key in ("ADMIN_AGENCY_CODE", "ADMIN_UNIT_NAME", "ADMIN_DEPT_CODE")}
        props["category"] = categories.get(props["ADMIN_AGENCY_CODE"], "Other federal")
        rings = [clipped for ring in g.get("rings", []) for clipped in clip(ring)]
        if rings:
            new[key(props, rings)] += 1
    require(sum(old.values()) == sum(new.values()) == 17, "SMA agency count changed")
    require(old == new, "SMA agency or polygon changes need a coordinated rebuild")
    return _result({SMA:sum(old.values())})


def _sheet(path):
    """Read just columns B:D of the first ONRR bridge sheet, never execute workbook code."""
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with zipfile.ZipFile(path) as archive:
        require(sum(i.file_size for i in archive.infolist()) <= 512*1024*1024, "Oversized ONRR workbook")
        shared = []
        if "xl/sharedStrings.xml" in archive.namelist():
            with archive.open("xl/sharedStrings.xml") as strings:
                for _, elem in ET.iterparse(strings):
                    if elem.tag == ns + "si":
                        shared.append("".join(t.text or "" for t in elem.iter(ns + "t")))
                        elem.clear()
        with archive.open("xl/worksheets/sheet1.xml") as sheet:
            for _, row in ET.iterparse(sheet):
                if row.tag != ns + "row":
                    continue
                values = {}
                for cell in row.findall(ns + "c"):
                    col = re.sub("[0-9]", "", cell.attrib["r"])
                    if col not in ("B", "C", "D"):
                        continue
                    kind = cell.get("t", "n")
                    value = cell.findtext(ns + "v")
                    if kind == "s" and value:
                        value = shared[int(value)]
                    elif kind == "inlineStr":
                        value = "".join(t.text or "" for t in cell.iter(ns + "t"))
                    elif kind == "n" and value:
                        number = float(value)
                        value = str(int(number) if number.is_integer() else number)
                    values[col] = (value or "").strip().upper()
                yield tuple(values.get(k, "") for k in "BCD")
                row.clear()


def _onrr(root, stage, obs):
    files = {key:_physical(path) for key, path in obs["inputs"].items()}
    require(set(files) == {"XREF.txt", "ALwState.xlsx", "saaname.xlsx"}, "Incomplete ONRR source set")
    leases, agreements = {}, {}
    for i, (_, code, serial) in enumerate(_sheet(files["ALwState.xlsx"])):
        if i >= 6 and code and serial:
            leases[code] = serial
    for i, (first, second, serial) in enumerate(_sheet(files["saaname.xlsx"])):
        if i >= 8 and serial:
            for code in (first, second):
                if code:
                    agreements[code] = serial
    require(leases and agreements, "ONRR crosswalk schema or IDs missing")
    def ids(name):
        data = _read(root / ("data/" + name + ".js"), "NM_" + name.upper())
        return {f["properties"]["nr"] for f in data["features"]}
    ag, pa, ls = ids("agreements"), ids("participating"), ids("leases")
    require(ag and pa and ls, "Missing ONRR agreement, PA or lease identifiers")
    installed = _read(root / ONRR, "NM_ONRR_HOLDING")
    fields = ("agreement", "kind", "onrr_agreement_nbr", "agreement_agency_nbr", "onrr_lease_nbr",
              "contract_name", "contract_type", "pa_form_name", "subdivision", "lease_agency",
              "lease_mlrs", "lease_in_map", "area_pct", "area_amount", "status", "eff_date")
    out = stage / (uuid.uuid4().hex + ".csv")
    count = 0
    matched = defaultdict(list)
    with files["XREF.txt"].open("r", encoding="utf-8-sig", newline="") as infile, \
            out.open("x", encoding="utf-8", newline="") as output:
        reader = csv.DictReader(infile, delimiter="|")
        writer = csv.writer(output)
        writer.writerow(fields)
        for row in reader:
            cn = row["Contract Number"].strip().upper()
            aan = row["Agreement Agency Number"].strip().upper()
            key = next((k for k in (cn, aan, agreements.get(cn), agreements.get(aan))
                        if k and (k in ag or k in pa)), None)
            if not key:
                continue
            agency = row["Lease Agency Number"].strip().upper()
            lease = agency if agency in ls else leases.get(agency, "")
            kind = "PA" if key in pa else "AGREEMENT"
            writer.writerow((key, kind, cn, aan, row["Related Con Nbr"].strip().upper(), row["Contract Name"],
                             row["Contract Type"], row["PA/Form Name"], row["Subdivision Number"], agency,
                             lease, lease in ls, row["Area Percentage"], row["Area Amount"], row["Status"],
                             row["Con XRef Eff Date"]))
            count += 1
            if row["Status"] == "A" and lease in ls:
                matched[kind, key].append([lease, count + 1, agency, row["Subdivision Number"]])
    require(count == installed["extractRows"] >= 5000,
            f"ONRR extract has {count:,} vs {installed['extractRows']:,} installed rows")
    with out.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    require(checksum == installed["extractSha256"].lower(),
            "ONRR association extract changed. The dependent holdings and verdicts must be rebuilt together.")
    for key, case in installed["cases"].items():
        if case["source"] == "ONRR":
            require(case["leases"] == matched[case["kind"], key], f"ONRR lease join mismatch for {key}")
    return _result({ONRR:len(installed["cases"]), "update-data/holding-refresh/onrr-association-extract.csv":count},
                   reason=f"All three ONRR inputs rebuild the pinned {count:,}-row extract. Lease joins verified.")


def reconcile(source, observation, root, stage):
    handlers = {"grid_counties": _grid_counties, "wells": _wells, "facilities": _facilities, "ose": _ose, "state_leases": _state_leases,
                "surface_ownership": _surface, "onrr": _onrr}
    handler = handlers.get(source["id"])
    if not handler:
        raise NotImplementedError(source.get("reason") or "No verified conversion to the installed layer format")
    try:
        return handler(root, _physical(stage), observation)
    except (KeyError, TypeError, IndexError, OverflowError, AttributeError) as error:
        raise ValueError(f"{source['id']}: schema or join failure ({error})") from error
