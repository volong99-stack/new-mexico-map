/* Lease & agreement search with a pick list, main 2D map only (CC-LEASEPICK-BRIEF2.md).
 *  - One search box over every BLM case category of the map plus the NM SLO state leases.
 *  - Reads the same data files and globals as the map layers. Files load on the first search
 *    (or, for a saved list, only the categories on that list). No layer is switched on or off.
 *  - The points rule: a category that is off (its checkbox, or the "Show BLM cases" switch above it) is not
 *    searched, not selected and not drawn, picked outlines included. The saved list is not affected.
 *  - "My leases & agreements" is saved with the 2D map's own state (nm_statewide_map2d_state_v1,
 *    control group "cases"). Only identifiers are stored: slot, serial, a small fingerprint (acres
 *    and rounded bounds) and, when several records share one serial, the position in the file.
 *    Records are read again from the data files on load and matched by fingerprint, then position.
 *  - The list's Open / Close choice is saved with it. Only that button opens or closes the list.
 *  - Features identical in properties and geometry are one case: one row, one list entry.
 *  - A click opens the record through the map's own openCase call and, while its category is on, outlines its
 *    polygon until another record opens, the map is clicked, the point panel closes, or Esc is pressed.
 *  - A row of the saved list also opens the map's click panel at a point inside the polygon.
 */
(()=>{"use strict";
const PAGE=40,MIN_CHARS=2,MAX_ZOOM=14;
const NO_POLYGON="No polygon on file — nothing to zoom to";
const el=(tag,cls,text,parent)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);if(parent)parent.append(n);return n;};
const fmtN=x=>Number(x).toLocaleString("en-US",{maximumFractionDigits:2});
// Hyphens and whitespace are dropped from the query and from the stored value alike.
const norm=v=>String(v??"").trim().toLowerCase().replace(/[-\s]/g,"");
// Consolidated lessee name, plus the recorded name when it differs (operator-links.js).
function opNote(cons,rec){return (rec&&rec!==cons)?cons+" (recorded as "+rec+")":cons;}
const keyOf=(slot,nr,n)=>slot+"|"+nr+(n>1?"|"+n:"");
const hasPolygon=f=>{const g=f?.geometry,polys=g?.type==="Polygon"?[g.coordinates]:g?.type==="MultiPolygon"?g.coordinates:null;return !!polys?.some(p=>p?.[0]?.length);};
const acresText=x=>{const a=fmtN(x);return a+(a==="1"?" acre":" acres");};
const sameFeature=(a,b)=>JSON.stringify([a.properties,a.geometry])===JSON.stringify([b.properties,b.geometry]);
// [west, south, east, north] of a record with a polygon.
function boxOf(e){
 let w=Infinity,s=Infinity,r=-Infinity,t=-Infinity;
 const g=e.feature.geometry;
 for(const p of g.type==="Polygon"?[g.coordinates]:g.coordinates)for(const [x,y] of p?.[0]||[]){if(x<w)w=x;if(x>r)r=x;if(y<s)s=y;if(y>t)t=y;}
 return [w,s,r,t];
}
// [lat, lng] inside the polygon: the bounds center when it is inside, else the middle of the widest
// stretch at the mid-height of one of its parts (the center can lie outside, or in a hole).
function insideOf(e){
 const [w,s,r,t]=boxOf(e),g=e.feature.geometry,x=(w+r)/2,y=(s+t)/2;
 const spans=(poly,at)=>{const xs=[];
  for(const ring of poly)for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>at)!==(b[1]>at))xs.push((b[0]-a[0])*(at-a[1])/(b[1]-a[1])+a[0]);}
  xs.sort((a,b)=>a-b);const out=[];for(let i=0;i+1<xs.length;i+=2)out.push([xs[i],xs[i+1]]);return out;};
 const polys=(g.type==="Polygon"?[g.coordinates]:g.coordinates).filter(p=>p?.[0]?.length);
 if(polys.some(p=>spans(p,y).some(([a,b])=>x>a&&x<b)))return [y,x];
 let best=null,width=0;
 for(const p of polys){
  const ys=p[0].map(q=>q[1]),at=(ys.reduce((a,b)=>Math.min(a,b))+ys.reduce((a,b)=>Math.max(a,b)))/2;
  for(const [a,b] of spans(p,at))if(b-a>width){width=b-a;best=[at,(a+b)/2];}
 }
 return best||[y,x];
}
// "acres|west,south,east,north": tells records that share a serial apart whatever their file order.
function fingerprint(e){
 return (e.acres==null?"":Number(e.acres).toFixed(2))+"|"+(e.polygon?boxOf(e).map(v=>v.toFixed(4)).join(","):"");
}
function css(){
 if(document.getElementById("nm-case-pick-style"))return;
 const s=el("style");s.id="nm-case-pick-style";s.textContent=
 "#nmCaseResults{max-height:300px;overflow-y:auto;margin-top:6px}"+
 "#nmCaseList{max-height:220px;overflow-y:auto;margin:4px 0 8px}"+
 ".nm-case-row{display:grid;grid-template-columns:minmax(0,1fr) 62px;gap:4px;align-items:stretch;margin-bottom:5px}"+
 "#nmCaseList .nm-case-row{grid-template-columns:minmax(0,1fr) 30px}"+
 ".nm-case-row .res{display:block;width:100%;margin:0;text-align:left;font-family:inherit;color:#172f37;overflow-wrap:anywhere}"+
 ".nm-case-row .res .muted{display:block}.nm-case-row .nm-case-nopoly{color:#7a4e1c}"+
 ".nm-case-x{font-size:15px;line-height:1}.nm-case-x:hover{color:#9a2626}"+
 "#nmMyCases{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:6px 0 4px;font-size:13px}"+
 "#nmMyCases button:disabled{opacity:.55;cursor:default}"+
 "#nmCaseAddAll,#nmCaseRemoveAll{margin:2px 6px 6px 0}#nmCaseAddAll:disabled,#nmCaseRemoveAll:disabled{opacity:.55;cursor:default}";
 document.head.append(s);
}
/* api: host, map, L, prefs (2D state store), slots [[slot,label]], loadCases(slot) -> FeatureCollection,
   loadStateLeases() -> FeatureCollection, open(slot, feature) = the map's own case-record call,
   download(rows, filename) = the map's own CSV export,
   layerOn(slot) -> is the category on (optional; without it every category counts as on),
   openPanel(latlng) = the map's own click panel at that point (optional). */
