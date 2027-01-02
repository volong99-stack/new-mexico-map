/* Query the same BLM services as mapfresh, without changing any packaged
 * collection or adding live records to the New Mexico holding screen. */
window.NMNationalCases = (() => {
  "use strict";
  const products = new Map([
    ["leases","Leases"], ["agreements","Agreements"], ["participating","Participating_Areas"]
  ]);
  const fields = "OBJECTID,CSE_NR,CSE_NAME,BLM_PROD,CSE_TYPE_NR,CSE_DISP,EFF_DT,EXP_DT,RCRD_ACRS,FRMTN,PRDCNG,LEG_CSE_NR,GEO_STATE";
  const base = "https://nlsdbpubgis.blm.gov/arcgishub/rest/services/HUB/BLM_Natl_MLRS_Oil_and_Gas_";
  const endpoint = slot => base + products.get(slot) + "/FeatureServer/0/query?";
  const serial = s => /^[A-Z]{2,4}[0-9]{8,10}$/.test(s);
  const views = new Map(), localKeys = new WeakMap();
  let revision=0;
  const note = document.createElement("small");
  note.id = "nmNationalCoverage";
  note.className = "muted";
  $("nmCasePick").before(note);

  function checked(test) {
    if (!test) throw Error("BLM returned incomplete or inconsistent records.");
  }
  function day(n) {
    if (n == null) return null;
    checked(Number.isFinite(n));
    return new Date(n).toISOString().slice(0,10);
  }
  function located(g) {
    if (!g) return false;
    const polygons = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    return Array.isArray(polygons) && polygons.length && polygons.every(poly =>
      Array.isArray(poly) && poly.length && poly.every(ring =>
        Array.isArray(ring) && ring.length >= 4 && ring.every(pt =>
          Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]) &&
          Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90) &&
        ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] &&
        ring.some(([x,y],i) => i && (x-ring[0][0])*(ring[i-1][1]-ring[0][1]) !==
          (y-ring[0][1])*(ring[i-1][0]-ring[0][0]))));
  }
  function convert(f, target) {
    const p = f.properties;
    checked(f.type === "Feature" && p && Number.isSafeInteger(p.OBJECTID) &&
      fields.split(",").every(key => Object.hasOwn(p,key)) &&
      typeof p.CSE_NR === "string" && /^[A-Z0-9-]{3,30}$/.test(p.CSE_NR) &&
      (!target || p.CSE_NR === target) && typeof p.CSE_DISP === "string" &&
      (p.RCRD_ACRS == null || (Number.isFinite(p.RCRD_ACRS) && p.RCRD_ACRS >= 0)));
    for (const v of Object.values(p))
      checked(v == null || Number.isFinite(v) || (typeof v === "string" && !/[<>]/.test(v)));
    // Neither an SRP land description nor a PLSS key locates a case. In
    // particular, never infer a polygon from an earlier or later survey.
    const geometry = located(f.geometry) ? f.geometry : null;
    const properties = {nr:p.CSE_NR, name:p.CSE_NAME || "", prod:p.BLM_PROD,
      type:p.CSE_TYPE_NR, disp:p.CSE_DISP, eff:day(p.EFF_DT), exp:day(p.EXP_DT),
      acres:p.RCRD_ACRS, frmtn:p.FRMTN, prdcng:p.PRDCNG, state:p.GEO_STATE,
      legacy:p.LEG_CSE_NR, objectId:p.OBJECTID, source:"BLM MLRS national service",
      location:geometry ? "Located · BLM polygon" : "Record only · no verified polygon"};
    return {type:"Feature",properties,geometry};
  }
  async function query(slot, target, bounds, signal) {
    checked(products.has(slot) && (target ? serial(target) : !!bounds));
    const params = new URLSearchParams({f:"geojson", outSR:4326, geometryPrecision:5,
      outFields:fields, returnGeometry:true, where:target ? "CSE_NR='"+target+"'" : "1=1",
      resultRecordCount:target ? 32 : 500});
    if (!target) {
      checked(bounds.getEast()-bounds.getWest() <= 2 && bounds.getNorth()-bounds.getSouth() <= 2);
      params.set("geometry", bounds.toBBoxString());
      params.set("geometryType","esriGeometryEnvelope");
      params.set("inSR","4326");
      params.set("spatialRel","esriSpatialRelIntersects");
    }
    const timeout = AbortSignal.timeout(20000);
    const response = await fetch(endpoint(slot) + params,
      {credentials:"omit",cache:"no-store",signal:signal ? AbortSignal.any([timeout,signal]) : timeout});
    checked(response.ok);
    const fc = await response.json();
    checked(fc.type === "FeatureCollection" && Array.isArray(fc.features) && !fc.error);
    if (fc.exceededTransferLimit || fc.properties?.exceededTransferLimit ||
        fc.features.length >= Number(params.get("resultRecordCount")))
      throw Error("BLM result limit reached. Zoom in or search by exact serial.");
    const rows = fc.features.map(f => convert(f,target));
    checked(new Set(rows.map(f=>f.properties.objectId)).size === rows.length);
    return rows;
  }
  function message(slot) { return views.get(slot)?.message || ""; }
  function announce() {
    note.textContent = [...views].filter(([slot])=>nmCaseOn(slot)).map(([slot,v]) =>
      products.get(slot).replace("_"," ") + " · " + v.message).join("  ");
    note.hidden = !note.textContent;
  }
  function clear(slot) {
    const old = views.get(slot);
    if (!old) return;
    old.controller.abort();
    for (const layer of old.layers) old.group.removeLayer(layer);
    views.delete(slot);
    ++revision;
  }
  async function refresh(slot) {
    if (!products.has(slot)) return;
    clear(slot);
    const group=state.layers[slot], bounds=map.getBounds();
    if (!nmCaseOn(slot) || !group || !map.hasLayer(group) ||
        L.latLngBounds([32.02,-109.02],[36.98,-103.05]).contains(bounds)) {
      announce();
      return;
    }
    const v={group, layers:[], controller:new AbortController(), message:"Checking BLM coverage…"};
    views.set(slot,v);
    if (map.getZoom()<11 || bounds.getEast()-bounds.getWest()>2 || bounds.getNorth()-bounds.getSouth()>2) {
      v.message="NM package only at this scale. Zoom in for national coverage or search a full serial.";
      announce();
      return;
    }
    announce();
    try {
      const rows=await query(slot,null,bounds,v.controller.signal);
      if (views.get(slot)!==v || !nmCaseOn(slot) || !map.hasLayer(group)) return;
      const fc=nmCaseSources.get(slot)();
      if (!localKeys.has(fc)) localKeys.set(fc,new Set(fc.features.map(f=>f.properties.nr)));
      const extra=rows.filter(f=>!localKeys.get(fc).has(f.properties.nr));
      const capture=e=>v.layers.push(e.layer);
      group.on("layeradd",capture);
      try {
        for (const f of extra) if (f.geometry) group.addData(f);
      } finally { group.off("layeradd",capture); }
      v.data={type:"FeatureCollection",features:v.layers.map(l=>l.feature)};
      ++revision;
      const missing=extra.filter(f=>!f.geometry).length;
      v.message="National MLRS · "+v.layers.length+" additional mapped here."+
        (missing?" "+missing+" record only.":"");
      window.NMLeasePickUI?.syncLive?.();
      queueLayerRefresh();
    } catch (e) {
      if (views.get(slot)!==v) return;
      for (const layer of v.layers) group.removeLayer(layer);
      v.layers=[];
      v.message="National coverage unavailable. NM package retained. "+
        (e.message.includes("result limit")?e.message:"Try a full serial or retry online.");
    }
    announce();
    window.NMClickPanelUI?.refresh();
  }
  let timer;
  function schedule() {
    clearTimeout(timer);
    timer=setTimeout(()=>{for (const slot of products.keys()) refresh(slot);},180);
  }
  map.on("moveend",schedule);
  schedule();
  // File mirrors without the native checker can still compare real ID sets.
  // These are three NM-only ID requests, with no national feature download.
  async function census(slot) {
    checked(products.has(slot));
    const params=new URLSearchParams({where:"GEO_STATE LIKE '%NM%'",returnIdsOnly:true,f:"json"});
    const r=await fetch(endpoint(slot)+params,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(15000)});
    checked(r.ok);
    const {objectIds:ids,exceededTransferLimit}=await r.json();
    checked(!exceededTransferLimit && Array.isArray(ids) && ids.length &&
      ids.every(Number.isSafeInteger) && new Set(ids).size===ids.length);
    const raw=new TextEncoder().encode(JSON.stringify(ids.sort((a,b)=>a-b))+"\n");
    const digest=await crypto.subtle.digest("SHA-256",raw);
    const idsSha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    return {count:ids.length,idsSha256};
  }
  return {supports:slot=>products.has(slot),serial,refresh,message,census,revision:()=>revision,
    data:slot=>views.get(slot)?.data, lookup:(slot,nr)=>query(slot,nr)};
})();
