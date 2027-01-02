/* CC build 2D extras (EXTEND-READOUT-TASK.md Parts 3, 11, 13). UI only — no data is modified.
 *  Part 3  PLSS labels layer (default ON): section numbers in the section grid (full T##S R##E Sec ## when zoomed in),
 *          T##S R##E township labels; own pane (z 420) above the grid fills (overlay pane 400) and below the well markers
 *          (pane 430); pointer-events none so clicks reach the cells and wells beneath.
 *  Part 13 Legend card ON the map: only layers currently ON; colors / labels / class breaks read from the layers' own
 *          definitions (production ramp + log scale used by styleGrid, OCD status colors, layer style colors, ownership
 *          category colors and the Part 12 category switches). Movable by its header, collapsible.
 */
(function(root){"use strict";
function mount(o){
 const {map,L,state}=o;
 const $=id=>document.getElementById(id);
 const st=document.createElement("style");st.textContent=
  ".nm-plss-label{pointer-events:none!important;white-space:nowrap;font:600 11px/1.1 system-ui,sans-serif;color:#2b3440;text-shadow:0 0 2px #fff,0 0 2px #fff,0 0 3px #fff;text-align:center}"+
  ".nm-plss-label.twp{font-size:13px;color:#7a1f1f;letter-spacing:.02em}.nm-plss-label.full{font-size:10.5px}"+
  "#map.nm-own-basemap{background:#f4f1ea}"+
  "#nm-legend-card{position:absolute;right:58px;top:10px;z-index:1000;width:250px;max-height:60vh;overflow:auto;background:#fff;border:1px solid #9fb3c2;border-radius:7px;box-shadow:0 3px 12px #17364a40;font:11.5px/1.35 system-ui,sans-serif;color:#1c2733}"+
  "#nm-legend-card .lg-head{display:flex;align-items:center;gap:6px;padding:4px 8px;background:#1f4a5e;color:#fff;border-radius:6px 6px 0 0;cursor:move;user-select:none;touch-action:none;font-weight:600}"+
  "#nm-legend-card .lg-head button{margin-left:auto;font-size:10.5px;cursor:pointer}#nm-legend-card.collapsed .lg-body{display:none}"+
  "#nm-legend-card .lg-body{padding:5px 8px 7px}#nm-legend-card .lg-layer{margin:4px 0 6px}#nm-legend-card .lg-title{font-weight:650;color:#3a4a55;margin-bottom:2px}"+
  "#nm-legend-card .lg-row{display:flex;align-items:center;gap:5px;margin:1px 0}#nm-legend-card .sw{display:inline-block;width:12px;height:12px;border:1px solid #0004;border-radius:2px;flex:0 0 12px}"+
  "#nm-legend-card .sw.line{height:0;border:0;border-top:2px solid;border-radius:0}#nm-legend-card .sw.dot{border-radius:50%}#nm-legend-card .lg-note{color:#6b7280;font-size:10.5px}";
 document.head.append(st);
 /* ---------------- Part 3: PLSS labels ---------------- */
 const pane=map.createPane("nmPlssLabels");pane.style.zIndex="420";pane.style.pointerEvents="none";
 const labels=L.layerGroup();const box=$("lyPlssLabels");
 const twpCent=new Map();
 for(const f of (window.nmTownshipGeometry?nmTownshipGeometry(window.NM_TOWNSHIPS):window.NM_TOWNSHIPS)?.features||[]){
  const k=f.properties?.key;if(!k||twpCent.has(k))continue;const rings=f.geometry.type==="Polygon"?f.geometry.coordinates:f.geometry.coordinates.flat();
  let x=0,y=0,n=0;for(const r of rings)for(const p of r){x+=p[0];y+=p[1];n++;}twpCent.set(k,[y/n,x/n]);
 }
 const SEC_Z=12,FULL_Z=14,TWP_Z_SEC=11,TWP_Z_TWP=9;
 // Reuse overlapping labels on a pan. A feature (not a potentially
 // repeated section key) identifies each source row. Keep native markers,
 // pixel rounding, stacking and the original section-then-township order.
 let shown=new Map(),lastMode,buckets;
 function nearby(b){
   const features=window.NM_SECTIONS?.features||[];
   if(!buckets){
     buckets=new Map();
     features.forEach(({properties:p},i)=>{
       const c=state.centroids[p.key];if(!c)return;
       const k=Math.floor(c[0]*4)*2000+Math.floor(c[1]*4);
       if(!buckets.has(k))buckets.set(k,[]);
       buckets.get(k).push(i);
     });
   }
   const list=[];
   for(let y=Math.floor(b.getSouth()*4);y<=Math.floor(b.getNorth()*4);y++)
    for(let x=Math.floor(b.getWest()*4);x<=Math.floor(b.getEast()*4);x++){
      const ids=buckets.get(y*2000+x);if(ids)list.push(...ids);
    }
   return list.sort((a,b)=>a-b).map(i=>features[i]);
 }
 function draw(){
  const z=map.getZoom(),grid=state.grid,full=z>=FULL_Z;
  const mode=grid+":"+(full?"full":z>=SEC_Z?"section":"township");
  if(!box?.checked||!map.hasLayer(labels)||mode!==lastMode){
   labels.clearLayers();shown.clear();lastMode=mode;
  }
  if(!box?.checked||!map.hasLayer(labels))return;
  const b=map.getBounds().pad(0.1),next=new Map();
  let nS=0,nT=0;
  function put(id,ll,key,txt,kind,cls,width){
   let m=shown.get(id);
   if(!m){
    const height=kind==="township"?16:14;
    const icon=L.divIcon({className:"nm-plss-label"+cls,html:"",iconSize:[width,height],iconAnchor:[width/2,height/2]});
    m=L.marker(ll,{pane:"nmPlssLabels",interactive:false,keyboard:false,icon}).on("add",ev=>{
     const e=ev.target.getElement();
     if(e){e.textContent=txt;e.dataset.plss=key;e.dataset.kind=kind;}
    });
    labels.addLayer(m);
   }
   next.set(id,m);
  }
  if(grid==="sections"&&z>=SEC_Z){
   for(const f of nearby(b)){
    const p=f.properties,c=state.centroids[p.key];if(!c||!b.contains(c))continue;
    put(f,c,p.key,full?p.twp+" Sec "+p.sec:String(p.sec),"section",full?" full":"",full?120:30);nS++;
   }
  }
  if((grid==="sections"&&z>=TWP_Z_SEC)||(grid==="townships"&&z>=TWP_Z_TWP)){
   for(const [k,c] of twpCent){if(!b.contains(c))continue;
    const ll=grid==="sections"&&z>=SEC_Z?[c[0]+0.012,c[1]]:c;
    put(k,ll,k,k,"township"," twp",110);nT++;
   }
  }
  for(const [id,m] of shown)if(!next.has(id))labels.removeLayer(m);
  shown=next;
  let cursor=pane.firstChild;
  for(const m of shown.values()){
   const node=m.getElement();
   if(node===cursor)cursor=cursor.nextSibling;
   else pane.insertBefore(node,cursor);
  }
  pane.dataset.sections=String(nS);pane.dataset.townships=String(nT);
 }
 function syncLabels(){if(box?.checked){if(!map.hasLayer(labels))labels.addTo(map);}else if(map.hasLayer(labels))map.removeLayer(labels);draw();}
 box?.addEventListener("change",syncLabels);
 map.on("moveend",draw);
 document.querySelectorAll('input[name="grid"]').forEach(r=>r.addEventListener("change",()=>setTimeout(draw,0)));
 syncLabels();
 /* ---------------- Part 13: legend ---------------- */
 const card=document.createElement("section");card.id="nm-legend-card";card.setAttribute("aria-label","Map legend");
 const head=document.createElement("div");head.className="lg-head";head.textContent="Legend";
 const tgl=document.createElement("button");tgl.type="button";tgl.textContent="Collapse";tgl.dataset.noDrag="";head.append(tgl);
 const body=document.createElement("div");body.className="lg-body";card.append(head,body);
 map.getContainer().append(card);
 L.DomEvent.disableClickPropagation(card);L.DomEvent.disableScrollPropagation(card);
 const prefs=root.NMMapStates.map2d;
 function collapse(on){card.classList.toggle("collapsed",on);tgl.textContent=on?"Expand":"Collapse";}
 collapse(prefs.read("legend").collapsed===true);
 tgl.onclick=()=>{const collapsed=!card.classList.contains("collapsed");collapse(collapsed);prefs.save("legend",{collapsed});};
 root.NMAutofitEUR?.makeFloating?.(card,head,{dock:false});
 const fmtB=v=>v>=100?Math.round(v).toLocaleString("en-US"):Number(v.toPrecision(3)).toLocaleString("en-US");
 function model(){
  const out=[];
  const CP=root.NMClickPanelUI;
  // surface ownership (categories currently drawn)
  const cats=CP?.ownershipVisibleCats?.()||[];
  if(cats.length)out.push({id:"ownership",title:"Surface ownership (BLM SMA)"+(CP.basemapMode()?" · basemap":""),entries:CP.CATS.filter(c=>cats.includes(c[0])).map(c=>({label:c[1],color:c[2],kind:"box"}))});
  // production cells: same scale + ramp as styleGrid
  if(o.gridOn()){
   for(const [i,s] of (state.gridScales||[]).entries()){
    const B=root.NMMap2DBands;
    let entries=[];
    if(s.range){
     const lo=Math.log1p(s.range[0]),hi=Math.log1p(s.range[1]),at=t=>fmtB(Math.expm1(lo+t*(hi-lo)));
     entries=B.on()?Array.from({length:B.COUNT},(_,j)=>({label:"≈ "+at(j/B.COUNT)+" – "+at((j+1)/B.COUNT),color:s.color(B.center(j)),kind:"box"})):
      [0,.25,.5,.75,1].map(t=>({label:"≈ "+at(t)+(t===0?" (min)":t===1?" (max)":""),color:s.color(t),kind:"box"}));
    }
    const breaks=entries.map(e=>e.label);
    entries.push({label:"Reported zero",color:NMProductionGrid.zero,kind:"box"},
      {label:"No reported value (clear)",color:NMProductionGrid.missing,kind:"box"});
    if(root.NMPlssOverlayUI?.status?.().polygons||$("lyFaces")?.checked&&o.nmIntegrated?.()?.surfaceLegend?.().length)entries.push({label:"No production shading in cells under a formation surface",color:"#fff",kind:"box"});
    const side=state.commodity==="both"?(i?"Right · ":"Left · "):"";
    out.push({id:i?"production-gas":"production",title:"Production cells · "+side+s.title+(s.range?" · log scale":""),entries,breaks});
   }
  }
  if(o.wellsOn()){
   const S=root.NMSublayers;
   const entries=Object.keys(S.inventory.status).filter(s=>S.choice("status",s))
     .map(s=>({label:s,color:o.statusColors[s]||"#b3541e",kind:"dot"}));
   if(S.inventory.type.Injection||S.inventory.type["Salt Water Disposal"])
    entries.push({label:"Black ring = injection / salt-water disposal",color:"#ffffff",kind:"dot",ring:true});
    if($("lyBottomHole")?.checked)entries.push({label:"◇ Bottom hole (footage-stated) + direction",color:o.symbols.lineColor,kind:"line"});
   if(entries.length)out.push({id:"wells",title:"OCD wells · status",entries});
  }
   if(state.layers.facilities&&map.hasLayer(state.layers.facilities))
    out.push({id:"facilities",title:"Facilities",entries:[{label:"OCD facility",color:o.symbols.facilityColor,kind:"dot"}]});
  const caseRows=[["leases","BLM leases"],["agreements","Agreements (units / CAs)"],["participating","Participating areas"],["row","Rights of way"],["minmat","Mineral materials"],["nonenergy","Non-energy leasables"],["acq","Acquisitions"],["lpe","LUA leases / permits / easements"],["mining","Mining claims"],["geothermal","Geothermal leases"],["locatable","Locatable plans"]];
  const caseEntries=[];
  for(const [slot,label] of caseRows){const l=o.caseLayer(slot);if(l&&map.hasLayer(l)){let c=l.options?.style?.color;if(!c)l.eachLayer(x=>{c=c||x.options?.color;});caseEntries.push({label,color:c||"#777",kind:"box"});}}
  map.eachLayer(l=>{if(l.feature?.properties?.ogrid!==undefined&&l.feature?.properties?.lessee!==undefined&&!caseEntries.some(e=>e.state))caseEntries.push({label:"State leases (NM SLO)",color:l.options.color,kind:"box",state:true});});
  if(caseEntries.length)out.push({id:"cases",title:"Leases & agreements",entries:caseEntries});
  const faces=document.querySelector(".nm-top-legend:not([hidden])");
  // CC overhaul: the PLSS overlay replaces the faces fill while it is drawn, so only its own ramp is listed.
  const ov=window.NMPlssOverlayUI?.status?.();
  if(ov?.on&&ov.stats&&ov.polygons)out.push({id:"plssOverlay",title:"PLSS overlay · "+ov.stats.name+(ov.stats.metric==="pressure"?" · pressure, source estimate, never measured":" · depth")+(ov.stats.isReference?"":" (includes reported tops, not reference-grade)"),entries:[{label:Math.round(ov.stats.lo).toLocaleString("en-US")+" → "+(ov.stats.bands?Math.round((ov.stats.lo+ov.stats.hi)/2).toLocaleString("en-US")+" → ":"")+Math.round(ov.stats.hi).toLocaleString("en-US")+" "+ov.stats.unit,gradient:ov.gradient,kind:"band"}]});
  else if(faces&&$("lyFaces")?.checked&&document.querySelector(".nm-top-support-canvas")){
   const ft=v=>Math.round(v).toLocaleString("en-US");
   const entries=o.nmIntegrated().surfaceLegend().map(r=>({label:r.name+(r.onTop?" (on top)":"")+" · "+(r.banded?[r.lo,r.mid,r.hi]:[r.lo,r.hi]).map(ft).join(" → ")+" ft",gradient:r.gradient,kind:"band"}));
   out.push({id:"faces",title:"Formation surfaces · depth",entries});
  }
  // Formation points: the shared merged point set.
  const gp=root.NMGeoPointsUI?.status?.();
  if(gp?.on)out.push({id:"geoPoints",title:"Formation points · dark outline for Reference, white for reported",entries:gp.keys.map(k=>({
    label:(root.NMReferenceMapping.getByKey(k)?.name||k)+" ["+k+"]",color:root.NMFormationColors.get(k).hex,kind:"dot"}))});
  if($("lyCounty")?.checked&&state.layers.counties&&map.hasLayer(state.layers.counties))out.push({id:"county",title:"Boundaries",entries:[{label:"County boundary",color:"#444",kind:"line"}]});
  return out;
 }
 function renderLegend(){
  const m=model();body.replaceChildren();card.dataset.layers=m.map(x=>x.id).join(",");
  if(!m.length){const n=document.createElement("div");n.className="lg-note";n.textContent="No legend layers are on.";body.append(n);}
  for(const layer of m){
   const blk=document.createElement("div");blk.className="lg-layer";blk.dataset.layer=layer.id;if(layer.breaks)blk.dataset.breaks=JSON.stringify(layer.breaks);
   const t=document.createElement("div");t.className="lg-title";t.textContent=layer.title;blk.append(t);
   for(const e of layer.entries){const r=document.createElement("div");r.className="lg-row";const sw=document.createElement("span");
    sw.className="sw"+(e.kind==="line"?" line":e.kind==="dot"?" dot":"");
    if(e.kind==="line")sw.style.borderTopColor=e.color;else if(e.kind==="band"){sw.style.width="60px";sw.style.flex="0 0 60px";sw.style.backgroundImage=e.gradient;}else sw.style.background=e.color;
    if(e.ring){sw.style.border="2px solid #111";}
    const lab=document.createElement("span");lab.textContent=e.label;r.append(sw,lab);blk.append(r);}
   body.append(blk);
  }
 }
 let t=null;const later=()=>{clearTimeout(t);t=setTimeout(renderLegend,60);};
 map.on("layeradd layerremove baselayerchange",later);
 root.NMClickPanelUI?.onOwnership?.(later);
 root.NMSublayers?.watch?.(later);
 root.addEventListener("nm-ocd-inventory",renderLegend);
 for(const id of ["metric","formation","fCounty","lyFaces","lyProduction","lyCounty"])$(id)?.addEventListener("change",later);
 document.querySelectorAll('input[name="grid"]').forEach(r=>r.addEventListener("change",later));
 new MutationObserver(later).observe(document.body,{attributes:true,attributeFilter:["class"]});
 renderLegend();
 return {drawLabels:draw,renderLegend,legendModel:model};
}
root.NMMapExtrasModule={mount};
})(globalThis);
