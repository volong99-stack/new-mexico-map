"""Rebuild the files that are functions of the well and facility rosters.

Unchanged rosters produce no files. Federal lease, agreement, and
participating-area layers are not inputs to these writers.
"""
import json
import math
import re
from collections import defaultdict
from pathlib import Path

WELLS = "data/wells-points.js"
COUNTS = "data/status-counts.js"
FAC = "data/facilities.js"
INVENTORY = "sublayers/inventory.js"
STATUS = "update-data/data-status.js"
CATEGORY = "coverage/county-category.csv"
UNMATCHED = "coverage/ulstr-unmatched.csv"
COVERAGE = "coverage.html"
README = "README.md"
UNIT = re.compile(r"^([A-Za-z])-(\d{1,2})-(\d{1,2})([NSns])-(\d{1,2})([EWew])$")
SEC = re.compile(r"^(\d{1,2})-(\d{1,2})([NSns])-(\d{1,2})([EWew])$")
LOT = re.compile(r"^(\d{1,2})-(\d{1,2})-(\d{1,2})([NSns])-(\d{1,2})([EWew])$")
FEDERAL = {
    "data/leases.js", "data/agreements.js", "data/participating.js",
    "data/onrr-holding.js", "surface-ownership/blm-sma-lea-eddy.js",
}


def _load_assign(path, name):
    text = Path(path).read_text(encoding="utf-8-sig")
    prefix, equal, raw = text.partition("=")
    if not equal or prefix.strip() != "window." + name:
        raise ValueError(f"{Path(path).name}: missing window.{name}")
    return json.loads(raw.strip().removesuffix(";"))


def _newline(raw):
    return b"\r\n" if b"\r\n" in raw else b"\n"


def _root(root):
    """Accept the map directory or the version view. A path's own root is the drive."""
    if type(root).__name__ == "View":
        root = root.root
    return Path(root)