function mount(api){
 const {host,map,L,prefs}=api,layerOn=api.layerOn||(()=>true);
 const visible=e=>layerOn(e.slot);
 css();
 const sources=new Map([...api.slots.map(([slot,label])=>[slot,{slot,label,load:()=>api.loadCases(slot)}]),
  ["stateLease",{slot:"stateLease",label:"State lease",load:api.loadStateLeases}]]);
 const byKey=new Map(); // every indexed record; the key of a collapsed duplicate leads to the record kept
 const national=window.NMNationalCases;
 // Exact searches and saved IDs only. A viewport never becomes a statewide
 // name index, and live records never enter the packaged holding engine.
 async function lookup(src,nr){
  if(!national?.supports(src.slot)||!national.serial(nr)||!layerOn(src.slot)||
     !src.entries||byKey.has(keyOf(src.slot,nr,1)))return;
  const found=await national.lookup(src.slot,nr);
  if(!layerOn(src.slot)||byKey.has(keyOf(src.slot,nr,1)))return;
  found.forEach((feature,i)=>{
   const p=feature.properties,n=i+1,key=keyOf(src.slot,nr,n);
   const entry={slot:src.slot,label:src.label,nr,n,key,feature,name:p.name,recorded:"",
    polygon:hasPolygon(feature),disp:p.disp,acres:p.acres,qNr:norm(nr),qName:"",
    rec:n,of:found.length,live:true};
   byKey.set(key,entry);
   src.entries.push(entry);
  });
 }
 let showOnly=false,selLayer=null; // "Show only my list": selection-only map display for this pick list
 let limited=false;               // true while that display is in effect, even with every picked category off
 let rendering=false;              // true while renderSelection itself adds and removes layers
 const suppressed=new Set();       // case layers whose other records are blanked, on the map or switched off since

 // ---------- index ----------
 function ensure(src){
  return src.ready??=(async()=>{
   const fc=await src.load();
   if(!Array.isArray(fc?.features))throw Error("no features in the data file");
   const seen=new Map(),state=src.slot==="stateLease",entries=[]; // seen: serial -> {n: features read, kept: distinct records}
   for(const feature of fc.features){
    const p=feature.properties||{},nr=String((state?p.id:p.nr)??"").trim(),name=String((state?p.lessee:p.name)??"").trim(),
     recorded=state?String(p.lesseeRecorded??"").trim():"";
    let same=seen.get(nr);if(!same)seen.set(nr,same={n:0,kept:[]});
    const n=++same.n,key=keyOf(src.slot,nr,n),twin=same.kept.find(k=>sameFeature(k.feature,feature));
    if(twin){byKey.set(key,twin);continue;} // n still counts every feature, so positions saved earlier stay valid
    const e={slot:src.slot,label:src.label,nr,n,name,recorded,disp:state?p.status:p.disp,acres:p.acres,feature,
     polygon:hasPolygon(feature),key,qNr:norm(nr),qName:norm(name+(recorded&&recorded!==name?" | "+recorded:"")),rec:same.kept.length+1};
    same.kept.push(e);entries.push(e);byKey.set(key,e);
   }
   for(const e of entries)e.of=seen.get(e.nr).kept.length;
   src.features=new Set(fc.features); // the same objects the map layers draw, collapsed duplicates included
   src.entries=entries;src.error=false;
   relink(src);
  })().catch(e=>{src.ready=null;src.error=true;throw e;});
 }

 // ---------- markup ----------
 el("h3",null,"Lease & agreement search",host);
 const wrap=el("div","nm-search-wrap",null,host),input=el("input",null,null,wrap);
 input.type="text";input.id="nmCaseSearch";input.autocomplete="off";input.placeholder="Serial number or case name";
 input.setAttribute("aria-label","Search leases, agreements and other cases by serial number or name");
 input.setAttribute("aria-controls","nmCaseResults");
 const clear=el("button","nm-search-clear","×",wrap);clear.type="button";clear.hidden=true;clear.setAttribute("aria-label","Clear lease and agreement search");
 const status=el("div","muted",null,host);status.setAttribute("role","status");
 const addAll=el("button","nm-pick","Add all",host);addAll.type="button";addAll.id="nmCaseAddAll";addAll.disabled=true;
 addAll.title="Add every record matching this search to my leases and agreements, including those beyond the rows listed";
 const removeAll=el("button","nm-pick","Remove all matching",host);removeAll.type="button";removeAll.id="nmCaseRemoveAll";removeAll.disabled=true;
 removeAll.title="Remove every record matching this search from my leases and agreements. Records that do not match stay on the list";
 const results=el("div",null,null,host);results.id="nmCaseResults";
 const head=el("div",null,null,host);head.id="nmMyCases";head.setAttribute("role","group");head.setAttribute("aria-label","My leases and agreements");
 const count=el("strong",null,null,head);count.setAttribute("role","status");
 const toggleList=el("button","nm-pick",null,head);toggleList.type="button";toggleList.id="nmCaseToggle";toggleList.setAttribute("aria-controls","nmCaseList");
 const exportList=el("button","nm-pick","Export",head);exportList.type="button";exportList.id="nmCaseExport";exportList.title="Download this list as CSV";
 const clearList=el("button","nm-pick","Clear list",head);clearList.type="button";
 const showOnlyLab=el("label",null,null,head);showOnlyLab.title="Show only the records on this list: their outlines are drawn, the map fits to them, and the case layers draw nothing else. The list itself is kept either way";
 const showOnlyBox=el("input",null,null,showOnlyLab);showOnlyBox.type="checkbox";showOnlyBox.id="nmCaseShowOnly";
 showOnlyLab.append(" Show only my list");
 showOnlyBox.onchange=()=>{showOnly=showOnlyBox.checked;save();renderSelection(true);};
 const list=el("div",null,null,host);list.id="nmCaseList";

 // ---------- highlight, zoom, record ----------
 let outline=null,outlined=null; // outlined: the record opened last. Its outline is drawn only while its category is on
 function paintOutline(){
  const on=!!outlined&&visible(outlined);
  if(!on)outlined=null;
  if(outline&&!on){map.removeLayer(outline);outline=null;}
  if(on&&!outline)outline=shapeOf(outlined).addTo(map);
 }
 function clearHighlight(){
  outlined=null;
  if(outline){map.removeLayer(outline);outline=null;}
 }
 // Same outline as the click panel's own highlight. Its pane passes clicks through.
 const shapeOf=e=>L.geoJSON(e.feature,{pane:"nmClickPin",interactive:false,style:{color:"#c2410c",weight:3,dashArray:"6 4",fill:true,fillColor:"#f97316",fillOpacity:.08}});
 function openEntry(e,withPanel){
  if(!visible(e))return;
  api.open(e.slot,e.feature); // beginDetail() inside this call clears the previous outline
  if(!e.polygon)return;
  const bounds=shapeOf(e).getBounds();
  if(!bounds.isValid())return;
  outlined=e;paintOutline();
  // The panel reads the pixel position of its point, so the map must not still be moving.
  map.fitBounds(bounds,{maxZoom:MAX_ZOOM,...(withPanel?{animate:false}:{})});
  if(withPanel)api.openPanel?.(L.latLng(insideOf(e)));
 }
 map.on("click",clearHighlight);
 // A case layer switched on mid-selection. Leaflet also fires this for every single shape and
 // marker added, the outlines below included, so anything but a whole case layer is ignored.
 map.on("layeradd",e=>{if(!rendering&&showOnly&&picked.size&&isCaseLayer(e.layer))renderSelection(false);});
 map.on("layerremove",e=>{
  const g=e.layer;
  if(suppressed.delete(g)&&g.resetStyle)g.eachLayer(s=>g.resetStyle(s));
 });
 map.on("moveend zoomend",reassertSuppression);
 document.addEventListener("keydown",e=>{if(e.key==="Escape")clearHighlight();});
 const pointPanel=document.getElementById("mcp-panel");
 if(pointPanel)new MutationObserver(()=>{if(pointPanel.hidden)clearHighlight();}).observe(pointPanel,{attributes:true,attributeFilter:["hidden"]});

 // ---------- rows ----------
 function recordButton(e,parent,withPanel=false){
  const b=el("button","res",null,parent);b.type="button";
  el("b",null,e.label+" · "+(e.nr||"no serial number"),b);
  if(e.live)el("span","muted","National MLRS · "+e.feature.properties.location,b);
  el("span","muted",e.name?(e.slot==="stateLease"?"Lessee: ":"")+opNote(e.name,e.recorded):"No name on file",b);
  el("span","muted",[e.disp||"No disposition on file",e.acres==null?"Acres not on file":acresText(e.acres),
   e.of>1?"record "+e.rec+" of "+e.of+" with this serial":null].filter(Boolean).join(" · "),b);
  if(!e.polygon)el("span","muted nm-case-nopoly",NO_POLYGON,b);
  if(!visible(e)){
   b.disabled=true; b.title="Turn on this category in the map layers to open this saved record.";
   el("span","muted","Hidden by layer switches",b);
  }
  b.onclick=()=>openEntry(e,withPanel);
  return b;
 }

 // ---------- selected list ----------
 const picked=new Map(); // key -> {slot, nr, n, fp}; fp is absent on entries saved before fingerprints
 for(const x of [].concat(prefs.read("cases").picked||[])){
  if(!x||!sources.has(x.slot)||typeof x.nr!=="string")continue;
  const n=Number.isInteger(x.n)&&x.n>1?x.n:1;
  picked.set(keyOf(x.slot,x.nr,n),{slot:x.slot,nr:x.nr,n,fp:typeof x.fp==="string"?x.fp:undefined});
 }
 showOnly=prefs.read("cases").showOnly===true;showOnlyBox.checked=showOnly;
 let listOpen=prefs.read("cases").listOpen; // undefined until the Open / Close button is used: the list is then open
 function paintOpen(){
  const open=listOpen!==false;
  list.hidden=!open;toggleList.textContent=open?"Close":"Open";
  toggleList.setAttribute("aria-label",(open?"Close":"Open")+" the list of my leases and agreements");
  toggleList.setAttribute("aria-expanded",String(open));
 }
 toggleList.onclick=()=>{listOpen=listOpen===false;save();paintOpen();};
 function save(){prefs.save("cases",{picked:[...picked.values()].map(({slot,nr,n,fp})=>({slot,nr,...(n>1?{n}:{}),...(fp?{fp}:{})})),showOnly,listOpen});}
 function findRecord(src,id){
  const hits=id.fp?src.entries.filter(e=>e.nr===id.nr&&fingerprint(e)===id.fp):[];
  return hits.find(e=>e.n===id.n)||hits[0]||byKey.get(keyOf(id.slot,id.nr,id.n));
 }
 // Once a category is indexed, its saved entries move to the key of the record they resolve to.
 // Two entries for one case merge, and entries saved without a fingerprint get one.
 function relink(src){
  const saved=[...picked];picked.clear();
  for(const [key,id] of saved){
   const e=id.slot===src.slot?findRecord(src,id):null;
   if(!e)picked.set(key,id);
   else picked.set(e.key,{slot:e.slot,nr:e.nr,n:e.n,fp:!id.fp||picked.has(e.key)?fingerprint(e):id.fp});
  }
  save(); // writes only when something changed
  renderList(); // the rows' own buttons hold keys, so they are redrawn with the new ones
 }
 function paintPick(b){
  const on=picked.has(b.dataset.casePick);
  b.textContent=on?"Remove":"Add";b.classList.toggle("is-picked",on);
  b.setAttribute("aria-label",(on?"Remove ":"Add ")+b.dataset.caseName+(on?" from":" to")+" my leases and agreements");
 }
 function pickedChanged(){save();renderList();for(const b of results.querySelectorAll("button[data-case-pick]"))paintPick(b);paintAddAll();renderSelection(true);}
 function paintAddAll(){
  const total=currentHits.length,left=currentHits.reduce((n,e)=>n+(picked.has(e.key)?0:1),0);
  addAll.disabled=searchLoading||!total||!left;
  addAll.textContent="Add all"+(total?" ("+fmtN(left)+(left<total?" new of "+fmtN(total):"")+")":"");
  const listed=total-left;
  removeAll.disabled=searchLoading||!listed;
  removeAll.textContent="Remove all matching"+(listed?" ("+fmtN(listed)+")":"");
 }
 function addEntries(entries){
  const added=[];
  for(const e of entries){if(!visible(e)||picked.has(e.key))continue;picked.set(e.key,{slot:e.slot,nr:e.nr,n:e.n,fp:fingerprint(e)});added.push(e);}
  if(!added.length){paintAddAll();return;}
  showOnly=true; // Adding turns "Show only my list" on: the map refreshes to the selection.
  pickedChanged();
 }
 addAll.onclick=()=>addEntries(currentHits);
 // The map's "Select area" rectangle: records of the categories that are on whose bounds center lies in it.
 // Records without a polygon have no location and are skipped.
 async function selectInBounds(bounds){
  const hits=[],failed=[];
  for(const src of sources.values()){
   if(!layerOn(src.slot))continue;
   try{await ensure(src);}catch{failed.push(src.label);continue;}
   for(const e of src.entries){
    if(!e.polygon)continue;
    const [w,s,r,t]=boxOf(e);
    if(bounds.contains([(s+t)/2,(w+r)/2]))hits.push(e);
   }
  }
  const found=hits.filter(visible); // a layer may have been switched off while files loaded
  addEntries(found);
  return {found:found.length,failed};
 }
 // The inverse of Add all: only records matching the current search leave the list.
 removeAll.onclick=()=>{
  let removed=0;
  for(const e of currentHits)if(picked.delete(e.key))removed++;
  if(removed)pickedChanged();else paintAddAll();
 };
 // ---------- "Show only my list" display ----------
 // While the toggle is on and the list is non-empty, the picked records are
 // what the map shows: their dashed outlines are drawn, the map fits to
 // them, and the general case layers draw nothing else. The toggle never
 // touches the list itself; only Clear list empties it. Picks of a category that is off are not
 // outlined; they come back when it is switched on again.
 function paintShowOnly(){showOnlyBox.checked=showOnly;showOnlyBox.disabled=!picked.size;}
 function pickedFeatures(onlyOn){
  const feats=[];
  for(const key of picked.keys()){const e=byKey.get(key);if(e&&e.polygon&&(!onlyOn||visible(e)))feats.push(e.feature);}
  return feats;
 }
 // A case layer is recognised by its features: they are the very objects of the data files indexed
 // here. A category not indexed yet is known by the map's own registry, or by the state-lease file.
 function isCaseLayer(l){
  if(!l||l===selLayer||l===outline||typeof l.eachLayer!=="function"||l.options?.pane==="nmClickPin")return false;
  let feature=null;
  for(const s of l.getLayers())if(s.feature){feature=s.feature;break;}
  if(!feature)return false;
  for(const src of sources.values())if(src.features?.has(feature))return true;
  if(typeof state!=="undefined"&&api.slots.some(([slot])=>state.layers?.[slot]===l))return true;
  return !!window.NM_STATE_LEASES?.features?.includes(feature);
 }
 function caseLayerGroups(){
  const groups=[];
  map.eachLayer(l=>{if(isCaseLayer(l))groups.push(l);});
  return groups;
 }
 function suppressCaseLayers(featSet){
  for(const g of caseLayerGroups()){
   suppressed.add(g);
   g.eachLayer(s=>{
    if(!s.feature||featSet.has(s.feature)||!s.setStyle)return;
    // Leaflet keeps the original style in this same object; blank a copy so resetStyle can bring it back.
    if(s.options===s.defaultOptions)s.options=L.extend({},s.options);
    s.setStyle({opacity:0,fillOpacity:0});
   });
  }
 }
 // Layers switched off while blanked are restored too, so they draw normally when switched on again.
 function restoreCaseLayers(){
  for(const g of suppressed)if(g.resetStyle)g.eachLayer(s=>g.resetStyle(s));
  suppressed.clear();
 }
 // After a pan or zoom: check every record of each case layer and blank again only those drawn
 // without being on the list. With nothing brought back this only reads properties.
 function reassertSuppression(){
  if(rendering||!limited)return;
  const featSet=new Set(pickedFeatures());
  for(const g of caseLayerGroups())g.eachLayer(s=>{
   if(!s.feature||featSet.has(s.feature)||!s.setStyle||!(s.options.opacity>0||s.options.fillOpacity>0))return;
   suppressed.add(g);
   if(s.options===s.defaultOptions)s.options=L.extend({},s.options); // as in suppressCaseLayers
   s.setStyle({opacity:0,fillOpacity:0});
  });
 }
 function renderSelection(fit){
  paintShowOnly();
  rendering=true;
  try{
   if(selLayer){map.removeLayer(selLayer);selLayer=null;}
   restoreCaseLayers();limited=false;
   if(!showOnly||!picked.size)return;
   const all=pickedFeatures(),feats=pickedFeatures(true);
   if(!all.length)return;
   limited=true;
   if(feats.length)selLayer=L.geoJSON({type:"FeatureCollection",features:feats},{pane:"nmClickPin",interactive:false,style:{color:"#c2410c",weight:3,dashArray:"6 4",fill:true,fillColor:"#f97316",fillOpacity:.08}});
   selLayer?.addTo(map);
   suppressCaseLayers(new Set(all));
  }finally{rendering=false;}
  if(fit&&selLayer){const bounds=selLayer.getBounds();if(bounds.isValid())map.fitBounds(bounds,{maxZoom:MAX_ZOOM});}
 }
 function renderList(){
  const scroll=list.scrollTop;
  count.textContent="My leases & agreements ("+picked.size.toLocaleString("en-US")+")";
  clearList.disabled=toggleList.disabled=exportList.disabled=!picked.size;
  paintOpen();
  list.replaceChildren();
  for(const [key,id] of picked){
   const row=el("div","nm-case-row",null,list),src=sources.get(id.slot),e=byKey.get(key),name=src.label+" "+(id.nr||"without serial number");
   if(e)recordButton(e,row,true);
   else{
    const b=el("button","res",null,row);b.type="button";
    el("b",null,src.label+" · "+(id.nr||"no serial number"),b);
    el("span","muted",src.error?"Record could not load. Click to retry.":src.entries?"Not found in the current data file":"Loading record…",b);
    b.disabled=!src.error;
    b.onclick=()=>resolve([src]);
   }
   const x=el("button","nm-pick nm-case-x","×",row);x.type="button";x.title="Remove from this list";
   x.setAttribute("aria-label","Remove "+name+" from my leases and agreements");
   x.onclick=()=>{
    const at=[...picked.keys()].indexOf(key);picked.delete(key);pickedChanged();
    const left=list.querySelectorAll(".nm-case-x");(left[Math.min(at,left.length-1)]||input).focus({preventScroll:true});
   };
  }
  list.scrollTop=scroll;
  paintShowOnly();renderSelection(false);
 }
 clearList.onclick=()=>{picked.clear();pickedChanged();};
 // One CSV row per list entry. An entry whose record cannot be read keeps its category and serial.
 exportList.onclick=async()=>{
  for(const slot of new Set([...picked.values()].map(id=>id.slot)))try{await ensure(sources.get(slot));}catch{}
  const rows=[...picked].map(([key,id])=>{
   const e=byKey.get(key);
   return {"Category":sources.get(id.slot).label,"Serial":id.nr,"Name / Lessee (consolidated)":e?.name,"Name (recorded)":e?.recorded||e?.name,
    "Disposition / Status":e?.disp,"Acres":e?.acres,
    ...(e?.live?{"Source":e.feature.properties.source,"Location":e.feature.properties.location,"State":e.feature.properties.state}:{})};
  });
  if(rows.length)api.download(rows,"new-mexico-my-leases-agreements.csv");
 };
 async function resolve(srcs){
  for(const src of srcs){
   src.error=false;renderList();
   try{
    await ensure(src);
    for(const id of picked.values())if(id.slot===src.slot&&!byKey.has(keyOf(id.slot,id.nr,id.n)))
      await lookup(src,id.nr);
   }catch{src.error=true;}
   renderList();
  }
 }

 // ---------- search ----------
 let timer=null,run=0,shown=PAGE,currentHits=[],searchLoading=false,coverage="";
 function renderResults(q,loading){
  const exact=[],other=[],scroll=results.scrollTop;
  const searched=[...sources.values()].filter(s=>layerOn(s.slot)),off=[...sources.values()].filter(s=>!layerOn(s.slot)).map(s=>s.label);
  for(const src of searched)for(const e of src.entries||[]){
   if(e.qNr===q)exact.push(e);
   else if(!e.live&&(e.qNr.includes(q)||e.qName.includes(q)))other.push(e);
  }
  const hits=exact.concat(other),failed=searched.filter(s=>s.error).map(s=>s.label);
  currentHits=hits;searchLoading=!!loading;
  results.replaceChildren();
  for(const e of hits.slice(0,shown)){
   const row=el("div","nm-case-row",null,results);recordButton(e,row);
   const b=el("button","nm-pick",null,row);b.type="button";b.dataset.casePick=e.key;b.dataset.caseName=e.label+" "+(e.nr||e.name);
   b.onclick=()=>{if(!visible(e))return;if(picked.delete(e.key))pickedChanged();else{picked.set(e.key,{slot:e.slot,nr:e.nr,n:e.n,fp:fingerprint(e)});showOnly=true;pickedChanged();}};
   paintPick(b);
  }
  if(hits.length>shown){const more=el("button","nm-pick nm-pick-all","Show "+Math.min(PAGE,hits.length-shown)+" more",results);more.type="button";more.onclick=()=>{shown+=PAGE;renderResults(q,loading);};}
  results.scrollTop=scroll;
  paintAddAll();
  status.textContent=[loading?"Loading "+loading+" records…":null,
   hits.length?"Showing "+fmtN(Math.min(shown,hits.length))+" of "+fmtN(hits.length)+" matches":loading||!searched.length?null:"No matches",
   failed.length?"Could not load: "+failed.join(", ")+". Edit the search to retry":null,
   coverage,off.length?"Not searched (layer off): "+off.join(", "):null].filter(Boolean).join(" · ");
 }
 async function search(){
  const mine=++run,q=norm(input.value);shown=PAGE;results.scrollTop=0;
  coverage="";
  if(q.length<MIN_CHARS){results.replaceChildren();currentHits=[];searchLoading=false;paintAddAll();status.textContent=q?"Type at least "+MIN_CHARS+" characters.":"";return;}
  // One file at a time, so matches from loaded categories appear while larger files are read.
  for(const src of sources.values()){
   if(src.entries||!layerOn(src.slot))continue;
   renderResults(q,src.label.toLowerCase());
   try{await ensure(src);}catch{}
   if(mine!==run)return;
  }
  const nr=q.toUpperCase();
  const enabled=[...sources.values()].filter(src=>layerOn(src.slot)&&national?.supports(src.slot));
  if(enabled.length&&national.serial(nr)&&!enabled.some(src=>byKey.has(keyOf(src.slot,nr,1)))){
   renderResults(q,"national MLRS");
   const checks=await Promise.allSettled(enabled.map(src=>lookup(src,nr)));
   if(mine!==run)return;
   if(checks.some(r=>r.status==="rejected"))
    coverage="National coverage unavailable for one or more layers. Retry online.";
   else if(!enabled.some(src=>byKey.has(keyOf(src.slot,nr,1))))
    coverage="No matching record in the enabled national MLRS products. Other coverage is unverified.";
  }
  renderResults(q,null);
  renderList(); // a saved record whose file failed earlier may have loaded now
 }
 const queueSearch=()=>{clearTimeout(timer);++run;timer=setTimeout(search,180);};
 input.addEventListener("input",()=>{clear.hidden=!input.value;queueSearch();});
 // A layer checkbox or the "Show BLM cases" switch changed. Records of a layer now off leave Add all and Remove all
 // at once, before the search reruns, and the outlines on the map follow.
 function refreshSearch(){
  // Invalidate all old hit buttons immediately, including while a file is loading.
  currentHits=[];results.replaceChildren();status.textContent="";paintAddAll();
  queueSearch();paintOutline();renderList();
  const unresolved=new Set([...picked].filter(([key,id])=>!byKey.has(key)&&layerOn(id.slot)).map(([,id])=>sources.get(id.slot)));
  if(unresolved.size)resolve(unresolved);
 }
 clear.onclick=()=>{input.value="";clear.hidden=true;clearTimeout(timer);search();input.focus();};

 renderList();
 const needed=new Set([...picked.values()].map(x=>x.slot));
 if(needed.size)resolve([...needed].map(s=>sources.get(s)));
 return {clearHighlight,refreshSearch,selectInBounds,syncLive:reassertSuppression,status:()=>({picked:[...picked.keys()],highlighted:!!outline,
  loaded:Object.fromEntries([...sources.values()].map(s=>[s.slot,s.entries?s.entries.length:null]))})};
}
window.NMLeasePick={mount};
})();
