/* Each view owns its local preferences, ordered formation keys and control groups.
 * Formation grids and source picks start off on first use. Old common keys
 * cannot identify the originating view, so they are neither read nor overwritten.
 *
 * Shape (v1):
 * Only explicit map actions select a formation or add to surfaces. Production filters are independent.
 * The PLSS overlay shades one active surface at a time.
 *
 *   formation       {key, name} | null     selected formation; key = merged catalog key ("0520"); key null = no catalog match
 *   surfaces        ["0406", ...]          surfaces switched on besides the selected formation
 *   overlay         {on, key, metric}      PLSS section overlay; key = formation it shades (null = first surface on);
 *                                          metric = "depth" | "pressure"
 *   points          bool                   explicit source-pick display in the contour viewer and workbench
 *   pointSize       0.6 - 3.5              multiplier, default 1
 *   pressureProfile bool                   pressure profile along a well / survey path
 *   ownership       {category: bool}       map2d only: surface-ownership switches; absent until one is changed (= all on)
 *   colorBands      8 | 0                  each view its own: 8 value bands (default) or smooth gradient
 *
 * set() merges, normalizes, does nothing when nothing changed (so listeners cannot loop), then persists and notifies.
 * With storage blocked the controls still work in memory.
 *
 * NMResetSettings(view) is the "Reset settings" button of each view: it clears that view's store and reloads the page.
 */