def county_lookup(root):
    """Even-odd point in county. One hit returns the name. Anything else returns None."""
    data = _load_assign(_root(root) / "data/counties.js", "NM_COUNTIES")
    buckets = defaultdict(list)
    for feature in data["features"]:
        name = feature["properties"]["name"].removesuffix(" County")
        geom = feature["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            for ring in poly:
                for (x, y), (u, v) in zip(ring, ring[1:]):
                    lo, hi = (y, v) if y <= v else (v, y)
                    for band in range(math.floor(lo * 100), math.floor(hi * 100) + 1):
                        buckets[band].append((name, x, y, u, v))

    def lookup(x, y):
        hits = set()
        for name, x0, y0, x1, y1 in buckets.get(math.floor(y * 100), ()):
            if (y0 > y) != (y1 > y):
                if y1 != y0 and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
                    hits.symmetric_difference_update((name,))
        if len(hits) == 1:
            return next(iter(hits))
        return None

    return lookup


def _land(value):
    text = value.strip() if isinstance(value, str) else ""
    matched = UNIT.match(text) or LOT.match(text)
    if matched:
        sec, tnum, tdir, rnum, rdir = (matched.group(2), matched.group(3), matched.group(4),
                                       matched.group(5), matched.group(6))
    else:
        matched = SEC.match(text)
        if not matched:
            return None
        sec, tnum, tdir, rnum, rdir = (matched.group(1), matched.group(2), matched.group(3),
                                       matched.group(4), matched.group(5))
    township = f"T{int(tnum)}{tdir.upper()} R{int(rnum)}{rdir.upper()}"
    return township, f"{township} S{int(sec)}"


def _grids(root):
    root = _root(root)
    sections = _load_assign(root / "data/sections.js", "NM_SECTIONS")
    townships = _load_assign(root / "data/townships.js", "NM_TOWNSHIPS")
    return ({f["properties"]["key"] for f in sections["features"]},
            {f["properties"]["key"] for f in townships["features"]})


def unmatched_rows(wells, section_keys, township_keys):
    """Same classification the installed unmatched file was built with.

    A land description that does not match the unit, lot, or section pattern
    is left off the list, except the one blank token the file already flags.
    """
    rows = []
    for well in wells:
        raw = well[8] if isinstance(well[8], str) else ""
        parsed = _land(raw)
        if parsed is None:
            if raw.strip() == "00-00 -00":
                rows.append((well[2].replace("-", ""), raw, well[7], "", "invalid ULSTR"))
            continue
        township, section = parsed
        if township not in township_keys:
            reason = "no township key"
        elif section not in section_keys:
            reason = "no section key"
        else:
            continue
        rows.append((well[2].replace("-", ""), raw, well[7], section, reason))
    return rows


def _read_unmatched(path):
    raw = Path(path).read_bytes()
    text = raw.decode("utf-8-sig")
    rows = []
    for line in text.splitlines()[1:]:
        if line:
            api, ulstr, county, key, reason = line.split(",")
            rows.append((api, ulstr, county, key, reason))
    return rows, raw.startswith(b"\xef\xbb\xbf"), _newline(raw)


def _write_unmatched(rows, bom, newline):
    body = ["api,ULSTR,county,key,reason"]
    body.extend(",".join(row) for row in rows)
    data = newline.join(line.encode("utf-8") for line in body) + newline
    return (b"\xef\xbb\xbf" + data) if bom else data


def _status_counts(wells, previous):
    built = {}
    for row in wells:
        status, county = row[5], row[7]
        group = built.setdefault(status, {})
        group[county] = group.get(county, 0) + 1
    ordered = {}
    counties = []
    for status, old in previous.items():
        for county in old:
            if county != "total" and county not in counties:
                counties.append(county)
    for status in previous:
        group = {county: built.get(status, {}).get(county, 0) for county in counties}
        group["total"] = sum(group.values())
        ordered[status] = group
        built.pop(status, None)
    for status in sorted(built):
        group = {county: built[status].get(county, 0) for county in counties}
        group["total"] = sum(group.values())
        ordered[status] = group
    if sum(group["total"] for group in ordered.values()) != len(wells):
        raise ValueError("Rebuilt status totals do not equal the well roster")
    return ordered


def _inventory(wells, previous):
    status, kind, direction = {}, {}, {}
    for row in wells:
        status[row[5]] = status.get(row[5], 0) + 1
        label = "CO2" if row[4] == "C02" else row[4]
        kind[label] = kind.get(label, 0) + 1
        direct = row[13] or "— not recorded —"
        direction[direct] = direction.get(direct, 0) + 1

    def order(old, new):
        out = {key: new.get(key, 0) for key in old}
        for key in sorted(new):
            if key not in out:
                out[key] = new[key]
        return out

    rebuilt = dict(previous)
    rebuilt["status"] = order(previous["status"], status)
    rebuilt["type"] = order(previous["type"], kind)
    rebuilt["direction"] = order(previous["direction"], direction)
    return rebuilt


def _category(path, well_counts, facility_counts):
    raw = Path(path).read_bytes()
    newline = _newline(raw)
    text = raw.decode("utf-8-sig")
    lines = text.splitlines()
    header = lines[0].split(",")
    well_at = header.index("wells")
    fac_at = header.index("facilities")
    changed = False
    out = [lines[0]]
    for line in lines[1:]:
        if not line:
            continue
        cells = line.split(",")
        county = cells[0]
        if county in well_counts and cells[well_at] != str(well_counts[county]):
            cells[well_at] = str(well_counts[county])
            changed = True
        if county in facility_counts and cells[fac_at] != str(facility_counts.get(county, 0)):
            cells[fac_at] = str(facility_counts.get(county, 0))
            changed = True
        out.append(",".join(cells))
    if not changed:
        return None
    data = newline.join(line.encode("utf-8") for line in out) + newline
    return (b"\xef\xbb\xbf" + data) if raw.startswith(b"\xef\xbb\xbf") else data


def _comma(value):
    return f"{value:,}"


def patch_coverage_rows(text, well_counts, facility_counts):
    """Rewrite only the County counts table. Cells keep thousands separators."""
    start = text.find("<h2>County counts</h2>")
    if start < 0:
        raise ValueError("County counts table is missing")
    end = text.find("</table>", start)
    if end < 0:
        raise ValueError("County counts table is missing")
    end += len("</table>")

    def row(match):
        county = match.group(1)
        wells = int(match.group(2).replace(",", ""))
        facilities = int(match.group(3).replace(",", ""))
        if county in well_counts:
            wells = well_counts[county]
        if county in facility_counts:
            facilities = facility_counts[county]
        return f"<tr><td>{county}</td><td>{wells:,}</td><td>{facilities:,}</td>"

    block = re.sub(r"<tr><td>([^<]+)</td><td>([\d,]+)</td><td>([\d,]+)</td>", row, text[start:end])
    return text[:start] + block + text[end:]


def _readme(path, well_total, facility_total, old_wells, old_facilities):
    file = Path(path)
    if not file.exists():
        return None
    text = file.read_text(encoding="utf-8")
    updated = text.replace(f"{_comma(old_wells)} public OCD surface wells and {_comma(old_facilities)} facilities",
                           f"{_comma(well_total)} public OCD surface wells and {_comma(facility_total)} facilities", 1)
    if updated == text:
        return None
    newline = _newline(file.read_bytes())
    return updated.encode("utf-8").replace(b"\r\n", b"\n").replace(b"\n", newline)


def _assign(name, value, newline):
    body = json.dumps(value, ensure_ascii=True, separators=(",", ":"))
    return (f"window.{name}={body};".encode("ascii") + newline)


def _inventory_bytes(value):
    body = json.dumps(value, ensure_ascii=True, separators=(", ", ": "))
    return f"window.NMSublayerInventory={body};\r\n".encode("ascii")


def rebuild(root, wells, facilities, *, wells_changed, facilities_changed, checked, old_well_count, old_facility_count):
    """Return {relative path: bytes} for dependencies whose bytes actually change."""
    root = _root(root)
    files = {}
    previous_counts = _load_assign(root / COUNTS, "NM_STATUS_COUNTS")
    counts = _status_counts(wells, previous_counts)
    if counts != previous_counts:
        raw = (root / COUNTS).read_bytes()
        files[COUNTS] = _assign("NM_STATUS_COUNTS", counts, _newline(raw))
    well_counts = {}
    for row in wells:
        well_counts[row[7]] = well_counts.get(row[7], 0) + 1
    facility_counts = {}
    for feature in facilities:
        county = feature["properties"]["county"]
        if county != "CHECK":
            facility_counts[county] = facility_counts.get(county, 0) + 1
    unmatched_now = None
    if wells_changed:
        inventory_now = json.loads((root / INVENTORY).read_text(encoding="utf-8-sig").split("=", 1)[1].strip().removesuffix(";"))
        inventory = _inventory(wells, inventory_now)
        if inventory != inventory_now:
            data = _inventory_bytes(inventory)
            if data != (root / INVENTORY).read_bytes():
                files[INVENTORY] = data
        section_keys, township_keys = _grids(root)
        fresh = unmatched_rows(wells, section_keys, township_keys)
        current, bom, newline = _read_unmatched(root / UNMATCHED)
        unmatched_now = len(fresh)
        if set(fresh) != set(current):
            fresh_set = set(fresh)
            kept = [row for row in current if row in fresh_set]
            have = set(kept)
            extra = sorted((row for row in fresh if row not in have), key=lambda item: item[0])
            files[UNMATCHED] = _write_unmatched(kept + extra, bom, newline)
    if wells_changed or facilities_changed:
        category = _category(root / CATEGORY, well_counts if wells_changed else {},
                             facility_counts if facilities_changed else {})
        if category is not None:
            files[CATEGORY] = category
        original = (root / COVERAGE).read_text(encoding="utf-8")
        replaced = patch_coverage_rows(original,
                                        well_counts if wells_changed else {},
                                        facility_counts if facilities_changed else {})
        replaced = replaced.replace(f"<b>{_comma(old_well_count)} wells</b>",
                                    f"<b>{_comma(len(wells))} wells</b>", 1)
        replaced = replaced.replace(f"<b>{_comma(old_facility_count)} facilities</b>",
                                    f"<b>{_comma(len(facilities))} facilities</b>", 1)
        if unmatched_now is not None:
            found = re.search(r"([\d,]+) unmatched well land descriptions", original)
            if found:
                replaced = replaced.replace(f"{found.group(1)} unmatched well land descriptions",
                                            f"{_comma(unmatched_now)} unmatched well land descriptions", 1)
        if replaced != original:
            files[COVERAGE] = replaced.encode("utf-8")
        readme = _readme(root / README, len(wells), len(facilities), old_well_count, old_facility_count)
        if readme is not None:
            files[README] = readme
        status = json.loads((root / STATUS).read_text(encoding="utf-8-sig").split("=", 1)[1].strip().removesuffix(";"))
        if wells_changed:
            status["wells"]["count"] = len(wells)
            status["wells"]["last_success"] = checked
        if facilities_changed:
            status["facilities"]["count"] = len(facilities)
            status["facilities"]["last_success"] = checked
        raw = (root / STATUS).read_bytes()
        data = _assign("NM_DATA_STATUS", status, _newline(raw))
        if data != raw:
            files[STATUS] = data
    if FEDERAL.intersection(files):
        raise ValueError("Federal layers were staged")
    return files
