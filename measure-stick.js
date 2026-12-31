// 2D distance and angle measurement. Only the grips take pointer input on the map.
(function () {
  "use strict";
  const { distanceFeet, feetPerDegree } = window.NMManualPLSS;
  const create = L.DomUtil.create;
  const control = L.control({ position: "topleft" });
  const bar = create("div", "leaflet-bar nm-measure-tool");
  const toggle = create("button", "", bar);
  toggle.type = "button";
  toggle.id = "nmMeasureButton";
  toggle.textContent = "Measure";
  const stickTitle = "Drag A or B to resize and rotate. Drag the center to move. Click Measure again to clear.";
  toggle.title = stickTitle;
  toggle.setAttribute("aria-pressed", "false");
  const angleToggle = create("button", "", bar);
  angleToggle.type = "button";
  angleToggle.id = "nmAngleButton";
  angleToggle.textContent = "Angle";
  const angleTitle = "Draw a reference line, then a second arm to measure clockwise from the reference.";
  angleToggle.title = angleTitle;
  angleToggle.setAttribute("aria-pressed", "false");
  const readout = create("output", "", bar);
  readout.setAttribute("aria-label", "Distance and bearing from A to B");
  readout.hidden = true;
  const angleReadout = create("output", "nm-angle-readout", bar);
  angleReadout.setAttribute("aria-label", "Angle clockwise from the reference line");
  angleReadout.hidden = true;
  const angleInputs = create("div", "nm-angle-inputs", bar);
  angleInputs.hidden = true;
  const refAz = angleField("nmAngleRefAz", "Reference azimuth (°)");
  const fromRef = angleField("nmAngleFromRef", "Angle from reference (°)");
  const refLen = angleField("nmAngleRefLen", "Reference length (ft)");
  const armLen = angleField("nmAngleArmLen", "Arm length (ft)");
  const inputError = create("span", "nm-angle-input-error", angleInputs);
  inputError.setAttribute("role", "alert");
  angleInputs.addEventListener("keydown", e => e.stopPropagation());
  L.DomEvent.disableClickPropagation(bar);
  L.DomEvent.on(bar, "click", L.DomEvent.stopPropagation);
  control.onAdd = () => bar;
  control.addTo(map);

  // A pane follows map pans without adding any features or firing layer events.
  const pane = map.createPane("nmMeasure");
  pane.classList.add("nm-measure-stick", "leaflet-zoom-hide");
  pane.hidden = true;
  const line = create("div", "nm-measure-line", pane);
  const pointA = create("div", "nm-measure-point", pane);
  const pointB = create("div", "nm-measure-point", pane);
  pointA.dataset.end = "a";
  pointB.dataset.end = "b";
  let a, b, drag;
  const start = handle("A", "Drag start A to change length and bearing");
  const end = handle("B", "Drag end B to change length and bearing");
  const center = handle("", "Drag the center to move the entire stick");
  center.classList.add("nm-measure-center");
  center.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M1 10h18M10 1v18M4 7l-3 3 3 3M16 7l3 3-3 3M7 4l3-3 3 3M7 16l3 3 3-3"/></svg>';

  function vector() {
    const [sx, sy] = feetPerDegree((a.lat + b.lat) / 2);
    return { east: (b.lng - a.lng) * sx, north: (b.lat - a.lat) * sy };
  }
  function formatDistance(feet) {
    return (feet / 5280).toFixed(2) + " mi · " + Math.round(feet).toLocaleString("en-US") + " ft";
  }
  function updateReadout() {
    const { east, north } = vector();
    const feet = distanceFeet(a, b);
    // Round before wrapping so a bearing just west of north can read 0.00°.
    const bearing = Math.round((Math.atan2(east, north) * 180 / Math.PI + 360) * 100) % 36000 / 100;
    const angle = feet ? bearing.toFixed(2) + "°" : "—";
    readout.textContent = formatDistance(feet) + " · A → B " + angle;
  }
  // Leaflet's latLngToLayerPoint rounds to a pixel. Keep the fractional
  // position for both drawing and the grab offset so a new drag can't jump.
  function layerPoint(ll) {
    return map.project(ll).subtract(map.getPixelOrigin());
  }
  function drawLine(line, p, q) {
    const dx = q.x - p.x, dy = q.y - p.y;
    const length = Math.hypot(dx, dy);
    line.style.width = length + "px";
    line.style.transform = "translate(" + p.x + "px," + p.y + "px) rotate(" + Math.atan2(dy, dx) + "rad)";
    return { dy, length };
  }
  function draw() {
    const p = layerPoint(a), q = layerPoint(b);
    const { dy, length } = drawLine(line, p, q);
    L.DomUtil.setPosition(pointA, p);
    L.DomUtil.setPosition(pointB, q);
    // Keep the letters outside the rings, away from the measured line.
    start.classList.toggle("nm-label-below", dy < 0);
    end.classList.toggle("nm-label-below", dy >= 0);
    // Keep all three grips reachable when zoomed out or measuring a short span.
    // The leader tips stay on the endpoints and the measured line never stretches.
    start.dataset.side = length >= 56 ? "" : dy < 0 ? "below" : "above";
    end.dataset.side = length >= 56 ? "" : dy < 0 ? "above" : "below";
    L.DomUtil.setPosition(start, p);
    L.DomUtil.setPosition(end, q);
    L.DomUtil.setPosition(center, p.add(q).divideBy(2));
  }
  function position(grip) {
    if (grip === start) return a;
    if (grip === end) return b;
    return L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2);
  }
  function move(grip, point, offset) {
    if (grip === center) {
      // Keep the same vector in ground feet. A degree of longitude changes
      // length with latitude, so translating both ends in degrees would drift.
      const [sx, sy] = feetPerDegree(point.lat);
      const x = offset.east / (2 * sx), y = offset.north / (2 * sy);
      a = L.latLng(point.lat - y, point.lng - x);
      b = L.latLng(point.lat + y, point.lng + x);
    } else {
      if (grip === start) a = point;
      else b = point;
      updateReadout();
    }
    draw();
  }

  function handle(label, title) {
    const grip = create("button", "nm-measure-handle", pane);
    bindGrip(grip, label, title, () => position(grip), (ll, offset) => move(grip, ll, offset), vector);
    return grip;
  }
  function bindGrip(grip, label, title, getPoint, setPoint, getVector) {
    grip.type = "button";
    if (label) create("span", "", grip).textContent = label;
    grip.title = title + ". Arrow keys move one pixel.";
    grip.setAttribute("aria-label", grip.title);
    grip.addEventListener("pointerdown", e => {
      e.stopPropagation(); // Select area also listens for pointerdown.
      if (drag || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const origin = layerPoint(getPoint());
      drag = { id: e.pointerId, grip, offset: origin.subtract(map.mouseEventToLayerPoint(e)), vector: getVector?.(e.shiftKey) };
    });
    grip.addEventListener("pointermove", e => {
      if (drag?.id !== e.pointerId || drag.grip !== grip) return;
      e.stopPropagation();
      const p = map.mouseEventToLayerPoint(e).add(drag.offset);
      setPoint(map.layerPointToLatLng(p), drag.vector);
    });
    function finish(e) {
      if (drag?.id === e.pointerId && drag.grip === grip) drag = null;
    }
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) grip.addEventListener(event, finish);
    grip.addEventListener("keydown", e => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!delta || drag) return;
      e.preventDefault();
      e.stopPropagation();
      const p = layerPoint(getPoint()).add(delta);
      setPoint(map.layerPointToLatLng(p), getVector?.(e.shiftKey));
    });
  }
  L.DomEvent.disableClickPropagation(pane);
  L.DomEvent.on(pane, "click mousemove", L.DomEvent.stopPropagation);
  pane.addEventListener("pointerenter", stopHover);

  const anglePane = map.createPane("nmAngle");
  anglePane.classList.add("nm-angle-pane", "leaflet-zoom-hide");
  anglePane.hidden = true;
  L.DomEvent.disableClickPropagation(anglePane);
  L.DomEvent.on(anglePane, "click mousemove", L.DomEvent.stopPropagation);
  const refLine = create("div", "nm-angle-line-ref");
  const armLine = create("div", "nm-angle-line-arm");
  const refLabel = create("span", "nm-angle-ref-label");
  refLabel.textContent = "Reference";
  const points = [];
  const prompts = ["Click the reference start", "Click the vertex", "Click the second arm point"];

  function azimuth(v, p) {
    const [sx, sy] = feetPerDegree((p.lat + v.lat) / 2);
    const east = (p.lng - v.lng) * sx, north = (p.lat - v.lat) * sy;
    return Math.atan2(east, north) * 180 / Math.PI;
  }
  // Subtract the unrounded headings. Round each result before wrapping north.
  function degrees(value) {
    return Math.round((value + 360) * 10) % 3600 / 10;
  }

  function angleField(id, caption) {
    const label = create("label", "", angleInputs);
    label.textContent = caption;
    label.htmlFor = id;
    const field = create("input", "", label);
    field.id = id;
    // A decimal keyboard with text entry preserves pasted separators for validation.
    field.inputMode = "decimal";
    field.autocomplete = "off";
    let original;
    field.addEventListener("focus", () => { original = field.value; });
    field.addEventListener("input", () => { original = null; });
    field.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      // Commit once via blur, so the restored or rounded value can be shown.
      original = null;
      field.blur();
    });
    field.addEventListener("blur", () => {
      if (angleInputs.hidden) return;
      if (field.value !== original) commitAngle(field);
      updateAngle();
    });
    return field;
  }
  function mirror(field, value) {
    if (document.activeElement !== field) field.value = value;
  }
  function updateAngle() {
    angleInputs.hidden = points.length < 3;
    if (angleInputs.hidden) {
      angleReadout.textContent = prompts[points.length];
      return;
    }
    const [r, v, a] = points;
    const ref = azimuth(v.ll, r.ll), arm = azimuth(v.ll, a.ll);
    const from = degrees(arm - ref), included = Math.min(from, 360 - from);
    const referenceFeet = distanceFeet(v.ll, r.ll), armFeet = distanceFeet(v.ll, a.ll);
    angleReadout.textContent = "From reference " + from.toFixed(1) + "° · Included " +
      included.toFixed(1) + "° · Reference azimuth " + degrees(ref).toFixed(1) +
      "° · Arm azimuth " + degrees(arm).toFixed(1) + "° · Reference length " +
      formatDistance(referenceFeet) + " · Arm length " + formatDistance(armFeet);
    mirror(refAz, degrees(ref).toFixed(1));
    mirror(fromRef, from.toFixed(1));
    mirror(refLen, String(Math.round(referenceFeet)));
    mirror(armLen, String(Math.round(armFeet)));
  }

  function pointOnRay(v, heading, feet) {
    const [sx, sy] = feetPerDegree(v.lat);
    function project(angle, length) {
      const rad = angle * Math.PI / 180;
      return L.latLng(v.lat + Math.cos(rad) * length / sy, v.lng + Math.sin(rad) * length / sx);
    }
    // The readout measures at the ray midpoint. Correct the initial estimate once.
    const trial = project(heading, feet);
    const measured = distanceFeet(v, trial);
    if (!measured) return trial;
    return project(heading + (heading - azimuth(v, trial)), feet * (feet / measured));
  }
  function commitAngle(field) {
    const isLength = field === refLen || field === armLen;
    const raw = isLength ? field.value.replace(/[,\s]/g, "") : field.value.trim();
    const value = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) ? Number(raw) : NaN;
    if (!Number.isFinite(value) || (isLength ? value <= 0 : value < 0 || value > 360)) {
      inputError.textContent = isLength ? "Enter a length greater than zero, in feet." :
        "Enter an azimuth from 0 to 360.";
      return;
    }
    const [r, v, a] = points;
    const end = field === refAz || field === refLen ? r : a;
    const heading = isLength ? azimuth(v.ll, end.ll) :
      (field === fromRef ? azimuth(v.ll, r.ll) : 0) + value % 360;
    const feet = isLength ? value : distanceFeet(v.ll, end.ll);
    end.ll = pointOnRay(v.ll, heading, feet);
    inputError.textContent = "";
    drawAngle();
  }

  // Fix the baseline for the full gesture, including when the pointer passes R.
  function slideVector(shift) {
    const [r, v, a] = points;
    if (shift) return null;
    const [sx, sy] = feetPerDegree(r.ll.lat);
    const east = (v.ll.lng - r.ll.lng) * sx, north = (v.ll.lat - r.ll.lat) * sy;
    const length = distanceFeet(r.ll, v.ll);
    // One foot can round a few billionths low when recovered from lat/lng.
    if (length < 1 - 1e-8) return null;
    const norm = Math.hypot(east, north);
    return {
      sx, sy, x: east / norm, y: north / norm,
      heading: azimuth(r.ll, v.ll), scale: length / norm,
      arm: a && { heading: azimuth(v.ll, a.ll), feet: distanceFeet(v.ll, a.ll) }
    };
  }
  function slideVertex(candidate, { sx, sy, x, y, heading, scale, arm }) {
    const [r, v, a] = points;
    const east = (candidate.lng - r.ll.lng) * sx, north = (candidate.lat - r.ll.lat) * sy;
    // Convert the signed projection at R to the ray's ground scale. Reuse the
    // initial heading so a changing midpoint latitude cannot rotate an oblique ray.
    const along = Math.max(1, (east * x + north * y) * scale);
    v.ll = pointOnRay(r.ll, heading, along);
    // Carry the original V→A vector in ground feet, without accumulating drag steps.
    if (arm) a.ll = pointOnRay(v.ll, arm.heading, arm.feet);
  }
  function drawAngle() {
    const pixels = points.map(point => layerPoint(point.ll));
    const [r, v, a] = pixels;
    if (v) {
      const { dy, length } = drawLine(refLine, r, v);
      // Keep the label outside the angle and clear of short-span leaders.
      const mid = r.add(v).divideBy(2), dx = v.x - r.x;
      const side = a && dx * (a.y - v.y) > dy * (a.x - v.x) ? -1 : 1;
      if (length < 80) {
        mid.x += (a && a.x > mid.x ? -1 : 1) * (Math.abs(dx) / 2 + 48);
      } else if (Math.abs(dy) > Math.abs(dx)) {
        mid.x -= Math.sign(dy) * side * 48;
      } else {
        mid.y += Math.sign(dx) * side * (18 + 34 * Math.abs(dy / dx));
      }
      L.DomUtil.setPosition(refLabel, mid);
    }
    if (a) drawLine(armLine, v, a);

    // Offset only crowded grips. The upper and lower grips fan out on
    // leaders, leaving the middle one reachable even at a single pixel.
    const sorted = pixels.slice().sort((p, q) => p.y - q.y);
    points.forEach(({ grip, dot }, i) => {
      const p = pixels[i];
      const close = pixels.some(q => q !== p && p.distanceTo(q) < 34);
      const above = close && p === sorted[0], below = close && p === sorted.at(-1);
      grip.dataset.side = above ? "above" : below ? "below" : "";
      const neighbor = i === 1 ? r : v;
      grip.classList.toggle("nm-label-below", below || (!above && !!neighbor && p.y >= neighbor.y));
      L.DomUtil.setPosition(grip, p);
      L.DomUtil.setPosition(dot, p);
    });
  }

  function placeAngle(ll) {
    if (points.length === 3) return;
    if (window.NMClickPanelUI?.status().open) window.NMClickPanelUI.hide();
    const key = ["ref", "vertex", "arm"][points.length];
    const grip = create("button", "nm-angle-handle", anglePane);
    const dot = create("div", "nm-angle-point", anglePane);
    grip.dataset.point = dot.dataset.point = key;
    const point = { ll, grip, dot };
    points.push(point);
    const title = key === "vertex" ?
      "Drag the vertex or use arrow keys to slide along the reference line. Shift-drag or Shift + arrow keys move it freely" :
      "Drag the " + (key === "ref" ? "reference start" : key);
    bindGrip(grip, key[0].toUpperCase(), title, () => point.ll, (next, slide) => {
      if (slide) slideVertex(next, slide);
      else point.ll = next;
      drawAngle();
      updateAngle();
    }, key === "vertex" ? slideVector : null);
    if (points.length === 2) anglePane.prepend(refLine, refLabel);
    if (points.length === 3) anglePane.prepend(armLine);
    drawAngle();
    updateAngle();
  }

  function setMode(mode) {
    if (drag?.grip.hasPointerCapture(drag.id)) drag.grip.releasePointerCapture(drag.id);
    drag = null;
    if (!pane.hidden) {
      map.off("zoom viewreset", draw);
      a = b = null;
      readout.textContent = "";
    }
    if (nmAngleClick) {
      map.off("zoom viewreset", drawAngle);
      points.length = 0;
      anglePane.replaceChildren();
      angleReadout.textContent = "";
      angleInputs.hidden = true;
      inputError.textContent = "";
      for (const field of [refAz, fromRef, refLen, armLen]) field.value = "";
    }
    toggle.setAttribute("aria-pressed", String(mode !== "off"));
    angleToggle.setAttribute("aria-pressed", String(mode === "angle"));
    pane.hidden = readout.hidden = mode !== "distance";
    anglePane.hidden = angleReadout.hidden = mode !== "angle";
    nmAngleClick = mode === "angle" ? placeAngle : null;
    toggle.title = nmAngleClick ? "Clear the angle and turn off Measure." : stickTitle;
    angleToggle.title = nmAngleClick ? "Clear the angle and start a new distance stick." : angleTitle;
    if (nmAngleClick) {
      stopHover();
      updateAngle();
      map.on("zoom viewreset", drawAngle);
      return;
    }
    if (mode === "off") return;
    const { x, y } = map.getSize(), half = Math.min(120, x / 5);
    a = map.containerPointToLatLng([x / 2 - half, y / 2]);
    b = map.containerPointToLatLng([x / 2 + half, y / 2]);
    updateReadout();
    draw();
    map.on("zoom viewreset", draw);
  }
  toggle.addEventListener("click", () => setMode(pane.hidden && !nmAngleClick ? "distance" : "off"));
  angleToggle.addEventListener("click", () => setMode(nmAngleClick ? "distance" : "angle"));
})();
