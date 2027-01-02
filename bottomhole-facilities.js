/* Atlas OCD records. The Wells group owns a single canvas for its lines and diamonds.
 * Every segment refers back to the same filtered well point as the surface marker. */
(function(global){
"use strict";
const $ = id => document.getElementById(id);
const lineColor = "#3b2f8f", facilityColor = "#c20e81";
const scale = () => global.NMPointSize?.getScale?.() || 1;
const sizeAt = z => (z <= 10 ? 1.6 : z <= 12 ? 2.6 : 4) * scale();
const num = x => Number(x).toLocaleString("en-US");

// A layer that owns one canvas in its own pane; paint(ctx, xy, view, zoom) draws with layer points. xy(world) uses zoom-0 pixels.
function canvasLayer(L, pane, paint){
  return new (L.Layer.extend({
    onAdd(map){
      this._c = L.DomUtil.create("canvas", "leaflet-zoom-animated", map.getPane(pane)); this._c.style.pointerEvents = "none"; this.repaint();
    },
    onRemove(){ this._c.remove(); this._c = null; },
    getEvents(){ return { moveend: this.repaint, viewreset: this.repaint, resize: this.repaint, zoomanim: this._anim }; },
    _anim(e){ L.DomUtil.setTransform(this._c, this._map._latLngToNewLayerPoint(this._nw, e.zoom, e.center), this._map.getZoomScale(e.zoom, this._z)); },
    repaint(){
      const map = this._map; if (!map || !this._c) return;
      const s = map.getSize(), px = Math.round(s.x * .25), py = Math.round(s.y * .25), o = map.containerPointToLayerPoint([-px, -py]), w = s.x + 2 * px, h = s.y + 2 * py, r = global.devicePixelRatio || 1;
      this._z = map.getZoom(); this._nw = map.layerPointToLatLng(o); this._c.width = w * r; this._c.height = h * r; this._c.style.width = w + "px"; this._c.style.height = h + "px";
      L.DomUtil.setPosition(this._c, o);
      const g = this._c.getContext("2d"), k = 2 ** this._z, po = map.getPixelOrigin(); g.setTransform(r, 0, 0, r, -o.x * r, -o.y * r);
      paint(g, p => [p.x * k - po.x, p.y * k - po.y], [o.x, o.y, o.x + w, o.y + h], this._z);
    }
  }))();
}
// Atlas supplies one distinctFromSurface flag per API. The full set normally
// includes the chosen location. Keep it once even if the array is absent.
function locations(entry) {
  const list = entry.bottomHoleRecords || [], b = entry.bottomHole;
  if (!b || list.some(r => r.latitude === b.latitude && r.longitude === b.longitude)) return list;
  return [{ ...b, section: entry.bottomHoleSection, footage: entry.bottomHoleFootage, ...entry.sourceFields }, ...list];
}
const isPrimary = (e, r) => r.latitude === e.bottomHole.latitude && r.longitude === e.bottomHole.longitude;
// The regional inventory stores section/footage calls. Its decimals are
// placements for drawing only. A GO-TECH summary can lack a roster point.
function databaseBottom(api) {
  const key = String(api).replace(/^(\d{2})(\d{3})(\d{5})$/, "$1-$2-$3");
  const entry = global.NM_BOTTOM_HOLES?.[key];
  return entry?.bottomHole && entry.bottomHoleSection && entry.bottomHoleFootage ? entry : null;
}
function bottomFields(api) {
  const e = databaseBottom(api);
  if (!e) return {bottom_hole:"unavailable"};
  const row = {bottom_hole:"footage-stated", bottom_section:e.bottomHoleSection, bottom_footage:e.bottomHoleFootage};
  const records = locations(e);
  if (records.length > 1) row.bottom_records = records.map(r =>
    ["footage-stated", r.section, r.footage].filter(Boolean).join(" · ")).join("; ");
  return row;
}
function bottomText(entry, r, chosen) {
  const section = r.section || (chosen && entry.bottomHoleSection) || "";
  const footage = r.footage || (chosen && entry.bottomHoleFootage) || "";
  const ind = { A: "Actual", P: "Proposed" }[r.bh_psd_act_ind];
  const pool = r.pool_idn && "Pool " + r.pool_idn;
  return ["footage-stated", section, footage, ind, pool].filter(Boolean).join(" · ");
}
function entryFor(p){
  if (!p.manual) return databaseBottom(p[2]);
  if (p.manual.pathType === "multi-point") return { nodes: global.NMManualWells.pathNodes(p.manual) };
  const b = p.manual.bottom;
  return b && {bottomHole:{latitude:b.lat,longitude:b.lng}, distinctFromSurface:b.lat!==p[1] || b.lng!==p[0]};
}
const additional = entry => locations(entry).filter(r => !isPrimary(entry, r));
function wellRows(p, api = p?.[2]) {
  const e = databaseBottom(api);
  // The summary-only records have a (0, 0) placeholder. It cannot establish
  // a surface-to-bottom distance or support a depth comparison.
  const surface = p ? [p[1], p[0]] : e?.surface && (e.surface.latitude || e.surface.longitude)
    ? [e.surface.latitude, e.surface.longitude] : null;
  if (!surface && !e) return [["Bottom hole", "unavailable"]];
  const rows = [["Surface location", [surface ? surface.join(", ") : "coordinates unavailable", p?.[8] || e?.surfaceSection].filter(Boolean).join(" · ")]];
  const direction = e?.directionFlag || p?.[13];
  rows.push(["Direction flag", ({V:"Vertical (V)", H:"Horizontal (H)", D:"Directional (D)"})[direction] || direction || "Not recorded"]);
  if (!e) return rows.concat([["Bottom hole", "unavailable"]]);
  const records = locations(e);
  for (const [i, r] of records.entries()) {
    const chosen = isPrimary(e, r);
    const label = records.length > 1 ? "Bottom hole " + (i + 1) + (chosen ? " (primary)" : "") : "Bottom hole";
    rows.push([label, bottomText(e, r, chosen)]);
  }
  if (surface) rows.push(["Primary location", e.distinctFromSurface ? num(e.distanceFeet) + " ft from surface" : "Same as surface by footage or placement tolerance"]);
  if (surface && e.distinctFromSurface && (direction === "V" || direction === "Vertical"))
    rows.push(["Location flag", "Flagged Vertical with a different recorded bottom-hole location."]);
  if (surface && e.separationExceedsMeasuredDepth)
    rows.push(["Depth flag", "Placed separation exceeds measured depth."]);
  rows.push(["Placement", "OCD states the section and footages. The map places the call on a BLM section. No measured bottom coordinate or surveyed path is provided."]);
  return rows;
}

// Keep the native status dot and bottom-hole diamond. The extra white
// backing makes the start of a multi-point path visible on dark grid cells.
function drawStations(g, legs, radius, z, L) {
  g.save();
  g.font = '600 12px "Segoe UI", sans-serif';
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const labels = [];
  function draw({kind,label,point,formations}, {x,y}) {
    if (kind === "surface") {
      g.beginPath();
      g.arc(x,y,3*scale()+1.5,0,Math.PI*2);
      g.fillStyle = "#fff";
      g.fill();
    } else if (kind !== "bottom") {
      const kop = kind === "kop";
      g.beginPath();
      if (kop) g.rect(x-radius, y-radius, 2*radius, 2*radius);
      else g.arc(x, y, radius, 0, Math.PI*2);
      g.fillStyle = kop ? lineColor : "#fff";
      g.strokeStyle = kop ? "#fff" : lineColor;
      g.lineWidth = 1.8;
      g.fill(); g.stroke();
    }
    if (z < 13) return;
    // Prefer a side clear of both the path and other point labels.
    const text = label.replace(/^Point /, "P");
    const width = g.measureText(text).width, gap = radius + 5;
    // Sampled points reserve the center line for a formation label.
    const dy = formations?.length ? 18 : 10;
    const candidates = [[x+gap,y-dy],[x+gap,y+dy],[x-gap-width,y-dy],[x-gap-width,y+dy]];
    // Leave the stack side clear, even when individual rows are toggled.
    if (kind === "surface" && point.formations?.length && stackSide(point) > 0) candidates.reverse();
    const choices = candidates.map(([a,b]) => L.bounds([a-2,b-8],[a+width+2,b+8]));
    const free = choices.filter(rect => !labels.some(l => l.intersects(rect)));
    const rect = free.find(r => !legs.some(leg => L.LineUtil.clipSegment(leg.a,leg.b,r))) || free[0] || choices[0];
    labels.push(rect);
    const tx = rect.min.x + 2, ty = rect.min.y + 8;
    g.strokeStyle = "#fff"; g.lineWidth = 3;
    g.fillStyle = lineColor;
    g.strokeText(text,tx,ty); g.fillText(text,tx,ty);
  }
  for (const {a,b,from,to} of legs) {
    if (from.kind === "surface") draw(from,a);
    draw(to,b);
  }
  g.restore();
  return labels;
}

// The floating click panel normally opens on the right. For a multi-point
// path the panel stays closed and we can use the side opposite its first leg.
function stackSide(well) {
  const first = well.kop || well.pathPoints?.[0];
  return first && first.lng < well.lng ? 1 : -1;
}

// Keep the surface status dot clear. Pack the markers around it at low
// zoom, then line them up alongside the formation names at label zoom.
function drawFormations(g, xy, view, z, wells) {
  const colors = global.NMFormationColors;
  if (!colors) return;
  const [left, top, right, bottom] = view, wellRadius = 3 * scale();
  const radius = Math.min(6, sizeAt(z)), spacing = 18;
  g.save();
  g.font = '600 12px "Segoe UI", sans-serif';
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.strokeStyle = "#fff";
  function dot(x, y, r, key) {
    g.beginPath();
    g.arc(x,y,r,0,Math.PI*2);
    g.fillStyle = colors.get(key).hex;
    g.lineWidth = r < 2 ? .6 : 1.5;
    g.fill(); g.stroke();
  }
  function strokeLeader() {
    g.strokeStyle = "#fff"; g.lineWidth = 3; g.stroke();
    g.strokeStyle = "#465b68"; g.lineWidth = 1; g.stroke();
    g.strokeStyle = "#fff";
  }
  const label = f => f.name + " · " + f.topFt.toLocaleString("en-US",{maximumFractionDigits:1}) + " ft";
  function drawLabel(f, cx, cy, side, text = label(f)) {
    dot(cx,cy,radius,f.key);
    const tx = cx + side * (radius + 4);
    g.textAlign = side < 0 ? "right" : "left";
    g.fillStyle = "#1c353a"; g.lineWidth = 3;
    g.strokeText(text,tx,cy); g.fillText(text,tx,cy);
  }
  const offset = wellRadius + radius + 8;
  for (const {p, start, samples} of wells) {
    const side = stackSide(p.manual);
    if (z >= 13 && samples.length) {
      // Start opposite the stack. Space out nearby labels even when
      // a return leg revisits the same point.
      const placed = [];
      for (const {at, formations} of samples) {
        const row = formations.findLast(f => f.show === true);
        if (!row) continue;
        const [x, y] = xy(at), cx = x - side * offset;
        const text = label(row), end = cx - side * (radius + 4 + g.measureText(text).width);
        const lo = Math.min(cx,end) - radius, hi = Math.max(cx,end) + radius;
        if (lo > right || hi < left || y < top-10 || y > bottom+10) continue;
        const busy = cy => placed.some(r => lo < r.hi && hi > r.lo && Math.abs(cy-r.cy) < spacing);
        let cy = y;
        for (let gap = 2 * spacing; busy(cy); gap += spacing)
          cy = busy(y+gap) ? y-gap : y+gap;
        placed.push({lo,hi,cy});
        if (cy !== y) {
          g.beginPath(); g.moveTo(x,y + Math.sign(cy-y) * (wellRadius+2));
          g.lineTo(x,cy); g.lineTo(cx,cy);
          strokeLeader();
        }
        drawLabel(row,cx,cy,-side,text);
      }
    }
    const rows = p.manual.formations?.filter(f => f.show === true);
    if (!rows?.length) continue;
    const [x, y] = xy(start);
    if (z < 13) {
      for (let i=0, ring=wellRadius+4; i<rows.length; ring+=4) {
        const count = Math.min(rows.length-i, Math.floor(2*Math.PI*ring/4));
        for (let j=0; j<count; j++) {
          const angle = j * 2*Math.PI/count;
          dot(x - ring*Math.cos(angle), y + ring*Math.sin(angle), 1.7, rows[i++].key);
        }
      }
      continue;
    }
    // Center even very long stacks so either end is reachable by panning.
    const cx = x + side * offset;
    const half = (rows.length - 1) * spacing / 2;
    if (y+half < top-10 || y-half > bottom+10 || (side < 0 ? cx < left-radius : cx > right+radius)) continue;
    g.beginPath();
    g.moveTo(x+side*(wellRadius+2),y); g.lineTo(cx,y);
    g.moveTo(cx,y-half); g.lineTo(cx,y+half);
    strokeLeader();
    rows.forEach((row, i) => {
      const cy = y - half + i * spacing;
      if (cy < top-10 || cy > bottom+10) return;
      drawLabel(row,cx,cy,side);
    });
  }
  g.restore();
}

// Draw only on manual wells, including straight pairs. A position past
// halfway separates the two heads when a return leg retraces the first.
function drawArrows(g, segments, labels, map, L) {
  const bounds = L.bounds(map.containerPointToLayerPoint([0,0]), map.containerPointToLayerPoint(map.getSize()));
  g.save();
  g.lineJoin = "round";
  g.lineWidth = 1.5;
  g.strokeStyle = "#fff";
  g.fillStyle = lineColor;
  for (const {p,a,b} of segments) {
    if (!p.manual) continue;
    const visible = L.LineUtil.clipSegment(a,b,bounds);
    if (!visible) continue;
    const [start,end] = visible;
    const dx = end.x - start.x, dy = end.y - start.y;
    const length = Math.hypot(dx,dy);
    if (!length) continue;
    const size = Math.min(7, length * .14);
    // Leave point names where they are and shift the head along the line
    // if its white outline would run into a label.
    const t = [.63, .56, .76, .32, .45].find(f => {
      const x = start.x + f*dx, y = start.y + f*dy, pad = size + 2;
      const area = L.bounds([x-pad,y-pad],[x+pad,y+pad]);
      return !labels.some(label => label.intersects(area));
    }) ?? .63;
    g.save();
    g.translate(start.x + t*dx, start.y + t*dy);
    g.rotate(Math.atan2(dy,dx));
    g.beginPath();
    g.moveTo(size,0);
    g.lineTo(-size,-size*.85);
    g.lineTo(-size*.55,0);
    g.lineTo(-size,size*.85);
    g.closePath();
    g.stroke(); g.fill();
    g.restore();
  }
  g.restore();
}

function mount({ map, L }) {
  const box = $("lyBottomHole");
  const arrows = $("lyManualArrows");
  const pane = map.createPane("nmWellPaths");
  pane.style.zIndex = "426";
  pane.style.pointerEvents = "none";
  let paths = [], painted = [];
  // Formation annotations follow the filtered Wells group independently of
  // the Bottom hole switch. They never enter the path or marker hit tests.
  let depthWells = [];
  const formations = canvasLayer(L, "nmWellPaths", (g, xy, view, z) => drawFormations(g, xy, view, z, depthWells));
  function refreshFormations() {
    if (map.hasLayer(formations)) formations.repaint();
  }
  global.addEventListener("nm-ref-faces-ready", refreshFormations);
  // Additional recorded bottom holes stay off until their well is opened. One well at a time:
  // the latest record opened in the point panel ("panel") or the sidebar ("side").
  let extras = new Map(), opened = null;
  const parts = canvasLayer(L, "nmWellPaths", (g, xy, view, z) => {
    const radius = sizeAt(z), [left, top, right, bottom] = view;
    painted = [];
    const manualLegs = [];
    g.strokeStyle = lineColor;
    g.lineWidth = z <= 10 ? .7 : z <= 12 ? 1.1 : 1.7;
    g.beginPath();
    for (const path of paths.concat(extras.get(opened?.api) || [])) {
      const [x, y] = xy(path.start), [u, v] = xy(path.end);
      if (Math.max(x, u) < left - radius || Math.min(x, u) > right + radius ||
          Math.max(y, v) < top - radius || Math.min(y, v) > bottom + radius) continue;
      g.moveTo(x, y); g.lineTo(u, v);
      const segment = { p: path.p, a: L.point(x, y), b: L.point(u, v) };
      if (path.to) {
        segment.from = path.from;
        segment.to = path.to;
        manualLegs.push(segment);
      }
      painted.push(segment);
    }
    g.stroke();
    g.beginPath();
    g.lineWidth = z <= 10 ? .9 : 1.5;
    g.fillStyle = "#fff";
    for (const { b: { x, y }, to } of painted) {
      if (to && to.kind !== "bottom") continue;
      g.moveTo(x, y - radius); g.lineTo(x + radius, y); g.lineTo(x, y + radius); g.lineTo(x - radius, y); g.closePath();
    }
    g.fill(); g.stroke();
    const labels = manualLegs.length ? drawStations(g, manualLegs, radius, z, L) : [];
    if (arrows.checked) drawArrows(g, painted, labels, map, L);
  });
  arrows.addEventListener("change", () => {
    if (map.hasLayer(parts)) parts.repaint();
  });
  function syncParts(group) {
    box.disabled = !$("lyWells").checked;
    if (!group) return;
    if (box.checked && !group.hasLayer(parts)) group.addLayer(parts);
    if (!box.checked && group.hasLayer(parts)) group.removeLayer(parts);
  }
  function bindWells(group) {
    const seen = new Set();
    paths = [];
    depthWells = [];
    extras = new Map();
    group.eachLayer(marker => {
      const p = marker.wellPoint;
      if (!p) return; // Skip the group's canvases.
      const entry = entryFor(p);
      if (p.manual) {
        const nodes = entry?.nodes || global.NMManualWells.pathNodes(p.manual);
        const samples = nodes.filter(n => Array.isArray(n.formations)).map(({point, formations}) =>
          ({at:map.project([point.lat,point.lng], 0), formations}));
        if (p.manual.formations?.length || samples.length)
          depthWells.push({p, start:map.project(marker.getLatLng(), 0), samples});
      }
      if (!entry || seen.has(p[2])) return;
      seen.add(p[2]);
      let start = map.project(marker.getLatLng(), 0);
      if (entry.nodes) {
        // The end of each leg starts the next, even on a reversal or
        // return to the surface. Never add the straight pair as a chord.
        for (let i=1; i<entry.nodes.length; i++) {
          const to = entry.nodes[i], from = entry.nodes[i-1];
          const end = map.project([to.point.lat, to.point.lng], 0);
          paths.push({p, start, end, from, to});
          start = end;
        }
        return;
      }
      const path = r => ({ p, start, end: map.project([r.latitude, r.longitude], 0) });
      if (entry.distinctFromSurface) paths.push(path(entry.bottomHole));
      // A well can have a second bottom hole even when its primary one is at the surface location.
      const more = additional(entry);
      if (more.length) extras.set(p[2], more.map(path));
    });
    if (!depthWells.length) {
      if (group.hasLayer(formations)) group.removeLayer(formations);
    } else if (!group.hasLayer(formations)) group.addLayer(formations);
    else refreshFormations();
    const alreadyDrawn = map.hasLayer(parts);
    syncParts(group);
    // A visibility change can update markers in the existing group without a map move.
    if (alreadyDrawn && map.hasLayer(parts)) parts.repaint();
  }
  // api = the well whose record was opened; null = the record in that place was closed.
  function openWell(api, source) {
    const before = opened?.api;
    if (!api) { if (opened?.source === source) opened = null; }
    // The sidebar follows a record opened in the point panel; closing the panel still closes it.
    else if (opened?.api !== api || source === "panel") opened = { api, source };
    if (opened?.api !== before && map.hasLayer(parts)) parts.repaint();
  }
  // Use the same projected segments that were painted. A long line can cross
  // the viewport even when both endpoints are outside it.
  function wellHits(pt) {
    if (!box.checked || !map.hasLayer(parts)) return [];
    const hits = [], radius = sizeAt(map.getZoom()) + 3;
    for (const { p, a, b } of painted) {
      if (pt.x < Math.min(a.x, b.x) - radius || pt.x > Math.max(a.x, b.x) + radius ||
          pt.y < Math.min(a.y, b.y) - radius || pt.y > Math.max(a.y, b.y) + radius) continue;
      const end = pt.distanceTo(b), px = L.LineUtil.pointToSegmentDistance(pt, a, b);
      if (end <= radius || px <= 3) hits.push({ p, px });
    }
    return hits;
  }
  function wellBounds(p) {
    if (!box.checked || !map.hasLayer(parts)) return null;
    const entry = entryFor(p);
    const more = opened?.api === p[2] && extras.has(p[2]);
    if (!more && !paths.some(path => path.p[2] === p[2])) return null;
    if (entry.nodes) return L.latLngBounds(entry.nodes.map(({point}) => [point.lat,point.lng]));
    const bounds = L.latLngBounds([[p[1], p[0]]]);
    for (const r of more ? locations(entry) : [entry.bottomHole]) bounds.extend([r.latitude, r.longitude]);
    return bounds;
  }

  // Facility geometry comes directly from the GeoJSON, including both northern points.
  map.createPane("nmFacilitiesPane").style.zIndex = "432";
  const renderer = L.canvas({ pane: "nmFacilitiesPane", padding: .25, tolerance: 2 });
  const facilities = L.geoJSON(null, {
    filter: f => !$("fCounty").value || f.properties.county === $("fCounty").value,
    pointToLayer: (f, ll) => L.circleMarker(ll, { renderer, interactive: false,
      radius: 3.6 * scale(), weight: 1, color: "#fff", fillColor: facilityColor, fillOpacity: .95 })
  });
  let county;
  function syncFacilities() {
    if (!$("lyFacilities").checked) { facilities.remove(); return; }
    if (county !== $("fCounty").value) {
      county = $("fCounty").value;
      facilities.clearLayers();
      facilities.addData(global.NM_FACILITIES);
    }
    if (!map.hasLayer(facilities)) facilities.addTo(map);
  }
  $("lyFacilities").addEventListener("change", syncFacilities);
  global.addEventListener("nm-point-size-change", () => {
    if (map.hasLayer(parts)) parts.repaint();
    refreshFormations();
    facilities.eachLayer(m => m.setRadius(3.6 * scale()));
  });
  return { bindWells, refreshFormations, syncParts, openWell, wellHits, wellBounds, facilities, syncFacilities, lineColor, facilityColor };
}
global.NMBottomHoleFacilities = { mount, wellRows, bottomFields };
})(window);