(function(global){
"use strict";
if (global.NMMapStates) return;
const SIZE_MIN = 0.6, SIZE_MAX = 3.5;

const keyOf = k => k == null || k === "" ? null : String(k);
function normalize(s){
  s = s && typeof s === "object" ? s : {};
  const f = s.formation && typeof s.formation === "object" ? { key: keyOf(s.formation.key), name: String(s.formation.name || "") } : null;
  const o = s.overlay && typeof s.overlay === "object" ? s.overlay : {};
  const size = Number(s.pointSize);
  return {
    v: 1,
    formation: f && (f.key || f.name) ? f : null,
    surfaces: [...new Set((Array.isArray(s.surfaces) ? s.surfaces : []).map(keyOf).filter(Boolean))],
    overlay: { on: o.on === true, key: keyOf(o.key), metric: o.metric === "pressure" ? "pressure" : "depth" },
    points: s.points === true,
    pointSize: Number.isFinite(size) && size > 0 ? Math.round(Math.max(SIZE_MIN, Math.min(SIZE_MAX, size)) * 10) / 10 : 1,
    pressureProfile: s.pressureProfile !== false
  };
}
// Only the 2D map has ownership switches, so only its store carries this field.
function ownershipOf(o){
  const e = o && typeof o === "object" ? Object.entries(o).filter(([, on]) => typeof on === "boolean") : [];
  return e.length ? { ownership: Object.fromEntries(e) } : {};
}
const activeKeys = s => [...new Set([s.formation?.key, ...s.surfaces].filter(Boolean))];
const record = v => v && typeof v === "object" && !Array.isArray(v) ? v : {};
function createState(view){
  const KEY = "nm_statewide_" + view + "_state_v1", EVENT = "nm-" + view + "-state-change";
  const own = s => ({ ...(view === "map2d" ? ownershipOf(s?.ownership) : {}), colorBands: s?.colorBands === 0 ? 0 : 8 });
  let saved = {};
  try {
    const raw = global.localStorage.getItem(KEY);
    if (raw) saved = record(JSON.parse(raw));
    // These two early preferences were explicitly scoped to the main map.
    if(view==="map2d"){
      if(saved.pointSize==null){
        const size=Number(global.localStorage.getItem("nm_statewide_map2d_point_size_scale_v1"));
        if(size>0)saved.pointSize=size;
      }
      if(saved.pressureProfile==null){
        const profile=global.localStorage.getItem("nm_statewide_map2d_pressure_profile_v1");
        if(profile==="0"||profile==="1")saved.pressureProfile=profile==="1";
      }
    }
  } catch (_) {}
  let state = { ...normalize(saved), ...own(saved) };
  const copy = () => JSON.parse(JSON.stringify(state));
  // Retain unknown fields from older documents. Control groups are independent
  // of the renderer subscription, so moving a panel never reloads a surface.
  const groups = record(saved.controls);
  const dirty = new Set(); // control groups this page has changed via save()
  let closed = false; // set by reset(): the saves of the closing page must not bring the old settings back
  function persist(){
    if (closed) return;
    try {
      // Re-read the stored document before writing. Every open copy of
      // this map (a second tab, or the Desktop package next to the
      // working copy) shares this one key, and writing this page's
      // load-time snapshot back wholesale silently erases the other
      // copy's control groups -- the pick lists "disappeared" and "did
      // not stick" because a camera-move save from either copy rewrote
      // the whole document. Groups this page never changed are adopted
      // from the stored document; groups it changed win their own group.
      let fresh = {};
      try { fresh = record(JSON.parse(global.localStorage.getItem(KEY) || "{}")); } catch (_) {}
      const freshGroups = record(fresh.controls);
      for (const name of Object.keys(freshGroups)) if (!dirty.has(name)) groups[name] = freshGroups[name];
      global.localStorage.setItem(KEY, JSON.stringify({ ...fresh, ...saved, ...state,
        overlay: { ...record(saved.overlay), ...state.overlay }, controls: groups }));
    } catch (_) {} // Unavailable storage must not disable the map.
  }
  const read = name => JSON.parse(JSON.stringify(record(groups[name])));
  function save(name, patch){
    const next = { ...record(groups[name]), ...record(patch) };
    const data = JSON.stringify(next);
    if (data === JSON.stringify(groups[name])) return;
    groups[name] = JSON.parse(data);
    dirty.add(name);
    persist();
  }

  // Replace the stored document with only the named fields of control groups ({group: [field]}) plus `seed` groups.
  // No other key is touched, apart from this view's own early keys. False when storage did not take it.
  function reset(keep, seed){
    try {
      const stored = record(record(JSON.parse(global.localStorage.getItem(KEY) || "{}")).controls), controls = { ...seed };
      for (const [name, fields] of Object.entries(keep || {})) {
        const from = record(dirty.has(name) ? groups[name] : stored[name] ?? groups[name]); // same rule as persist()
        for (const field of fields) if (from[field] !== undefined) controls[name] = { ...controls[name], [field]: from[field] };
      }
      const text = Object.keys(controls).length ? JSON.stringify({ v: 1, controls }) : null;
      if (text) global.localStorage.setItem(KEY, text); else global.localStorage.removeItem(KEY);
      if (global.localStorage.getItem(KEY) !== text) return false;
      closed = true;
      if (view === "map2d") for (const k of ["nm_statewide_map2d_point_size_scale_v1", "nm_statewide_map2d_pressure_profile_v1"]) global.localStorage.removeItem(k);
      return true;
    } catch (_) { return false; }
  }

  function commit(next, source){
    const changed = Object.keys(next).filter(k => JSON.stringify(next[k]) !== JSON.stringify(state[k]));
    if (!changed.length) return;
    state = next;
    persist();
    global.dispatchEvent(new CustomEvent(EVENT, { detail: { state: copy(), changed, source: source || null } }));
  }
  function set(patch, source){
    const p = patch || {};
    const next = { ...normalize({ ...state, ...p, overlay: { ...state.overlay, ...p.overlay } }), ...own({ ...state, ...p }) };
    const keys = activeKeys(next), prior = new Set(activeKeys(state));
    const added = keys.find(k => !prior.has(k));
    // Target the new surface without changing the user's overlay switch.
    // A previous request for source picks never opts a new formation into marker drawing.
    if (added) {
      next.overlay.key = added;
      next.points = false;
    } else if (!keys.length) {
      next.overlay.key = null;
      if (prior.size) next.overlay.on = false;
      next.points = false;
    } else if (!keys.includes(next.overlay.key) || (next.formation?.key && next.formation.key !== state.formation?.key)) {
      next.overlay.key = keys[0];
    }
    commit(next, source);
    return copy();
  }
  return Object.freeze({
    KEY, EVENT, SIZE_MIN, SIZE_MAX, get: copy, set, read, save, reset,
    subscribe(fn){ const h = e => fn(e.detail); global.addEventListener(EVENT, h); return () => global.removeEventListener(EVENT, h); },
    onKeys(){ return activeKeys(state); },
    // The formation a single-formation view opens with.
    primaryKey(){ return state.formation?.key || (state.overlay.on && state.surfaces.includes(state.overlay.key) && state.overlay.key) || state.surfaces[0] || null; }
  });
}

global.NMMapStates = Object.freeze({
  map2d: createState("map2d"),
  map3d: createState("map3d"),
  contour2d: createState("contour2d"),
  reference3d: createState("reference3d")
});

// The pick lists are contents, not settings: they stay. The seed makes the page come back in the view that was reset.
const RESET = {
  map2d: () => [{ wells: ["picked"], cases: ["picked"] }],
  map3d: () => [null, { display: { mode: global.NMMapStates.map3d.read("display").mode } }],
  contour2d: () => [null, { viewer: { open: true } }],
  reference3d: () => [null, { viewer: { open: true } }]
};
global.NMResetSettings = function(view, button){
  if (!global.NMMapStates[view].reset(...RESET[view]())) {
    if (button) button.textContent = "Not reset: browser storage is unavailable";
    return false;
  }
  // The browser refills form fields on reload. All of them are saved in the stores, so the stores alone decide.
  for (const n of document.querySelectorAll("input,select,textarea")) n.autocomplete = "off";
  // The history entry holds a copy of the 2D map's grid choices; a launch link (?view=, ?workbench=) would choose the view.
  const entry = { ...history.state }, url = new URL(location.href);
  if (view === "map2d") delete entry.newMexicoGridV1;
  url.searchParams.delete("view"); url.searchParams.delete("workbench");
  try { history.replaceState(entry, "", url.href === location.href ? undefined : url.href); }
  catch (_) { try { history.replaceState(entry, ""); } catch (_) {} }
  location.reload();
  return true;
};
})(window);
