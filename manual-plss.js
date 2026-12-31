/* C-102 footage calls on the bundled BLM section polygons. All geometry is
 * read-only. A mapped location is an estimate, especially at clipped edges. */
(function (global) {
  "use strict";

  // Local east/north feet per degree, using the NAD83 (GRS80) ellipsoid.
  function scale(lat) {
    const rad = Math.PI / 180, e2 = 0.0066943800229;
    const d = 1 - e2 * Math.sin(lat * rad) ** 2;
    const k = 6378137 * rad / (0.3048 * Math.sqrt(d));
    return [k * Math.cos(lat * rad), k * (1 - e2) / d];
  }
  function distanceFeet(a, b) {
    const [sx, sy] = scale((+a.lat + +b.lat) / 2);
    return Math.hypot((b.lng - a.lng) * sx, (b.lat - a.lat) * sy);
  }

  // Vincenty's direct and inverse equations on GRS80 (Survey Review, 1975).
  // Work in feet throughout. Azimuth is the initial heading clockwise from
  // true north, so entering a leg and measuring it use the same convention.
  const rad = Math.PI / 180, flattening = 1 / 298.257222101;
  const minorFeet = 6378137 * (1 - flattening) / 0.3048;
  const reduced = lat => Math.atan((1 - flattening) * Math.tan(lat * rad));
  function arcTerms(cosSqAlpha) {
    const u = cosSqAlpha * ((1 - flattening) ** -2 - 1);
    const A = 1 + u / 16384 * (4096 + u * (-768 + u * (320 - 175 * u)));
    const B = u / 1024 * (256 + u * (-128 + u * (74 - 47 * u)));
    function correction(sigma, mid) {
      const s = Math.sin(sigma), c = Math.cos(sigma);
      return B * s * (mid + B / 4 * (c * (2 * mid ** 2 - 1) -
        B / 6 * mid * (4 * s ** 2 - 3) * (4 * mid ** 2 - 3)));
    }
    return {radius: minorFeet * A, correction};
  }
  function longitudeCorrection(sinAlpha, sigma, mid) {
    const sq = 1 - sinAlpha ** 2, f = flattening;
    const C = f / 16 * sq * (4 + f * (4 - 3 * sq));
    return (1 - C) * f * sinAlpha * (sigma + C * Math.sin(sigma) *
      (mid + C * Math.cos(sigma) * (2 * mid ** 2 - 1)));
  }
  function destination(from, azimuth, feet) {
    const u = reduced(from.lat), su = Math.sin(u), cu = Math.cos(u);
    const heading = azimuth * rad, east = Math.sin(heading), north = Math.cos(heading);
    const sinAlpha = cu * east, start = Math.atan2(su, cu * north);
    const {radius, correction} = arcTerms(1 - sinAlpha ** 2);
    const angle = feet / radius;
    let sigma = angle;
    for (let i = 0; i < 12; i++) {
      const next = angle + correction(sigma, Math.cos(2 * start + sigma));
      if (Math.abs(next - sigma) < 1e-14) break;
      sigma = next;
    }
    const s = Math.sin(sigma), c = Math.cos(sigma);
    const lat = Math.atan2(su * c + cu * s * north,
      (1 - flattening) * Math.hypot(sinAlpha, su * s - cu * c * north)) / rad;
    const delta = Math.atan2(s * east, cu * c - su * s * north) -
      longitudeCorrection(sinAlpha, sigma, Math.cos(2 * start + sigma));
    return {lat, lng: (from.lng + delta / rad + 540) % 360 - 180};
  }
  function legBetween(from, to) {
    const a = reduced(from.lat), b = reduced(to.lat);
    const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
    const delta = (to.lng - from.lng) * rad;
    let lambda = delta;
    for (let i = 0; i < 32; i++) {
      const east = cb * Math.sin(lambda), north = ca * sb - sa * cb * Math.cos(lambda);
      const s = Math.hypot(east, north), c = sa * sb + ca * cb * Math.cos(lambda);
      if (!s) return {azimuth: null, feet: 0};
      const sigma = Math.atan2(s, c), sinAlpha = ca * east / s;
      const sq = 1 - sinAlpha ** 2, mid = sq > 1e-15 ? c - 2 * sa * sb / sq : 0;
      const next = delta + longitudeCorrection(sinAlpha, sigma, mid);
      if (Math.abs(next - lambda) < 1e-14) {
        const {radius, correction} = arcTerms(sq);
        return {azimuth: (Math.atan2(east, north) / rad + 360) % 360,
          feet: radius * (sigma - correction(sigma, mid))};
      }
      lambda = next;
    }
    return null; // Near-antipodal coordinates have no reliable Vincenty solution.
  }

  function sectionKey({ section, township, range }) {
    const s = /^S?(\d{1,3})$/i.exec(String(section).trim());
    const t = /^T?\s*(\d{1,3}(?:\.\d+)?)\s*([NS])?$/i.exec(String(township).trim());
    const r = /^R?\s*(\d{1,3})\s*([EW])?$/i.exec(String(range).trim());
    if (!s || !t || !r || !+s[1] || !+t[1] || !+r[1]) {
      throw new Error("Enter a section, township (N or S) and range (E or W), e.g. 18, 26S, 31E.");
    }
    return "T" + +t[1] + (t[2]||"S").toUpperCase() + " R" + +r[1] + (r[2]||"E").toUpperCase() + " S" + +s[1];
  }
  function footage(value) {
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(String(value).trim()) || !Number.isFinite(+value)) {
      throw new Error("Enter both footage calls in feet, zero or greater.");
    }
    return +value;
  }

  // Select the four outer corners by diagonal extent. Preserve intermediate
  // surveyed vertices on each side instead of assuming a square or a mile.
  function sides(ring) {
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => {
      let best = -Infinity, index;
      ring.forEach(([x, y], i) => {
        const score = a * x + b * y;
        if (score > best) { best = score; index = i; }
      });
      return index;
    });
    if (new Set(corners).size !== 4) return null;
    const edges = { N: [], E: [], S: [], W: [] };
    const ordered = corners.slice().sort((a, b) => a - b);
    for (let i = 0; i < 4; i++) {
      const start = ordered[i], end = ordered[(i + 1) % 4];
      const a = corners.indexOf(start), b = corners.indexOf(end);
      const side = (a + 1) % 4 === b ? a : (b + 1) % 4 === a ? b : -1;
      if (side < 0) return null;
      for (let h = start; h !== end; h = (h + 1) % ring.length) {
        edges["NESW"[side]].push([ring[h], ring[(h + 1) % ring.length]]);
      }
    }
    return edges;
  }

  // Signed distance to the nearest point along a side, positive inward.
  function offset(segments, x, y, axis, inward) {
    let best = Infinity, sign;
    for (const [[ax, ay], [bx, by]] of segments) {
      const dx = bx - ax, dy = by - ay;
      const u = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const t = Math.max(0, Math.min(1, u || 0));
      const ex = x - ax - t * dx, ey = y - ay - t * dy;
      const d = Math.hypot(ex, ey);
      if (d < best) { best = d; sign = inward * (axis === 0 ? ex : ey); }
    }
    return sign < 0 ? -best : best;
  }
  function inside(ring, x, y) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i], [c, d] = ring[j];
      if ((b > y) !== (d > y) && x < a + (c - a) * (y - b) / (d - b)) hit = !hit;
    }
    return hit;
  }

  // Both directions use the same local origin, scale and surveyed sides.
  function sectionPlane(geometry) {
    if (geometry?.type !== "Polygon" || geometry.coordinates.length !== 1) return null;
    const ring = geometry.coordinates[0].slice(0, -1);
    const lat = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    const lng = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    const [sx, sy] = scale(lat);
    const xy = ring.map(p => [(p[0] - lng) * sx, (p[1] - lat) * sy]);
    const edges = sides(xy);
    return edges ? {lat, lng, sx, sy, xy, edges} : null;
  }

  function callsAt(point, key) {
    const f = global.NM_SECTIONS?.features.find(item => item.properties.key === key);
    return measureCalls(point, f, false);
  }

  function sectionAt(point) {
    let partial = null;
    for (const f of global.NM_SECTIONS?.features || []) {
      // Test the source ring first so only a hit needs a local section plane.
      const g = f.geometry;
      const hit = g?.type === "Polygon" ? inside(g.coordinates[0], point.lng, point.lat) :
        g?.type === "MultiPolygon" && g.coordinates.some(([ring]) => inside(ring, point.lng, point.lat));
      if (!hit) continue;
      const calls = measureCalls(point, f, true);
      if (calls?.ul) return calls;
      if (calls) partial = calls;
    }
    return partial;
  }

  function measureCalls(point, f, allSides) {
    const parts = /^T(\S+) R(\S+) S(\d+)$/.exec(f?.properties.key);
    if (!parts) return null;
    const location = {
      section: parts[3], township: parts[1], range: parts[2], county: f.properties.county
    };
    const plane = sectionPlane(f.geometry);
    // Some boundary fragments have a known section but no four usable sides.
    if (!plane) return allSides ? location : null;
    const {lat, lng, sx, sy, xy, edges} = plane;
    const x = (point.lng - lng) * sx, y = (point.lat - lat) * sy;
    if (!inside(xy, x, y)) return null;
    const n = Math.abs(offset(edges.N, x, y, 1, -1)), s = Math.abs(offset(edges.S, x, y, 1, 1));
    const e = Math.abs(offset(edges.E, x, y, 0, -1)), w = Math.abs(offset(edges.W, x, y, 0, 1));
    // Estimate the NM unit letter by quartering each local section span.
    const row = Math.min(3, Math.floor(4 * n / (n + s)));
    const col = Math.min(3, Math.floor(4 * w / (w + e)));
    const position = {ul: "DCBAEFGHLKJIMNOP"[4 * row + col], ...location};
    if (allSides) return {
      ...position, fnl: Math.round(n), fsl: Math.round(s), fel: Math.round(e), fwl: Math.round(w)
    };
    return {
      ...position,
      nsFeet: Math.min(n, s), ns: n <= s ? "NORTH" : "SOUTH",
      ewFeet: Math.min(e, w), ew: e <= w ? "EAST" : "WEST"
    };
  }

  function locate(input) {
    const key = sectionKey(input);
    const f = global.NM_SECTIONS?.features.find(item => item.properties.key === key);
    if (!f) throw new Error(key + " · CHECK · No mapped section for this key. Check the location or use NAD 83.");
    const ns = String(input.ns).trim().toUpperCase(), ew = String(input.ew).trim().toUpperCase();
    const v = /^(NORTH|FNL)$/.test(ns) ? "N" : /^(SOUTH|FSL)$/.test(ns) ? "S" : "";
    const h = /^(EAST|FEL)$/.test(ew) ? "E" : /^(WEST|FWL)$/.test(ew) ? "W" : "";
    if (!v || !h) throw new Error("Choose both the North/South and East/West lines.");
    const fy = footage(input.nsFeet), fx = footage(input.ewFeet);
    const plane = sectionPlane(f.geometry);
    if (!plane) throw new Error("CHECK · Incomplete section geometry for " + key + ". Use the NAD 83 coordinates.");
    const {lat, lng, sx, sy, xy, edges} = plane;

    // Solve the two side-distance constraints together. Reject calls that
    // do not converge inside this actual section, even if one call is zero.
    const ix = h === "W" ? 1 : -1, iy = v === "S" ? 1 : -1;
    let x = 0, y = 0;
    for (let i = 0; i < 24; i++) {
      const dx = fx - offset(edges[h], x, y, 0, ix);
      const dy = fy - offset(edges[v], x, y, 1, iy);
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.001) {
        if (inside(xy, x, y) || !fx || !fy) {
          return { lat: lat + y / sy, lng: lng + x / sx, key, county: f.properties.county };
        }
        break;
      }
      x += ix * dx;
      y += iy * dy;
    }
    throw new Error("The footage calls do not fit " + key + ". Check the lines and distances or use NAD 83.");
  }
  global.NMManualPLSS = { locate, callsAt, sectionAt, destination, legBetween, distanceFeet, feetPerDegree: scale };
})(window);
