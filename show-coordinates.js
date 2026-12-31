// Read-only 2D map tool. The main map click handler supplies the unsnapped point.
(function () {
  "use strict";

  // EPSG:2257, NAD 83 / New Mexico East. Snyder's ellipsoidal transverse
  // Mercator series on GRS80. Keep metres through the false easting.
  const rad = Math.PI / 180, a = 6378137, f = 1 / 298.257222101;
  const e2 = f * (2 - f), e4 = e2 * e2, e6 = e4 * e2;
  const ep2 = e2 / (1 - e2), k0 = 0.999909090909, ftUS = 3937 / 1200;

  function meridian(phi) {
    return a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi
      - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi)
      + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi)
      - 35 * e6 / 3072 * Math.sin(6 * phi));
  }
  const origin = meridian(31 * rad);

  function statePlane({ lat, lng }) {
    const phi = lat * rad, cos = Math.cos(phi), tan = Math.tan(phi);
    const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    const T = tan * tan, C = ep2 * cos * cos;
    const A = (lng + 104 + 20 / 60) * rad * cos;
    const east = 165000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6
      + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const north = k0 * (meridian(phi) - origin + N * tan * (A ** 2 / 2
      + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return { easting: east * ftUS, northing: north * ftUS };
  }

  const create = L.DomUtil.create;
  const control = L.control({ position: "topleft" });
  const bar = create("div", "leaflet-bar nm-coordinate-tool");
  const toggle = create("button", "", bar);
  toggle.id = "nmCoordinatesButton";
  toggle.type = "button";
  toggle.textContent = "Show coordinates";
  toggle.title = "Click a map point to see NAD 83 coordinates and section calls. Turn off to clear.";
  toggle.setAttribute("aria-pressed", "false");
  control.onAdd = () => bar;
  control.addTo(map);

  const readout = create("output", "nm-coordinate-readout");
  readout.setAttribute("aria-label", "Coordinates at the selected map point");
  readout.setAttribute("aria-atomic", "true");
  for (const el of [bar, readout]) {
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.on(el, "click", L.DomEvent.stopPropagation);
  }
  L.DomEvent.disableScrollPropagation(readout);
  L.DomEvent.on(readout, "pointerdown", L.DomEvent.stopPropagation);

  // Like Measure, a non-interactive pane follows pans without changing layers.
  const pane = map.createPane("nmCoordinates");
  pane.classList.add("nm-coordinate-pane", "leaflet-zoom-hide");
  const pin = create("div", "nm-coordinate-pin");
  pin.setAttribute("aria-hidden", "true");
  let point;
  function draw() {
    const p = map.project(point).subtract(map.getPixelOrigin());
    L.DomUtil.setPosition(pin, p);
    // Anchor the card above the scale, below the Measure grips. Switch
    // corners if the pin would be covered, without panning the map.
    const at = map.layerPointToContainerPoint(p), size = map.getSize();
    const width = Math.min(342, size.x - 20);
    readout.style.width = width + "px";
    const top = size.y - readout.offsetHeight - 54;
    const left = at.x < width + 28 && at.y > top - 16 ? size.x - width - 10 : 10;
    L.DomUtil.setPosition(readout, map.containerPointToLayerPoint([left, top]));
  }

  const feet = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function group(title, values) {
    const block = create("span", "nm-coordinate-group", readout);
    create("strong", "", block).textContent = title;
    for (const [label, value] of values) {
      const cell = create("span", "", block);
      cell.textContent = label + " ";
      create("b", "", cell).textContent = value;
    }
  }

  function show(ll) {
    if (window.NMClickPanelUI?.status().open) window.NMClickPanelUI.hide();
    point = ll;
    const { easting, northing } = statePlane(point);
    const section = window.NMManualPLSS.sectionAt(point);
    readout.replaceChildren();
    group("NAD 83 · Decimal degrees", [
      ["Latitude", point.lat.toFixed(7) + "°"], ["Longitude", point.lng.toFixed(7) + "°"]
    ]);
    group("NAD 83 · New Mexico State Plane, East Zone · US survey feet", [
      ["Easting", feet.format(easting)], ["Northing", feet.format(northing)]
    ]);
    if (!["Lea","Eddy"].includes(section?.county)) {
      group("CHECK · Only the reference East Zone projection is shown. Confirm the local zone before using survey feet.", []);
    }
    if (section) {
      const { ul, section: number, township, range, county } = section;
      const where = `Section ${number} · T${township} · R${range} · ${county} County`;
      if (ul) {
        group(`PLSS · Unit ${ul} · ${where}`, ["fnl", "fsl", "fel", "fwl"].map(key =>
          [key.toUpperCase(), section[key].toLocaleString("en-US") + " ft"]));
      } else {
        group(`PLSS · ${where}. CHECK · Unit and calls unavailable for this partial section.`, []);
      }
    } else {
      group("CHECK · Outside the mapped PLSS section coverage", []);
    }
    if (!pin.parentNode) {
      pane.append(pin, readout);
      map.on("zoom viewreset move", draw);
    }
    draw();
  }

  toggle.addEventListener("click", () => {
    const on = !nmCoordinateClick;
    nmCoordinateClick = on ? show : null;
    toggle.setAttribute("aria-pressed", String(on));
    stopHover();
    if (!on) {
      map.off("zoom viewreset move", draw);
      point = null;
      pin.remove();
      readout.remove();
      readout.replaceChildren();
    }
  });
})();
