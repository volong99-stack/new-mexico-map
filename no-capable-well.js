/* NMNoCapableWell — leases / CAs / PAs with no actually-producing well, plus operator standing and the idle-well ranking.
   New Mexico Map. Public Lea/Eddy screen with statewide scope and completion evidence checks.

   RULE SET (Dec 30, 2026; supersedes any earlier wording below). Applied per case, in this order:
   1. Term first, from the case's own dates: recorded MLRS end date; else ONRR's; else the standard term
      (leases 10 years, CAs 2 years). A verdict relying on a computed end carries CHECK. PAs and units have no standard term.
   2. Production: only the completion that is itself producing holds. Producing = OCD volumes show oil or gas in
      August 2026 or later, including "New" completions with reported flow. Shut-in history and TA status
      are case-by-case capability reviews only. No well status establishes paying quantities.
      Cancelled, never-drilled and plugged completions, and injection, disposal, water-supply, gas-storage and
      miscellaneous wells, do not hold.
   3. An Authorized CA in its term holds its committed leases from its effective date.
   4. CAs and PAs are formation specific (any one of the case's formations is enough); leases are not; units are
      bounded by the formations they specify. Points only: no lines between points. Well paths are display only.
   Dec 29 decisions supersede the three old questions in the fact bundle. Three cases remain set aside.
   OCD and GO-TECH facts are assembled in the statewide build. The page loads the newest
   data file on open and before each run, and the panel shows its as-of date and the last check.
   Idle history corroborates prior production for shut-in wells. An Active label alone is insufficient.
   PAs are read from window.NM_PARTICIPATING (data/participating.js) when that file has features.
   Highlight uses its own overlay and does not turn other layers on.
   Dec 29 rulings: a well is inside a case if its surface point OR recorded bottom hole is inside.
   Listed leases, CAs and PAs are Authorized only. Operator ranking uses OCD counts. Computed counts are informational.
   Dec 29 take-point ruling: "Surface hole location for vertical wells is ok, for
   horizontal wells, it can be misleading. Only the take points matters. Production comes from the take points."
   Dec 29 drop-the-segments decision: DROP THE SEGMENTS. Points only. Supersedes the
   earlier segment version (08DB5440), which also counted the straight line between consecutive bottom holes.
   Applied with the data the map has (data/bottom-holes.js directionFlag and bottomHoleRecords; no take-point
   fields exist in the map data):
   - Vertical (V) wells: unchanged, surface point OR primary recorded bottom hole.
   - Horizontal (H) and directional (D) wells: the surface point does not count. The well is inside a case
     only when a recorded bottom hole point (every bottomHoleRecords entry, plus the primary bottomHole if it
     is not among them) is inside the case. No straight lines are drawn between bottom-hole records, so a
     lateral that passes through a case with no recorded bottom hole inside it does not hold that case.
     H/D wells with no usable bottom hole cannot hold a case.
   - No direction flag (blank, or the well is absent from bottom-holes.js): unchanged, surface point OR
     primary recorded bottom hole when one exists; surface point only when none exists.
   The bottom hole is the toe end of the well as the data records it, not a surveyed take point; true
   take points are not in the map data.
   Dec 29 ONRR association build: direct lease holding keeps the points-only test above
   and is not formation specific. CAs, PAs and units require a producing well whose pool formation matches the
   case formation, bounded for units and PAs by the formations the unit specifies. A lease with an active (A)
   ONRR commitment to a held agreement is removed from the lease list as AGREEMENT HELD.
   Geometric overlap alone is review evidence. Lease commitment requires an ONRR link.
   Dec 29 accuracy upgrade (design 20261229-142629; data/holding-accuracy.js), all steps in force:
   1   (a) vertical/undeflected wells inside the case are tested on every current spacing-unit pool; (b) the
       spacing-unit pool is used when the bottom-hole pool is absent or blank; (c) a fully drawn spacing unit at
       least 90% inside the case with a matching pool counts even if the toe plots outside.
   1.5 "current" means an open OCD completion record (termination 9999-12-31) with status A.
   2   pool-to-formation crosswalk from OCD pool.xml; a narrower current completion can settle a broad pool.
   3   EUMONT and JALMAT case labels. 4 Big Eddy "below the base of the Delaware" bound for its PAs.
   5   the nine pool conflicts use current completions only. 6 survey T 37 drawn.
   Cases that still cannot be decided carry a note; none is forced.
*/
(function (root) {
  "use strict";

  var CELL = 0.02;
  var ACTIVE = "Active";
  var TA = "Temporary Abandonment";
  // Dec 29 drop-the-segments decision: H/D wells count by recorded bottom hole points only. The segment
  // code below is kept but inactive; no straight lines between bottom-hole records are built or tested.
  var SEGMENTS_ENABLED = false;

  function digits(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }

  // operator-links.js rewrites well[6] to a consolidated corporate family and keeps
  // the OCD-recorded operator in recordedFor(tuple). Standing is per recorded operator.
  function recordedOperator(w) {
    var links = root.NMOperatorLinks;
    if (links && typeof links.recordedFor === "function") {
      var rec = links.recordedFor(w);
      if (rec != null && String(rec) !== "") return String(rec);
    }
    return w && w[6] != null ? String(w[6]) : "";
  }

  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-nocap-src="' + src + '"]');
      if (existing) {
        if (existing.getAttribute("data-nocap-loaded") === "1") return resolve();
        existing.addEventListener("load", function () { resolve(); });
        existing.addEventListener("error", function () { reject(new Error("Could not load " + src)); });
        return;
      }
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.setAttribute("data-nocap-src", src);
      s.onload = function () { s.setAttribute("data-nocap-loaded", "1"); resolve(); };
      s.onerror = function () { reject(new Error("Could not load " + src)); };
      document.body.appendChild(s);
    });
  }

  function ensureGlobal(globalName, src) {
    if (root[globalName]) return Promise.resolve(root[globalName]);
    var loader = (typeof loadScript === "function") ? loadScript : loadScriptOnce;
    return Promise.resolve().then(function () { return loader(src); }).then(function () {
      if (!root[globalName]) throw new Error(src + " loaded but " + globalName + " is missing");
      return root[globalName];
    });
  }

  // ---- OCD production facts: always the newest file, never the browser's cached copy ----
  function loadFresh(src, globalName) {
    return new Promise(function (resolve, reject) {
      var before = root[globalName], s = document.createElement("script");
      root[globalName] = undefined;
      var finished = false, deadline = setTimeout(function () { done(true); }, 30000);
      function done(error) {
        if (finished) return;
        finished = true; clearTimeout(deadline);
        var value = root[globalName];
        s.remove();
        if (error || !value) { root[globalName] = before; reject(new Error("Could not load " + src)); }
        else resolve(value);
      }
      s.src = src + "?t=" + Date.now();
      s.onload = function () { done(false); };
      s.onerror = function () { done(true); };
      document.body.appendChild(s);
    });
  }
  function usableAccuracy(a) { return !!(a && a.producingSince && a.asOf && a.asOf.productionThrough && a.asOf.productionFile &&
      a.dataId && a.unitHits && a.unitWells && a.pools && a.wells && Object.keys(a.wells).length &&
      Object.keys(a.unitHits).length && Object.keys(a.pools).length); }
  async function loadAccuracy() {
    var files = ["data/holding-accuracy.js", "data/holding-accuracy-last-good.js"];
    for (var i = 0; i < files.length; i++) {
      try {
        var a = await loadFresh(files[i], "NM_HOLDING_ACCURACY");
        if (usableAccuracy(a)) { state.accuracyFallback = i > 0; return a; }
      } catch (e) {}
    }
    return null;
  }
  // Newest facts and the refresh job's last outcome. Facts already loaded stay in use if a reload fails.
  function freshAccuracy() {
    if (state.accuracyPromise) return state.accuracyPromise;
    state.accuracyPromise = (async function () {
      try { state.refresh = await loadFresh("data/holding-refresh-status.js", "NM_HOLDING_REFRESH"); } catch (e) { state.refresh = null; }
      if (!state.accuracy || state.accuracyFallback || !state.refresh || state.refresh.dataId !== state.accuracy.dataId) {
        var a = await loadAccuracy();
        if (state.accuracy && (!a || (state.accuracyFallback && state.accuracy.asOf.productionFile >= a.asOf.productionFile))) state.accuracyFallback = true;   // keep the newer facts already in use
        else if (a && !(state.accuracy && a.dataId === state.accuracy.dataId)) state.accuracy = a;
        if (!a && state.accuracy) state.accuracyFallback = true;
      }
      root.NM_HOLDING_ACCURACY = state.accuracy;
      renderFreshness();
      if (!state.accuracy) throw new Error("the OCD production data file could not be loaded");
      return state.accuracy;
    })();
    var clear = function () { state.accuracyPromise = null; };
    state.accuracyPromise.then(clear, clear);
    return state.accuracyPromise;
  }
  function monthName(ym) {
    var names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    var m = /^(\d{4})-(\d{2})$/.exec(ym || "");
    return m ? names[Number(m[2]) - 1] + " " + m[1] : "an unknown month";
  }
  function asOfText(accuracy) {
    var a = accuracy && accuracy.asOf;
    if (!a) return "Production data date unknown";
    var later = Object.keys(a.productionMonths || {}).sort().filter(function (m) { return m > a.productionThrough; });
    var early = later.map(function (m) { return monthName(m) + " partial (" + a.productionMonths[m].toLocaleString("en-US") + " producing completions)"; });
    return (accuracy.coverage ? "Lea/Eddy production through " : "Production data through ") + monthName(a.productionThrough) + ", OCD file dated " + a.productionFile +
      (early.length ? ". Includes " + early.join(", ") : "") +
      (accuracy.coverage ? ". Other counties use available GO-TECH volumes through October 2026 and matching single active vertical completions. Missing bottom holes or unverified completions receive no credit. CHECK requires review" : "");
  }
  // One plain line, plus a warning whenever the data may not be the newest.
  function freshnessLine(accuracy, refresh, fallback, now) {
    if (!accuracy) return { text: "Production data could not be loaded. The lease, CA and PA buttons cannot run until it is.", warning: "" };
    var checked = refresh && refresh.checkedAt ? new Date(refresh.checkedAt) : null;
    var good = refresh && refresh.lastGoodCheck ? new Date(refresh.lastGoodCheck) : null;
    function when(d) { return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }); }
    var text = asOfText(accuracy) + "." + (good ? " Last successful OCD check " + when(good) + "." : "");
    var warning = "";
    if (fallback) warning = "The current data file could not be loaded, so the map is using the last good data.";
    else if (!checked) warning = "There is no record of the last check for newer OCD files.";
    else if (!refresh.ok) warning = "The refresh on " + when(checked) + " failed, so this is the last good data. " + refresh.message + ".";
    else if (refresh.dataId !== accuracy.dataId) warning = "The data and refresh record differ. The next run will check again.";
    else if (now - checked > 21600000) warning = "The last OCD check was over six hours ago. A refresh may be due or in progress.";
    return { text: text, warning: warning };
  }
  function renderFreshness() {
    var box = state.panel && state.panel.querySelector("#nocap-fresh");
    if (!box) return;
    var line = freshnessLine(state.accuracy, state.refresh, state.accuracyFallback, new Date());
    box.textContent = line.text;
    if (line.warning) box.appendChild(el("div", { class: "nocap-fresh-warn" }, line.warning));
  }

  function getMap() {
    if (root.map && root.map.fitBounds) return root.map;
    try { if (typeof map !== "undefined" && map && map.fitBounds) return map; } catch (e) {}
    return null;
  }
  function getL() {
    if (root.L) return root.L;
    try { if (typeof L !== "undefined") return L; } catch (e) {}
    return null;
  }

  function onSegment(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    if (dx === 0 && dy === 0) return px === ax && py === ay;
    var cross = (px - ax) * dy - (py - ay) * dx;
    var scale = Math.abs(dx) + Math.abs(dy) + 1;
    if (Math.abs(cross) > 1e-12 * scale) return false;
    var dot = (px - ax) * dx + (py - ay) * dy;
    if (dot < -1e-12) return false;
    var len2 = dx * dx + dy * dy;
    if (dot - len2 > 1e-12) return false;
    return true;
  }

  function ringState(px, py, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1];
      var xj = ring[j][0], yj = ring[j][1];
      if (onSegment(px, py, xj, yj, xi, yi)) return 2;
      var intersect = ((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside ? 1 : 0;
  }

  function polygonContains(px, py, rings) {
    if (!rings || !rings.length) return false;
    var outer = ringState(px, py, rings[0]);
    if (outer === 2) return true;
    if (outer === 0) return false;
    for (var h = 1; h < rings.length; h++) {
      var hs = ringState(px, py, rings[h]);
      if (hs === 2) return true;
      if (hs === 1) return false;
    }
    return true;
  }

  function geometryContains(px, py, geom) {
    if (!geom) return false;
    if (geom.type === "Polygon") return polygonContains(px, py, geom.coordinates);
    if (geom.type === "MultiPolygon") {
      var parts = geom.coordinates || [];
      for (var i = 0; i < parts.length; i++) if (polygonContains(px, py, parts[i])) return true;
    }
    return false;
  }

  function orient(ax, ay, bx, by, cx, cy) {
    var v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    var scale = (Math.abs(bx - ax) + Math.abs(by - ay)) * (Math.abs(cx - ax) + Math.abs(cy - ay)) + 1e-300;
    if (Math.abs(v) <= 1e-12 * scale) return 0;
    return v > 0 ? 1 : -1;
  }
  function withinBox(px, py, ax, ay, bx, by) {
    return px >= Math.min(ax, bx) - 1e-12 && px <= Math.max(ax, bx) + 1e-12 &&
      py >= Math.min(ay, by) - 1e-12 && py <= Math.max(ay, by) + 1e-12;
  }
  // Closed segments: touching at an end or overlapping collinearly counts as intersecting.
  function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    var o1 = orient(ax, ay, bx, by, cx, cy), o2 = orient(ax, ay, bx, by, dx, dy);
    var o3 = orient(cx, cy, dx, dy, ax, ay), o4 = orient(cx, cy, dx, dy, bx, by);
    if (o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0) return true;
    if (o1 === 0 && withinBox(cx, cy, ax, ay, bx, by)) return true;
    if (o2 === 0 && withinBox(dx, dy, ax, ay, bx, by)) return true;
    if (o3 === 0 && withinBox(ax, ay, cx, cy, dx, dy)) return true;
    if (o4 === 0 && withinBox(bx, by, cx, cy, dx, dy)) return true;
    return false;
  }
  function segmentHitsRings(ax, ay, bx, by, rings) {
    for (var r = 0; r < (rings || []).length; r++) {
      var ring = rings[r] || [];
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        if (segmentsIntersect(ax, ay, bx, by, ring[j][0], ring[j][1], ring[i][0], ring[i][1])) return true;
      }
    }
    return false;
  }
  // A segment is inside a case if either end is inside (boundary counts) or it touches/crosses any ring edge.
  function segmentHitsGeometry(ax, ay, bx, by, geom) {
    if (!geom) return false;
    if (geometryContains(ax, ay, geom) || geometryContains(bx, by, geom)) return true;
    if (geom.type === "Polygon") return segmentHitsRings(ax, ay, bx, by, geom.coordinates);
    if (geom.type === "MultiPolygon") {
      var parts = geom.coordinates || [];
      for (var i = 0; i < parts.length; i++) if (segmentHitsRings(ax, ay, bx, by, parts[i])) return true;
    }
    return false;
  }

  function geomBBox(geom) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function walk(c) {
      if (!c) return;
      if (typeof c[0] === "number") {
        if (c[0] < minX) minX = c[0];
        if (c[0] > maxX) maxX = c[0];
        if (c[1] < minY) minY = c[1];
        if (c[1] > maxY) maxY = c[1];
        return;
      }
      for (var i = 0; i < c.length; i++) walk(c[i]);
    }
    if (geom) walk(geom.coordinates);
    if (!isFinite(minX)) return null;
    return [minX, minY, maxX, maxY];
  }

  function cellKey(ix, iy) { return ix + ":" + iy; }
  // Grid entries are well points (surface or bottom-hole copies, with surfacePoint naming the owning well) and,
  // for H/D wells, segments between recorded bottom holes. A segment is filed in every cell its bounding box
  // covers, so a segment that crosses a case is found even when both ends lie outside the case bbox.
  function buildIndex(points) {
    var grid = new Map();
    function file(k, p) {
      var bucket = grid.get(k);
      if (!bucket) { bucket = []; grid.set(k, bucket); }
      bucket.push(p);
    }
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (p.seg) {
        var x0 = Math.floor(p.bbox[0] / CELL), x1 = Math.floor(p.bbox[2] / CELL);
        var y0 = Math.floor(p.bbox[1] / CELL), y1 = Math.floor(p.bbox[3] / CELL);
        for (var gx = x0; gx <= x1; gx++) for (var gy = y0; gy <= y1; gy++) file(cellKey(gx, gy), p);
      } else {
        file(cellKey(Math.floor(p.lng / CELL), Math.floor(p.lat / CELL)), p);
      }
    }
    return grid;
  }
  function candidates(grid, bbox) {
    var out = [];
    if (!grid || !bbox) return out;
    var segSeen = null;
    var ix0 = Math.floor(bbox[0] / CELL), ix1 = Math.floor(bbox[2] / CELL);
    var iy0 = Math.floor(bbox[1] / CELL), iy1 = Math.floor(bbox[3] / CELL);
    for (var ix = ix0; ix <= ix1; ix++) {
      for (var iy = iy0; iy <= iy1; iy++) {
        var bucket = grid.get(cellKey(ix, iy));
        if (!bucket) continue;
        for (var i = 0; i < bucket.length; i++) {
          var p = bucket[i];
          if (p.seg) {
            if (p.bbox[2] < bbox[0] || p.bbox[0] > bbox[2] || p.bbox[3] < bbox[1] || p.bbox[1] > bbox[3]) continue;
            if (!segSeen) segSeen = new Set();
            if (segSeen.has(p)) continue;
            segSeen.add(p);
            out.push(p);
            continue;
          }
          if (p.lng < bbox[0] || p.lng > bbox[2] || p.lat < bbox[1] || p.lat > bbox[3]) continue;
          out.push(p);
        }
      }
    }
    return out;
  }
  function hitsInside(grid, geom, bbox) {
    var cand = candidates(grid, bbox);
    var out = [];
    var seen = null;
    for (var i = 0; i < cand.length; i++) {
      var p = cand[i];
      var well = p.surfacePoint || p;
      if (seen && seen.has(well)) continue;
      var hit = p.seg ? segmentHitsGeometry(p.ax, p.ay, p.bx, p.by, geom) : geometryContains(p.lng, p.lat, geom);
      if (hit) {
        if (!seen) seen = new Set();
        seen.add(well);
        out.push(well);
      }
    }
    return out;
  }

  function isCompactBottoms(d) {
    return !!(d && d.provenance && d.wells);
  }

  function usableLatLng(lat, lng) {
    if (typeof lat !== "number" || typeof lng !== "number" || !isFinite(lat) || !isFinite(lng)) return false;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return false;
    return true;
  }
  function directionOf(e) {
    var f = e && e.directionFlag != null ? String(e.directionFlag).trim().toUpperCase() : "";
    return f;
  }

  // api -> { lat, lng (primary bottom hole, or null), flag, pts: [[lng, lat], ...] (every usable recorded
  // bottom hole in stored order, primary appended if it is not among them), records (raw count) }
  function indexBottoms(d) {
    var out = new Map();
    if (!d) return out;
    var compact = isCompactBottoms(d);
    var src = compact ? d.wells : d;
    Object.keys(src).forEach(function (key) {
      var e = src[key];
      if (!e) return;
      var lat = null, lng = null, flag = "", pts = [], records = 0;
      if (compact) {
        if (!Array.isArray(e) || e.length < 10) return;
        if (usableLatLng(e[8], e[9])) { lat = e[8]; lng = e[9]; pts.push([lng, lat]); }
        records = 1;
      } else {
        flag = directionOf(e);
        if (e.bottomHole && usableLatLng(e.bottomHole.latitude, e.bottomHole.longitude)) {
          lat = e.bottomHole.latitude; lng = e.bottomHole.longitude;
        }
        var recs = Array.isArray(e.bottomHoleRecords) ? e.bottomHoleRecords : [];
        records = recs.length;
        for (var i = 0; i < recs.length; i++) {
          var r = recs[i];
          if (r && usableLatLng(r.latitude, r.longitude)) pts.push([r.longitude, r.latitude]);
        }
        if (lat != null) {
          var found = false;
          for (var j = 0; j < pts.length; j++) if (pts[j][0] === lng && pts[j][1] === lat) { found = true; break; }
          if (!found) pts.push([lng, lat]);
        }
      }
      if (lat == null && !pts.length) return;
      out.set(digits(key), { lat: lat, lng: lng, flag: flag, pts: pts, records: records });
    });
    return out;
  }

  function parseDay(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }
  function todayUTC(d) {
    d = d || new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function addYears(utc, years) {
    var d = new Date(utc);
    var y = d.getUTCFullYear() + years;
    var m = d.getUTCMonth();
    var day = d.getUTCDate();
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(day, last));
  }
  function endOfMonthUTC(ym) {
    var m = String(ym || "").match(/^(\d{4})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(+m[1], +m[2], 0);
  }
  function daysIdle(last, today) {
    var end = endOfMonthUTC(last);
    if (end == null) return null;
    return Math.round((todayUTC(today) - end) / 86400000);
  }

  function isCA(feature) {
    var prod = String((feature.properties && feature.properties.prod) || "");
    return prod.indexOf("COMMUNITIZATION") !== -1;
  }
  function isPlugged(status) {
    return /^(?:Plugged\b|P&A\b|Permanently plugged\b)/i.test(String(status||"").trim());
  }

  var state = {
    ready: null,
    prep: null,
    panel: null,
    highlight: null,
    current: null,
    standing: null
  };

  // OCD well type is distinct from the mineral lease type. No injection volumes
  // are available. I/S wells must not become inferred producers when removed.
  function idleKind(type) {
    switch (String(type || "").trim().toUpperCase()) {
      case "I": case "INJECTION": return "Injection well";
      case "S": case "SALT WATER DISPOSAL": case "DISPOSAL": return "Injection well (disposal)";
      case "O": case "G": case "OIL": case "GAS": return "Production well";
      case "W": case "WATER": return "Water well";
      case "M": case "MISCELLANEOUS": return "Miscellaneous";
      default: return "Unknown";
    }
  }
  function injection(type) { return idleKind(type).indexOf("Injection well") === 0; }
  function mapIdle(wells, src) {
    var source = src && src.wells || {}, result = Object.create(null);
    var byType = new Map();
    wells.forEach(function (w) { byType.set(digits(w[2]), w[4]); });
    Object.keys(source).forEach(function (api) {
      var key = digits(api), item = source[api] || {}, t = byType.get(key);
      if (injection(t) || injection(item.ocd_type)) return;
      var kind = idleKind(t || item.ocd_type);
      result[key] = item.well_kind === kind ? item : Object.assign({}, item, {well_kind:kind});
    });
    return result;
  }

  function prepare(wells, idleSrc, bottomSrc) {
    var byApi = new Map();
    var producing = [], shutin = [], active = [], ta = [];
    var idleWells = mapIdle(wells, idleSrc);
    var idleSet = new Set(Object.keys(idleWells).map(digits));
    for (var i = 0; i < wells.length; i++) {
      var w = wells[i];
      var p = {
        lng: Number(w[0]),
        lat: Number(w[1]),
        api: digits(w[2]),
        apiRaw: w[2] == null ? "" : String(w[2]),
        name: w[3] == null ? "" : String(w[3]),
        status: w[5] == null ? "" : String(w[5]),
        type: w[4] == null ? "" : String(w[4]),
        direction: String(w[13] || "").trim().toUpperCase(),
        operator: recordedOperator(w)
      };
      if (!isFinite(p.lng) || !isFinite(p.lat)) continue;
      byApi.set(p.api, p);
      if (p.status === ACTIVE) {
        active.push(p);
        if (!injection(p.type)) {
          if (idleSet.has(p.api)) shutin.push(p);
          else if (idleKind(p.type) === "Production well") producing.push(p);
        }
      } else if (p.status === TA) ta.push(p);
    }
    var idlePts = [];
    var unmatched = 0;
    Object.keys(idleWells).forEach(function (api) {
      var rec = idleWells[api] || {};
      var pt = byApi.get(digits(api));
      if (!pt) { unmatched++; return; }
      idlePts.push({
        lng: pt.lng, lat: pt.lat, api: digits(api),
        name: pt.name, kind: rec.well_kind, status: pt.status || rec.status || "",
        operator: pt.operator, last: rec.last || "", months: rec.months
      });
    });
    var bottoms = indexBottoms(bottomSrc);
    function isLateral(b) { return !!b && (b.flag === "H" || b.flag === "D"); }
    function wellIndex(points) {
      if (!bottoms.size && !bottomSrc) return buildIndex(points);
      var all = [];
      for (var k = 0; k < points.length; k++) {
        var p0 = points[k];
        var b = bottoms.get(p0.api);
        var surface = byApi.get(p0.api);
        if (isLateral(b) || (surface && /^[HD]$/.test(surface.direction))) {
          if (!b || !b.pts.length) continue;
          // Take-point ruling: H/D wells are placed by recorded bottom holes only, never by the surface hole.
          var pts = b.pts, prev = null;
          for (var q = 0; q < pts.length; q++) {
            var c = pts[q];
            if (prev && prev[0] === c[0] && prev[1] === c[1]) continue;
            p0.hasBottom = true;
            all.push(Object.assign({}, p0, { lng: c[0], lat: c[1], surfacePoint: p0 }));
            if (prev && SEGMENTS_ENABLED) {
              all.push({
                seg: true, ax: prev[0], ay: prev[1], bx: c[0], by: c[1], surfacePoint: p0,
                bbox: [Math.min(prev[0], c[0]), Math.min(prev[1], c[1]), Math.max(prev[0], c[0]), Math.max(prev[1], c[1])]
              });
            }
            prev = c;
          }
          continue;
        }
        all.push(p0);
        if (!b || b.lat == null || (b.lng === p0.lng && b.lat === p0.lat)) continue;
        p0.hasBottom = true;
        all.push(Object.assign({}, p0, { lng: b.lng, lat: b.lat, surfacePoint: p0 }));
      }
      return buildIndex(all);
    }
    var geomStats = null;
    if (bottoms.size) {
      geomStats = { V: 0, H: 0, D: 0, blankWithBottom: 0, blankNoBottom: 0, notInBottomData: 0, otherFlag: 0,
        lateralNoBottom: 0, lateralMultiRecord: 0, multiRecordAll: 0, lateralSegments: 0, surfaceFallback: 0 };
      byApi.forEach(function (p) {
        var b = bottoms.get(p.api);
        if (!b) {
          geomStats.notInBottomData++;
          if (/^[HD]$/.test(p.direction)) { geomStats[p.direction]++; geomStats.lateralNoBottom++; }
          else geomStats.surfaceFallback++;
          return;
        }
        if (b.records > 1) geomStats.multiRecordAll++;
        if (b.flag === "V") geomStats.V++;
        else if (b.flag === "H" || b.flag === "D") {
          geomStats[b.flag]++;
          if (!b.pts.length) geomStats.lateralNoBottom++;
          if (b.pts.length > 1) { geomStats.lateralMultiRecord++; geomStats.lateralSegments += b.pts.length - 1; }
        } else if (b.flag === "") {
          if (b.lat == null) { geomStats.blankNoBottom++; geomStats.surfaceFallback++; } else geomStats.blankWithBottom++;
        } else geomStats.otherFlag++;
      });
    }
    var bottomApis = new Set();
    for (var wi = 0; wi < wells.length; wi++) {
      var wa = digits(wells[wi][2]);
      if (bottoms.has(wa)) bottomApis.add(wa);
    }
    return {
      formationWells: indexFormationWells(bottomSrc),
      makeIndex: wellIndex,
      byApi: byApi,
      wells: wells,
      bottomsReady: !!bottomSrc,
      bottomCount: bottomApis.size,
      geomStats: geomStats,
      activeIdx: wellIndex(active),
      taIdx: wellIndex(ta),
      idleIdx: wellIndex(idlePts),
      producingCount: producing.length,
      shutinCount: shutin.length,
      activeCount: active.length,
      taCount: ta.length,
      unmatchedIdle: unmatched,
      lastFullMonth: (idleSrc && idleSrc.last_full_month) || "2026-10",
      idleWells: idleWells
    };
  }

  function allowanceFor(n) {
    if (n <= 100) return Math.min(2, n * 0.5);
    if (n <= 500) return 5;
    if (n <= 1000) return 7;
    return 10;
  }

  function computeStanding(wells, prep) {
    var ops = new Map();
    function rec(name) {
      var o = ops.get(name);
      if (!o) {
        o = { operator: name, wells: 0, producing: 0, shutin: 0, against: 0, oldAgainst: 0 };
        ops.set(name, o);
      }
      return o;
    }
    var idleWells = prep.idleWells || {};
    for (var i = 0; i < wells.length; i++) {
      var w = wells[i];
      var name = recordedOperator(w);
      if (!name) name = "(no operator)";
      var o = rec(name);
      o.wells++;
      if (injection(w[4])) continue;
      var status = w[5] == null ? "" : String(w[5]);
      var api = digits(w[2]);
      var idle = idleWells[api];
      if (status === ACTIVE) {
        if (idle) o.shutin++;
        else if (idleKind(w[4]) === "Production well") o.producing++;
      }
      if (!idle) continue;
      var months = Number(idle.months);
      if (!(months >= 14)) continue;
      if (isPlugged(status)) continue;
      if (status === TA) continue;
      o.against++;
      if (months >= 15) o.oldAgainst++;
    }
    var bad = [], good = [];
    var summary = { oldBad: 0, oldGood: 0, oldWells: 0, amendedWells: 0, wells: 0 };
    ops.forEach(function (o) {
      // Former allowance is retained only to show the old-rule comparison.
      o.allowance = allowanceFor(o.wells);
      o.oldGood = !(o.oldAgainst > o.allowance);
      o.oldVerdict = o.oldGood ? "In good standing" : "Not in good standing";
      // The amended rule has no numeric allowance. Counted inactive wells are a data flag
      // for review, not a final determination of compliance.
      o.good = o.against === 0;
      o.verdict = o.good ? "No 14-month inactive wells found" : "Has 14-month inactive wells - review";
      o.share = o.wells ? o.against / o.wells : 0;
      summary.wells += o.wells;
      summary.oldWells += o.oldAgainst;
      summary.amendedWells += o.against;
      if (o.oldGood) summary.oldGood++; else summary.oldBad++;
      if (o.good) good.push(o); else bad.push(o);
    });
    bad.sort(function (a, b) {
      if (b.against !== a.against) return b.against - a.against;
      return a.operator.localeCompare(b.operator);
    });
    good.sort(function (a, b) { return a.operator.localeCompare(b.operator); });
    var badNames = new Set(bad.map(function (o) { return o.operator; }));
    return { bad: bad, good: good, badNames: badNames, operators: ops.size, summary: summary };
  }

  function idleDetail(prep, geom, bbox, today) {
    var hits = hitsInside(prep.idleIdx, geom, bbox).map(function (p) {
      return { api: p.api, name: p.name, kind: p.kind, status: p.status, last: p.last, days: daysIdle(p.last, today) };
    });
    hits.sort(function (a, b) {
      var da = a.days == null ? -1 : a.days;
      var db = b.days == null ? -1 : b.days;
      if (db !== da) return db - da;
      return String(a.api).localeCompare(String(b.api));
    });
    var longest = null;
    for (var i = 0; i < hits.length; i++) {
      if (hits[i].days != null && (longest == null || hits[i].days > longest)) longest = hits[i].days;
    }
    return { idle: hits, idleCount: hits.length, longestIdle: longest };
  }

  function operatorFlag(prep, geom, bbox, standing) {
    var act = hitsInside(prep.activeIdx, geom, bbox);
    if (!act.length) return false;
    for (var i = 0; i < act.length; i++) {
      if (!standing.badNames.has(act[i].operator)) return false;
    }
    return true;
  }

  function isAuthorized(f) {
    var d = f && f.properties && f.properties.disp;
    return typeof d === "string" && d.trim().toLowerCase() === "authorized";
  }

  // Dec 29 ONRR association build. ONRR associations are separate from the Dec 30 allocation overlay.
  // Geometry without an ONRR commitment is review-only in this map.
  function holdingSerial(f) {
    return f && f.properties && f.properties.nr != null ? String(f.properties.nr) : "";
  }
  function usableFormation(p) {
    return !!p && (p.all || p.kind === "interval" || (p.formations && p.formations.length > 0));
  }
  function selectFormation(c, options) {
    options = options || {};
    if (!c) return { raw: "", kind: "unknown", formations: [], excluded: [], source: "none" };
    var chosen, source;
    if (c.source === "ONRR" && usableFormation(c.onrrForm)) {
      chosen = c.onrrForm; source = "ONRR";
    } else if (c.source !== "ONRR") {
      chosen = c.mapForm; source = "map frmtn (uncovered case)";
    } else if (!options.noFormationFallback && usableFormation(c.mapForm)) {
      chosen = c.mapForm; source = "map frmtn (ONRR label names no formation)";
    } else {
      chosen = c.onrrForm; source = "ONRR";
    }
    chosen = chosen || { raw: "", kind: "unknown", formations: [], excluded: [] };
    return Object.assign({}, chosen, { source: source });
  }
  function unitBound(c, options) {
    options = options || {};
    if (!c) return { raw: "", kind: "unknown", formations: [], excluded: [], source: "none" };
    // The unit agreement's own map record states the formations the unit unitizes.
    if (!options.unitUseOnrr && usableFormation(c.mapForm))
      return Object.assign({}, c.mapForm, { source: "map unit frmtn" });
    return selectFormation(c, options);
  }

  // Approximate Permian Basin order, shallow to deep. Used only for unit interval descriptions.
  var STRATA = {
    "SANTA ROSA":[-1,-1], "SALADO":[0,0], "TANSILL":[1,1], "YATES":[2,2],
    "SEVEN RIVERS":[3,3], "QUEEN":[4,4], "PENROSE":[4,4], "GRAYBURG":[5,5],
    "SAN ANDRES":[6,6], "BELL CANYON":[3,3], "CHERRY CANYON":[4,5],
    "BRUSHY CANYON":[6,6], "DELAWARE":[3,6], "GLORIETA":[7,7],
    "PADDOCK":[8,8], "BLINEBRY":[9,9], "TUBB":[10,10], "DRINKARD":[11,11],
    "YESO":[7,11], "ABO":[12,12], "AVALON":[8,8], "BONE SPRING":[8,12],
    "WOLFCAMP":[13,13], "WOLFBONE":[8,13], "UPPER PENNSYLVANIAN":[14,15],
    "CISCO":[14,14], "CANYON":[15,15], "MIDDLE PENNSYLVANIAN":[16,16],
    "STRAWN":[16,16], "ATOKA":[17,17], "MORROW":[18,18],
    "LOWER PENNSYLVANIAN":[18,18], "PENNSYLVANIAN":[14,18],
    "CHESTER":[19,19], "MISSISSIPPIAN":[19,19], "BARNETT":[19,19],
    "DEVONIAN":[20,20], "SILURIAN":[21,21], "FUSSELMAN":[21,21],
    "ORDOVICIAN":[22,22], "MONTOYA":[22,22], "SIMPSON":[22,22],
    "MCKEE":[22,22], "ELLENBURGER":[22,22]
  };
  function intervalMatch(spec, wf) {
    var u = String(spec.raw || "").toUpperCase().replace(/\s+/g, " ");
    var b = spec.bounds || [];
    var w = STRATA[wf.f];
    if (!w || !b.length || /\b(FT|FEET)\b|\d/.test(u)) return "unresolved";
    var a = STRATA[b[0].f], z = b.length > 1 ? STRATA[b[1].f] : null;
    if (!a) return "unresolved";
    if (/\bBELOW\b|\bUNDER\b/.test(u)) {
      var edge = /BELOW (?:THE )?BASE/.test(u) ? a[1] : a[0];
      if (w[0] > edge || (/BELOW (?:THE )?TOP/.test(u) && w[0] === edge)) return "match";
      if (w[1] < edge || (w[1] === edge && /BELOW (?:THE )?BASE/.test(u))) return "different";
      return "unresolved";
    }
    if (/^SURFACE TO\b/.test(u)) {
      // Upper boundary inclusions are evaluated by whole-formation ranges.
      if (w[1] <= a[1] && (w[1] < a[0] || /BASE/.test(u) && w[0] === a[0] && w[1] === a[1])) return "match";
      if (w[0] > a[1]) return "different";
      if (/BASE/.test(u) && w[1] < a[0]) return "match";
      return "unresolved";
    }
    if (/\bTO\b/.test(u) && b.length === 2 && z) {
      if (w[0] >= a[0] && w[1] <= z[1] &&
          !(/^TOP OF .* TO (?:THE )?TOP OF/.test(u) && w[1] >= z[0])) return "match";
      if (w[1] < a[0] || w[0] > z[1]) return "different";
      if (/^TOP OF .* TO (?:THE )?TOP OF/.test(u) && w[0] > z[1]) return "different";
      return "unresolved";
    }
    return "unresolved";
  }

  function singleMatch(a, w, parents) {
    if (a.f === w.f) {
      if (a.sub && w.sub && a.sub !== w.sub) return "different";
      return "match";
    }
    if ((parents[w.f] || []).indexOf(a.f) !== -1) return "match";
    if ((parents[a.f] || []).indexOf(w.f) !== -1) return "unresolved";
    var combined = { "WOLFBONE":["WOLFCAMP","BONE SPRING","AVALON"],
      "PERMO PENNSYLVANIAN":["WOLFCAMP","ABO","PENNSYLVANIAN","UPPER PENNSYLVANIAN","CISCO","CANYON"] };
    if ((combined[a.f] || []).indexOf(w.f) !== -1 || (combined[w.f] || []).indexOf(a.f) !== -1) return "unresolved";
    return "different";
  }

  function formationMatch(spec, pool, parents, options) {
    options = options || {};
    if (!spec || !usableFormation(spec)) return "unresolved";
    if (!pool || !pool.formations || !pool.formations.length) return "unresolved";
    var uncertain = false, matched = 0;
    for (var j = 0; j < pool.formations.length; j++) {
      var w = pool.formations[j], one = "different";
      var excluded = false;
      (spec.excluded || []).forEach(function (e) {
        if (e.f === w.f && (!e.sub || e.sub === w.sub)) excluded = true;
      });
      if (excluded) continue;
      if (spec.all) one = "match";
      else if (spec.kind === "interval") one = options.noIntervals ? "unresolved" : intervalMatch(spec, w);
      else {
        for (var i = 0; i < spec.formations.length; i++) {
          var m = singleMatch(spec.formations[i], w, parents);
          if (m === "match") { one = "match"; break; }
          if (m === "unresolved") one = "unresolved";
        }
      }
      if (one === "match") matched++;
      if (one === "unresolved") uncertain = true;
    }
    if (matched) {
      if (options.strictCommingled && matched !== pool.formations.length) return "unresolved";
      return "match";
    }
    return uncertain ? "unresolved" : "different";
  }

  // Compare a narrow formation with the parent unit's specified bound.
  function wellInUnit(bound, pool, parents, options) {
    if (!pool || !pool.formations || !pool.formations.length) return "unresolved";
    return formationMatch(bound, pool, parents, options);
  }

  // ---- Dec 29 rule set. The data file carries facts; every decision is made here. ----
  var NEW = "New";
  var DAY = 86400000;
  var STANDARD_TERM_YEARS = { LEASE: 10, CA: 2 };      // PAs and units have no standard term
  var DISPOSAL_POOL = /^\s*(SWD|WSW|AGI|INJ|LPG STORAGE)\b/i;

  // Date hierarchy: recorded MLRS end date; else ONRR's; else the standard term, always marked ESTIMATED.
  function recordedEnd(v) {
    if (!v || /^(2999|3999)/.test(String(v))) return null;   // BLM placeholder years, not dates
    return parseDay(v);
  }
  function isoDay(utc) { return new Date(utc).toISOString().slice(0, 10); }
  function caseTerm(props, kind, serial, acc, today) {
    props = props || {};
    var now = todayUTC(today);
    var eff = props.eff || (acc.onrrEff || {})[serial] || "";
    var out = { status: "UNKNOWN", by: "", estimated: false, end: "", eff: eff, effSource: props.eff ? "MLRS" : eff ? "ONRR" : "" };
    var end = recordedEnd(props.exp), by = "MLRS recorded";
    if (end == null) { end = recordedEnd((acc.onrrEnd || {})[serial]); by = "ONRR recorded"; }
    if (end == null) {
      var years = STANDARD_TERM_YEARS[kind], start = parseDay(eff);
      if (!years || start == null) return out;
      var d = new Date(start);
      end = Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()) - DAY;
      by = "ESTIMATED";
      out.estimated = true;
    }
    out.by = by;
    out.end = isoDay(end);
    out.status = end >= now ? "IN" : "PAST";
    if (kind === "CA") {
      var fromDay = parseDay(eff);
      if (fromDay != null && fromDay > now) out.status = "FUTURE";
      if (fromDay == null && out.status === "IN") out.status = "UNKNOWN";
    }
    return out;
  }

  // Which completions of a well can hold. Producing: OCD volumes show oil or gas since the cut-off month and the
  // completion is coded Active or New. A prior producer with a quiet active completion is
  // a capability candidate only. TA locations are screened separately without adding production.
  function eligiblePools(rec, w, poolName, history) {
    var out = { prod: [], cap: [] };
    if (!rec || (w.type !== "Oil" && w.type !== "Gas")) return out;
    if (w.status !== ACTIVE && w.status !== NEW) return out;
    var a = rec.a || [], n = rec.n || [], p = rec.p || [];
    function oilGas(id) { return !DISPOSAL_POOL.test(poolName(id)); }
    out.prod = p.filter(function (id) { return (a.indexOf(id) !== -1 || n.indexOf(id) !== -1) && oilGas(id); });
    // Active alone is insufficient. A shut-in review requires documented oil/gas history.
    var hasHistory = p.some(oilGas) || (history && history.last && (+history.oil > 0 || +history.gas > 0));
    if (w.status === ACTIVE && hasHistory) out.cap = a.filter(function (id) { return out.prod.indexOf(id) === -1 && oilGas(id); });
    return out;
  }

  // No number of nonproducing candidates establishes capability. In-term commitments
  // independently hold for the CA term under the owner's Dec 30 screening rule.
  // Keep the Dec 30 screen disposition separate from the verification label.
  // In particular, CHECK can appear both on and off the original list.
  function screenDecision(term, setAside, held, cas, reviewWells) {
    if (setAside) return {bucket:"aside", label:"CHECK - SET ASIDE"};
    if (term.status === "FUTURE") return {bucket:"future", label:"NOT YET EFFECTIVE"};
    if (term.status === "IN" && !term.estimated) return {bucket:"held", label:"HELD BY TERM"};
    if (Array.from(held.values()).some(Boolean)) return {bucket:"held", label:"HELD BY PRODUCTION"};
    if (term.status === "IN") return {bucket:"held", label:"CHECK - TERM END"};
    if (cas && cas.length) return {bucket:"held", label:cas.some(function (c) { return !c.term.estimated; }) ? "HELD BY CA IN TERM" : "CHECK - CA TERM", caTerm:true};
    if (held.size || (reviewWells && reviewWells.length)) return {bucket:"review", label:"CHECK - SHUT-IN CAPABILITY"};
    if (term.status === "UNKNOWN") return {bucket:"unknown", label:"CHECK - TERM UNKNOWN"};
    return {bucket:"listed", label:"LISTED - CHECK"};
  }
  function conclude(term, setAside, held, cas, reviewWells) {
    return screenDecision(term, setAside, held, cas, reviewWells).label;
  }

  var capabilityRule = "§3107.23 — Review each well for capability to produce oil or gas in paying quantities. Check any certified notice and suspension. " +
    "§3107.22 applies only after cessation on a production-extended lease without a capable well. Qualifying drilling or reworking must start within 60 calendar days of cessation and continue diligently.";
  var timingRule = "§3107.31(a) timing unverified — Confirm continued commitment, a general allocation provision and actual production in paying quantities from the covered formation before this lease’s expiration date. Reported volumes alone do not establish economics or timing.";
  var unitRule = "§3107.31(b) unit activity unverified — Check the unit term, federal lease dates and actual commitment. Was a well drilled and completed on a committed unit lease and does it remain capable of paying production on a lease basis? This can extend expiring committed federal leases during the unit term even outside a PA. No automatic credit.";
  var eliminationRule = "§3107.4 · Extension by elimination (automatic). Unless relinquished, a lease eliminated from a qualifying cooperative or unit plan or communitization or drilling agreement, or in effect at its termination, continues through the later of its original term or two years after effective elimination or termination, then while oil or gas is produced in paying quantities.";
  var interestCheck = "Verify the authorized officer’s determination that the public interest requirement was satisfied.";
  // Explicit effective events only. A PA closure by itself does not establish elimination
  // from a unit. A two-year anniversary is a comparison date, never a finding of expiry.
  function eliminationReview(event, originalEnd, publicInterest, relinquished) {
    var when = recordedEnd(event), end = recordedEnd(originalEnd);
    var two = when == null ? null : addYears(when, 2);
    var excluded = relinquished === true || publicInterest === false;
    return { anniversary: excluded || two == null ? "" : isoDay(two),
      through: excluded || two == null || end == null ? "" : isoDay(Math.max(two, end)),
      check: relinquished === true ? "Relinquished. No continuation under §3107.4." :
        publicInterest === false ? "Public interest requirement not satisfied. No extension under §3107.4." :
        publicInterest === true ? "Public interest confirmed by the authorized officer." : interestCheck };
  }
  function closedLinks(serial, term) {
    var records = srpByLease[serial];
    if (!records) return null;
    return records.map(function (r) {
      // Recorded expiration can include a later extension. Only use an explicit original end.
      var dates = eliminationReview(r[1], term && term.originalEnd);
      var comparison = dates.anniversary ? "Effective termination + 2 years: " + dates.anniversary + ". " +
        (dates.through ? "Later date: " + dates.through + "." : "Original term end unrecorded. No final end inferred.") :
        "No effective termination or elimination date shown. No two-year date calculated.";
      if (r[3] === "PA") comparison += " PA closure alone does not establish unit elimination.";
      return [r[0], dates.check, r[2], comparison];
    });
  }
  // Manual SRPs are review flags only. Automatic pulls control every screening decision.
  function manualSrpNote(serial) {
    if (serial === "NMNM105308485") return "CHECK - SRP CONFLICT. A manually pulled SRP dated Dec 30, 2026 shows the case as Closed / PA terminated effective Aug 1, 2025. The automatic pulls do not reflect this change. This case is flagged for review.";
    if (serial === "NMNM105310264") return "CHECK - SUSPENSION. A manually pulled SRP dated Dec 29, 2026 shows “Lease Suspended: Yes.” The automatic pulls provide no suspension type, approval, dates or lift information. This lease is flagged for review.";
    return "";
  }
  function addManualSrpNote(entry) {
    var flag = manualSrpNote(entry.serial);
    if (!flag) return;
    // Cards show the flag separately. Search and CSV use the complete note.
    if (entry.baseNote == null) entry.baseNote = entry.note;
    entry.note = [entry.note, flag].filter(Boolean).join(" ");
  }

  function closedNote(records) {
    return records ? [eliminationRule, records[0][1]].concat(records.map(function (r) {
      return "SRP 2026-12-29. " + r[2] + " " + r[3];
    })).join(" ") : "";
  }
  // Historical SRP observations, one row per unique ONRR A link: serial, effective
  // termination (blank if absent), source record, case type. No action-date substitution.
  var srpByLease = {
  "NMNM105555869": [
    [
      "NMNM105364897",
      "2021-04-02",
      "NMNM105364897 · CLOSED. Effective 2021-04-02 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2021-04-02. Case closed date not shown. Cessation 2021-04-02.",
      "PA"
    ],
    [
      "NMNM105392404",
      "2023-07-26",
      "NMNM105392404 · CLOSED. Effective 2023-07-26 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2023-07-26. Case closed date not shown. Cessation 2023-07-26.",
      "PA"
    ]
  ],
  "NMNM105467397": [
    [
      "NMNM105372556",
      "",
      "NMNM105372556 · CLOSED. Effective 2009-01-22 (bulk MLRS), term end not shown. Termination action 2014-01-22, effective not shown. Case closed date 2016-02-22. Cessation not shown.",
      "PA"
    ]
  ],
  "NMNM105703479": [
    [
      "NMNM105418714",
      "",
      "NMNM105418714 · CLOSED. Effective 1996-05-01 (bulk MLRS), term end not shown. Termination action 1998-11-30, effective not shown. Case closed date 2008-03-06. Cessation not shown.",
      "CA"
    ]
  ],
  "NMNM105414779": [
    [
      "NMNM105445694",
      "2023-06-29",
      "NMNM105445694 · CLOSED. Effective 2023-06-29 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2023-06-29. Case closed date not shown. Cessation 2023-06-29.",
      "PA"
    ]
  ],
  "NMNM105318028": [
    [
      "NMNM105447721",
      "2015-10-13",
      "NMNM105447721 · CLOSED. Effective 2015-10-13 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2015-10-13. Case closed date not shown. Cessation 2015-10-13.",
      "PA"
    ]
  ],
  "NMNM105507050": [
    [
      "NMNM105447721",
      "2015-10-13",
      "NMNM105447721 · CLOSED. Effective 2015-10-13 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2015-10-13. Case closed date not shown. Cessation 2015-10-13.",
      "PA"
    ]
  ],
  "NMNM105470884": [
    [
      "NMNM105560450",
      "2023-03-02",
      "NMNM105560450 · CLOSED. Effective 2023-03-02 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2023-03-02. Case closed date not shown. Cessation 2023-03-02.",
      "PA"
    ]
  ],
  "NMNM105411902": [
    [
      "NMNM105684015",
      "",
      "NMNM105684015 · CLOSED. Effective 2004-06-17 (bulk MLRS), term end not shown. Termination action 2009-06-17, effective not shown. Case closed date 2010-04-15. Cessation not shown.",
      "PA"
    ]
  ],
  "NMNM105508707": [
    [
      "NMNM105684015",
      "",
      "NMNM105684015 · CLOSED. Effective 2004-06-17 (bulk MLRS), term end not shown. Termination action 2009-06-17, effective not shown. Case closed date 2010-04-15. Cessation not shown.",
      "PA"
    ]
  ],
  "NMNM105466646": [
    [
      "NMNM105684837",
      "2023-05-19",
      "NMNM105684837 · CLOSED. Effective 2023-05-19 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 2023-05-19. Case closed date not shown. Cessation 2023-05-19.",
      "PA"
    ]
  ],
  "NMNM105316173": [
    [
      "NMNM105685865",
      "1993-02-26",
      "NMNM105685865 · CLOSED. Effective 1993-02-26 (bulk MLRS), term end not shown. Termination action 2024-10-21, effective 1993-02-26. Case closed date not shown. Cessation 1993-02-26.",
      "PA"
    ]
  ],
  "NMNM105558798": [
    [
      "NMNM105760445",
      "",
      "NMNM105760445 · CLOSED. Effective 2019-11-01 (bulk MLRS), term end not shown. Termination action not shown, effective not shown. Case closed date not shown. Cessation not shown. Last action 2025-06-17 AGREEMENT / PA APPROVED, REJECTED/DENIED.",
      "CA"
    ],
    [
      "NMNM105760528",
      "",
      "NMNM105760528 · CLOSED. Effective 2018-05-01 (bulk MLRS), term end not shown. Termination action not shown, effective not shown. Case closed date not shown. Cessation not shown. Last action 2025-06-17 AGREEMENT / PA APPROVED, REJECTED/DENIED.",
      "CA"
    ]
  ]
};
  // Owner's Dec 30 overlap model. Only the reviewed, positive-area MLRS pairs are
  // eligible here. Geometry is independent of the recorded commitment register.
  // Embedded at build time so browser and scheduled checks use identical inputs.
  var allocationInput = {"version":2,"reviewDate":"2026-12-30","records":[{"lease":"NMNM105333532","agreement":"NMNM106869304","kind":"CA","acres":"79.509","pctLease":"22.05","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1989-05-01","tract":"01","allocation":"50.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105333532","agreement":"NMNM106869306","kind":"CA","acres":"40.308","pctLease":"11.18","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1989-05-01","tract":"06","allocation":"8.333330%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105333532","agreement":"NMNM106869309","kind":"CA","acres":"240.76","pctLease":"66.77","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1989-05-01","tract":"07","allocation":"25.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105333532","agreement":"NMNM106872800","kind":"CA","acres":"79.509","pctLease":"22.05","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1989-05-01","tract":"6","allocation":"16.666670%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105345328","agreement":"NMNM106851290","kind":"CA","acres":"275.895","pctLease":"63.34","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1950-09-01","tract":"1","allocation":"35.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105345328","agreement":"NMNM106851509","kind":"CA","acres":"159.7","pctLease":"36.66","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only NMNM106851290 appears on the SRP.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105365326","agreement":"NMNM105318298","kind":"UNIT","acres":"42.311","pctLease":"50.18","status":"conflict","basis":"SRP contradiction. Current status Not Committed.","evidence":[{"source":"Lease SRP Associated Agreements","text":"Exploratory unit. Not Committed","tract":"05","allocation":"0.000000%"},{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 INDIAN HIL (truncated)","date":"1965-11-30","legacy":"NMNM70964X"}],"review":"Not Committed and 0.000000% despite the historical action. No direct unit allocation used.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":true},{"lease":"NMNM105365326","agreement":"NMNM105448297","kind":"PA","acres":"42.311","pctLease":"50.18","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Parent unit NMNM105318298 is marked Not Committed. The SRP also lists NMNM105560230 and NMNM105705558. Actions cite 71145, 70964X and 100182. PA allocation is modeled independently of the unit\u2019s zero share.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105378365","agreement":"NMNM105313199","kind":"CA","acres":"40.807","pctLease":"100.0","status":"unresolved","basis":"SRP action only, serial match unverified","evidence":[{"source":"Lease SRP action","text":"LEASE COMMITTED TO COMMUNITIZATION AGREEMENT \u00b7 /1/NMNM71150","date":"2011-05-01","legacy":"NMNM71150"}],"review":"No Associated Agreements table. Action does not establish this exact pair.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105381811","agreement":"NMNM106837258","kind":"CA","acres":"118.555","pctLease":"74.59","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Authorized. Separate closed CA NMNM106788789.","tract":"3","allocation":"37.500000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105381811","agreement":"NMNM106837311","kind":"CA","acres":"40.382","pctLease":"25.41","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"SRP lists NMNM106837258 and closed CA NMNM106788789.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105395302","agreement":"NMNM105728553","kind":"CA","acres":"78.703","pctLease":"49.33","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP","text":"No actions or Associated Agreements table printed"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105412902","agreement":"NMNM105393905","kind":"UNIT","acres":"158.495","pctLease":"100.0","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP","text":"No Associated Agreements table or matching action"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105413533","agreement":"NMNM106306496","kind":"CA","acres":"40.374","pctLease":"50.34","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed","tract":"02","allocation":"12.500000%"},{"source":"Lease SRP action","text":"LEASE COMMITTED TO COMMUNITIZATION for separate agreement NMNM105703218","date":"1996-09-25","legacy":"NMNM94510"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105413533","agreement":"NMNM106306808","kind":"CA","acres":"39.822","pctLease":"49.66","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed","tract":"02","allocation":"12.500000%"},{"source":"Lease SRP action","text":"LEASE COMMITTED TO COMMUNITIZATION for separate agreement NMNM105703218","date":"1996-09-25","legacy":"NMNM94510"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105413533","agreement":"NMNM106306834","kind":"CA","acres":"40.374","pctLease":"50.34","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed","tract":"02","allocation":"12.500000%"},{"source":"Lease SRP action","text":"LEASE COMMITTED TO COMMUNITIZATION for separate agreement NMNM105703218","date":"1996-09-25","legacy":"NMNM94510"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105413533","agreement":"NMNM106306835","kind":"CA","acres":"39.822","pctLease":"49.66","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed","tract":"02","allocation":"12.500000%"},{"source":"Lease SRP action","text":"LEASE COMMITTED TO COMMUNITIZATION for separate agreement NMNM105703218","date":"1996-09-25","legacy":"NMNM94510"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105417268","agreement":"NMNM105738252","kind":"CA","acres":"160.554","pctLease":"24.98","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105417268","agreement":"NMNM106310770","kind":"CA","acres":"161.493","pctLease":"25.13","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105417268","agreement":"NMNM106322040","kind":"CA","acres":"159.615","pctLease":"24.84","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105417268","agreement":"NMNM106763028","kind":"CA","acres":"161.493","pctLease":"25.13","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105421466","agreement":"NMNM106812302","kind":"CA","acres":"160.157","pctLease":"50.0","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1972-02-01","tract":"1","allocation":"50.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105421466","agreement":"NMNM106812306","kind":"CA","acres":"160.157","pctLease":"50.0","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1972-02-01","tract":"1","allocation":"50.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105449142","agreement":"NMNM105510877","kind":"UNIT","acres":"80.138","pctLease":"50.34","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Secondary unit, authorized","tract":"28","allocation":"0.000000%"}],"review":"Recorded unit allocation 0.000000%. No direct unit share used.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":true},{"lease":"NMNM105454732","agreement":"NMNM105319305","kind":"UNIT","acres":"438.966","pctLease":"84.54","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Exploratory unit, Effectively Committed","tract":"01","allocation":"0.000000%"}],"review":"Recorded unit allocation 0.000000%. No direct unit share used.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":true},{"lease":"NMNM105460339","agreement":"NMNM106754162","kind":"CA","acres":"322.369","pctLease":"61.44","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1951-07-01","tract":"02","allocation":"66.666600%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105460339","agreement":"NMNM106754539","kind":"CA","acres":"202.32","pctLease":"38.56","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1951-07-01","tract":"02","allocation":"31.250000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105460339","agreement":"NMNM106783535","kind":"CA","acres":"322.369","pctLease":"61.44","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1951-07-01","tract":"02","allocation":"66.666700%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105460339","agreement":"NMNM106783552","kind":"CA","acres":"81.151","pctLease":"15.47","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1951-07-01","tract":"02","allocation":"25.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105465175","agreement":"NMNM106791764","kind":"CA","acres":"119.521","pctLease":"59.67","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1973-02-01","tract":"08","allocation":"6.250000%"}],"review":"Lease SRP disposition PENDING. The map snapshot says Authorized. Check disposition.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105465217","agreement":"NMNM106851290","kind":"CA","acres":"39.799","pctLease":"33.33","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1950-08-01","tract":"5","allocation":"5.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105465985","agreement":"NMNM105738252","kind":"CA","acres":"160.554","pctLease":"24.98","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105465985","agreement":"NMNM106310770","kind":"CA","acres":"161.493","pctLease":"25.13","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105465985","agreement":"NMNM106322040","kind":"CA","acres":"159.615","pctLease":"24.84","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105465985","agreement":"NMNM106763028","kind":"CA","acres":"161.493","pctLease":"25.13","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105467137","agreement":"NMNM105393905","kind":"UNIT","acres":"81.21","pctLease":"100.0","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP","text":"No Associated Agreements table or matching action"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105468365","agreement":"NMNM105450732","kind":"UNIT","acres":"484.61","pctLease":"100.0","status":"unresolved","basis":"SRP action only, serial match unverified","evidence":[{"source":"Lease SRP action","text":"LEASE COMMITTED TO AGREEMENT \u00b7 NMMM70948X;EUNICE MON","date":"1990-12-01","legacy":"NMMM70948X"}],"review":"Associated Agreements lists NMNM105317287 and two closed CAs. No exact match to the unit serial.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105469018","agreement":"NMNM106369077","kind":"CA","acres":"278.751","pctLease":"100.0","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"SRP lists NMNM105554005 closed and NMNM105560686. Actions name RNM128 and NMNM87888.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105503344","agreement":"NMNM105320505","kind":"UNIT","acres":"39.761","pctLease":"100.0","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Secondary unit, Fully Committed","tract":"14B","allocation":"0.000000%"}],"review":"Recorded unit allocation 0.000000%. No direct unit share used.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":true},{"lease":"NMNM105542190","agreement":"NMNM106743863","kind":"CA","acres":"79.686","pctLease":"24.66","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only unit NMNM105561171 is listed as Fully Committed. The 1972 action cites Burton Flat, legacy NMNM107989X.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105542190","agreement":"NMNM106743864","kind":"CA","acres":"79.692","pctLease":"24.66","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only unit NMNM105561171 is listed as Fully Committed. The 1972 action cites Burton Flat, legacy NMNM107989X.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105542190","agreement":"NMNM106743865","kind":"CA","acres":"81.909","pctLease":"25.34","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only unit NMNM105561171 is listed as Fully Committed. The 1972 action cites Burton Flat, legacy NMNM107989X.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105542190","agreement":"NMNM106744384","kind":"CA","acres":"161.588","pctLease":"50.0","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only unit NMNM105561171 is listed as Fully Committed. The 1972 action cites Burton Flat, legacy NMNM107989X.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105542190","agreement":"NMNM106744385","kind":"CA","acres":"161.601","pctLease":"50.0","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only unit NMNM105561171 is listed as Fully Committed. The 1972 action cites Burton Flat, legacy NMNM107989X.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105542190","agreement":"NMNM106744387","kind":"CA","acres":"81.903","pctLease":"25.34","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only unit NMNM105561171 is listed as Fully Committed. The 1972 action cites Burton Flat, legacy NMNM107989X.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105554691","agreement":"NMNM105458169","kind":"CA","acres":"161.394","pctLease":"24.93","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[],"review":"Only NMNM105509379 appears in Associated Agreements. Actions name SW-969, SW-970 and SRM 1362.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105557014","agreement":"NMNM106326182","kind":"CA","acres":"40.901","pctLease":"10.14","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1949-08-01","tract":"05","allocation":"5.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105559436","agreement":"NMNM106837258","kind":"CA","acres":"80.208","pctLease":"20.01","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1940-01-01","tract":"2","allocation":"25.000000%"},{"source":"Lease SRP Production Determination","text":"November 2026 \u00b7 Actual \u00b7 Mezcal 10 Federal Com #121H, first production 2026-09-01"}],"review":"SRP says Actual. Neither the mapped surface nor the recorded bottom hole is on the lease.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105559436","agreement":"NMNM106837309","kind":"CA","acres":"80.294","pctLease":"20.03","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1940-01-01","tract":"2","allocation":"25.000000%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105559436","agreement":"NMNM106837311","kind":"CA","acres":"161.682","pctLease":"40.33","status":"verified","basis":"SRP lists this agreement","evidence":[{"source":"Lease SRP Associated Agreements","text":"Agreement listed \u00b7 listed effective date 1940-01-01","tract":"2","allocation":"50.000000%"},{"source":"Lease SRP Production Determination","text":"November 2026 \u00b7 Actual \u00b7 MEZCAL 10 FED COM 124H, first production 2026-08-07"}],"review":"SRP says Actual. Neither the mapped surface nor the recorded bottom hole is on the lease.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105626342","agreement":"NMNM105738252","kind":"CA","acres":"160.554","pctLease":"24.98","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105626342","agreement":"NMNM106310770","kind":"CA","acres":"161.493","pctLease":"25.13","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105626342","agreement":"NMNM106322040","kind":"CA","acres":"159.615","pctLease":"24.84","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105626342","agreement":"NMNM106763028","kind":"CA","acres":"161.493","pctLease":"25.13","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP action","text":"COMMITTED TO AGREEMENT \u00b7 S Pearl Queen","date":"1968-05-01","legacy":"NMNM71038X"},{"source":"Lease SRP action","text":"UNIT AGRMT TERMINATED \u00b7 S Pearl Queen","date":"2016-05-31","legacy":"NMNM71038X"}],"review":"Separate S Pearl Queen unit terminated. No termination identified for this CA.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105629729","agreement":"NMNM105683805","kind":"CA","acres":"39.35","pctLease":"100.0","status":"no evidence","basis":"SRP shows no commitment mention for this pair.","evidence":[{"source":"Lease SRP Production Determination","text":"Allocated \u00b7 separate agreement NMNM105383273","date":"2026-11-10","legacy":"NMNM107706"}],"review":"The allocated determination is for NMNM105383273, a different agreement.","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false},{"lease":"NMNM105720186","agreement":"NMNM105689663","kind":"CA","acres":"39.783","pctLease":"100.0","status":"verified","basis":"SRP commitment confirmed by lease action and CA tract schedule. Commitment Status blank on both SRPs.","evidence":[{"source":"Lease SRP action","date":"2020-11-01","text":"LEASE COMMITTED TO COMMUNITIZATION AGREEMENT","legacy":"NMNM138328"},{"source":"CA SRP recapitulation","text":"NMNM105720186","tract":"04","acres":"40.0","allocation":"8.3334%"}],"review":"","sourceFile":"SRP-EVIDENCE-OVERLAP-20261230.md","sourceSha256":"2addfd8d32c27e1a8f8c34584a6af3b991a86f8f869246c3aa5938fcbb8e36a2","zeroShare":false}],"pending":{}};
  function evidenceText(r) {
    var parts = r.evidence.map(function(item) {
      var fields = [item.source, item.date, item.text];
      if (item.legacy) fields.push("legacy " + item.legacy);
      if (item.tract) fields.push("Tract " + item.tract);
      if (item.acres != null) fields.push(item.acres + " ac");
      if (item.allocation != null) fields.push("recorded allocation " + item.allocation);
      return fields.filter(Boolean).join(" · ");
    });
    return [r.basis, parts.join(" | "), r.review ? "Owner review — " + r.review : ""].filter(Boolean).join(" · ");
  }
  function allocationNote(r) {
    return (r.kind==="UNIT" ? "Unit allocation requires a qualifying PA. " : "") + "Mapped overlap " + r.acres + " ac (" + r.pctLease + "% of lease). " + evidenceText(r);
  }
  function overlapsForSerial(serial) {
    return allocationInput.records.filter(function (r) {
      return r.lease === serial || r.agreement === serial;
    }).map(function (r) {
      return {lease:r.lease, agreement:r.agreement, kind:r.kind, basis:allocationNote(r), review:r.review};
    });
  }
  function commitmentIndex(cases, data, acc, today, supplement) {
    var byLease = new Map(), additions = new Map(), reviewOnly = new Map();
    function add(lease, e) {
      if (!byLease.has(lease)) byLease.set(lease, []);
      byLease.get(lease).push(e);
    }
    cases.forEach(function (e) {
      if (e.type === "OTHER" || e.term.status === "FUTURE") return;
      new Set(data.cases[e.serial].leases.map(function (l) { return l[0]; })).forEach(function (l) {
        if (e.source === "ONRR") add(l, e);
        else {
          if (!reviewOnly.has(l)) reviewOnly.set(l, new Set());
          reviewOnly.get(l).add(e.serial);
        }
      });
    });
    function current(e) {
      return e && !acc.setAside[e.serial] && e.term.status !== "FUTURE" &&
        isAuthorized(e.feature) && !(e.term.eff && parseDay(e.term.eff) > todayUTC(today));
    }
    function linkFor(r) {
      if (!(Number(r.acres)>0) || !Number.isFinite(Number(r.acres))) return null;
      var e=cases.get(r.agreement);
      if (!current(e) || r.kind!==e.kind) return null;
      if (e.kind==="CA") {
        // Use a specific schedule when available. An area ratio is never a recorded share.
        if (r.zeroShare || (!e.heldWells.size && e.term.status!=="IN")) return null;
        return e;
      }
      if (e.kind==="PA") {
        // addCase has checked each producing completion against BOTH formation specifications.
        var unit=cases.get(e.parent);
        return current(unit) && unit.kind==="UNIT" && e.heldWells.size ? e : null;
      }
      if (e.kind!=="UNIT" || r.zeroShare || r.status==="conflict" || !e.heldWells.size) return null;
      var wells=new Map(), children=[];
      supplement.records.forEach(function (child) {
        if (child.lease!==r.lease || child.kind!=="PA") return;
        var pa=linkFor(child);
        if (!pa || pa.parent!==e.serial) return;
        children.push(pa.serial);
        pa.heldWells.forEach(function(prod,api){wells.set(api,!!wells.get(api)||prod);});
      });
      if (!wells.size) return null;
      return Object.assign({},e,{heldWells:wells,through:children});
    }
    supplement.records.forEach(function (r) {
      var e=linkFor(r);
      if (!e) return;
      var prior=(byLease.get(r.lease)||[]).some(function(p){return p.serial===e.serial;});
      if (!prior) {
        if (!reviewOnly.has(r.lease)) reviewOnly.set(r.lease, new Set());
        reviewOnly.get(r.lease).add(r.agreement);
        return;
      }
      if (!additions.has(r.lease)) additions.set(r.lease,new Map());
      additions.get(r.lease).set(e.serial,r);
    });
    return {byLease:byLease, additions:additions, reviewOnly:reviewOnly};
  }
  function allocationBasis(e, record) {
    var producing=Array.from(e.heldWells.values()).some(Boolean);
    var via=producing ? "HELD BY ALLOCATED PRODUCTION" : (e.term.estimated ? "CHECK - computed CA term end " : "CA term through ") + e.term.end;
    var route = e.kind==="UNIT" ? " through PA " + e.through.join(", ") :
      e.kind==="PA" ? " within unit " + e.parent : "";
    return {agreement:e.serial, kind:e.kind, via:via, review:record.review,
      text:via+" via "+e.kind+" "+e.serial+route+"."+
        (!producing && e.term.estimated ? " No CA end date was recorded. Check the CA SRP." : "")+
        " No ONRR commitment for this pair. "+allocationNote(record)};
  }
  function buildHolding(prep, data, agreements, pas, options) {
    options = options || {};
    var acc = options.accuracy;
    if (!acc || !acc.producingSince) throw new Error("data/holding-accuracy.js is missing or older than the rule set");
    var today = options.today || new Date();
    // Resolved by the owner on Dec 29. Preserve any subsequent unrelated questions.
    var pendingDecisions = Object.assign({}, acc.pending);
    ["NMNM105467880", "NMNM105371834", "NMNM105557422"].forEach(function (key) { delete pendingDecisions[key]; });
    acc = Object.assign({}, acc, { pending: pendingDecisions });
    var parents = data.parents || {};
    var wells = prep.formationWells || new Map();
    var elig = new Map(), holdPoints = [], taPoints = [];
    var reviewedPairs = new Map();
    allocationInput.records.forEach(function (r) {
      if (!reviewedPairs.has(r.lease)) reviewedPairs.set(r.lease, []);
      reviewedPairs.get(r.lease).push(r);
    });
    var result = { data: data, accuracy: acc, cases: new Map(), options: options };

    function poolOf(id) {
      if (id == null) return null;
      var own = data.pools[String(id)] || null;
      if (!(own && own.formations && own.formations.length)) return acc.pools[String(id)] || own;
      return own;
    }
    function poolName(id) {
      var p = acc.pools[String(id)] || data.pools[String(id)];
      return p && p.name || "";
    }
    function poolBlank(id) { return id == null || String(id).trim() === "" || String(id) === "0"; }
    prep.byApi.forEach(function (w) {
      if ((w.type === "Oil" || w.type === "Gas") && (w.status === TA || w.status === TA + " (expired)")) taPoints.push(w);
      // A missing directional bottom cannot earn surface or spacing-proxy credit.
      var fi = wells.get(w.api);
      if ((/^[HD]$/.test(w.direction || "") || (fi && fi.lateral)) && !(fi && fi.points.length)) return;
      var e = eligiblePools(acc.wells[w.api], w, poolName, (prep.idleWells || {})[w.api]);
      if (e.prod.length || e.cap.length) { elig.set(w.api, e); holdPoints.push(w); }
    });
    var holdIdx = prep.makeIndex(holdPoints), taReviewIdx = prep.makeIndex(taPoints);
    function reviewCapability(entry, geom, bbox) {
      var bucket = entry.bucket;
      if (entry.heldWells.size || bucket === "aside" || bucket === "future") return;
      var quiet = entry.reviewWells;
      var ta = entry.taReview = (bbox ? hitsInside(taReviewIdx, geom, bbox) : []).map(function (w) {
        return w.api + (w.status === TA ? " (TA)" : " (TA status expired)");
      });
      if (!quiet.length && !ta.length) return;
      var parts = [];
      if (quiet.length) parts.push((quiet.length === 1 ? "Single shut-in candidate, priority review. If verified as the sole capable well, it NEEDS TO BE PUT BACK INTO PRODUCTION" : "Shut-in candidates") + " — " + quiet.join(", ") + ".");
      if (ta.length) parts.push("TA location screen only — " + ta.join(", ") + ". Check the completion and TA order.");
      entry.capability = parts.join(" ") + " " + capabilityRule;
      entry.note = [entry.note, entry.capability].filter(Boolean).join(" ");
    }

    // Points only: a horizontal or directional well offers the completions whose own recorded bottom hole is inside.
    // Vertical and undeflected wells offer all their completions. A blank bottom-hole pool stands for the current ones.
    function poolsInside(w, geometry, anyPool) {
      var e = elig.get(w.api), info = wells.get(w.api);
      if (anyPool || !info || !info.lateral) return e;
      var ids = [], blank = false;
      info.points.forEach(function (p) {
        if (!geometryContains(p.lng, p.lat, geometry)) return;
        if (poolBlank(p.pool)) blank = true; else ids.push(String(p.pool));
      });
      if (blank) return e;
      function at(id) { return ids.indexOf(id) !== -1; }
      return { prod: e.prod.filter(at), cap: e.cap.filter(at) };
    }
    // The bound "below the base of the Delaware or 5,000 ft" is met by its stratigraphic branch. The depth
    // branch needs a completion depth, so a formation that fails the first branch stays unresolved.
    function boundMatch(bound, single) {
      if (/BELOW (?:THE )?BASE OF (?:THE )?DELAWARE OR [\d,]+ ?(?:FT|FEET)/i.test(bound.raw || "")) {
        var strat = Object.assign({}, bound, { raw: "BELOW THE BASE OF THE DELAWARE" });
        return formationMatch(strat, single, parents, options) === "match" ? "match" : "unresolved";
      }
      return formationMatch(bound, single, parents, options);
    }
    // Producing completions first; a shut-in review candidate only if no producing completion matches.
    function judge(c, spec, bound, w, pools) {
      var ev = null;
      if (pools.prod.length) {
        ev = evaluate(c, spec, bound, w, pools.prod);
        ev.producing = true;
        if (ev.match === "match") return ev;
      }
      if (pools.cap.length) {
        var shut = evaluate(c, spec, bound, w, pools.cap);
        shut.producing = false;
        if (!ev || shut.match === "match" || (ev.match === "different" && shut.match === "unresolved")) ev = shut;
      }
      return ev;
    }
    function evaluate(c, spec, bound, w, poolIds) {
      var unresolved = false, first = null;
      for (var i = 0; i < poolIds.length; i++) {
        var pool = poolOf(poolIds[i]);
        var m = formationMatch(spec, pool, parents, options);
        var why = "formation unresolved";
        if (c.type === "PA") {
          // Match the individual pool formation against both the PA and its parent unit.
          if (pool && pool.formations && pool.formations.length) {
            var accepted = 0, open = false, boundOpen = false;
            pool.formations.forEach(function (wf) {
              var single = { formations: [wf] };
              var pm = formationMatch(spec, single, parents, options);
              if (pm === "different") return;
              if (pm === "unresolved") { open = true; return; }
              if (!bound || !usableFormation(bound)) { boundOpen = true; return; }
              var bm = boundMatch(bound, single);
              if (bm === "match") accepted++;
              else if (bm === "unresolved") boundOpen = true;
            });
            if (accepted) m = "match";
            else if (open || boundOpen || !usableFormation(spec)) {
              m = "unresolved";
              if (boundOpen) why = "unit bound unresolved";
            } else m = "different";
          } else m = "unresolved";
        } else if (c.type === "UNIT" && c === data.cases[acc.bigEddyUnit] && bound && usableFormation(bound)) {
          // The unit's own interval is the operative bound. A qualifying formation
          // settles the OR test without inferring an unrecorded completion depth.
          m = pool && pool.formations && pool.formations.some(function (wf) {
            return boundMatch(bound, { formations: [wf] }) === "match";
          }) ? "match" : "unresolved";
          if (m === "unresolved") why = "unit bound unresolved";
        } else if (c.type === "UNIT" && m === "match" && bound && usableFormation(bound)) {
          // A unit cannot hold through a formation that its own unit record does not specify.
          var best = "different";
          pool.formations.forEach(function (wf) {
            var single = { formations: [wf] };
            if (formationMatch(spec, single, parents, options) !== "match") return;
            var bm = formationMatch(bound, single, parents, options);
            if (bm === "match" || (bm === "unresolved" && best === "different")) best = bm;
          });
          m = best;
          if (m === "unresolved") why = "unit bound unresolved";
        }
        var ev = {
          api: w.api, name: w.name, pool: String(poolIds[i]), poolName: poolName(poolIds[i]),
          formations: pool && pool.formations ? pool.formations.map(function (x) { return (x.sub ? x.sub + " " : "") + x.f; }) : [],
          match: m, why: m === "unresolved" ? why : m
        };
        if (m === "match") return ev;
        if (!first || (m === "unresolved" && !unresolved)) first = ev;
        if (m === "unresolved") unresolved = true;
      }
      return first;
    }

    function addCase(f, isPa) {
      if (!isAuthorized(f)) return;
      var s = holdingSerial(f), c = data.cases[s];
      if (!c) throw new Error("ONRR holding data has no entry for " + s);
      var kind = isPa ? "PA" : isCA(f) ? "CA" : c.type === "UNIT" ? "UNIT" : "OTHER";
      var spec = selectFormation(c, options);
      if (acc.caseForms[s]) spec = Object.assign({}, acc.caseForms[s], { source: spec.source + "; pool-name crosswalk" });
      var parent = c.type === "PA" && c.parent ? data.cases[c.parent] : null;
      var bound = c.type === "PA" ? (parent ? unitBound(parent, options) : null) : c.type === "UNIT" ? unitBound(c, options) : null;
      var bbox = geomBBox(f.geometry), evidence = [], inside = new Set(), offPoint = [], held = new Map();
      var decided = acc.conflicts[s] || [];
      (bbox ? hitsInside(holdIdx, f.geometry, bbox) : []).forEach(function (w) {
        var pools = poolsInside(w, f.geometry, decided.indexOf(w.api) !== -1);
        if (!pools.prod.length && !pools.cap.length) { offPoint.push(w); return; }
        inside.add(w.api);
        evidence.push(judge(c, spec, bound, w, pools));
      });
      // A fully drawn spacing unit at least 90% inside the case, dedicated to a completion that can hold.
      (acc.unitHits[s] || []).forEach(function (h) {
        (acc.unitWells[h[0]] || []).forEach(function (api) {
          var e = elig.get(api);
          if (!e || inside.has(api)) return;
          var info = wells.get(api), wp = prep.byApi.get(api);
          if ((info && info.lateral) || (wp && /^[HD]$/.test(wp.direction || ""))) return;
          var pools = { prod: e.prod.filter(function (id) { return id === h[1]; }), cap: e.cap.filter(function (id) { return id === h[1]; }) };
          if (!pools.prod.length && !pools.cap.length) return;
          var ev = judge(c, spec, bound, prep.byApi.get(api), pools);
          if (ev.match === "different") return;
          ev.unit = h[0];
          ev.basis = "spacing unit " + h[0] + ": " + (h[3] * 100).toFixed(1) + "% inside the case";
          evidence.push(ev);
        });
      });
      var quiet = new Set();
      evidence.forEach(function (e) {
        if (e.match !== "match") return;
        if (e.producing) held.set(e.api, true);
        else quiet.add(e.api);
      });
      held.forEach(function (_, api) { quiet.delete(api); });
      var term = caseTerm(f.properties, kind, s, acc, today);
      // Pending or filed cases were excluded by isAuthorized. Evidence collected on a
      // future case is for review only and cannot pass a hold to any lease.
      if (term.status === "FUTURE" || (s === acc.bigEddyUnit && !Array.from(held.values()).some(Boolean))) held.clear();
      var decision = screenDecision(term, acc.setAside[s], held, null, Array.from(quiet));
      var entry = {
        serial: s, kind: kind, type: c.type, source: c.source, name: c.name, formation: spec, parent: c.parent || null,
        unitBound: bound, evidence: evidence, heldWells: held, term: term, feature: f,
        unresolved: evidence.some(function (e) { return e.match === "unresolved"; }),
        reviewWells: Array.from(quiet).sort(), bucket: decision.bucket, result: decision.label, note: "", pending: acc.pending[s] || ""
      };
      entry.held = held.size > 0;
      if (acc.setAside[s]) entry.note = "Set aside: " + acc.setAside[s] + (held.size ? " OCD volumes show " + firstWell(evidence) + " in its formation." : "");
      else if (term.status === "FUTURE") entry.note = "No hold before " + term.eff + ". Leases stand on their own or on other effective agreements.";
      else if (!held.size) {
        entry.note = undecidedNote(c, entry, offPoint, inside.size);
        // Propagate only the original unresolved links, not all CHECK labels.
        entry.needsEvidence = !!entry.note;
      }
      if (s === acc.bigEddyUnit) entry.note += " Big Eddy §3 bound applied. §§2, 11–12 and 19 do not establish automatic unit contraction when a PA closes. No specific tract removal verified.";
      verificationNote(entry);
      reviewCapability(entry, f.geometry, bbox);
      addManualSrpNote(entry);
      result.cases.set(s, entry);
    }
    function firstWell(evidence) {
      var e = evidence.filter(function (x) { return x.match === "match"; }).sort(function (a, b) { return b.producing - a.producing; })[0];
      return e.name + (e.producing ? " producing" : " a shut-in candidate");
    }
    function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
    // Retain the specific completion, pool, unit and survey evidence for each open question.
    function undecidedNote(c, entry, offPoint, insideCount) {
      var o = [], raw = entry.formation.raw || "", open = entry.evidence.filter(function (e) { return e.match === "unresolved"; });
      if (open.length && !usableFormation(entry.formation)) {
        o.push(!raw ? "The case formation is blank in both the ONRR record and the map formation field." :
          /SEE/i.test(raw) ? 'The formation field says "' + raw + '": it refers to the serial register page or case file, which is not in the held data.' :
          /WATERFLOOD|SEC REC|SECONDARY/i.test(raw) ? '"' + raw + '" is a recovery method, not a formation.' :
          '"' + raw + '" is a field name or broad label, not a formation the matcher can use.');
        var units = new Set(open.filter(function (e) { return e.unit; }).map(function (e) { return e.api; })).size;
        if (insideCount) o.push(plural(insideCount, "producing well or shut-in candidate") + (insideCount === 1 ? " is" : " are") + " inside by take point.");
        if (units) o.push(plural(units, "additional well") + (units === 1 ? " has" : " have") + " a spacing unit at least 90% inside.");
      } else if (open.length) {
        var b = entry.unitBound && entry.unitBound.raw || "";
        if (open.some(function (e) { return e.why === "unit bound unresolved"; }))
          o.push(c.type === "PA" && !c.parent ? "No single parent unit could be identified, so the unitized formations are unknown." :
            c.type === "UNIT" ? 'The unit formation bound "' + b + '" is narrower than the wells\' pools.' :
            c.parent === acc.bigEddyUnit ? 'The parent unit ' + c.parent + ' formation bound is "' + b + '"; its depth branch needs a completion depth, and none of the wells has a usable one.' :
            b ? "The parent unit " + c.parent + ' formation bound is "' + b + '", which does not settle the wells\' formations.' :
            "The parent unit " + c.parent + " formation bound is blank; the unitized formations are not in the map data.");
        var groups = new Map();
        open.forEach(function (e) {
          if (e.why === "unit bound unresolved") return;
          if (!groups.has(e.pool)) groups.set(e.pool, []);
          groups.get(e.pool).push(e);
        });
        Array.from(groups.values()).sort(function (x, y) { return y.length - x.length; }).slice(0, 3).forEach(function (g) {
          var fs = g[0].formations;
          o.push(plural(g.length, "well") + " in " + (g[0].poolName || "pool id " + g[0].pool) + ' vs case "' + raw + '": ' +
            (!fs.length ? "the pool name states no formation" :
              fs.length > 1 || /WOLFBONE|PERMO/.test(fs[0]) ? "a combined pool; the completion does not say whether the well produces from the case formation" :
              "a broader formation than the case names, or one the case bound does not settle") + ", e.g. " + g[0].api + " " + g[0].name + ".");
        });
      }
      offPoint.forEach(function (w) {
        var ev = judge(c, entry.formation, entry.unitBound, w, elig.get(w.api));
        if (ev && ev.match === "match") o.push(w.name + (ev.producing ? " produces" : " is completed") + " in " + ev.poolName + ", which matches, but the bottom hole recorded inside this case belongs to another completion.");
      });
      if (acc.notes[entry.serial]) o.push(acc.notes[entry.serial]);
      return o.join(" ");
    }
    function verificationNote(e) {
      var term = e.term, bucket = e.bucket, kind = e.kind, lease = kind === "LEASE";
      var missing = !lease && !usableFormation(e.formation);
      var bound = kind === "PA" && !usableFormation(e.unitBound);
      var source = kind === "UNIT" ? "unit agreement" : kind === "PA" ? "PA schedule and parent unit agreement" : "communitization agreement";
      var parts = [], evidence = e.note, raw = e.formation && e.formation.raw;
      // A qualifying production match or recorded effective date stands independently
      // of unused computed dates and any additional inconclusive well matches.
      if (bucket === "future" || (bucket === "held" && e.heldWells.size)) return;
      if (bucket === "listed") parts.push("No qualifying production was credited from the bulk data. This finding is not verified against the register. Check the current Serial Register Page (SRP) and production records.");
      if (bucket === "unknown" && (missing || bound || e.unresolved)) e.result = "CHECK - FORMATION";
      if (!/\bCHECK\b/.test(e.result) && !e.needsEvidence) return;
      if (!/\bCHECK\b/.test(e.result)) e.result = "CHECK - PRODUCTION EVIDENCE";
      if (bucket === "aside") {
        parts.push(evidence, "Check the current SRP and the case file to reconcile the effective and end dates.");
        evidence = "";
      }
      if (missing) {
        if (e.unresolved) { parts.push(evidence); evidence = ""; }
        else parts.push(raw ? 'The formation field reads "' + raw + '" and gives no usable formation.' : "No case formation is recorded.");
        parts.push("The formation-specific production test could not run. Check the " + source + " for the covered formations.");
      }
      if (bound) {
        if (!/parent unit/i.test(evidence)) parts.push(e.parent ? "The formation limits for parent unit " + e.parent + " are unavailable." : "The parent unit is unidentified.");
        parts.push("The map could not test completions against the parent unit’s formation limits. Check the PA schedule and unit agreement for the parent unit and its covered formations.");
      }
      if (e.unresolved && !missing && (!bound || e.evidence.some(function (x) { return x.why === "formation unresolved"; }))) {
        if (bucket === "aside") parts.push('The completion records do not resolve the unit interval "' + raw + '".');
        parts.push("Check the " + source + " against the completion records for producing intervals and depths.");
      }
      if (e.needsEvidence && !lease && (!e.unresolved || /bottom hole|partial overlap|take point inside|only partly drawn/i.test(evidence))) {
        parts.push("Check the spacing plat and completion survey for the well location and producing take points.");
      }
      if (evidence) parts.push(evidence);
      if (bucket === "review") parts.push("Shut-in capability remains unverified. Check the well tests and production records for paying quantities.");
      if (term.status === "UNKNOWN" && bucket !== "aside") {
        if (bucket === "unknown" && !e.needsEvidence && !missing && !bound) {
          parts.push(e.evidence && e.evidence.length ? "No eligible completion matched the case formation." : "The screen found no eligible completion to compare.");
        }
        parts.push((term.eff ? "The term end is missing." : "The effective date and term end are missing.") +
          " Check the SRP" + (lease ? "" : " and the " + source) + " for the applicable dates.");
      }
      if (term.estimated && bucket !== "aside") {
        parts.push("The " + (lease ? "lease" : "CA") + " term end " + term.end + " was computed from " + term.eff +
          " using the standard " + (lease ? "10" : "2") + "-year term. No end date was recorded. Check the SRP for the actual term end.");
      }
      e.note = parts.filter(Boolean).join(" ");
    }
    (agreements || []).forEach(function (f) { addCase(f, false); });
    (pas || []).forEach(function (f) { addCase(f, true); });

    var links = commitmentIndex(result.cases, data, acc, today, allocationInput);
    var committed = links.byLease;
    // Leases: direct holding is not formation specific; a held agreement holds its leases; so does an authorized CA in its term.
    result.lease = function (f) {
      var s = holdingSerial(f), bbox = geomBBox(f.geometry), held = new Map(), quiet = new Set();
      (bbox ? hitsInside(holdIdx, f.geometry, bbox) : []).forEach(function (w) {
        var pools = poolsInside(w, f.geometry, false);
        if (pools.prod.length) held.set(w.api, true);
        else if (pools.cap.length) quiet.add(w.api);
      });
      var actualProduction = held.size > 0;
      var agr = committed.get(s) || [], via = [];
      agr.forEach(function (e) {
        if (e.heldWells.size) via.push(e);
        e.heldWells.forEach(function (p, api) { if (p) held.set(api, true); });
        if (!acc.setAside[e.serial] && !e.heldWells.size) (e.reviewWells || []).forEach(function (api) { quiet.add(api); });
      });
      held.forEach(function (_, api) { quiet.delete(api); });
      var reviewWells = Array.from(quiet).sort();
      var cas = agr.filter(function (e) { return e.kind === "CA" && e.term.status === "IN" && !acc.setAside[e.serial]; });
      var term = caseTerm(f.properties, "LEASE", s, acc, today);
      var decision = screenDecision(term, acc.setAside[s], held, cas, reviewWells);
      var res = decision.label, note = "", pending = acc.pending[s] || "", open = [];
      if (!held.size && decision.bucket !== "held") {
        open = agr.filter(function (e) { return !e.held && e.needsEvidence; }).map(function (e) { return e.serial; });
        if (open.length) note = "Production is unresolved for " + open.join(", ") +
          ". Check the linked agreement and completion records for a qualifying well and the lease SRP for commitment.";
        if (acc.notes[s]) note += (note ? " " : "") + acc.notes[s];
      }
      // Direct production is decided first by the existing take-point and completion test.
      var extra = links.additions.get(s), allocationHolds = [];
      if (extra && !actualProduction && !acc.setAside[s] && term.status !== "IN" && term.status !== "FUTURE") {
        agr.forEach(function (e) {
          var record = extra.get(e.serial);
          if (record && (e.heldWells.size || cas.indexOf(e) !== -1)) allocationHolds.push(allocationBasis(e, record));
        });
      }
      // Preserve the original SRP cohort. Label agreement-only flow consistently,
      // including ONRR and pre-existing mapped CA/PA routes. A quiet direct well
      // cannot mask an allocation. Unit activity by itself supplies no new credit.
      var timing = [], unitReview = [], caInTerm = [];
      if (!actualProduction && res === "HELD BY PRODUCTION") {
        via.forEach(function (e) {
          if (e.kind === "CA" || e.kind === "PA" || e.through) {
            var source = extra && extra.has(e.serial) ? "reviewed overlap" : e.source;
            timing.push(e.kind + " " + e.serial + " (" + source + ")");
          }
        });
        if (timing.length) {
          res = "HELD BY ALLOCATED PRODUCTION";
          note = "Production via " + timing.join(", ") + ". " + timingRule;
        }
      }
      if (decision.caTerm) {
        caInTerm = cas.map(function (e) { return e.serial; });
        note = "The screen keeps this lease off the list during the CA term. " + cas.map(function (e) {
          return e.serial + (e.term.estimated ? " computed end " : " recorded end ") + e.term.end +
            " · " + (extra && extra.has(e.serial) ? "reviewed overlap" : e.source) + ".";
        }).join(" ") + (cas.some(function (e) { return e.term.estimated; }) ?
          " The map computed each missing CA end date using the two-year term. Check the CA SRP for the recorded dates." : "") +
          " The CA term alone gives no further extension.";
      }
      var pairs = reviewedPairs.get(s);
      if (pairs && pairs.every(function (r) { return r.kind === "UNIT"; })) {
        unitReview = pairs.map(function (r) { return r.agreement; });
        note = [note, unitRule, pairs.map(function (r) {
          return r.agreement + " · " + evidenceText(r);
        }).join(" ")].filter(Boolean).join(" ");
      }
      var srp = closedLinks(s, term);
      var entry = {
        srp: srp, allocationHolds: allocationHolds, reviewWells: reviewWells, timing: timing, unitReview: unitReview,
        serial: s, kind: "LEASE", source: "", formation: null, term: term, result: res, heldWells: held, note: note, pending: pending,
        caInTerm: caInTerm, bucket: decision.bucket, needsEvidence: !!open.length,
        agreementOnly: allocationHolds.length ? "ALLOCATION" : !actualProduction && via.length && res.indexOf("PRODUCTION") !== -1 ? (via.some(function (e) { return e.source === "ONRR"; }) ? "ONRR" : "OVERLAP FALLBACK") : ""
      };
      verificationNote(entry);
      reviewCapability(entry, f.geometry, bbox);
      if (links.reviewOnly.has(s) && /\bCHECK\b/.test(entry.result)) {
        entry.note += " Geometric overlap with " + Array.from(links.reviewOnly.get(s)).join(", ") +
          " has no corresponding ONRR commitment. CHECK the agreement schedule and lease record. No credit from geometry alone.";
      }
      entry.baseNote = entry.note;
      entry.note = [entry.baseNote, allocationHolds.map(function(h) { return h.text; }).join(" | "), closedNote(srp)].filter(Boolean).join(" ");
      addManualSrpNote(entry);
      return entry;
    };
    return result;
  }

  function indexFormationWells(d) {
    var out = new Map();
    if (!d || isCompactBottoms(d)) return out;
    Object.keys(d).forEach(function (key) {
      var e = d[key];
      if (!e) return;
      var flag = directionOf(e);
      var points = [];
      (e.bottomHoleRecords || []).forEach(function (r) {
        if (r && usableLatLng(r.latitude, r.longitude))
          points.push({ lng: r.longitude, lat: r.latitude, pool: r.pool_idn == null ? null : String(r.pool_idn) });
      });
      var primary = e.sourceFields && e.sourceFields.pool_idn != null ? String(e.sourceFields.pool_idn) : null;
      if (e.bottomHole && usableLatLng(e.bottomHole.latitude, e.bottomHole.longitude)) {
        var exists = points.some(function (p) {
          return p.lng === e.bottomHole.longitude && p.lat === e.bottomHole.latitude;
        });
        if (!exists) points.push({ lng: e.bottomHole.longitude, lat: e.bottomHole.latitude, pool: primary });
      }
      out.set(digits(key), { lateral: flag === "H" || flag === "D", primary: primary, points: points });
    });
    return out;
  }

  function analyzeFeatures(features, prep, standing, opts) {
    opts = opts || {};
    var holding = prep.holding;
    if (!holding) throw new Error("Holding results are not built");
    var today = opts.today || new Date();
    var buckets = { future: [], listed: [], review: [], unknown: [], aside: [] };
    var considered = 0, excludedDisposition = 0, categoryTotal = 0, held = 0, results = {};
    var out = { check: [], timing: [], caTerm: [], units: [], capability: [], taOnly: 0, operatorFlag: 0, confirmed: 0, estimated: 0, agreementHeldOnrr: 0, agreementHeldFallback: 0, agreementHeldAllocation: 0, allocations: [], heldByCaTerm: 0 };
    features.forEach(function (f) {
      if (opts.predicate && !opts.predicate(f)) return;
      categoryTotal++;
      if (!isAuthorized(f)) { excludedDisposition++; return; }
      considered++;
      var props = f.properties || {}, geom = f.geometry, bbox = geomBBox(geom);
      var r = opts.leases ? holding.lease(f) : holding.cases.get(holdingSerial(f));
      if (!r) throw new Error("Holding result missing for " + holdingSerial(f));
      results[r.serial] = r.result;
      var bucket = r.bucket, needsCheck = /\bCHECK\b/.test(r.result);
      if (r.agreementOnly === "ONRR") out.agreementHeldOnrr++;
      else if (r.agreementOnly === "ALLOCATION") out.agreementHeldAllocation++;
      else if (r.agreementOnly) out.agreementHeldFallback++;
      if (r.caInTerm && r.caInTerm.length) out.heldByCaTerm++;
      var reviewed = opts.leases && overlapsForSerial(r.serial).some(function(h){return h.lease === r.serial;});
      if (bucket === "held") {
        held++;
        if (!reviewed && !needsCheck && !r.pending && !r.srp && !r.allocationHolds?.length && !r.caInTerm?.length &&
            !r.timing?.length && !r.unitReview?.length && !r.capability) return;
      }
      var idle = bbox ? idleDetail(prep, geom, bbox, today) : { idle: [], idleCount: 0, longestIdle: null };
      var activeHits = bbox ? hitsInside(prep.activeIdx, geom, bbox) : [];
      var row = {
        serial: r.serial, name: props.name == null ? "" : String(props.name), disp: props.disp == null ? "" : String(props.disp),
        acres: props.acres == null ? "" : props.acres, prdcng: props.prdcng == null ? "" : String(props.prdcng),
        result: r.result, bucket: bucket, term: r.term, note: r.note, srp: r.srp, baseNote: r.baseNote, pending: r.pending, caInTerm: r.caInTerm || [],
        associationSource: r.source || "", allocationHolds: r.allocationHolds || [],
        formationStatus: opts.leases ? "" : !usableFormation(r.formation) ? "UNRESOLVED FORMATION" : r.unresolved && !r.held ? "UNRESOLVED WELL OR UNIT FORMATION" : "",
        taOnly: activeHits.length === 0 && !r.heldWells.size && !!r.taReview?.length,
        capability: r.capability || "", timing: r.timing || [], unitReview: r.unitReview || [], reviewWells: r.reviewWells || [],
        operatorFlag: bbox ? operatorFlag(prep, geom, bbox, standing) : false,
        idle: idle.idle, idleCount: idle.idleCount, longestIdle: idle.longestIdle, feature: f
      };
      if (needsCheck) out.check.push(row);
      if (row.timing.length) out.timing.push(row);
      if (row.unitReview.length) out.units.push(row);
      if (row.caInTerm.length) out.caTerm.push(row);
      if (row.capability) out.capability.push(row);
      if (reviewed || row.allocationHolds.length) out.allocations.push(row);
      if (r.srp) (out.srp = out.srp || []).push(row);
      if (bucket === "held") { if (r.pending) (out.pendingHeld = out.pendingHeld || []).push(row); return; }
      buckets[bucket].push(row);
      if (bucket !== "listed") return;
      if (r.term.estimated) out.estimated++; else out.confirmed++;
      if (row.taOnly) out.taOnly++;
      if (row.operatorFlag) out.operatorFlag++;
    });
    // Recorded term ends first, then computed ends. Neither verifies production.
    Object.keys(buckets).forEach(function (k) {
      buckets[k].sort(function (a, b) {
        if (a.term.estimated !== b.term.estimated) return a.term.estimated ? 1 : -1;
        return a.serial < b.serial ? -1 : a.serial > b.serial ? 1 : 0;
      });
    });
    [out.check, out.allocations, out.timing, out.units, out.caTerm, out.capability].forEach(function (rows) {
      rows.sort(function(a,b){return a.serial.localeCompare(b.serial);});
    });
    return Object.assign(out, {
      rows: buckets.listed, buckets: buckets, results: results, considered: considered, categoryTotal: categoryTotal,
      excludedDisposition: excludedDisposition, authorizedOnly: true, held: held, listed: buckets.listed.length,
      capabilityOnly: buckets.review.length, termUnknown: buckets.unknown.length, setAside: buckets.aside.length
    });
  }

  function csvEscape(v) {
    var s = v == null ? "" : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(rows) {
    var lines = ["serial,name,disp,acres,prdcng,result,term_decided_by,effective_date,term_end,ta_only,operator_inactive_well_review,note,owner_decision_pending,idle_api,idle_well_kind,idle_name,idle_status,last_producing_month,days_idle"];
    rows.forEach(function (r) {
      var base = [
        r.serial, r.name, r.disp, r.acres, r.prdcng, r.result, r.term.by || "none", r.term.eff, r.term.end,
        r.taOnly ? "yes" : "no", r.operatorFlag ? "yes" : "no", r.note, r.pending
      ];
      if (!r.idle.length) {
        lines.push(base.concat(["", "", "", "", "", ""]).map(csvEscape).join(","));
      } else {
        r.idle.forEach(function (w) {
          lines.push(base.concat([w.api, w.kind, w.name, w.status, w.last, w.days == null ? "" : w.days]).map(csvEscape).join(","));
        });
      }
    });
    return lines.join("\r\n") + "\r\n";
  }

  function downloadText(text, filename) {
    var blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  // This preference group belongs to the existing 2D settings store and its Reset action.
  // Persist only IDs and view choices. Resolve a saved selection from current rows on reload.
  var ncPrefs, ncParked, ncRestore, ncSavedScroll = 0;
  function ncInitPrefs() {
    var store = root.NMMapStates && root.NMMapStates.map2d, saved = {};
    try { if (store) saved = store.read("noCapableWell") || {}; } catch (e) {}
    ncPrefs = {
      enabled: saved.enabled !== false, cleanFirst: saved.cleanFirst===true, collapsed: saved.collapsed === true,
      folded: new Set(Array.isArray(saved.folded) ? saved.folded : []),
      pick: saved.pick || null, size:saved.size,
      save: function (patch) { try { if (store) store.save("noCapableWell", patch); } catch (e) {} }
    };
    ncRestore = saved.view || null;
  }
  function ncClearState() {
    var clear = document.getElementById("nocap-clear");
    if (clear) clear.disabled = !ncParked && !state.highlight && !ncPrefs.pick;
  }
  function ncPick(pick) {
    if (!ncPrefs) return;
    ncParked = null;
    ncPrefs.pick = pick;
    ncPrefs.save({ pick: pick });
    ncClearState();
  }
  function ncView() {
    var c = state.current;
    if (!ncPrefs || !c) return;
    ncPrefs.save({view:{category:c.category || c.kind, bucket:c.bucket || null}});
    ncClearState();
  }
  function ncDisclosure(btn, target, folded, title) {
    target.hidden = folded;
    btn.setAttribute("aria-expanded", String(!folded));
    btn.setAttribute("aria-controls", target.id);
    var action = folded ? "Expand" : "Collapse";
    btn.setAttribute("aria-label", action + " " + title);
    btn.title = action + " " + title;
    btn.textContent = (folded ? "▾ " : "▴ ") + (btn.id === "nocap-fold" ? action : "Details");
  }
  function ncCase(li, top, category, row, index) {
    var id = category + "/" + row.serial, title = "details for " + row.serial;
    var body = el("div", {id:"nocap-detail-" + index, class:"nocap-case-detail"});
    var fold = el("button", {type:"button",class:"nocap-detail-toggle"});
    while (top.nextSibling) body.appendChild(top.nextSibling);
    li.appendChild(body);
    top.className = "nocap-case-heading";
    top.insertBefore(fold,top.firstChild);
    ncDisclosure(fold,body,ncPrefs.folded.has(id),title);
    fold.addEventListener("click",function(e){
      e.stopPropagation();
      if (body.hidden) ncPrefs.folded.delete(id); else ncPrefs.folded.add(id);
      ncDisclosure(fold,body,!body.hidden,title);
      ncPrefs.save({folded:Array.from(ncPrefs.folded)});
    });
  }
  async function ncResume() {
    if (!ncRestore || !ncPrefs.enabled || state.current) return;
    var view = ncRestore, pick = ncPrefs.pick;
    ncRestore = null;
    if (["leases","cas","pas","unitChecks","idleRank","standing"].indexOf(view.category) < 0) return;
    try {
      if (typeof freshAccuracy === "function") {
        try { await freshAccuracy(); } catch (e) { /* category loader handles the offline fallback */ }
      }
      if (!ncPrefs.enabled) { ncRestore = view; return; }
      if (state.current || state.panel.querySelector("[data-nocap-run]").disabled) return;
      await runCategory(view.category);
      var c = state.current;
      if (!c || (c.category || c.kind) !== view.category) return;
      var tab = Array.from(state.panel.querySelectorAll("#nocap-chips button")).find(function (b) {
        return (b.dataset.nocapBucket || b.dataset.nocapChip) === view.bucket;
      });
      if (tab && c.bucket !== view.bucket) tab.click();
      if (!pick || ncPrefs.pick !== pick || state.highlight || ncParked) return;
      c = state.current;
      var candidates = c.all || c.rows || [];
      if (c.kind === "cases" && c.result) candidates = candidates.concat(c.result.check || [], c.result.pendingHeld || [],
        c.result.srp || [], c.result.allocations || [], c.result.buckets.future, c.result.buckets.listed, c.result.capability, c.result.timing, c.result.caTerm, c.result.units, c.result.buckets.review, c.result.buckets.unknown, c.result.buckets.aside);
      var row = pick.category === view.category && candidates.find(function (r) {
        return c.kind === "cases" ? r.serial === pick.serial : r.api === pick.api;
      });
      if (!row) { ncPick(null); return; }
      if (c.kind === "cases") {
        highlightFeature(row.feature, true);
        if (state.highlight) ncPick(pick);
      }
      else if (c.kind === "idleRank") highlightWell(row, true);
      if (!ncPrefs.enabled) ncPark();
      ncClearState();
    } catch (e) {
      // The existing category runner shows its own failure. Never force a map reload.
      ncRestore = view;
    }
  }
  function ncPark() {
    var m = getMap(), layer = state.highlight;
    if (m && layer && m.hasLayer(layer)) {
      ncParked = layer;
      m.removeLayer(layer);
      state.highlight = null;
    }
  }
  function ncResize(panel, head, fold) {
    var saved = ncPrefs.size, start;
    var size = saved && (saved.mode === "large" || (saved.mode === "custom" && Number.isFinite(saved.w) && Number.isFinite(saved.h))) ? saved : {mode:"standard"};
    var bigger = el("button",{id:"nocap-size",type:"button","aria-controls":"nocap-body"});
    var grip = el("button",{id:"nocap-grip",type:"button","aria-label":"Resize panel using arrow keys or drag"});
    grip.title = "Drag this corner to resize, or use the arrow keys";
    head.insertBefore(bigger,fold);
    panel.appendChild(grip);
    function bounds() {
      var w = Math.round(Math.min(root.innerWidth-16,Math.max(390,root.innerWidth*0.84)));
      var h = Math.round(Math.min(root.innerHeight-97,Math.max(265,root.innerHeight*0.84)));
      return {maxW:w,maxH:h,minW:Math.min(w,390),minH:Math.min(265,h)};
    }
    function fit(n, min, max) { return Math.min(max,Math.max(min,n)); }
    function draw() {
      var b = bounds(), large = size.mode === "large", auto = size.mode === "standard";
      panel.style.maxWidth = b.maxW+"px";
      panel.style.maxHeight = (auto ? Math.min(b.maxH,620,root.innerHeight*0.68) : b.maxH)+"px";
      panel.style.width = auto ? "" : (large ? b.maxW : fit(size.w,b.minW,b.maxW))+"px";
      panel.style.height = auto || ncPrefs.collapsed ? "" : (large ? b.maxH : fit(size.h,b.minH,b.maxH))+"px";
      bigger.textContent = large ? "Contract" : "Enlarge";
      bigger.title = large ? "Return to standard panel size" : "Use large panel size";
      bigger.setAttribute("aria-pressed",String(large));
      if (!panel.hidden) {
        panel.style.left = fit(parseFloat(panel.style.left || "12"),0,root.innerWidth-panel.offsetWidth)+"px";
        if (panel.style.top) panel.style.top = fit(parseFloat(panel.style.top),51,root.innerHeight-panel.offsetHeight-44)+"px";
      }
    }
    function saveSize(){ ncPrefs.save({size:size}); }
    function resize(rect,dx,dy) {
      var b=bounds();
      size = {mode:"custom",w:fit(Math.round(rect.width+dx),b.minW,b.maxW),h:fit(Math.round(rect.height-dy),b.minH,b.maxH)};
      if (panel.style.top) panel.style.top = Math.max(0,rect.bottom-size.h)+"px";
      draw();
    }
    bigger.addEventListener("click",function(){
      size = {mode:size.mode === "large" ? "standard" : "large"};
      draw();
      saveSize();
    });
    grip.addEventListener("pointerdown",function(e){
      if (e.button!==0 || start) return;
      start = {x:e.clientX,y:e.clientY,id:e.pointerId,rect:panel.getBoundingClientRect()};
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    grip.addEventListener("pointermove",function(e){
      if(start && start.id===e.pointerId) resize(start.rect,e.clientX-start.x,e.clientY-start.y);
    });
    function end(e) {
      if (!start || start.id!==e.pointerId) return;
      start = null;
      saveSize();
    }
    ["pointerup","pointercancel","lostpointercapture"].forEach(function(type){grip.addEventListener(type,end);});
    grip.addEventListener("keydown",function(e){
      var delta={ArrowLeft:[-24,0],ArrowRight:[24,0],ArrowDown:[0,24],ArrowUp:[0,-24]}[e.key];
      if (!delta) return;
      e.preventDefault();
      resize(panel.getBoundingClientRect(),delta[0],delta[1]);
      saveSize();
    });
    if (root.addEventListener) root.addEventListener("resize",draw);
    return draw;
  }
  function ncControls(panel, head, body, close) {
    ncInitPrefs();
    body.id = "nocap-body";
    var fold = el("button",{id:"nocap-fold",type:"button"});
    head.insertBefore(fold,close);
    var drawSize = ncResize(panel, head, fold);
    function showHeader() {
      ncDisclosure(fold,body,ncPrefs.collapsed,"no producing-capable well panel");
      panel.classList.toggle("nocap-folded",ncPrefs.collapsed);
      drawSize();
    }
    fold.addEventListener("click",function(){
      ncPrefs.collapsed = !ncPrefs.collapsed;
      ncPrefs.save({collapsed:ncPrefs.collapsed});
      showHeader();
    });
    showHeader();
    var bar = el("div",{id:"nocap-switchbar"});
    var toggle = document.getElementById("nocap-display") || el("button",{id:"nocap-display",type:"button",role:"switch","aria-label":"No producing-capable well display"});
    var clear = el("button",{id:"nocap-clear",type:"button"},"Clear highlight");
    toggle.setAttribute("aria-controls",panel.id);
    if (!toggle.parentNode) document.body.appendChild(toggle);
    toggle.hidden=false;
    var mapArea = document.getElementById("map");
    function anchor(){
      var box=mapArea && mapArea.getBoundingClientRect();
      var left=box && box.width ? box.left+52 : 12;
      var available=root.innerWidth-toggle.offsetWidth-10;
      toggle.style.left=Math.max(5,Math.min(left,available))+"px";
      toggle.style.top="10px";
    }
    if (mapArea && root.ResizeObserver) new root.ResizeObserver(anchor).observe(mapArea);
    root.addEventListener("resize",anchor);
    anchor();
    bar.appendChild(clear);
    body.insertBefore(bar,body.firstChild);
    body.querySelector("#nocap-chips").addEventListener("click",ncView);
    function showDisplay() {
      panel.hidden = !ncPrefs.enabled;
      drawSize();
      toggle.setAttribute("aria-checked", String(ncPrefs.enabled));
      toggle.textContent = "No producing";
      toggle.setAttribute("aria-expanded",String(ncPrefs.enabled));
      toggle.setAttribute("aria-label","No producing");
      anchor();
      toggle.title = ncPrefs.enabled ? "Hide results and map highlight" : "Show results and map highlight";
      clear.disabled = !ncPrefs.pick && !state.highlight && !ncParked;
    }
    toggle.addEventListener("click", function(){
      ncPrefs.enabled = !ncPrefs.enabled;
      ncPrefs.save({enabled:ncPrefs.enabled});
      if (!ncPrefs.enabled) {
        ncSavedScroll = body.scrollTop;
        ncPark();
      } else if (ncParked && !state.highlight && getMap()) {
        if (highlightAllowed(ncParked.nmTarget)) state.highlight = ncParked.addTo(getMap());
        else clearHighlight();
        ncParked = null;
      }
      showDisplay();
      if (ncPrefs.enabled) {
        body.scrollTop = ncSavedScroll;
        ncResume();
      }
    });
    clear.addEventListener("click",function(){ clearHighlight(); });
    close.addEventListener("click",function(){
      if (ncPrefs.enabled) toggle.click();
      toggle.focus();
    });
    showDisplay();
  }
  function clearHighlight() {
    var m = getMap();
    if (state.highlight && m) m.removeLayer(state.highlight);
    state.highlight = null;
    ncPick(null);
  }
  function highlightAllowed(target) {
    if (!target) return false;
    if (target.category === "idleRank") {
      var id = String(target.api || "").replace(/-/g, "");
      return typeof wellsByApi !== "undefined" && !!wellsByApi && nmWellVisible(wellsByApi[id]);
    }
    var slot = {leases:"leases", cas:"agreements", pas:"participating", unitChecks:"agreements"}[target.category];
    return !!slot && typeof nmCaseOn === "function" && !!nmCaseOn(slot, target.feature.properties);
  }
  function syncHighlight() {
    var layer = state.highlight || ncParked;
    if (layer && !highlightAllowed(layer.nmTarget)) clearHighlight();
  }
  function admitHighlight(target, restoring) {
    if (highlightAllowed(target)) return true;
    clearHighlight();
    if (!restoring) {
      var label = {leases:"BLM leases",cas:"Agreements",pas:"Participating areas",unitChecks:"Agreements",idleRank:"Wells"}[target.category];
      document.getElementById("status").textContent = "Map highlight hidden. Enable " + label + " and the matching sublayers and filters to locate this record.";
    }
    return false;
  }
  function highlightFeature(feature, restoring) {
    var m = getMap();
    var Lf = getL();
    if (!m || !Lf || !feature) return;
    var target = {category:state.current.category, feature:feature};
    if (!admitHighlight(target, restoring)) return;
    if (!m.getPane("nmNoCapPane")) {
      m.createPane("nmNoCapPane");
      m.getPane("nmNoCapPane").style.zIndex = "650";
      m.getPane("nmNoCapPane").style.pointerEvents = "none";
    }
    clearHighlight();
    state.highlight = Lf.geoJSON(feature, {
      pane: "nmNoCapPane",
      style: { color: "#d0006f", weight: 4, opacity: 1, fillColor: "#ff4fa3", fillOpacity: 0.28 }
    }).addTo(m);
    state.highlight.nmTarget = target;
    try {
      if (restoring) return;
      var b = state.highlight.getBounds();
      if (b && b.isValid()) m.fitBounds(b, { padding: [28, 28], maxZoom: 14 });
    } catch (e) {}
  }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    if (text != null) n.textContent = text;
    return n;
  }

  function injectStyle() {
    if (document.getElementById("nocap-style")) return;
    var s = document.createElement("style");
    s.id = "nocap-style";
    s.textContent =
      "#nocap-panel{position:fixed;z-index:1200;left:12px;bottom:45px;width:460px;max-width:calc(100vw - 24px);background:#fff;border:1px solid #c9c1b2;border-radius:6px;box-shadow:0 3px 14px #17364a55;font:12px/1.35 system-ui,Segoe UI,sans-serif;color:#1c2830;display:flex;flex-direction:column;max-height:min(68vh,620px)}" +
      "#nocap-panel .nocap-head{display:flex;align-items:center;gap:6px;cursor:move;user-select:none;touch-action:none;background:#1f4a5e;color:#fff;font:600 12px system-ui;padding:5px 8px;border-radius:6px 6px 0 0}" +
      "#nocap-panel .nocap-head button{margin-left:auto;cursor:pointer;border:0;background:transparent;color:#fff;font-size:14px;line-height:1}" +
      "#nocap-panel [hidden],#nocap-panel[hidden]{display:none!important}" +
      "#nocap-panel .nocap-head>span:first-child{flex:1;min-width:0}" +
      "#nocap-panel .nocap-head button{margin-left:0;min-height:24px;padding:2px 6px;border-radius:4px}" +
      "#nocap-panel{box-sizing:border-box}" +
      "#nocap-panel .nocap-head{padding-right:24px;flex:none}" +
      "#nocap-panel .nocap-body{flex:1 1 auto;min-height:0;min-width:0}" +
      "#nocap-panel #nocap-grip{cursor:nesw-resize;z-index:4;touch-action:none;border:0;position:absolute;top:0;right:0;width:21px;height:21px;border-radius:0 6px 0 0;background:linear-gradient(45deg,transparent 51%,#c7dce3 52% 57%,transparent 58% 64%,#c7dce3 65% 70%,transparent 71% 77%,#c7dce3 78% 82%,transparent 83%)}" +
      "#nocap-panel.nocap-folded #nocap-grip{display:none}" +
      "#nocap-panel #nocap-list{max-width:100%;overflow-x:auto}" +
      "#nocap-list .nocap-case-detail{overflow-wrap:anywhere}" +
      "#nocap-panel #nocap-size,#nocap-panel #nocap-fold{font:600 11.5px system-ui;border:1px solid #a7c4cf;background:#ffffff15;white-space:nowrap}" +
      "#nocap-panel .nocap-head button:hover,#nocap-panel .nocap-head button:focus-visible{background:#ffffff36}" +
      "#nocap-panel button:focus-visible{outline:2px solid #dc8b00;outline-offset:1px}" +
      "#nocap-panel.nocap-folded .nocap-head{border-radius:5px}" +
      "#nocap-switchbar{position:sticky;top:-8px;z-index:2;display:flex;align-items:center;flex-wrap:wrap;gap:5px;background:#fff;margin:-8px -8px 6px;padding:6px 8px;border-bottom:1px solid #dbe6e9}" +
      "#nocap-switchbar:has(>#nocap-clear:only-child:disabled){display:none}" +
      "#nocap-display{position:fixed;top:10px;left:12px;z-index:1250;box-sizing:border-box;max-width:calc(100vw - 14px);box-shadow:0 1px 5px #0a203f59;white-space:nowrap;display:inline-flex;align-items:center;gap:9px;font:700 13px/1.2 system-ui;border:2px solid #fff;background:#1f465c;color:white;cursor:pointer;border-radius:5px;height:34px;padding:5px 10px}" +
      "#nocap-display[hidden]{display:none}#nocap-display:hover{background:#123245}#nocap-display:focus-visible{outline:3px solid #d8791e;outline-offset:2px}" +
      "#nocap-display:after{content:'Off';font:700 11px/17px system-ui;color:#183648;background:#f0f3f5;border-radius:3px;min-width:28px;text-align:center;padding:0 2px}" +
      "#nocap-display[aria-checked=true]:after{content:'On';background:#9aefd1;color:#123f37}" +
      "#nocap-panel #nocap-clear{margin-left:auto;font:600 11.5px system-ui;cursor:pointer;padding:4px;background:#fff;color:#1f4a5e;border:0;text-decoration:underline;text-underline-offset:2px}" +
      "#nocap-panel #nocap-clear:disabled{cursor:default;text-decoration:none}" +
      "#nocap-panel button.nocap-detail-toggle{float:right;margin:0 0 2px 5px;padding:1px 5px;font:600 11px system-ui;background:white;color:#1f4a5e;border:1px solid #b7c4c8;border-radius:4px;cursor:pointer}" +
      "#nocap-panel .nocap-case-heading{display:flow-root}" +
      "#nocap-panel .nocap-body{padding:8px;overflow:auto}" +
      "#nocap-query{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:0 0 6px}" +
      "#nocap-panel #nocap-search{box-sizing:border-box;flex:1 1 185px;min-width:0;width:100%;padding:5px 7px;font:12px system-ui;color:#193743;border-radius:4px;border:1px solid #91acb6;background:#fff}" +
      "#nocap-panel #nocap-search:focus-visible{outline:2px solid #166580;outline-offset:1px}" +
      "#nocap-panel #nocap-matches{flex:1 0 100%;color:#214d60;font:600 11.5px system-ui}" +
      "#nocap-panel .nocap-sort{border:0;font:600 11.5px/1.35 system-ui;cursor:pointer;color:#17475a;background:transparent;padding:4px 3px;text-align:left;white-space:inherit}" +
      "#nocap-panel .nocap-sort:hover,#nocap-panel .nocap-sort[data-direction]{background:#dcecef;border-radius:3px;color:#12384b}" +
      "#nocap-panel .nocap-sort[data-direction=ascending]:after{content:' ↑'}" +
      "#nocap-panel .nocap-sort[data-direction=descending]:after{content:' ↓'}" +
      "#nocap-panel .nocap-sort-fields{display:flex;flex-wrap:wrap;gap:1px 5px;padding:3px 4px;background:#f2f7f8;border-block:1px solid #d5e3e6}" +
      "#nocap-panel .nocap-sort-fields button{padding:2px 4px}" +
      "#nocap-panel .nocap-detail-scroll,#nocap-panel .nocap-idle-scroll{overflow:auto;max-width:100%}" +
      "#nocap-panel #nocap-list th{background:#f2f7f8;vertical-align:bottom}" +
      "#nocap-panel th .nocap-sort{display:block;width:100%}" +
      "#nocap-panel .nocap-sort:focus-visible{outline-offset:-2px}" +
      "#nocap-panel .nocap-actions{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}" +
      "#nocap-panel button.nocap-btn{cursor:pointer;border:1px solid #1f4a5e;background:#f4f7f8;color:#1f4a5e;border-radius:4px;padding:4px 7px;font:600 11.5px system-ui}" +
      "#nocap-panel button:disabled{opacity:.55;cursor:default}" +
      "#nocap-status{margin:4px 0 6px}" +
      "#nocap-fresh{margin:2px 0 4px;padding:3px 6px;border-left:3px solid #1f4a5e;background:#f4f7f8;color:#1c2830}" +
      "#nocap-fresh .nocap-fresh-warn{color:#8a1c1c;font-weight:600;margin-top:2px}" +
      "#nocap-list{list-style:none;margin:0;padding:0}" +
      "#nocap-list li{border-top:1px solid #ece7dc;padding:5px 4px}" +
      "#nocap-list li.nocap-case{cursor:pointer}" +
      "#nocap-list li.nocap-case:hover{background:#f6f1e7}" +
      "#nocap-list .nocap-serial{font-weight:700}" +
      "#nocap-list .nocap-tag{display:inline-block;margin-left:6px;padding:0 5px;border-radius:8px;background:#f3d7a1;color:#6a4300;font-weight:700;font-size:10.5px}" +
      "#nocap-list .nocap-bad{background:#f4c7c3;color:#7a1f1f}" +
      "#nocap-list .nocap-meta{color:#445;margin-top:1px}" +
      "#nocap-list .nocap-srp-flag{color:#6a4300;background:#fff4da;border-left:3px solid #d08a20;padding:4px 6px;font-weight:600}" +
      "#nocap-foot{margin-top:8px;color:#445;font-size:11px}" +
      "#nocap-panel details{margin-top:3px}" +
      "#nocap-panel table{border-collapse:collapse;width:100%;margin-top:3px}" +
      "#nocap-panel th,#nocap-panel td{border-top:1px solid #eee;text-align:left;padding:2px 4px;font-weight:400}" +
      "#nocap-panel th{font-weight:700}" +
      "#nocap-panel .nocap-ocd-bar{display:flex;align-items:center;gap:5px;padding:5px 6px;margin-top:5px;color:#123b52;background:#e1eef3;border-top:1px solid #afc9d4}" +
      "#nocap-panel .nocap-ocd-bar strong{margin-right:auto}#nocap-panel .nocap-ocd-bar button{padding:3px 8px;white-space:nowrap;font-weight:600}" +
      "#nocap-panel .nocap-ocd-warning{font-weight:600;color:#782b0e;background:#fff1dd;padding:3px 5px}" +
      "#nocap-panel .nocap-operator-groups .nocap-standing-scroll{max-height:clamp(108px,18vh,260px)}#nocap-panel .nocap-standing-scroll td:nth-child(2){min-width:144px}" +
      "#nocap-panel.nocap-standing-wide{width:1000px;max-width:calc(100vw - 24px)}" +
      "#nocap-list .nocap-standing-scroll{max-width:100%;overflow-x:auto}" +
      "#nocap-chips{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 6px}" +
      "#nocap-panel button.nocap-chip{cursor:pointer;border:1px solid #b7c4c8;background:#fff;color:#1f4a5e;border-radius:12px;padding:2px 8px;font:600 11px system-ui}" +
      "#nocap-panel button.nocap-chip-on{background:#1f4a5e;color:#fff;border-color:#1f4a5e}" +
      "#nocap-more{margin-top:6px}" +
      "#nocap-panel .nocap-idle-scroll,#nocap-panel .nocap-standing-scroll{max-height:min(44vh,560px);overflow:auto;scrollbar-gutter:stable;border-bottom:1px solid #d5e3e6}" +
      "#nocap-panel #nocap-list .nocap-idle-scroll th,#nocap-panel #nocap-list .nocap-standing-scroll th{position:sticky;top:0;z-index:1;box-shadow:0 1px #cad7de}" +
      "#nocap-panel #nocap-list .nocap-idle-scroll tr>:nth-child(2){position:sticky;left:0;background:#f2f7f8;box-shadow:1px 0 #cad7de}" +
      "#nocap-panel #nocap-list .nocap-idle-scroll tr>th:nth-child(2){z-index:2}" +
      "#nocap-list .nocap-idle-note{position:sticky;left:0;white-space:normal;padding:4px 6px;line-height:1.35;color:#27455a;background:#eff5f9}" +
      "#nocap-list table.nocap-idle-table td,#nocap-list table.nocap-idle-table th{white-space:nowrap}" +
      "#nocap-list tr.nocap-case{cursor:pointer}" +
      "#nocap-list tr.nocap-case:hover{background:#f6f1e7}";
    document.head.appendChild(s);
  }

  function makeDraggable(panel, handle) {
    var drag = null;
    handle.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest("button")) return;
      var rect = panel.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener("pointermove", function (e) {
      if (!drag || drag.id !== e.pointerId) return;
      panel.style.left = Math.max(0, Math.min(window.innerWidth - panel.offsetWidth, e.clientX - drag.dx)) + "px";
      panel.style.top = Math.max(51, Math.min(window.innerHeight - panel.offsetHeight - 44, e.clientY - drag.dy)) + "px";
      panel.style.bottom = "auto";
    });
    function end(e) { if (drag && drag.id === e.pointerId) drag = null; }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function setBusy(busy, text) {
    var panel = state.panel;
    if (!panel) return;
    panel.querySelectorAll("button[data-nocap-run]").forEach(function (b) { b.disabled = busy; });
    if (text != null) panel.querySelector("#nocap-status").textContent = text;
    if (!busy) ncView();
  }

  function footerText(prep) {
    return "Idle-well basis: dataset last full month " + prep.lastFullMonth +
      ". Days idle are calendar days from the end of each well's last producing month to today. " +
      (prep.bottomsReady ? "Case tests (Dec 29 take-point ruling): vertical wells, and wells with no direction flag, use the surface point or the recorded bottom hole. " +
        "Horizontal and directional wells do not use the surface hole; they count only when a recorded bottom hole point is inside the case (bottom hole points only). " +
        "The bottom hole is the toe end of the well, not a surveyed take point; true take points are not in the map data. " +
        prep.bottomCount.toLocaleString("en-US") + " wells have a usable bottom hole" +
        (prep.geomStats ? "; " + prep.geomStats.lateralNoBottom.toLocaleString("en-US") + " horizontal/directional wells have none and cannot hold a case" : "") +
        ". " : "") +
      (prep.holding ? "Screening rules (Dec 30, 2026). The map uses a recorded MLRS end date first, then ONRR’s. If neither supplies an end date, it computes a standard term of 10 years for leases or 2 years for CAs. Participating areas and units have no standard term. CHECK flags missing evidence, computed term dates and every listing based on no credited production. Bulk data can lag the register. Check the current Serial Register Page (SRP) and production records. CHECK leaves list membership unchanged. " +
        "The production screen uses oil or gas reported from " + prep.holding.accuracy.producingSince + " onward for an Active or New completion. It excludes plugged, cancelled, never-drilled, injection, disposal, water-supply, gas-storage and miscellaneous wells. " +
        "Shut-in history and temporary abandonment (TA) require individual review. " + capabilityRule + " " + timingRule + " " + unitRule + " " + eliminationRule + " " + interestCheck + " " +
        "An Authorized CA in its term holds its committed leases from its effective date. CAs, units and participating areas require a completion in one of their formations; participating areas must also be within their unit's formations. Leases are not formation specific. " +
        "ONRR supplies lease commitments. Overlap without an ONRR link is for review only. Direct production takes priority. CA tracts and qualifying PAs can receive allocated production. Unit allocation follows the applicable PA. A CA term hold is shown separately. Overlap percentages measure area only. A fully drawn spacing unit at least 90% inside a case with a matching completion also counts. " +
        asOfText(prep.holding.accuracy) + (prep.holding.accuracy.asOf ? "; completion file dated " + prep.holding.accuracy.asOf.completionFile : "") + ". " : "") +
      "Operator ranking uses the available OCD Inactive Well List for Lea and Eddy only. Statewide standing requires review. OCD determines compliance. The map estimate includes zone plugs and excludes whole-well P&A. All map idle counts exclude injection and disposal wells. Last full production month " +
      prep.lastFullMonth + "." +
      (function () {
        var meta = (prep.holding && prep.holding.data) || (typeof window !== "undefined" ? window.NM_ONRR_HOLDING : null);
        if (!meta || !meta.xrefUpdated) return "";
        var label = meta.xrefUpdatedSource === "refresh date" ? "refresh date " : "XREF updated ";
        return " ONRR association data vintage: " + label + meta.xrefUpdated + ".";
      })();
  }

  var CASE_CHIPS = [
    ["listed", "Listed"],
    ["check", "CHECK"],
    ["capability", "Shut-in / TA review"],
    ["units", "Unit activity"],
    ["timing", "Allocation timing"],
    ["caTerm", "CA term"],
    ["unknown", "Term unknown"],
    ["aside", "Set aside"],
    ["pending", "Owner decision pending"],
    ["future", "Not yet effective"],
    ["allocations", "Reviewed agreements"],
    ["srp", "Closed agreements · leases"]
  ];
  function termText(row) {
    var t = row.term;
    if (row.bucket === "future") return "EFFECTIVE FROM " + t.eff;
    if (row.bucket === "aside") return "TERM SET ASIDE";
    if (t.status === "UNKNOWN") return "TERM UNKNOWN";
    if (t.estimated) return "COMPUTED TERM END · " + t.end;
    return "RECORDED END DATE · " + t.end;
  }

  // Each renderer owns a display order. Source rows remain in the verified order
  // for exports, highlights and counts. Never assign a rank while rendering.
  function ncQueryControls(body) {
    var group = el("div", { id:"nocap-query" });
    var input = el("input", {id:"nocap-search",type:"search",autocomplete:"off",spellcheck:"false",
      placeholder:"Serial, operator, well name or API","aria-label":"Search by serial, operator, well name or API","aria-controls":"nocap-list"});
    var reset = el("button",{id:"nocap-default",type:"button",class:"nocap-btn"},"Default order");
    reset.disabled = true;
    group.appendChild(input);
    group.appendChild(reset);
    group.appendChild(el("div",{id:"nocap-matches",role:"status","aria-live":"polite"}));
    body.appendChild(group);
  }
  function ncListOrder(rows, fields, keys, draw) {
    var panel = state.panel, box = panel.querySelector("#nocap-search"), reset = panel.querySelector("#nocap-default");
    var count = panel.querySelector("#nocap-matches"), sortKey = null, direction = 1;
    var collator = new Intl.Collator("en-US",{numeric:true,sensitivity:"base"});
    var searches = new Map();
    function searchable(r) {
      if (!searches.has(r)) searches.set(r,fields(r).join("\n").toLowerCase());
      return searches.get(r);
    }
    function compare(a,b) {
      var key=keys[sortKey], x=typeof key==="function" ? key(a) : a[key], y=typeof key==="function" ? key(b) : b[key];
      var xm=x==null || x==="", ym=y==null || y==="";
      if (xm || ym) return Number(xm)-Number(ym);
      return direction*(typeof x==="number" && typeof y==="number" ? x-y : collator.compare(String(x),String(y)));
    }
    function update() {
      var q=box.value.trim().toLowerCase();
      if (/^[\d\s-]+$/.test(q) && /\d/.test(q)) q=digits(q);
      var subset=q ? rows.filter(function(r){ return searchable(r).includes(q); }) : rows.slice();
      if (sortKey!==null) subset.sort(compare);
      draw(subset,sortKey!==null);
      var active="";
      panel.querySelectorAll(".nocap-sort[data-sort-key]").forEach(function(btn){
        var key=Number(btn.dataset.sortKey), sorted=key===sortKey;
        var order=direction===1 ? "ascending" : "descending";
        if (sorted) {
          btn.dataset.direction=order;
          active=" · "+btn.textContent+" "+order;
        } else btn.removeAttribute("data-direction");
        btn.title="Sort by "+btn.textContent+" "+(sorted && direction===1 ? "descending" : "ascending");
        var th=btn.closest("th");
        if (th) {
          if (sorted) th.setAttribute("aria-sort",order);
          else th.removeAttribute("aria-sort");
        }
      });
      reset.disabled=sortKey===null;
      count.textContent=subset.length.toLocaleString("en-US")+" of "+rows.length.toLocaleString("en-US")+
        (q ? " rows match" : " rows")+active;
    }
    function button(label,index) {
      var btn=el("button",{type:"button",class:"nocap-sort","data-sort-key":index},label);
      btn.onclick=function(){
        direction=sortKey===index ? -direction : 1;
        sortKey=index;
        update();
        // A standing-table sort can replace the grouped header.
        if (!btn.isConnected) {
          var next=panel.querySelector('.nocap-sort[data-sort-key="'+index+'"]');
          if (next) next.focus({preventScroll:true});
        }
      };
      return btn;
    }
    function headers(hr) {
      Array.from(hr.children).forEach(function(th,index){
        th.setAttribute("scope","col");
        var btn=button(th.textContent,index);
        th.replaceChildren(btn);
        th.onclick=function(e){if(e.target===th)btn.click();};
      });
    }
    box.oninput=update;
    reset.onclick=function(){sortKey=null; direction=1; update();};
    return {button:button,headers:headers,update:update};
  }

  function ncCaseLookup(row,prep) {
    var fields=[row.serial,row.name,row.result,row.note].concat(row.caInTerm), ops=new Set();
    if (row.pending) fields.push(row.pending);
    row.allocationHolds.forEach(function(h){ fields.push(h.agreement, h.kind, h.text); });
    overlapsForSerial(row.serial).forEach(function(h){ fields.push(h.agreement,h.basis); });
    if (row.srp) row.srp.forEach(function(v){ fields.push(v[0]); });
    function add(w) {
      if (!w) return;
      fields.push(w.api,w.name);
      if (w.operator) ops.add(w.operator);
    }
    row.reviewWells.forEach(function (api) { add(prep.byApi.get(api)); });
    row.idle.forEach(function(w){add(prep.byApi.get(w.api) || w);});
    var geom=row.feature.geometry, bbox=geomBBox(geom);
    if (bbox) {
      hitsInside(prep.activeIdx,geom,bbox).forEach(add);
      hitsInside(prep.taIdx,geom,bbox).forEach(add);
    }
    var operators=Array.from(ops).sort(function(a,b){return a.localeCompare(b);});
    return {operators:operators.join(", "), fields:fields.concat(operators)};
  }

  function renderCaseList(category, result, prep, bucket) {
    var panel = state.panel;
    clearIdleChrome();
    var list = panel.querySelector("#nocap-list");
    list.textContent = "";
    var unitChecks = category === "unitChecks";
    var views = Object.assign({ check: result.check, srp: result.srp || [], allocations: result.allocations || [], capability: result.capability,
      units: result.units, timing: result.timing, caTerm: result.caTerm }, result.buckets);
    views.pending = [].concat(result.pendingHeld || [], views.listed, views.review, views.unknown, views.aside).filter(function (r) { return r.pending; });
    // A category with nothing listed opens on the cases whose term is unknown rather than on an empty list.
    bucket = unitChecks ? "check" : bucket && views[bucket] && (bucket==="listed" || views[bucket].length) ? bucket : (!views.listed.length && views.unknown.length ? "unknown" : "listed");
    var rows = views[bucket];
    state.current = { kind: "cases", category: category, bucket: bucket, rows: rows, result: result };
    panel.querySelector("#nocap-csv").disabled = rows.length === 0;
    var label = category === "leases" ? "leases" : category === "cas" ? "CAs" : "PAs";
    var checkedListed = result.check.filter(function (r) { return r.bucket === "listed"; }).length;
    panel.querySelector("#nocap-status").textContent = unitChecks ?
      "CHECK covers " + result.check.length + " of " + result.considered + " authorized units. This review is separate from lease, CA and PA lists." :
      result.listed + " of " + result.considered + " " + label + " listed (" + result.confirmed + " recorded term ends, " + result.estimated + " computed). " +
      "CHECK covers " + result.check.length + " cases, including " + checkedListed + " listed. " +
      (result.listed ? "Bulk data can lag the register. Check production for every listing. Listing alone does not establish expiration. " : "") +
      "Term unknown: " + result.termUnknown + ". Set aside: " + result.setAside +
      (result.buckets.future.length ? ". Not yet effective: " + result.buckets.future.length : "") +
      ". Awaiting capability determination: " + result.capabilityOnly + ". Review tabs may overlap." +
      (category === "leases" ? " CA term basis: " + result.heldByCaTerm + ". Allocated production with timing to verify: " + result.timing.length +
        ". Unit activity to verify: " + result.units.length + ". Leases with reviewed agreements: " + result.allocations.length + "." : "") +
      " Authorized cases only. " + result.excludedDisposition + " others excluded.";
    if (category === "leases" || category === "pas") {
      var unit = prep.holding.cases.get(prep.holding.accuracy.bigEddyUnit);
      if (unit) {
        var banner = el("div", {class:"nocap-meta", "data-unit-review":unit.serial},
          "Big Eddy · " + unit.result + " · " + unit.source + ". No automatic contraction on PA closure. Specific tract removals unverified. ");
        banner.appendChild(el("a",{href:"https://ocdimage.emnrd.nm.gov/imaging/filestore/SantaFeAdmin/CF/ADA-03-00592%20Case%20Files%20Part%2010/00365_0542.pdf#page=174",target:"_blank",rel:"noopener noreferrer"},"Agreement §§2–3, 11–12, 19, 22"));
        panel.querySelector("#nocap-status").appendChild(banner);
      }
    }
    var chips = panel.querySelector("#nocap-chips");
    CASE_CHIPS.forEach(function (pair) {
      if (unitChecks && pair[0] !== "check") return;
      if (!views[pair[0]].length && pair[0] !== "listed") return;
      var b = el("button", { type: "button", class: "nocap-chip" + (pair[0] === bucket ? " nocap-chip-on" : ""), "data-nocap-bucket": pair[0] },
        pair[1] + " (" + views[pair[0]].length.toLocaleString("en-US") + ")");
      b.addEventListener("click", function () { renderCaseList(category, result, prep, pair[0]); });
      chips.appendChild(b);
    });
    var info=new Map(), items=new Map();
    var sortFields=el("div",{class:"nocap-sort-fields",role:"group","aria-label":"Sort cases by field"});
    list.before(sortFields);
    var order=ncListOrder(rows,function(r){return info.get(r).fields;},
      ["serial","name",function(r){return info.get(r).operators;},"result",
       function(r){return r.term.end;},"disp",function(r){return r.term.eff;},"acres","prdcng","idleCount","longestIdle"],
      function(displayed){
        var frag=document.createDocumentFragment();
        displayed.forEach(function(r){frag.appendChild(items.get(r));});
        list.replaceChildren(frag);
      });
    ["Serial","Name","Operator","Result","Term end","Disposition","Effective","Acres","MLRS","Idle wells","Days idle"].forEach(function(h,i){
      sortFields.appendChild(order.button(h,i));
    });
    rows.forEach(function (row, index) {
      var meta=ncCaseLookup(row,prep);
      info.set(row,meta);
      var li = el("li", { class: "nocap-case", "data-nocap-serial": row.serial });
      var top = el("div");
      top.appendChild(el("span", { class: "nocap-serial" }, row.serial || "(no serial)"));
      if (row.name) top.appendChild(document.createTextNode("  " + row.name));
      top.appendChild(el("span", { class: "nocap-tag" }, row.result));
      top.appendChild(el("span", { class: "nocap-tag" }, termText(row)));
      if (row.taOnly) top.appendChild(el("span", { class: "nocap-tag" }, "TA-only"));
      if (row.operatorFlag) top.appendChild(el("span", { class: "nocap-tag nocap-bad" }, "OPERATORS ON OCD LIST"));
      if (row.associationSource === "OVERLAP FALLBACK") top.appendChild(el("span", { class: "nocap-tag" }, "OVERLAP FALLBACK"));
      if (row.allocationHolds.length) top.appendChild(el("span", { class: "nocap-tag" }, "Reviewed agreement"));
      if (row.allocationHolds.some(function(h){ return h.review; })) top.appendChild(el("span",{class:"nocap-tag nocap-bad"},"Review SRP"));
      if (row.formationStatus) top.appendChild(el("span", { class: "nocap-tag" }, row.formationStatus));
      li.appendChild(top);
      li.appendChild(el("div", { class: "nocap-meta" },
        "Disposition: " + (row.disp || "—") +
        " · Effective: " + (row.term.eff || "—") +
        " · Acres: " + (row.acres === "" ? "—" : row.acres) +
        " · MLRS: " + (row.prdcng || "—") +
        " · Idle wells: " + row.idleCount +
        (row.longestIdle == null ? "" : " · longest idle " + row.longestIdle + " days")));
      if (meta.operators) li.appendChild(el("div",{class:"nocap-meta nocap-operators"},"Well operators: "+meta.operators));
      if (row.timing.length) top.appendChild(el("span", {class:"nocap-tag nocap-bad"}, "Verify timing"));
      if (row.unitReview.length) top.appendChild(el("span", {class:"nocap-tag nocap-bad"}, "Unit review"));
      if (row.capability && row.bucket !== "review") top.appendChild(el("span", {class:"nocap-tag"}, "Capability review"));
      if (bucket === "allocations" || row.bucket === "listed" && !row.unitReview.length) overlapsForSerial(row.serial).forEach(function(h) {
        if (h.lease !== row.serial) return;
        li.appendChild(el("div",{class:"nocap-meta"},"Reviewed " + h.kind + " " + h.agreement + " · review evidence only. Geometry alone cannot establish a commitment. " + h.basis));
      });
      var flag = manualSrpNote(row.serial);
      if (flag) li.appendChild(el("div", {class:"nocap-meta nocap-srp-flag"}, flag));
      var base = row.baseNote == null ? row.note : row.baseNote;
      if (base) li.appendChild(el("div", {class:"nocap-meta"}, base));
      if (row.srp) {
        li.appendChild(el("strong", {class:"nocap-meta"}, eliminationRule));
        li.appendChild(el("div", {class:"nocap-meta"}, row.srp[0][1]));
        row.srp.forEach(function (v) {
          var card = el("div", {class:"nocap-meta", "data-closed-agreement":v[0]}, "SRP 2026-12-29 · " + v[2] + " " + v[3]);
          card.style.overflowWrap = "anywhere";
          li.appendChild(card);
        });
      }
      row.allocationHolds.forEach(function (h) {
        var line = el("div", {class:"nocap-meta", "data-srp-agreement":h.agreement}, h.text);
        line.style.overflowWrap = "anywhere";
        li.appendChild(line);
      });
      if (row.pending) li.appendChild(el("div", { class: "nocap-meta" }, row.pending));
      var det = el("details");
      det.appendChild(el("summary", null, "Idle wells (" + row.idleCount + ")"));
      det.addEventListener("click", function (e) { e.stopPropagation(); });
      if (!row.idle.length) det.appendChild(el("div", null, "No idle wells inside this case."));
      else {
        var table = el("table");
        var hr = el("tr");
        ["API", "Well kind", "Name", "Status", "Last producing month", "Days idle"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
        table.appendChild(hr);
        row.idle.forEach(function (w) {
          var tr = el("tr");
          [w.api, w.kind, w.name, w.status, w.last, w.days == null ? "" : String(w.days)].forEach(function (v) { tr.appendChild(el("td", null, v)); });
          table.appendChild(tr);
        });
        var container=el("div",{class:"nocap-detail-scroll"});
        container.appendChild(table);
        det.appendChild(container);
      }
      li.appendChild(det);
      ncCase(li, top, category, row, index);
      li.addEventListener("click", function () {
        if (!ncPrefs.enabled) return;
        highlightFeature(row.feature);
        if (state.highlight) ncPick({category:category,serial:row.serial});
      });
      items.set(row,li);
    });
    order.update();
    panel.querySelector("#nocap-foot").textContent = footerText(prep);
  }

  function makeOCD(standing, snapshot, wells, prep) {
    // Preserve the map's independent computation. Do not combine unlike operators
    // using normalized company suffixes. A case-insensitive exact name or an
    // unambiguous API corroborated by its OCD name binds the two records.
    if (!standing || !snapshot || snapshot.version !== 1 || snapshot.months !== 14 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.asOf) ||
        !Array.isArray(snapshot.rows) || snapshot.rows.length !== snapshot.total || !snapshot.total ||
        !snapshot.countyCounts || !Array.isArray(snapshot.exclusions) ||
        snapshot.exclusions.join(",")!=="ACO,TA") return null;
    function key(name){ return String(name || "").toUpperCase().replace(/[^A-Z0-9]/g,""); }
    var covered = wells.filter(function(w){return Object.prototype.hasOwnProperty.call(snapshot.countyCounts, String(Number(digits(w[2]).slice(2,5))));});
    var scoped = computeStanding(covered, prep);
    var cOps = new Map(scoped.bad.concat(scoped.good).map(function(o){return [o.operator,o];}));
    var ops=new Map(), names=new Map(), byApi=new Map(), group=new Map(), assigned=new Set();
    var seen=new Set(), county={"15":0,"25":0}, unmatched=0;
    function init(o) {
      var x=Object.assign({},o,{against:0,panelAgainst:(cOps.get(o.operator)||{}).against||0,ogrid:"",ocdName:"",ocdRows:[]});
      ops.set(o.operator,x);
      var k=key(o.operator);
      names.set(k,names.has(k) ? null : x);
      return x;
    }
    standing.bad.concat(standing.good).forEach(init);
    for (var i=0;i<wells.length;i++){
      var w=wells[i];
      byApi.set(digits(w[2]),recordedOperator(w)||"(no operator)");
    }
    for (var j=0;j<snapshot.rows.length;j++){
      var item=snapshot.rows[j];
      if(!item || typeof item.api!=="string" || !/^30-0(?:15|25)-\d{5}$/.test(item.api) ||
         !item.operator || typeof item.operator!=="string" || !/^\d+$/.test(item.ogrid) ||
         seen.has(item.api)) return null;
      seen.add(item.api);
      county[item.api.slice(4,6)]++;
      var g=group.get(item.ogrid);
      if(!g){g={label:item.operator, rows:[],hits:new Set()};group.set(item.ogrid,g);}
      if(g.label!==item.operator)return null;
      g.rows.push(item);
      var match=byApi.get(digits(item.api));
      if(match && key(match)===key(item.operator)) g.hits.add(match);
    }
    if(!county["15"]||!county["25"]||county["15"]!==snapshot.countyCounts["15"] ||
       county["25"]!==snapshot.countyCounts["25"])return null;
    group.forEach(function(g,id){
      var x=(g.hits.size===1 ? ops.get(Array.from(g.hits)[0]) : names.get(key(g.label)));
      if(!x || assigned.has(x)){
        // Preserve official counts if an operator appears only in a later OCD pull.
        var name=g.label+" [OCD "+id+"]";
        while(ops.has(name))name+="*";
        x=init({operator:name,wells:0,producing:0,shutin:0,against:0,oldAgainst:0,
                allowance:0,oldGood:true,oldVerdict:"No map data"});
        x.unmatched=true;
        unmatched++;
      }
      assigned.add(x);
      x.ogrid=id;x.ocdName=g.label;x.ocdRows=g.rows;x.against=g.rows.length;
    });
    var bad=[],good=[];
    ops.forEach(function(x){
      x.good=x.against===0;
      x.delta=x.panelAgainst-x.against;
      x.share=x.against/snapshot.total;
      x.wellShare=x.wells ? x.against/x.wells : null;
      x.verdict=x.good?"CHECK - no entry in Lea/Eddy snapshot":"Listed by OCD in Lea/Eddy";
      (x.good?good:bad).push(x);
    });
    function cmp(a,b){return b.against-a.against || a.operator.localeCompare(b.operator);}
    bad.sort(cmp);good.sort(cmp);
    bad.concat(good).forEach(function(x,i){x.rank=i+1;});
    var summary=Object.assign({},standing.summary,{
      amendedWells:snapshot.total,panelWells:scoped.summary.amendedWells,
      asOf:snapshot.asOf,ocdAvailable:true,unmatched:unmatched,
      countyCounts:county,ocdOperators:group.size
    });
    return {bad:bad,good:good,badNames:new Set(bad.map(function(x){return x.operator;})),
            summary:summary,operators:ops.size};
  }

  function pct(o) { return (o.share * 100).toFixed(2) + "%"; }
  async function readStanding(wells) {
    if(state.ocdPromise) return state.ocdPromise;
    state.ocdPromise=(async function(){
      var status=await loadFresh("data/ocd-standing-status.js","NM_OCD_STANDING_STATUS").catch(function(){return null;});
      var best=null;
      for (var i=0;i<2;i++) {
        var suffix=i?"-last-good":"", globalName=i?"NM_OCD_STANDING_LAST_GOOD":"NM_OCD_STANDING";
        try {
          var data=await loadFresh("data/ocd-standing"+suffix+".js",globalName);
          best=makeOCD(state.computedStanding,data,wells,state.prep);
          if(best)break;
        } catch(e) {best=null;}
      }
      if(!best && state.standing && state.standing.summary.ocdAvailable) best=state.standing;
      if(!best)best={summary:{ocdAvailable:false},badNames:new Set(),bad:[],good:[]};
      var late=!status || !Number.isFinite(Date.parse(status.checkedAt)) || Date.now()-Date.parse(status.checkedAt)>21600000;
      best.warning=i>0?"Using the last good snapshot. The current file could not be validated.":
        !status?"Refresh status unavailable. Last good snapshot shown.":
        !status.ok || status.asOf!==best.summary.asOf?"Last good snapshot shown. "+(status.message||"Refresh unsuccessful."):
        late?"Last good snapshot shown. Refresh check overdue.":"";
      state.standing=best;
    })();
    try {await state.ocdPromise;} finally {state.ocdPromise=null;}
  }
  function renderStanding(standing, prep) {
    var panel=state.panel, sm=standing.summary;
    clearIdleChrome();
    panel.classList.add("nocap-standing-wide");
    var list=panel.querySelector("#nocap-list");
    list.replaceChildren();
    state.current={kind:"standing",standing:standing};
    panel.querySelector("#nocap-csv").disabled=!sm.ocdAvailable;
    panel.querySelector("#nocap-foot").textContent=footerText(prep);
    var status=panel.querySelector("#nocap-status");
    if(!sm.ocdAvailable){
      status.textContent="OCD snapshots unavailable. Operator ranking paused until a valid list loads.";
      return;
    }
    var asOf=new Date(sm.asOf+"T12:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
    function n(v){return v.toLocaleString("en-US");}
    status.textContent="OCD Inactive Well List as of "+asOf+". "+n(sm.amendedWells)+" wells · Lea "+n(sm.countyCounts["25"])+" · Eddy "+n(sm.countyCounts["15"])+" · 14 months · ACO and TA excluded.";
    if(standing.warning)list.appendChild(el("div",{class:"nocap-ocd-warning",role:"status"},standing.warning));
    list.appendChild(el("div",{class:"nocap-meta",id:"nocap-standing-note"},
      "CHECK · Only the Lea and Eddy OCD lists are available. Operator totals include all mapped New Mexico wells. A missing entry cannot establish statewide standing. OCD determines compliance. Federal wells are handled separately by BLM. Eligible federal wells remain in Idle wells. "+
      "Lea/Eddy map estimate only · "+n(sm.panelWells)+" wells including zone plugs. Injection and disposal wells are excluded from the map estimate only. Difference = estimate minus OCD. Shares use the two-county OCD total."));
    var groups=el("div",{class:"nocap-operator-groups"}),cache=new Map();
    list.appendChild(groups);
    function group(first,clean,displayed){
      var title=clean?"CHECK · No entry in Lea/Eddy snapshot":"On the Lea/Eddy OCD list · review", wrap=el("section",{"data-group":clean?"clean":"flagged"});
      var count=clean?standing.good.length:standing.bad.length;
      var header=el("div",{class:"nocap-ocd-bar"});
      header.appendChild(el("strong",null,title+" ("+n(count)+")"));
      ["up","down"].forEach(function(direction){
        var btn=el("button",{type:"button",class:"nocap-btn","data-move":direction,"aria-label":"Move "+title+" "+direction},direction==="up"?"↑ Up":"↓ Down");
        btn.disabled=(direction==="up")===first;
        btn.onclick=function(){
          ncPrefs.cleanFirst=!ncPrefs.cleanFirst;
          ncPrefs.save({cleanFirst:ncPrefs.cleanFirst});
          order.update();
          var next=groups.querySelector('[data-group="'+(clean?"clean":"flagged")+'"] button:not(:disabled)');
          if(next)next.focus({preventScroll:true});
        };
        header.appendChild(btn);
      });
      wrap.appendChild(header);
      var table=el("table",{"aria-label":title}),head=el("thead"),hr=el("tr"),body=el("tbody");
      ["Rank","Operator","OGRID","OCD count","OCD share","Map estimate","Difference","Operated","Producing","Shut-in"].forEach(function(h){hr.appendChild(el("th",null,h));});
      order.headers(hr);head.appendChild(hr);table.appendChild(head);
      displayed.forEach(function(o){
        if(o.good!==clean)return;
        if(!cache.has(o)){
          var tr=el("tr",{"data-rank":o.rank});
          [o.rank,o.operator,o.ogrid||"—",o.against,pct(o),o.panelAgainst,(o.delta>0?"+":"")+o.delta,o.wells,o.producing,o.shutin].forEach(function(v){
            tr.appendChild(el("td",null,String(v)));
          });
          cache.set(o,tr);
        }
        body.appendChild(cache.get(o));
      });
      table.appendChild(body);
      var scroll=el("div",{class:"nocap-standing-scroll",tabindex:"0"});
      scroll.appendChild(table); wrap.appendChild(scroll);
      return wrap;
    }
    var order=ncListOrder(standing.bad.concat(standing.good),function(o){
      return [o.operator,o.ogrid,o.ocdName].concat(o.ocdRows.map(function(r){return r.api+"\n"+digits(r.api)+"\n"+r.well;}));
    },["rank","operator","ogrid","against","share","panelAgainst","delta","wells","producing","shutin"],function(displayed){
      var x=groups.querySelector(".nocap-standing-scroll"),left=x?x.scrollLeft:0;
      groups.replaceChildren(group(true,ncPrefs.cleanFirst,displayed),group(false,!ncPrefs.cleanFirst,displayed));
      if(left)groups.querySelectorAll(".nocap-standing-scroll").forEach(function(a){a.scrollLeft=left;});
    });
    order.update();
  }

  function standingCsv(standing){
    var lines=["ocd_snapshot,rank,operator,ogrid,lea_eddy_ocd_count,lea_eddy_ocd_share,group,lea_eddy_map_estimate_14_months,lea_eddy_map_minus_ocd,nm_wells_operated,nm_producing,nm_shut_in"];
    standing.bad.concat(standing.good).forEach(function(o){
      lines.push([standing.summary.asOf,o.rank,o.operator,o.ogrid,o.against,pct(o),o.verdict,o.panelAgainst,o.delta,o.wells,o.producing,o.shutin].map(csvEscape).join(","));
    });
    return lines.join("\r\n")+"\r\n";
  }


  function yieldPaint() { return new Promise(function (resolve) { setTimeout(resolve, 0); }); }

  async function ensurePrepared() {
    var wells = await ensureGlobal("NM_WELLS_POINTS", "data/wells-points.js");
    var idle = await ensureGlobal("NM_IDLE_WELLS", "data/idle-wells.js?v=20261230-IS");
    if (!state.prep) {
      state.prep = prepare(wells, idle);
      state.computedStanding = computeStanding(wells, state.prep);
    }
    if(!state.standing) await readStanding(wells);
    return state.prep;
  }

  async function ensureBottomPrepared() {
    await ensurePrepared();
    if (state.prep.bottomsReady) return state.prep;
    if (!state.bottomPromise) {
      state.bottomPromise = (async function () {
        var d = root.NM_BOTTOM_HOLES;
        if (!d) {
          d = await ensureGlobal("NM_BOTTOM_HOLES", "data/bottom-holes.js");
        } else if (isCompactBottoms(d)) {
          // Prefer the more complete dataset and preserve the other map layer's global.
          var previous = d;
          var loader = (typeof loadScript === "function") ? loadScript : loadScriptOnce;
          try {
            await loader("data/bottom-holes.js");
            d = root.NM_BOTTOM_HOLES;
          } finally {
            root.NM_BOTTOM_HOLES = previous;
          }
          if (!d || d === previous || isCompactBottoms(d)) throw new Error("data/bottom-holes.js did not provide bottom-hole data");
        }
        state.prep = prepare(state.prep.wells, {
          wells: state.prep.idleWells,
          last_full_month: state.prep.lastFullMonth
        }, d);
        return state.prep;
      })();
    }
    try { return await state.bottomPromise; }
    catch (e) { state.bottomPromise = null; throw e; }
  }

  async function ensureHolding(prep) {
    var accuracy = await freshAccuracy();
    if (prep.holding && prep.holding.options.accuracy === accuracy) return prep;
    var holdingData = await ensureGlobal("NM_ONRR_HOLDING", "data/onrr-holding.js");
    var allAgreements = await ensureGlobal("NM_AGREEMENTS", "data/agreements.js");
    var allPas = await ensureGlobal("NM_PARTICIPATING", "data/participating.js");
    prep.holding = buildHolding(prep, holdingData, allAgreements.features || [], allPas.features || [], { accuracy: accuracy, today: new Date() });
    return prep;
  }

  async function runCategory(category) {
    setBusy(true, "Working…");
    await yieldPaint();
    try {
      var prior=state.standing, prep = await ensurePrepared();
      if(prior) await readStanding(prep.wells);
      try { await ensureGlobal("NM_ONRR_HOLDING", "data/onrr-holding.js"); } catch (e) {}
      if (category === "idleRank") {
        var inputs = await Promise.all([
          ensureGlobal("NM_IDLE_SURFACE","data/idle-surface.js").catch(function () { return null; }),
          ensureGlobal("NM_IDLE_LEASE_TYPE","data/idle-lease-type.js").catch(function () { return null; })
        ]);
        state.idleRank = rankIdleWells(prep.wells, { wells: prep.idleWells }, new Date(), inputs[0], inputs[1]);
        var ranked = renderIdleRank(prep, "all", IDLE_PAGE);
        setBusy(false);
        return ranked;
      }
      if (category === "standing") {
        renderStanding(state.standing, prep);
        setBusy(false);
        return state.standing;
      }
      prep = await ensureBottomPrepared();
      prep = await ensureHolding(prep);
      if (category === "unitChecks") {
        var unitFeatures = Array.from(prep.holding.cases.values()).filter(function (e) { return e.kind === "UNIT"; })
          .map(function (e) { return e.feature; });
        var unitResult = analyzeFeatures(unitFeatures, prep, state.standing, {});
        renderCaseList(category, unitResult, prep, "check");
        setBusy(false);
        return unitResult;
      }
      if (category === "pas") {
        var paData = null;
        try { paData = await ensureGlobal("NM_PARTICIPATING", "data/participating.js"); }
        catch (e) { paData = null; }
        var paFeats = paData && paData.features ? paData.features : [];
        if (!paFeats.length) {
          var panel = state.panel;
          clearIdleChrome();
          panel.querySelector("#nocap-list").textContent = "";
          panel.querySelector("#nocap-status").textContent = "0 — this build's data has no participating-area features. A PA data pull is needed.";
          panel.querySelector("#nocap-csv").disabled = true;
          state.current = { kind: "cases", category: "pas", rows: [] };
          setBusy(false);
          return { listed: 0, considered: 0, taOnly: 0, missing: true, rows: [] };
        }
        var paResult = analyzeFeatures(paFeats, prep, state.standing, { leases: false, pas: true });
        renderCaseList("pas", paResult, prep);
        setBusy(false);
        return paResult;
      }
      if (category === "leases") {
        var leases = await ensureGlobal("NM_LEASES", "data/leases.js");
        var leaseResult = analyzeFeatures(leases.features || [], prep, state.standing, { leases: true });
        renderCaseList("leases", leaseResult, prep);
        setBusy(false);
        return leaseResult;
      }
      var agreements = await ensureGlobal("NM_AGREEMENTS", "data/agreements.js");
      var caResult = analyzeFeatures(agreements.features || [], prep, state.standing, { predicate: isCA, leases: false, agreements: true });
      renderCaseList("cas", caResult, prep);
      setBusy(false);
      return caResult;
    } catch (err) {
      setBusy(false, "Could not run the check: " + (err && err.message ? err.message : err));
      throw err;
    }
  }

  function statusBucket(status) {
    var s = String(status || "");
    if (s === "Active") return "active";
    if (s === "Temporary Abandonment") return "ta";
    if (s === "Temporary Abandonment (expired)") return "ta-expired";
    if (isPlugged(s)) return "plugged";
    return "other";
  }

  // The SMA layer stores interior rings separately. Count intersections across
  // all rings in a feature, indexing edges by latitude for the full idle list.
  function surfaceAt(sma) {
    var bands = new Map(), codes = [];
    var fed = new Set(["BLM","DOE","USFS","NPS","DOD","USBR","OTHFE"]);
    var non = { ST: "State", PVT: "Private" };
    function band(y) { return Math.floor(y * 100); }
    ((sma && sma.features) || []).forEach(function (f,i) {
      codes[i] = (f.properties || {}).ADMIN_AGENCY_CODE;
      var g = f.geometry;
      if (!g) return;
      var polys = g.type === "MultiPolygon" ? g.coordinates : (g.type === "Polygon" ? [g.coordinates] : []);
      polys.forEach(function (poly) { poly.forEach(function (ring) {
        for (var j = 0, k = ring.length - 1; j < ring.length; k = j++) {
          var a = ring[k], b = ring[j];
          if (a[0] === b[0] && a[1] === b[1]) continue;
          var edge = [i, a[0], a[1], b[0], b[1]];
          for (var h = band(Math.min(a[1],b[1])); h <= band(Math.max(a[1],b[1])); ++h) {
            if (!bands.has(h)) bands.set(h, []);
            bands.get(h).push(edge);
          }
        }
      }); });
    });
    return function (x,y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return "Undetermined";
      var edges = bands.get(band(y)) || [], hit = new Uint8Array(codes.length);
      for (var i=0; i<edges.length; ++i) {
        var e=edges[i], x1=e[1], y1=e[2], x2=e[3], y2=e[4];
        if (y < Math.min(y1,y2) || y > Math.max(y1,y2) || x > Math.max(x1,x2)) continue;
        if (onSegment(x,y,x1,y1,x2,y2)) return "Undetermined (boundary)";
        if ((y1 > y) !== (y2 > y) && x < (x2-x1)*(y-y1)/(y2-y1)+x1) hit[e[0]] ^= 1;
      }
      var agencies = new Set();
      hit.forEach(function (v,k) { if (v) agencies.add(codes[k]); });
      if (agencies.size > 1) return "Undetermined (overlap)";
      var code = Array.from(agencies)[0];
      return fed.has(code) ? "Federal ("+code+")" : (non[code] || "Undetermined");
    };
  }

  function jurisdiction(surface,mineral) {
    if (surface === "Private" || surface === "State") return "Non-federal surface (BAAJA §2211 review)";
    if (surface.indexOf("Federal (") !== 0 || mineral === "Undetermined") return "Undetermined";
    if (mineral === "Federal") return "Federal";
    return "Federal surface / non-federal minerals";
  }

  function rankIdleWells(wells, idleSrc, today, sma, leaseTypes) {
    var stateSurface = (sma && sma.byAPI) || (root.NM_IDLE_SURFACE && root.NM_IDLE_SURFACE.byAPI);
    var lookup = stateSurface ? function(x,y,api) {
      var code=stateSurface[api];
      if (/^(BLM|DOD|FS|BOR|NPS|FWS|DOE|DOA|OFA)$/.test(code)) return "Federal ("+code+")";
      if (/^(S|SP|SGF)$/.test(code)) return "State";
      return ({P:"Private",I:"Indian / Tribal","?":"Undetermined (boundary)","*":"Undetermined (overlap)"})[code] || "Undetermined";
    } : surfaceAt(sma);
    var byLease = ((leaseTypes || root.NM_IDLE_LEASE_TYPE) || {}).byAPI || {};
    var types = { F:"Federal", S:"State", P:"Private", I:"Indian", N:"Navajo", J:"Jicarilla", U:"Ute" };
    var idleWells = mapIdle(wells, idleSrc);
    var byApi = new Map();
    for (var i = 0; i < wells.length; i++) {
      var w = wells[i];
      byApi.set(digits(w[2]), w);
    }
    var rows = [];
    Object.keys(idleWells).forEach(function (api) {
      var rec = idleWells[api] || {};
      var key = digits(api);
      var pt = byApi.get(key);
      var status = pt ? (pt[5] == null ? "" : String(pt[5])) : (rec.status == null ? "" : String(rec.status));
      var county = rec.county || (pt && pt[7] != null ? String(pt[7]) : "");
      var lng = pt ? Number(pt[0]) : NaN;
      var lat = pt ? Number(pt[1]) : NaN;
      var surface = lookup(lng,lat,key), entry = byLease[key];
      var mineral = (entry && entry[0] === rec.last && types[entry[1]]) || "Undetermined";
      rows.push({
        api: key, kind: rec.well_kind,
        surface: surface, mineral: mineral, jurisdiction: jurisdiction(surface,mineral),
        name: pt && pt[3] != null ? String(pt[3]) : "",
        operator: pt ? recordedOperator(pt) : "",
        status: status,
        county: county,
        last: rec.last || "",
        months: rec.months == null ? "" : rec.months,
        days: daysIdle(rec.last, today),
        lng: isFinite(lng) ? lng : null,
        lat: isFinite(lat) ? lat : null,
        matched: !!pt,
        bucket: statusBucket(status)
      });
    });
    rows.sort(function (a, b) {
      var da = a.days == null ? -1 : a.days;
      var db = b.days == null ? -1 : b.days;
      if (db !== da) return db - da;
      if (a.api < b.api) return -1;
      if (a.api > b.api) return 1;
      return 0;
    });
    rows.forEach(function (row, i) { row.rank = i + 1; });
    return rows;
  }

  function filterIdleRank(rows, bucket) {
    if (!bucket || bucket === "all") return rows.slice();
    return rows.filter(function (r) { return r.bucket === bucket; });
  }

  function idleRankCsv(rows) {
    var lines = ["rank,api,well_kind,jurisdiction,surface_jurisdiction,mineral_jurisdiction,well_name,operator,status,county,last_producing_month,months_idle,days_idle"];
    rows.forEach(function (r) {
      lines.push([
        r.rank, r.api, r.kind, r.jurisdiction, r.surface, r.mineral, r.name, r.operator, r.status, r.county, r.last, r.months,
        r.days == null ? "" : r.days
      ].map(csvEscape).join(","));
    });
    return lines.join("\n");
  }

  function highlightWell(row, restoring) {
    var m = getMap();
    var Lf = getL();
    if (!m || !Lf || !row || row.lat == null || row.lng == null) return;
    var target = {category:"idleRank", api:row.api};
    if (!admitHighlight(target, restoring)) return;
    if (!m.getPane("nmNoCapPane")) {
      m.createPane("nmNoCapPane");
      m.getPane("nmNoCapPane").style.zIndex = "650";
      m.getPane("nmNoCapPane").style.pointerEvents = "none";
    }
    clearHighlight();
    state.highlight = Lf.circleMarker([row.lat, row.lng], {
      pane: "nmNoCapPane",
      radius: 11,
      color: "#d0006f",
      weight: 4,
      opacity: 1,
      fillColor: "#ff4fa3",
      fillOpacity: 0.55
    }).addTo(m);
    state.highlight.nmTarget = target;
    if (state.highlight) ncPick({category:"idleRank",api:row.api});
    if (restoring) return;
    try { m.setView([row.lat, row.lng], Math.max(m.getZoom() || 0, 14)); } catch (e) {}
  }

  function clearIdleChrome() {
    var panel = state.panel;
    if (!panel) return;
    panel.querySelectorAll(".nocap-sort-fields").forEach(function(n){n.remove();});
    panel.querySelector("#nocap-search").oninput=null;
    panel.querySelector("#nocap-default").disabled=true;
    panel.querySelector("#nocap-default").onclick=null;
    panel.querySelector("#nocap-matches").textContent="";
    panel.classList.remove("nocap-standing-wide");
    var chips = panel.querySelector("#nocap-chips");
    if (chips) chips.textContent = "";
    var more = panel.querySelector("#nocap-more");
    if (more) more.hidden = true;
  }

  var IDLE_PAGE = 500;
  var IDLE_CHIPS = [
    ["all", "All"],
    ["active", "Active"],
    ["ta", "Temporary Abandonment"],
    ["ta-expired", "TA expired"],
    ["plugged", "Plugged"],
    ["other", "other"]
  ];

  function idleCounts(rows) {
    var c = { all: rows.length, active: 0, ta: 0, "ta-expired": 0, plugged: 0, other: 0 };
    rows.forEach(function (r) { c[r.bucket] = (c[r.bucket] || 0) + 1; });
    return c;
  }

  function renderIdleRank(prep, bucket, shown) {
    clearIdleChrome();
    var panel = state.panel;
    var list = panel.querySelector("#nocap-list");
    var chips = panel.querySelector("#nocap-chips");
    var more = panel.querySelector("#nocap-more");
    bucket = bucket || "all";
    if (!state.idleRank) state.idleRank = rankIdleWells(prep.wells, { wells: prep.idleWells }, new Date());
    var all = state.idleRank;
    var filtered = filterIdleRank(all, bucket);
    shown = Math.min(filtered.length, shown || IDLE_PAGE);
    state.current = { kind: "idleRank", bucket: bucket, rows: filtered, shown: shown, all: all };
    panel.querySelector("#nocap-csv").disabled = filtered.length === 0;
    var counts = idleCounts(all);
    var longest = all.length ? all[0] : null;
    panel.querySelector("#nocap-status").textContent =
      filtered.length.toLocaleString("en-US") + " idle wells" +
      (bucket === "all" ? "" : " in this status filter") +
      " of " + all.length.toLocaleString("en-US") +
      ", ranked longest idle first" +
      (longest && longest.days != null ? ". Most idle: " + longest.days.toLocaleString("en-US") + " days, last produced " + longest.last + "." : ".");

    chips.textContent = "";
    IDLE_CHIPS.forEach(function (pair) {
      var b = el("button", {
        type: "button",
        class: "nocap-chip" + (pair[0] === bucket ? " nocap-chip-on" : ""),
        "data-nocap-chip": pair[0]
      }, pair[1] + " (" + counts[pair[0]].toLocaleString("en-US") + ")");
      b.addEventListener("click", function () { renderIdleRank(prep, pair[0], IDLE_PAGE); });
      chips.appendChild(b);
    });

    list.textContent = "";
    list.appendChild(el("div", {class:"nocap-idle-note"}, "Well kind comes from OCD. Injection and disposal wells are excluded because injection volumes are unavailable. Surface from BLM SMA. Minerals use OCD lease type in the last producing month. BAAJA §2211 flags wells for review. Permit eligibility requires separate verification."));
    var table = el("table", { class: "nocap-idle-table" });
    var displayed=filtered, initial=shown, searchPage=IDLE_PAGE, activeQuery="";
    var order=ncListOrder(filtered,function(r){return [r.api,r.kind,r.name,r.operator];},
      ["rank","api","kind","jurisdiction","surface","mineral","name","operator","status","county","last","days"],
      function(matches){
        displayed=matches;
        var query=panel.querySelector("#nocap-search").value.trim();
        if(query!==activeQuery) searchPage=IDLE_PAGE;
        activeQuery=query;
        shown=Math.min(displayed.length,query ? searchPage : initial);
        state.current.shown=shown;
        tbody.textContent="";
        addRows(0,shown);
        syncMore();
      });
    var hr = el("tr");
    ["Rank", "API", "Well kind", "Class", "Surface jurisdiction", "Mineral jurisdiction", "Well name", "Operator", "Status", "County", "Last producing month", "Days idle"].forEach(function (h) {
      hr.appendChild(el("th", null, h));
    });
    order.headers(hr);
    table.appendChild(hr);
    var tbody = el("tbody");
    table.appendChild(tbody);
    function addRows(from, to) {
      for (var i = from; i < to; i++) {
        var row = displayed[i];
        var tr = el("tr", { class: "nocap-case" });
        [row.rank, row.api, row.kind, row.jurisdiction, row.surface, row.mineral, row.name, row.operator, row.status, row.county, row.last, row.days == null ? "" : row.days].forEach(function (v) {
          tr.appendChild(el("td", null, String(v)));
        });
        (function (picked) {
          tr.addEventListener("click", function () { highlightWell(picked); });
        })(row);
        tbody.appendChild(tr);
      }
    }
    var container=el("div",{class:"nocap-idle-scroll"});
    container.appendChild(table);
    list.appendChild(container);

    function syncMore() {
      if (shown >= displayed.length) {
        more.hidden = true;
        more.textContent = "";
      } else {
        more.hidden = false;
        more.textContent = "Show more (showing " + shown.toLocaleString("en-US") + " of " + displayed.length.toLocaleString("en-US") + ")";
      }
    }
    more.onclick = function () {
      var next = Math.min(displayed.length, shown + IDLE_PAGE);
      addRows(shown, next);
      shown = next;
      if (activeQuery) searchPage=shown; else initial=shown;
      state.current.shown = shown;
      syncMore();
    };
    order.update();
    panel.querySelector("#nocap-foot").textContent = footerText(prep);
    return { all: all, filtered: filtered, shown: shown, counts: counts };
  }

  function mount() {
    if (state.panel) return state.panel;
    injectStyle();
    var panel = el("div", { id: "nocap-panel" });
    var head = el("div", { class: "nocap-head" });
    head.appendChild(el("span", null, "No producing-capable well"));
    var close = el("button", { type: "button", title: "Hide panel" }, "×");
    close.id = "nocap-close";
    close.setAttribute("aria-label","Hide no producing panel and map highlight");
    head.appendChild(close);
    panel.appendChild(head);
    var body = el("div", { class: "nocap-body" });
    ncQueryControls(body);
    var actions = el("div", { class: "nocap-actions" });
    [
      ["standing", "Operator standing with OCD"],
      ["leases", "Leases — no capable well"],
      ["cas", "CAs — no capable well"],
      ["pas", "PAs — no capable well"],
      ["unitChecks", "Unit CHECK"],
      ["idleRank", "Idle wells - ranked"]
    ].forEach(function (pair) {
      var b = el("button", { type: "button", class: "nocap-btn", "data-nocap-run": pair[0] }, pair[1]);
      b.addEventListener("click", function () { runCategory(pair[0]); });
      actions.appendChild(b);
    });
    var csv = el("button", { type: "button", class: "nocap-btn", id: "nocap-csv" }, "Download CSV");
    csv.disabled = true;
    csv.addEventListener("click", function () {
      if (!state.current) return;
      if (state.current.kind === "standing") downloadText(standingCsv(state.current.standing), "operator-standing.csv");
      else if (state.current.kind === "idleRank") downloadText(idleRankCsv(state.current.rows), "idle-wells-ranked.csv");
      else if (state.current.rows && state.current.rows.length) downloadText(toCsv(state.current.rows), "no-capable-well-" + state.current.category + (state.current.bucket === "listed" ? "" : "-" + state.current.bucket) + ".csv");
    });
    actions.appendChild(csv);
    body.appendChild(actions);
    body.appendChild(el("div", { id: "nocap-fresh" }, "Loading production data…"));
    body.appendChild(el("div", { id: "nocap-status" }, "Choose a category. The check uses well status and idle-well data, not the layers that are switched on."));
    body.appendChild(el("div", { id: "nocap-chips" }));
    body.appendChild(el("ul", { id: "nocap-list" }));
    var more = el("button", { type: "button", class: "nocap-btn", id: "nocap-more" }, "Show more");
    more.hidden = true;
    body.appendChild(more);
    body.appendChild(el("div", { id: "nocap-foot" }));
    ncControls(panel, head, body, close);
    panel.appendChild(body);
    document.body.appendChild(panel);
    makeDraggable(panel, head);
    state.panel = panel;
    if (ncRestore && ncPrefs.enabled) root.setTimeout(ncResume,0);
    return panel;
  }

  root.NMNoCapableWell = {
    syncHighlight: syncHighlight,
    mount: mount,
    run: runCategory,
    analyzeFeatures: analyzeFeatures,
    prepare: prepare,
    mapIdle: mapIdle,
    idleKind: idleKind,
    computeStanding: computeStanding,
    isAuthorized: isAuthorized,
    geometryContains: geometryContains,
    segmentHitsGeometry: segmentHitsGeometry,
    indexBottoms: indexBottoms,
    daysIdle: daysIdle,
    rankIdleWells: rankIdleWells,
    filterIdleRank: filterIdleRank,
    idleRankCsv: idleRankCsv,
    statusBucket: statusBucket,
    caseTerm: caseTerm,
    eligiblePools: eligiblePools,
    conclude: conclude,
    isCA: isCA,
    toCsv: toCsv,
    buildHolding: buildHolding,
    overlapsForSerial: overlapsForSerial,
    eliminationReview: eliminationReview,
    manualSrpNote: manualSrpNote,
    closedNoteForSerial: function(serial) { return closedNote(closedLinks(serial)); },
    formationMatch: formationMatch,
    footerText: footerText,
    freshnessLine: freshnessLine,
    state: state
  };

  // Opening the map loads the newest production facts; the map itself never waits for them.
  function boot() {
    mount();
    setTimeout(function () { freshAccuracy().catch(function () {}); }, 0);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : globalThis);
