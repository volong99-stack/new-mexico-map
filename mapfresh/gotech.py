"""Verify a county/year GO-TECH ZIP against the installed archive receipt.

The DCA shards project just a subset of each annual CSV. They cannot establish
that the original water, CO2, land and identification fields are unchanged.
Only a ZIP proven by its packaged SHA-256 can bootstrap a CSV member pin.
"""
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import zipfile

from arcgis import physical_stage


HEADER = ("PropertyName WellID API OgridName Township Range Section Unit CountyName "
          "Formation LandType PoolName").split() + [
              f"{prefix}{month}" for prefix in ("Oil", "Gas", "Water", "CO2", "Days")
              for month in range(1, 13)] + ["Year"]


def _catalog(source, root):
    path = root / "dca-data/catalog.js"
    script = path.read_text(encoding="utf-8-sig")
    catalog = json.JSONDecoder().raw_decode(script[script.index("{"):])[0]
    matches = [x for x in catalog["sources"] if x["id"] == source["sourceId"]]
    if len(matches) != 1 or any(matches[0][k] != source[k] for k in
                               ("url", "member", "archive", "county", "year", "sha256")):
        raise ValueError("GO-TECH registry does not match the installed DCA receipt")


def _verify_csv(data, source):
    # Decode western text one-to-one. The digest covers original bytes, not
    # decoded text or a normalized subset of production columns.
    prefixes = {"Chaves": "005", "Colfax": "007", "De Baca": "011", "Eddy": "015",
                "Guadalupe": "019", "Harding": "021", "Lea": "025", "McKinley": "031",
                "Mora": "033", "Otero": "035", "Rio Arriba": "039", "Roosevelt": "041",
                "Sandoval": "043", "San Juan": "045", "Santa Fe": "049", "Union": "059"}
    prefix = "30" + prefixes[source["county"]]
    year = str(source["year"])
    # Published names include unescaped internal quotes (e.g. MUSKEGON "17").
    # Use the CSV reader's native tolerance, still requiring exact width, keys
    # and a byte-for-byte match of all original fields before accepting data.
    rows = csv.reader(io.TextIOWrapper(io.BytesIO(data), encoding="latin-1", newline=""))
    if next(rows, None) != HEADER:
        raise ValueError("GO-TECH CSV schema changed (expected 73 published columns)")
    count = 0
    for n, row in enumerate(rows, 2):
        if len(row) != len(HEADER):
            raise ValueError(f"GO-TECH row {n} has {len(row)} columns, expected {len(HEADER)}")
        if (row[8].casefold() != source["county"].casefold() or row[-1] != year
                or not row[2].startswith(prefix) or not re.fullmatch(r"[0-9]{10}", row[2])):
            raise ValueError(f"GO-TECH county, API or year mismatch at CSV row {n}")
        # Multiple pools/operators for one API-year are legitimate. Preserve
        # the count and order of *every* row, including withheld records.
        count += 1
    if count == 0:
        raise ValueError("GO-TECH archive contains no production rows")
    return count


def reconcile(source, observation, root, stage):
    """Return unchanged only on a ZIP or previously verified CSV byte match."""
    _catalog(source, root)
    folder = physical_stage(stage)
    path = Path(observation["path"])
    if (not path.is_relative_to(folder) or path.resolve(strict=True) != path
            or path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError("GO-TECH file is outside the verified stage")
    pin = observation.get("pin") or {}
    if observation.get("url") != source["url"]:
        raise ValueError("GO-TECH source URL mismatch")
    with path.open("rb") as fp:
        digest = hashlib.file_digest(fp, "sha256").hexdigest()
        if digest != observation["sha256"]:
            raise ValueError("GO-TECH staged ZIP failed SHA-256 readback")
        fp.seek(0)
        with zipfile.ZipFile(fp) as z:
            members = z.infolist()
            if len(members) != 1 or members[0].filename != source["member"]:
                raise ValueError("GO-TECH ZIP must contain exactly the expected county/year CSV")
            if members[0].file_size > 128 * 1024 * 1024:
                raise ValueError("Oversized GO-TECH CSV")
            data = z.read(members[0])  # also verifies ZIP CRC; never extract paths
    csv_digest = hashlib.sha256(data).hexdigest()
    count = _verify_csv(data, source)
    observation.update(memberSha256=csv_digest, rowCount=count)
    if digest == source["sha256"].lower():
        reason = "ZIP SHA-256 matches the installed DCA receipt."
    elif (pin.get("url") == source["url"] and pin.get("memberSha256") == csv_digest
          and pin.get("rowCount") == count):
        reason = "The ZIP was repacked. The full CSV matches the verified installed member."
    else:
        why = ("The CSV changed." if pin.get("memberSha256") else
               "The installed receipt has no independently verified CSV digest.")
        raise ValueError(f"GO-TECH ZIP changed. {why} Production, decline and holding joins "
                         "require a coordinated rebuild. Installed data retained.")
    return dict(changed=False, files={}, counts={source["member"]: count},
                reason=f"{reason} Validated all {count:,} API, county and year records.")
