/* Addendum A–C (2D map) + CC build (Parts 4, 8–14). Fresh UI code; no source data is modified.
 *  A. Surface ownership base layer (BLM SMA, hub pull 2026-12-19; State added 2026-12-21). Part of the 2D map's base layer:
 *     always on, with no master switch. Loads surface-ownership/blm-sma-lea-eddy.js at mount, draws in its own pane UNDER every other overlay, colored by
 *     owner category. Part 12: per-category draw toggles (BLM, State, Private, USFS, NPS, DoD, USBR, Other federal)
 *     control drawing and panel visibility. Raw lookup stays independent. Part 4: "Surface ownership"
 *     basemap mode (ownership polygons over a plain background) draws the same layer with a stronger fill.
 *  B. ONE click panel (Part 14): a click anywhere on the 2D map opens a single closable panel over the map,
 *     dragged by its header anywhere inside the map (clamped to the map), position kept on refresh; a new
 *     click replaces its contents, never a second panel. Contents = the 2D map's own records for the point:
 *     locations, enabled wells, owners, BLM cases, state leases, production and formation layers.
 *     The same visibility projection runs after a click and when a switch changes.
 *     showRecords() renders the same panel for other views (2D contour view, Reference 3D view).
 *     showPoint() uses the same record identifiers with each view's active layers:
 *     identity, this well's tops with provenance, depth and pressure of every surface on
 *     (at the point's own schematic x, y), PLSS section, wells, production and DCA for the well, owner, leases, agreements.
 *     A bare click uses the same collector with the clicked position.
 *     No dead clicks (2026-12-21): lease, agreement and well rows open their record inside the panel in every view, because the
 *     sidebar that openCase / openWell fill is far from the panel on the 2D map and hidden behind the full-screen views.
 *     Only 2D clicks also update the 2D sidebar. BLM rows with a serial carry an SRP link.
 *  C. Crosshair cursor on the 2D map surface and on the 3D canvases.
 */
(()=>{"use strict";
const DATA_FILE="surface-ownership/blm-sma-lea-eddy.js";
const CATS=[
 ["BLM","BLM","#e9c535"],["State","State","#4f8fd0"],["Private","Private","#a89f8e"],
 ["USFS","USFS (Forest Service)","#4c9a46"],["NPS","NPS (Park Service)","#8a63bd"],
 ["DoD","DoD (Defense)","#d0577f"],["USBR","USBR (Reclamation)","#e0862a"],["Other federal","Other federal","#2b8c8c"],["BIA","Bureau of Indian Affairs","#9b5a35"],["Undetermined","Undetermined","#c3c6ca"]];
const TOGGLE_CATS=["BLM","State","Private","USFS","NPS","DoD","USBR","Other federal","BIA","Undetermined"];
const CAT_COLOR=Object.fromEntries(CATS.map(c=>[c[0],c[2]]));
const el=(tag,cls,text,parent)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);if(parent)parent.append(n);return n;};
// Consolidated operator / lessee name, plus the recorded name when it differs (operator-links.js).
function opNote(cons,rec){return (rec&&rec!==cons)?cons+" (recorded as "+rec+")":cons;}
function opRecorded(p){return window.NMOperatorLinks?.recordedFor?.(p);}
const fmtN=(x,d=0)=>Number(x).toLocaleString("en-US",{maximumFractionDigits:d});
function css(){
 if(document.getElementById("mcp-style"))return;
 const s=document.createElement("style");s.id="mcp-style";s.textContent=
 "#map.leaflet-container,#map.leaflet-grab,#map .leaflet-pane,#map .leaflet-interactive,.leaflet-dragging #map.leaflet-grab,.leaflet-dragging #map .leaflet-grab,.leaflet-dragging #map .leaflet-interactive{cursor:crosshair!important}"+
 "#map .leaflet-control-container,#map .leaflet-control-container *{cursor:auto!important}"+
 "#map .leaflet-control a,#map .leaflet-control button,#map .leaflet-control label,#map .leaflet-control input,#map .leaflet-control select,#map .leaflet-control-layers-toggle{cursor:pointer!important}"+
 "#map .nm-geologic-tools,#map .nm-geologic-tools *{cursor:auto!important}#map .nm-geologic-tools button,#map .nm-geologic-tools select{cursor:pointer!important}"+
 ".wb-canvas,.nm-formation-3d{cursor:crosshair}"+
 "#mcp-panel td,#mcp-panel .mcp-item{overflow-wrap:anywhere}#mcp-panel table{table-layout:fixed}"+
 "#mcp-own-legend{margin:2px 0 6px 22px;font-size:11.5px;color:#444}#mcp-own-legend[hidden]{display:none}"+
 "#mcp-own-legend .sw{display:inline-block;width:11px;height:11px;border:1px solid #0003;border-radius:2px;margin-right:4px;vertical-align:-1px}"+
 "#mcp-own-legend .row{display:flex;align-items:center;gap:3px;margin:1px 0}#mcp-own-legend .row.absent{color:#8a8a8a}#mcp-own-legend label.row{cursor:pointer}"+
 "#mcp-own-legend .prov{margin-top:3px;color:#6b7280;font-size:10.5px;line-height:1.35}"+
 "#mcp-panel{position:fixed;z-index:1150;width:360px;max-width:calc(100vw - 20px);max-height:72vh;display:flex;flex-direction:column;background:#fff;border:1px solid #9fb3c2;border-radius:7px;box-shadow:0 4px 16px #17364a55;font:12.5px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1c2733;cursor:auto}"+
 "#mcp-panel[hidden]{display:none}"+
 "#mcp-panel .mcp-head{display:flex;align-items:center;gap:6px;padding:5px 8px;background:#1f4a5e;color:#fff;border-radius:6px 6px 0 0;cursor:grab;user-select:none;touch-action:none}#mcp-panel .mcp-head.is-dragging{cursor:grabbing}"+
 "#mcp-panel .mcp-head strong{font-size:12.5px}#mcp-panel .mcp-head small{opacity:.85;margin-left:auto;font-size:10.5px}"+
 "#mcp-panel .mcp-close{cursor:pointer;background:transparent;border:1px solid #ffffff80;color:#fff;border-radius:4px;font:600 13px system-ui;line-height:1;padding:2px 6px}"+
 "#mcp-panel .mcp-body{overflow:auto;padding:6px 9px 9px}"+
 "#mcp-panel section{border-bottom:1px solid #e5dfd0;padding:5px 0}#mcp-panel section:last-child{border-bottom:0}"+
 "#mcp-panel h4{margin:0 0 3px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#7a7261}"+
 "#mcp-panel table{border-collapse:collapse;width:100%}#mcp-panel td{padding:1px 4px 1px 0;vertical-align:top}#mcp-panel td:first-child{color:#6b7280;width:38%}"+
 "#mcp-panel .mcp-item{display:block;width:100%;text-align:left;margin:3px 0;padding:4px 6px;border:1px solid #ddd6c6;border-radius:5px;background:#fbfaf7;cursor:pointer;font:inherit;color:inherit}"+
 "#mcp-panel .mcp-item:hover{background:#eef4ee}#mcp-panel .mcp-item b{display:block}#mcp-panel .mcp-item:disabled{cursor:default;color:inherit;border:0;background:transparent;padding:0}"+
 "#mcp-panel .mcp-item[aria-expanded]::after{content:'Show record \\25BE';font-size:11px;color:#1f5f86}#mcp-panel .mcp-item[aria-expanded=true]::after{content:'Hide record \\25B4'}"+
 "#mcp-panel .mcp-row{margin:3px 0}#mcp-panel a{color:#1f5f86}#mcp-panel .mcp-srp{display:inline-block;margin:0 0 3px 7px;font-weight:600}"+
 "#mcp-panel .mcp-detail{margin:0 0 5px;padding:4px 7px;border-left:3px solid #1f4a5e;background:#f3f7f9;font-size:12px}#mcp-panel .mcp-detail[hidden]{display:none}#mcp-panel .mcp-detail input{max-width:130px}"+
 "#mcp-panel .mcp-none{color:#6b7280;font-style:italic}#mcp-panel .mcp-dca{margin:2px 0 3px;padding:3px 6px;background:#eef5fa;border-left:3px solid #276592;font-size:11.5px}"+
 "#mcp-panel .mcp-dca button{margin-top:3px}#mcp-panel .mcp-note{color:#6b7280;font-size:11px}#mcp-panel .sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;border:1px solid #0003}";
 document.head.append(s);
}
function inRing(x,y,r){let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
function ringsOf(g){if(!g)return [];if(g.type==="Polygon")return g.coordinates;if(g.type==="MultiPolygon")return g.coordinates.flat();return [];}
function bboxOf(rings){let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const r of rings)for(const p of r){if(p[0]<a)a=p[0];if(p[1]<b)b=p[1];if(p[0]>c)c=p[0];if(p[1]>d)d=p[1];}return [a,b,c,d];}
function featureContains(f,x,y){
 const g=f.geometry;if(!g)return false;
 const polys=g.type==="Polygon"?[g.coordinates]:g.type==="MultiPolygon"?g.coordinates:[];
 return polys.some(p=>p.length&&inRing(x,y,p[0])&&!p.slice(1).some(h=>inRing(x,y,h)));
}
function index(fc,cell=0.05){
 const buckets=new Map();
 for(const f of fc?.features||[]){
  const b=window.NMSectionGrid?.bounds(f) || bboxOf(ringsOf(f.geometry));if(!isFinite(b[0]))continue;const it={f,b};
  for(let i=Math.floor(b[0]/cell);i<=Math.floor(b[2]/cell);i++)for(let j=Math.floor(b[1]/cell);j<=Math.floor(b[3]/cell);j++){
   const k=i+","+j;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(it);}
 }
 return {find(x,y){const out=[];for(const it of buckets.get(Math.floor(x/cell)+","+Math.floor(y/cell))||[]){const b=it.b;if(x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3]&&featureContains(it.f,x,y))out.push(it.f);}return out;}};
}
function mount(api){
 const {map,L,loadScript}=api;
 css();
 const $=id=>document.getElementById(id);
 // ================= A. Surface ownership =================
 const ownPane=map.createPane("nmOwnershipPane");ownPane.style.zIndex="350";ownPane.style.pointerEvents="none";
 const ownRenderer=L.canvas({pane:"nmOwnershipPane",padding:0.5});
 // Closing thousands of rings on one growing canvas path is expensive.
 // Assemble short runs, then fill and stroke the complete feature just once
 // so that holes, winding, opacity and source order stay the same.
 if(typeof Path2D==="function" && Path2D.prototype.addPath)ownRenderer._updatePoly=function(layer,closed){
  if(!closed||!this._drawing||layer._parts.length<64)return L.Canvas.prototype._updatePoly.call(this,layer,closed);
  const o=layer.options,ctx=this._ctx;
  if(!o.fill&&!o.stroke)return;
  const path=new Path2D();
  let part=new Path2D(),count=0;
  for(const ring of layer._parts){
   if(!ring.length)continue;
   const first=ring[0];
   // At low zoom a ring can collapse to one pixel. Keep it on the
   // existing path so closePath retains Leaflet's round stroke there.
   if(count>=64 && ring.some(p=>p.x!==first.x||p.y!==first.y)){
    path.addPath(part);part=new Path2D();count=0;
   }
   part.moveTo(first.x,first.y);
   for(let i=1;i<ring.length;i++)part.lineTo(ring[i].x,ring[i].y);
   part.closePath();count++;
  }
  path.addPath(part);
  if(o.fill){ctx.globalAlpha=o.fillOpacity;ctx.fillStyle=o.fillColor||o.color;ctx.fill(path,o.fillRule||"evenodd");}
  if(o.stroke&&o.weight){
   ctx.globalAlpha=o.opacity;ctx.lineWidth=o.weight;ctx.strokeStyle=o.color;
   ctx.lineCap=o.lineCap;ctx.lineJoin=o.lineJoin;ctx.stroke(path);
  }
 };
 let ownData=null,ownLayer=null,ownLoading=null,ownRings=null,basemapMode=false;
 // Choices are saved with the 2D map's own state; a category without a saved choice is on.
 const ownState=window.NMMapStates.map2d,ownSaved=ownState.get().ownership;
 const catOn=Object.fromEntries(TOGGLE_CATS.map(c=>[c,ownSaved?.[c]!==false]));
 const setCat=(cat,on)=>{catOn[cat]=!!on;ownState.set({ownership:{...catOn}},"map2d");};
 const legend=$("mcp-own-legend");
 const ownListeners=new Set();const ownChanged=()=>{for(const f of ownListeners)try{f();}catch{}};
 const styleFor=f=>{const cat=f.properties.category,c=CAT_COLOR[cat]||"#777",on=catOn[cat]!==false;
  return on?{stroke:true,fill:true,color:c,weight:.6,opacity:.75,fillColor:c,fillOpacity:basemapMode?.62:.42,fillRule:"evenodd"}:{stroke:false,fill:false,opacity:0,fillOpacity:0};};
 function restyle(){if(ownLayer)ownLayer.eachLayer(l=>l.setStyle(styleFor(l.feature)));ownChanged();}
 function buildLegend(){
  legend.replaceChildren();
  const present=new Set((ownData?.features||[]).map(f=>f.properties.category));
  const codesBy={};for(const f of ownData?.features||[]){(codesBy[f.properties.category]??=[]).push(f.properties.ADMIN_AGENCY_CODE);}
  for(const [cat,label,color] of CATS){
   const absent=ownData&&!present.has(cat);
   const row=el("label","row"+(absent?" absent":""),null,legend);
   const cb=el("input",null,null,row);cb.type="checkbox";cb.checked=catOn[cat];cb.dataset.cat=cat;cb.id="ownCat-"+cat.replace(/\s+/g,"-");
   cb.setAttribute("aria-label","Show "+label+" surface ownership");
   cb.addEventListener("change",()=>{setCat(cat,cb.checked);if(ownLayer)restyle();else syncOwnership();});
   const sw=el("span","sw",null,row);sw.style.background=color;sw.style.opacity=absent?".35":"1";
   el("span",null,label+(cat==="Other federal"&&codesBy[cat]?" ("+[...new Set(codesBy[cat])].join(", ")+")":"")+(absent?" — none in staged data":""),row);
  }
  const none=el("div","row",null,legend);const sw=el("span","sw",null,none);sw.style.background="transparent";el("span",null,"Uncolored = no SMA polygon in the staged files",none);
  const p=ownData?.provenance;
  el("div","prov",p?("Source: "+p.source+" · pulled "+p.pulled+" · files: "+p.source_files.join(", ")+(p.additions||[]).map(a=>" · "+a.category+": same service, pulled "+a.pulled+", file: "+a.source_file).join("")+". Simplified 0.0005°, New Mexico administrative records. Unchecking a category hides its polygons and its rows in the point panel."):
   "Source: BLM Surface Management Agency (statewide pull Dec 31, 2026).",legend);
 }
 buildLegend();
 async function ensureOwnership(){
  if(ownData)return ownData;
  ownLoading??=(async()=>{
   if(!window.NM_SURFACE_OWNERSHIP)await loadScript(DATA_FILE);
   const d=window.NM_SURFACE_OWNERSHIP;if(!d?.features)throw Error("Surface ownership data missing in "+DATA_FILE);
   ownData=d;
   ownRings=d.features.map(f=>{const rs=f.geometry.coordinates.map(p=>p[0]);return {f,rs,bs:rs.map(r=>bboxOf([r]))};});
   ownLayer=L.geoJSON(d,{renderer:ownRenderer,pane:"nmOwnershipPane",interactive:false,style:styleFor});
   buildLegend();return d;
  })().catch(e=>{ownLoading=null;throw e;});
  return ownLoading;
 }
 async function syncOwnership(){
  try{await ensureOwnership();if(!map.hasLayer(ownLayer))ownLayer.addTo(map);restyle();}
  catch(e){const st=$("status");if(st)st.textContent="Surface ownership could not load: "+(e.message||e)+". Change an ownership category switch to retry.";}
 }
 syncOwnership();
 // Part 4: basemap choice. A Leaflet base layer whose add/remove switches basemap mode.
 const ownBase=L.layerGroup();
 ownBase.on("add",()=>{basemapMode=true;map.getContainer().classList.add("nm-own-basemap");syncOwnership();});
 ownBase.on("remove",()=>{basemapMode=false;map.getContainer().classList.remove("nm-own-basemap");syncOwnership();});
 function ownersAt(lon,lat){
  if(!ownData)return null;
  const out=[];
  for(const {f,rs,bs} of ownRings){let par=false;for(let i=0;i<rs.length;i++){const b=bs[i];if(lon>=b[0]&&lon<=b[2]&&lat>=b[1]&&lat<=b[3]&&inRing(lon,lat,rs[i]))par=!par;}if(par)out.push(f.properties);}
  return out;
 }
 // ================= lease / agreement records (data, regardless of layer switches) =================
 let fedIdx=null,agrIdx=null,sloIdx=null,recLoading=null;
 async function ensureRecords(){
  recLoading??=(async()=>{
   if(!window.NM_LEASES)await loadScript("data/leases.js");
   if(!window.NM_AGREEMENTS)await loadScript("data/agreements.js");
   if(!window.NM_STATE_LEASES)await loadScript("state-leases/slo-oil-gas-leases-lea-eddy.js");
   fedIdx=index(window.NM_LEASES,0.05);agrIdx=index(window.NM_AGREEMENTS,0.1);sloIdx=index(window.NM_STATE_LEASES,0.05);
  })().catch(e=>{recLoading=null;throw e;});
  return recLoading;
 }
 function recordsAt(lon,lat){
  const leases=[],agreements=[];
  for(const f of fedIdx?.find(lon,lat)||[]){const p=f.properties;leases.push({id:"F:"+(p.nr||"").trim(),kind:"federal",nr:(p.nr||"").trim()||"(no serial)",name:(p.name||"").trim(),lessee:null,disp:p.disp,acres:p.acres,prod:p.prod,feature:f});}
  for(const f of sloIdx?.find(lon,lat)||[]){const p=f.properties;leases.push({id:"S:"+p.id,kind:"state",nr:String(p.id),name:"",lessee:p.lessee||null,disp:p.status,acres:p.acres,eff:p.eff,feature:f});}
  for(const f of agrIdx?.find(lon,lat)||[]){const p=f.properties;agreements.push({id:(p.nr||"").trim(),nr:(p.nr||"").trim()||"(no number)",name:(p.name||"").trim(),disp:p.disp,acres:p.acres,prod:p.prod,feature:f});}
  const rank=x=>(/^(authorized|active)$/i.test(String(x.disp))?0:1);
  leases.sort((a,b)=>rank(a)-rank(b)||a.nr.localeCompare(b.nr));agreements.sort((a,b)=>rank(a)-rank(b)||a.nr.localeCompare(b.nr));
  return {leases,agreements};
 }
 // Additional BLM layers use the same geographic hit test as leases. Cache by
 // collection, never by checkbox, so changing a disposition cannot leave a stale index.
 const caseIndices=new WeakMap();
 function activeCases(lon,lat,hits){
  const cases=[];
  for(const slot of api.caseKinds){
   if(!api.caseOn?.(slot))continue;
   const fc=api.caseData(slot);
   if(!fc?.features?.length)continue;
   let idx=caseIndices.get(fc);
   if(!idx){idx=index(fc,slot==="agreements"?.1:.05);caseIndices.set(fc,idx);}
   const matched=new Set(idx.find(lon,lat));
   const live=window.NMNationalCases?.data(slot);
   if(live?.features.length){
    let extra=caseIndices.get(live);
    if(!extra){extra=index(live,slot==="agreements"?.1:.05);caseIndices.set(live,extra);}
    for(const f of extra.find(lon,lat))matched.add(f);
   }
   // Include a narrow feature whose painted outline contains the click pixel.
   for(const h of hits)if(h.kind===slot&&h.feature)matched.add(h.feature);
   for(const feature of matched){
    const p=feature.properties;
    if(!p||!api.caseOn(slot,p)||!(p.nr||p.name||p.prod||p.type))continue;
    const nr=String(p.nr||"").trim();
    cases.push({slot,feature,nr,kind:"federal",id:slot==="leases"?"F:"+nr:nr,
      disp:p.disp,acres:p.acres,prod:p.prod,name:String(p.name||"").trim()});
   }
  }
  const rank=x=>/^(authorized|active)$/i.test(x.disp)?0:1;
  return cases.sort((a,b)=>rank(a)-rank(b)||a.nr.localeCompare(b.nr));
 }
 // ================= B. Click panel =================
 let secIdx=null,twpIdx=null,cntIdx=null;
 const lazyIdx=()=>{secIdx??=index(window.NM_SECTIONS,0.05);twpIdx??=index(api.townships?.()||window.NM_TOWNSHIPS,0.2);cntIdx??=index(window.NM_COUNTIES,0.5);};
 const providers=[];
 // The well whose record is open here. The map draws that well's additional bottom holes.
 let openedWell=null;
 const wellOpened=id=>{openedWell=id;api.wellOpened?.(id);};
 const panel=el("div",null,null,document.body);panel.id="mcp-panel";panel.hidden=true;panel.setAttribute("role","dialog");panel.setAttribute("aria-label","Everything at the clicked point");
 const head=el("div","mcp-head",null,panel);const grip=el("span","mcp-grip","⋮⋮",head);grip.setAttribute("aria-hidden","true");grip.style.letterSpacing="-2px";grip.style.opacity=".85";
 const htitle=el("strong",null,"At this point",head);const sub=el("small",null,"",head);
 const close=el("button","mcp-close","×",head);close.type="button";close.title="Close (Esc)";close.setAttribute("aria-label","Close point panel");
 const body=el("div","mcp-body",null,panel);
 // Input isolation: clicks/drags/scrolls inside the floating panel never pan or click the map underneath.
 if(L&&L.DomEvent){L.DomEvent.disableClickPropagation(panel);L.DomEvent.disableScrollPropagation(panel);}
 for(const evName of ["mousedown","touchstart","click","dblclick","wheel"])panel.addEventListener(evName,e=>{e.stopPropagation();});
 const pinPane=map.createPane("nmClickPin");pinPane.style.zIndex="670";pinPane.style.pointerEvents="none";
 let pin=null,ticket=0,placed=false,last=null,lastClickClient=null,host=null,current=null;
 // One movable panel. Keep surface-link positions separate even when its parent changes.
 let positionStore,positionKey;
 function savePosition(){
  positionStore?.save("layout",{[positionKey]:placed?{x:parseFloat(panel.style.left),y:parseFloat(panel.style.top)}:null});
 }
 function useHost(next,view="map2d"){
  const owner=view==="surface-link"?next.dataset.owner:view;
  if(host===next&&panel.dataset.view===view&&panel.dataset.owner===owner)return;
  panel.dataset.view=view;panel.dataset.owner=owner||"map2d";
  positionStore=window.NMMapStates[panel.dataset.owner];
  positionKey=view==="surface-link"?"surfaceClickPanel":"clickPanel";
  host=next;lastClickClient=null;
  const pos=positionStore?.read("layout")[positionKey];
  placed=Number.isFinite(pos?.x)&&Number.isFinite(pos?.y);
  if(placed){panel.style.left=pos.x+"px";panel.style.top=pos.y+"px";panel.dataset.placed="1";}
  else delete panel.dataset.placed;
 }
 function hide(){panel.hidden=true;ticket++;current=null;wellOpened(null);body.replaceChildren();delete panel.dataset.point;if(pin){map.removeLayer(pin);pin=null;}if(hl){map.removeLayer(hl);hl=null;}}
 close.addEventListener("click",e=>{e.stopPropagation();hide();});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!panel.hidden)hide();});
 const hostRect=()=>{const h=host&&host.isConnected&&!host.hidden&&host.getBoundingClientRect().width>40?host:map.getContainer();return h.getBoundingClientRect();};
 function clampToHost(){
  const r=hostRect(),p=panel.getBoundingClientRect();
  const w=p.width||panel.offsetWidth||360,h=p.height||panel.offsetHeight||240;
  const x=Math.max(r.left+6,Math.min(r.right-Math.min(w,r.width-12)-6,p.left));
  const y=Math.max(r.top+6,Math.min(r.bottom-Math.min(h,r.height-12)-6,p.top));
  panel.style.left=Math.round(x)+"px";panel.style.top=Math.round(y)+"px";
 }
 // Drag by header anywhere over the current view (map, contour view or 3D viewport); clamped to it.
 {let st=null;
  const startDrag=(clientX,clientY,pid)=>{const r=panel.getBoundingClientRect();st={id:pid,dx:clientX-r.left,dy:clientY-r.top};head.classList.add("is-dragging");};
  const moveDrag=(clientX,clientY)=>{const R=hostRect(),w=panel.offsetWidth||360;
   const x=Math.max(R.left+4,Math.min(R.right-Math.min(w,R.width-8)-4,clientX-st.dx));
   const y=Math.max(R.top+4,Math.min(R.bottom-36,clientY-st.dy));
   panel.style.left=Math.round(x)+"px";panel.style.top=Math.round(y)+"px";placed=true;panel.dataset.placed="1";};
  const endDrag=()=>{st=null;head.classList.remove("is-dragging");if(placed)savePosition();};
  head.addEventListener("pointerdown",e=>{e.stopPropagation();if(e.button!==0||e.target.closest("button,a,input,select"))return;e.preventDefault();startDrag(e.clientX,e.clientY,e.pointerId);head.setPointerCapture?.(e.pointerId);});
  head.addEventListener("pointermove",e=>{if(!st||st.id!==e.pointerId)return;e.stopPropagation();e.preventDefault();moveDrag(e.clientX,e.clientY);});
  head.addEventListener("pointerup",e=>{if(st&&st.id===e.pointerId){e.stopPropagation();endDrag();}});
  head.addEventListener("pointercancel",e=>{if(st&&st.id===e.pointerId)endDrag();});
  head.addEventListener("mousedown",e=>{e.stopPropagation();if(st||e.button!==0||e.target.closest("button,a,input,select"))return;e.preventDefault();startDrag(e.clientX,e.clientY,"mouse");const mv=ev=>{if(!st||st.id!=="mouse")return;ev.stopPropagation();moveDrag(ev.clientX,ev.clientY);};const up=ev=>{if(st&&st.id==="mouse"){ev.stopPropagation();endDrag();}window.removeEventListener("mousemove",mv);window.removeEventListener("mouseup",up);};window.addEventListener("mousemove",mv);window.addEventListener("mouseup",up);});
  head.addEventListener("dblclick",e=>{e.stopPropagation();if(!e.target.closest("button")){placed=false;delete panel.dataset.placed;savePosition();place(lastClickClient);}});}
 // Default placement avoids covering the clicked point.
 const covers=(cc,margin)=>{if(!cc||!Number.isFinite(cc.x)||!Number.isFinite(cc.y))return false;const p=panel.getBoundingClientRect();
  return cc.x>=p.left-margin&&cc.x<=p.right+margin&&cc.y>=p.top-margin&&cc.y<=p.bottom+margin;};
 function place(clickClient){
  if(clickClient)lastClickClient=clickClient;
  if(placed){clampToHost();
   // A dragged position is kept unless it would cover the newly clicked point; then re-place beside the point.
   if(!covers(clickClient,14))return;
   placed=false;delete panel.dataset.placed;}
  const r=hostRect();
  const pw=Math.min(panel.offsetWidth||360,Math.max(240,r.width-20));
  const ph=Math.min(panel.offsetHeight||320,Math.max(160,r.height-20));
  const pad=24;
  let left=r.left+54,top=r.top+10;
  if(clickClient&&Number.isFinite(clickClient.x)&&Number.isFinite(clickClient.y)){
   const midX=r.left+r.width/2;
   if(clickClient.x<=midX){left=clickClient.x+pad;if(left+pw>r.right-8)left=r.right-pw-8;}
   else{left=clickClient.x-pw-pad;if(left<r.left+8)left=r.left+8;}
   top=Math.max(r.top+8,Math.min(r.bottom-ph-8,clickClient.y-40));
   // Narrow map: the side placement still overlaps the point horizontally -> go above or below it instead.
   if(clickClient.x>=left-8&&clickClient.x<=left+pw+8){
    if(clickClient.y-pad-ph>=r.top+6)top=clickClient.y-pad-ph;
    else top=Math.min(r.bottom-36,clickClient.y+pad);
   }
  }
  panel.style.left=Math.round(Math.max(r.left+6,Math.min(r.right-pw-6,left)))+"px";
  panel.style.top=Math.round(Math.max(r.top+6,Math.min(r.bottom-36,top)))+"px";
 }
 addEventListener("resize",()=>{if(!panel.hidden)clampToHost();});
 const section=(title,key)=>{const s=el("section",null,null,body);s.dataset.section=key||title;el("h4",null,title,s);return s;};
 const rows=(parent,pairs)=>{const t=el("table",null,null,parent);for(const [k,v] of pairs){if(v==null||v==="")continue;const tr=el("tr",null,null,t);el("td",null,k,tr);el("td",null,v,tr);}return t;};
 const item=(parent,title,lines,open)=>{const b=el("button","mcp-item",null,parent);b.type="button";el("b",null,title,b);for(const l of lines.filter(Boolean))el("span","mcp-note",l,b).style.display="block";if(open)b.addEventListener("click",()=>open());else b.disabled=true;return b;};
 // A row whose record opens inside the panel. host = the view's own detail call (may be missing); fill(box) writes the record once.
 const recordRow=(parent,title,lines,host,fill,onToggle)=>{const w=el("div","mcp-row",null,parent);let box=null;
  const b=item(w,title,lines,()=>{
   if(!box){box=el("div","mcp-detail",null,w);box.hidden=true;fill(box);}
   box.hidden=!box.hidden;b.setAttribute("aria-expanded",String(!box.hidden));onToggle?.(!box.hidden);
   if(!box.hidden){box.scrollIntoView({block:"nearest"});host?.();}});
  w.restore=()=>{if(box)return;box=el("div","mcp-detail",null,w);fill(box);b.setAttribute("aria-expanded","true");};
  b.setAttribute("aria-expanded","false");return w;};
 // All serial-bearing case types use the same per-serial SRP link form,
 // built from the record's own serial.
 const srpMapped=nr=>!!(window.NM_SRP?.landing&&String(nr||"").trim());
 // Per-serial deep link (verified Dec 28, 2026): the iReport runner takes the serial in the sn parameter, wrapped in quotes.
 const srpLink=(row,nr)=>{if(!srpMapped(nr))return;const a=el("a","mcp-srp","Open BLM SRP");a.href="https://reports.blm.gov/iReport/MLRS/122/?sn="+encodeURIComponent("\""+String(nr).trim()+"\"");a.target="_blank";a.rel="noopener";a.title="Serial Register Page for serial "+nr+" - opens directly.";row.firstChild.after(a);};

 function normOnrrName(s){return String(s||"").replace(/\s+/g," ").trim().toUpperCase();}
 let onrrHoldingPromise=null;
 function ensureOnrrHolding(){
  if(window.NM_ONRR_HOLDING)return Promise.resolve(window.NM_ONRR_HOLDING);
  if(!onrrHoldingPromise)onrrHoldingPromise=Promise.resolve(loadScript("data/onrr-holding.js")).then(()=>window.NM_ONRR_HOLDING).catch(err=>{onrrHoldingPromise=null;throw err;});
  return onrrHoldingPromise;
 }
 function appendOnrrIds(box,kind,nr,p){
  if(kind==="leases"||kind==="stateLease"||!nr)return;
  const host=el("div","mcp-onrr",null,box);
  ensureOnrrHolding().then(data=>{
   const c=data&&data.cases?data.cases[nr]:null;
   if(!c||!(c.onrrAgreementNbr||c.legacyAgreementNbr||c.onrrName)){host.remove();return;}
   const mapName=String((p&&p.name)||c.mapName||"").trim();
   const onrrName=String(c.onrrName||"").trim();
   const differs=normOnrrName(onrrName)!==normOnrrName(mapName);
   const heading=el("div","mcp-note","ONRR identifiers",host);heading.style.fontWeight="600";
   rows(host,[
    [differs?"ONRR name (ONRR's)":"ONRR name", onrrName||"—"],
    ["MLRS serial", nr],
    ["ONRR agreement number", c.onrrAgreementNbr||"—"],
    ["Legacy agreement number", c.legacyAgreementNbr||"—"]
   ]);
   const leases=c.committedLeases||[];
   el("div","mcp-note","ONRR committed leases ("+leases.length+")",host);
   if(!leases.length){el("div","mcp-note","No active ONRR committed lease is recorded for this agreement.",host);return;}
   const table=el("table",null,null,host);
   const hr=el("tr",null,null,table);
   ["MLRS serial","Legacy lease number","ONRR lease number"].forEach(h=>el("th",null,h,hr));
   leases.forEach(L=>{
    const tr=el("tr",null,null,table);
    const mlrs=L.mlrs||"(no MLRS serial)";
    el("td",null,L.inMap===false?mlrs+" (not on this map)":mlrs,tr);
    el("td",null,L.legacy||"—",tr);
    el("td",null,L.onrrLease||"—",tr);
   });
  }).catch(()=>{host.textContent="ONRR identifiers could not be loaded.";});
 }
 function caseRecord(box,kind,p){
  const acres=p.acres!=null?fmtN(p.acres,2):null;
  if(kind==="stateLease"){rows(box,[["Lease number",p.id],["Lessee (OGRID name)",opNote(p.lessee,p.lesseeRecorded)],["OGRID",p.ogrid],["Acreage",acres],["Status",p.status],["Effective date",p.eff]]);
   el("div","mcp-note","Source: "+(window.NM_STATE_LEASES?.provenance?.source||"NM State Land Office")+". No expiration date is supplied, and no web link to the SLO record is available here.",box);
   if(window.NMSourceFlag)NMSourceFlag.show(box,"state_leases",p);return;}
  const nr=(p.nr||"").trim();
  if(p.source==="BLM MLRS national service")
   el("div","mcp-note",p.location+". Check active and historical land separately in the SRP. Outside the NM holding screen.",box);
  el("div","mcp-note","Source: BLM MLRS · "+(api.caseLabels?.[kind]||"case record"),box);
  if(window.NMSourceFlag)NMSourceFlag.show(box,"mlrs_"+kind,p);
  rows(box,[["Serial (CSE_NR)",nr],["Name",p.name],["Lessee","not in the bundled MLRS extract"],["Product",p.prod],["Commodity",p.cmmdty],["Case type",p.type],["Disposition / status",p.disp],["Effective",p.eff],[/^(2999|3999)/.test(p.exp) ? "MLRS placeholder" : "MLRS end date",p.exp],["Recorded acres",acres],["Formation",p.frmtn],["Producing",p.prdcng]]);
  el("div","mcp-note",srpMapped(nr)?"Open BLM SRP opens the Serial Register Page for "+nr+" directly. If BLM shows its system notice, accept it once and the page follows.":"No BLM SRP route is mapped for this serial.",box);
  if(p.source==="BLM MLRS national service")return;
  const screen=window.NMNoCapableWell, verdict=screen?.state?.prep?.holding;
  const links=screen?.overlapsForSerial?.(nr)||[];
  let review=null;
  if(verdict && kind==="leases"){
   const feature=window.NM_LEASES?.features?.find(f=>f.properties.nr===nr&&screen.isAuthorized(f));
   if(feature)review=verdict.lease(feature);
  }else if(verdict)review=verdict.cases.get(nr);
  const manualFlag=screen?.manualSrpNote?.(nr);
  if(manualFlag)el("div","mcp-note",manualFlag,box).style.fontWeight="600";
  if(review){
   el("div","mcp-note",review.result,box);
   const detail=review.baseNote??review.note;
   if(detail)el("div","mcp-note",detail,box);
  }
  if(kind==="leases"){
   const closed=screen?.closedNoteForSerial?.(nr);
   if(closed)el("div","mcp-note",closed,box);
   if(!verdict && (links.length||closed))el("div","mcp-note","Run the lease screen for current holding and review flags.",box);
  }
  if(links.length){
   const source=el("div","mcp-note","Reviewed overlaps · BLM SRP findings · Dec 30, 2026",box);
   source.style.fontWeight="600";
   for(const link of links){
    const other=nr===link.lease?link.kind+" "+link.agreement:"Lease "+link.lease;
    const line=el("div","mcp-note",other+" · "+link.basis,box);
    line.dataset.srpPair=link.lease+"/"+link.agreement;
    line.style.overflowWrap="anywhere";
   }
  }
  appendOnrrIds(box,kind,nr,p);
 }
 async function wellRecord(box,p){
  if(p.manual){
   NMManualUI.details(box,p);
   if(panel.dataset.view==="map2d")api.wellActions?.(box,p);
   return;
  }
  // A record may open here even when the Wells layer is off.
  if(!window.NM_BOTTOM_HOLES&&api.ensureBottomHoles){
   box.textContent="Loading bottom-hole records…";
   try{await api.ensureBottomHoles();}
   catch(error){
    if(!box.isConnected)return;
    box.replaceChildren();
    const retry=el("button","mcp-item",error.message+" Retry",box);
    retry.type="button";
    retry.onclick=()=>{box.replaceChildren();wellRecord(box,p);};
    return;
   }
   if(!box.isConnected)return;
   box.replaceChildren();
  }
  const id=apiOf(p);
  if(panel.dataset.view==="map2d")api.wellActions?.(box,p);
  el("div","mcp-note","Source: New Mexico OCD well inventory",box);
  if(window.NMSourceFlag)NMSourceFlag.show(box,"wells",p);
  const table=rows(box,[["API",p[2]],["Well name",p[3]],["Operator",opNote(p[6],opRecorded(p))],["OCD status",p[5]],["Type",p[4]],["County",p[7]],
    ...window.NMBottomHoleFacilities.wellRows(p),["Spud date",p[9]||p[10]],["Measured depth (ft)",p[11]],["True vertical depth (ft)",p[12]]]);
  api.appendPermitDate?.(table,p);
  const X=window.LeaEddyOfficialWellLinks;if(!X)return;
  const links=el("div",null,null,box);let same=[],sum=null;
  try{same=(await api.wellPoints?.()||[]).filter(q=>apiOf(q)===id);sum=await api.wellSummary?.(id)||null;}catch{}
  X.render(links,{id,confirmed:true,ambiguous:same.length>1,ocd:true,production:!!sum});
 }
 // The auto-fit pane must sit above whichever view the panel floats over (the contour view is at 10020).
 const raisePane=()=>{const ap=document.getElementById("autofit-pane");if(ap)ap.style.zIndex=panel.dataset.view==="map2d"?"":"10070";};
 const none=(parent,text)=>{const d=el("div","mcp-none",text,parent);d.dataset.none="1";return d;};
 function dcaBlock(parent,s,openPlot,what){
  const d=el("div","mcp-dca",null,parent);d.dataset.dca=what;
  if(!s){el("div",null,"Auto-fit DCA: loading…",d);return d;}
  const r=s.res,h=s.horizon;
  el("div",null,"Auto-fit DCA · EUR-"+h+(s.filter?" · operator filter "+s.filter:"")+(s.fmFilter?" · formation filter "+s.fmFilter:""),d).style.fontWeight="600";
  for(const ph of ["oil","gas"]){const x=r[ph],u=ph==="oil"?"bbl":"Mcf";
   if(!x.supported){const top=Object.entries(x.failBits).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([b])=>({1:"no archive rows",2:"no positive production",4:"none in 36-mo window",8:"<3 positive months",16:"<30 of 36 months",32:"anchor month not positive",64:"not declining",128:"R² < 0.50",256:"decline > 80%/yr",512:"decline < 5%/yr"})[b]);
    el("div",null,(ph==="oil"?"Oil":"Gas")+": no DCA — "+fmtN(x.wells)+" wells, 0 supported"+(top.length?" (mostly: "+top.join("; ")+")":""),d);continue;}
   el("div",null,(ph==="oil"?"Oil":"Gas")+": EUR P50 (as-fit) "+fmtN(x.asfit[h])+" · proven minimum P90 "+fmtN(x.min[h])+" "+u+" — supported "+fmtN(x.supported)+" of "+fmtN(x.wells)+" (b-factor "+x.nB+")",d);
  }
  const b=el("button",null,"Open "+what+" DCA plot",d);b.type="button";b.dataset.dcaOpen=what;b.addEventListener("click",()=>{openPlot();raisePane();});
  return d;
 }
 const apiOf=p=>p?.manual?null:String(p?.[2]??"").replace(/-/g,"").slice(0,10);
 // o.point = formation point; o.xy = schematic feet when the caller has them; o.extra = surfaces shown by the caller but not switched on.
 async function collect(latlng,layerPoint,o={}){
  lazyIdx();
  const view=o.view||"map2d",onMap=view==="map2d",viewState=window.NMMapStates[view];
  const at=latlng||{lng:NaN,lat:NaN},lon=at.lng,lat=at.lat,out={lon,lat,point:o.point||null};
  const sec=secIdx.find(lon,lat)[0]||null,twp=twpIdx.find(lon,lat)[0]||null,cnt=cntIdx.find(lon,lat)[0]||null;
  out.location={countyRecord:cnt?.properties,section:sec?.properties||null,township:twp?.properties?.key||sec?.properties?.twp||null,county:(cnt?.properties?.name||"").replace(/ County$/,"")||sec?.properties?.county||null};
  const hits=onMap&&layerPoint&&api.pickAt?api.pickAt(layerPoint)||[]:[];
  out.facilities=hits.filter(h=>h.kind==="facilities").sort((a,b)=>a.px-b.px);
  out.other=hits.filter(h=>!api.caseKinds.includes(h.kind)&&h.kind!=="grid"&&h.kind!=="wells"&&h.kind!=="facilities");
  if(onMap&&latlng)for(const p of providers){try{const r=await p(latlng,layerPoint);if(r?.length)out.other.push(...r.filter(h=>h.kind!=="stateLease"));}catch{}}
  out.sec=sec;out.twp=twp;out.grid=api.gridInfo?.(sec,twp,view);
  out.owners=[];
  if(latlng){
   try{await ensureOwnership();}catch{}
   out.ownerLoaded=!!ownData;out.owners=ownersAt(lon,lat)||[];
  }
  const cases=onMap?activeCases(lon,lat,hits):[];
  if(onMap)out.liveRevision=window.NMNationalCases?.revision();
  out.leases=cases.filter(x=>x.slot==="leases");out.agreements=cases.filter(x=>x.slot==="agreements");
  out.cases=cases.filter(x=>x.slot!=="leases"&&x.slot!=="agreements");
  // Off the 2D map these are geographic records, independent of Leaflet layers.
  if(!onMap&&latlng){
   try{await ensureRecords();Object.assign(out,recordsAt(lon,lat));}
   catch(e){out.recordsError=String(e.message||e);}
  }
  if(onMap&&$("lyStateLeases")?.checked&&window.NMStateLeasesUI){
   try{
    await window.NMStateLeasesUI.ensure();
    for(const feature of window.NMStateLeasesUI.leasesAt(lon,lat)){
     const p=feature.properties;if(!p?.id)continue;
     out.leases.push({id:"S:"+p.id,kind:"state",nr:String(p.id),lessee:p.lessee,disp:p.status,acres:p.acres,feature});
    }
   }catch(e){out.sloError=String(e.message||e);}
  }
  // Every surface that is on: depth and pressure at the point, plus the section-center value while the overlay is on.
  const RF=window.NMReferenceFaces;
  if(RF?.valuesAtXY&&!o.noSurfaces){try{
   let meshes;
   if(onMap){
    await RF.settled();
    meshes=[...RF.getState().meshes];
   }else{
    meshes=(await Promise.all(viewState.onKeys().map(k=>RF.loadSurface(k)))).filter(Boolean);
   }
   for(const m of o.extra||[])if(m&&!meshes.some(x=>x.key===m.key))meshes.push(m);
   out.surfaces=[];
   if(meshes.length){
    const {projector:P}=await RF.ensureReferenceAssets(),xy=o.point?[o.point.x,o.point.y]:o.xy||P.lonLatToXY(lon,lat)||[NaN,NaN];
    out.surfaces=RF.valuesAtXY(xy[0],xy[1],meshes);
    out.overlayOn=viewState.get().overlay.on;
    if(out.overlayOn){const key=o.point||o.xy?P.cellAt(xy[0],xy[1])?.key:sec?.properties?.key;
     const sv=await window.NMPlssOverlayUI.valuesAtSection(key||"none",meshes);
     for(const x of out.surfaces){const m=sv.find(y=>y.key===x.key);if(m)Object.assign(x,{sectionReported:m.reported,sectionValue:m.value,sectionPsi:m.psi,sectionRegional:m.regional,sectionPsiStatus:m.psiStatus,inGrid:m.inGrid});}}
   }
  }catch(e){out.surfaceError=String(e.message||e);}}
  const wellsOn=!onMap||$("lyWells")?.checked;
  out.wells=wellsOn?(o.wells!==undefined?o.wells:layerPoint?await api.wells?.(latlng,layerPoint):null):null;
  // The one well this click is about: the point's API, or the well marker(s) hit when they share one API.
  if(o.manualId&&out.wells?.at){
   const list=out.wells.list,i=list.findIndex(w=>w.p.manual?.id===o.manualId);
   if(i>0)list.unshift(list.splice(i,1)[0]);
  }
  const ids=[...new Set(out.wells?.at?out.wells.list.map(w=>apiOf(w.p)):[])];
  out.api10=o.point?o.point.api10:ids.length===1&&/^\d{10}$/.test(ids[0])?ids[0]:layerPoint&&ids.length?ids[0]:null;
  if(!o.noTops&&viewState.get().points){try{out.tops=out.api10?await window.NMGeologyPoints.byApi(out.api10):o.point?[o.point]:null;}catch(e){out.topsError=String(e.message||e);}}
  if(out.api10&&wellsOn)try{out.summary=await api.wellSummary?.(out.api10)||null;}catch(e){out.summaryError=String(e.message||e);}
  return out;
 }
 // Keep the click snapshot separate from the projection. A refresh never
 // repositions the map or turns a removed feature into a different nearest hit.
 const valueOf=v=>typeof v==="function"?v():v;
 function project(raw,options){
  const opts={...options},view=opts.view||"map2d";
  for(const k of ["title","subtitle","locationRows"])opts[k]=valueOf(opts[k]);
  const d={...raw};
  if(opts.isolated)return {d,opts};
  const onMap=view==="map2d",ss=window.NMMapStates[view],settings=ss.get(),active=new Set(ss.onKeys());
  const extra=new Set(onMap?window.NMGeoPointsUI?.status()?.extraKeys:[]);
  const hostView=view==="reference3d"?window.NMGeoWorkbench:view==="contour2d"?window.NMContourWorkbench:null;
  const flags=hostView?.panelVisibility?.()||{surfaces:!!$("lyFaces")?.checked,points:false,
    sections:!!$("lyPlssLabels")?.checked,townships:!!$("lyPlssLabels")?.checked,overlay:settings.overlay.on};
  d.flags=flags;
  d.onMap=onMap;
  d.pressureMetric=settings.overlay.metric==="pressure";
  const keyOn=k=>active.has(k)||flags.displayedKey===k;
  // A manual "Show on 2D map" pin identifies one record without enabling a point layer.
  const pointOn=p=>view==="map2d"
    ? (pin&&p===raw.point)||extra.has(p.key)||window.NMReferenceStage?.hasPoint?.(p.id)
    : flags.points&&keyOn(p.key);
  if(d.point&&!pointOn(d.point)){
   d.point=null;opts.title="At this point";opts.subtitle=null;opts.locationRows=[];opts.after=null;
  }
  opts.others=opts.others?.filter(pointOn);opts.far=opts.far?.filter(pointOn);
  d.tops=d.tops?.filter(pointOn);
  d.overlayOn=d.overlayOn&&flags.overlay;
  d.surfaces=d.surfaces?.filter(x=>keyOn(x.key)&&(flags.surfaces||d.overlayOn));
  if(!flags.surfaces&&!d.overlayOn)d.surfaceError=null;
  d.showWells=!onMap||!!$("lyWells")?.checked;
  if(onMap){
   const passes=api.wellFilter?.()||(()=>true);
   d.wells=d.showWells&&raw.wells?{...raw.wells,list:raw.wells.list.filter(w=>passes(w.p)&&(!w.partsOnly||$("lyBottomHole").checked))}:null;
   const county=$("fCounty").value;
   d.facilities=$("lyFacilities").checked?raw.facilities.filter(h=>!county||h.feature.properties.county===county):[];
  }
  if(!d.wells?.at||!d.wells.list.some(w=>apiOf(w.p)===d.api10)){d.api10=null;d.summary=null;}
  if(!d.api10&&!d.point){d.tops=null;d.topsError=null;}
  d.showOwner=onMap?Object.values(catOn).some(Boolean):!!d.owners.length;
  if(onMap){
   // A viewport request may complete after the click. Keep the original
   // regional and state hits and resolve new polygons at the original pin.
   if(raw.liveRevision!==window.NMNationalCases?.revision()&&Number.isFinite(raw.lon)&&Number.isFinite(raw.lat)){
    const live=x=>x.feature?.properties?.source==="BLM MLRS national service";
    const added=activeCases(raw.lon,raw.lat,[]).filter(live);
    d.leases=d.leases.filter(x=>!live(x)).concat(added.filter(x=>x.slot==="leases"));
    d.agreements=d.agreements.filter(x=>!live(x)).concat(added.filter(x=>x.slot==="agreements"));
    d.cases=d.cases.filter(x=>!live(x)).concat(added.filter(x=>x.slot==="participating"));
   }
   d.owners=d.owners.filter(o=>catOn[o.category]!==false);
   const on=x=>x.kind==="state"?!!$("lyStateLeases")?.checked:api.caseOn(x.slot,x.feature.properties);
   d.leases=d.leases.filter(on);d.agreements=d.agreements.filter(on);d.cases=d.cases.filter(on);
  }
  d.showProduction=!onMap||!!$("lyProduction")?.checked;
  if(!d.showProduction)d.grid=null;
  d.other=d.other.filter(h=>!h.available||h.available());
  return {d,opts};
 }
 function render(raw,options={},refreshing=false){
  current={raw,options};
  if(!refreshing)wellOpened(null);
  const {d,opts}=project(raw,options);
  body.replaceChildren();
  htitle.textContent=opts.title||"At this point";
  sub.textContent=opts.subtitle||(Number.isFinite(d.lat)?d.lat.toFixed(5)+", "+d.lon.toFixed(5):"");
  panel.dataset.view=opts.view||"map2d";
  if(d.point)panel.dataset.point=d.point.id;else delete panel.dataset.point;
  const owner=panel.dataset.owner,AF=window.NMAutofitUI,helpers={section,rows,item,none,recordRow,srpLink,caseRecord};
  for(const blk of opts.before||[])blk(body,helpers);
  if(opts.isolated)return;
  const pt=d.point,ocd0=d.api10&&d.wells?.at?d.wells.list.find(w=>!w.p.manual&&apiOf(w.p)===d.api10)?.p:null;
  const NOTREF="reported, not reference-grade",EST="source estimate, assumption-derived, never measured";
  const WHY={reported_top:"reported tops carry no pressure",supplied_zero:"the source supplies 0 psi here, unverified",missing:"no source estimate here",mixed_or_invalid:"source inputs here are incomplete"};
  // 0 The formation point itself
  if(pt){const I=section("Formation point","point");
   rows(I,[["Point ID",pt.id],["API",pt.api||"none recorded"],["Well name",ocd0?.[3]],["Operator",ocd0?.[6]],
    ["Formation",pt.name+" ["+pt.key+"]"],["Top",Number.isFinite(pt.top)?fmtN(pt.top,1)+" ft, positive down":"no value"],["Base",Number.isFinite(pt.base)?fmtN(pt.base,1)+" ft":null],
    ["Pressure",Number.isFinite(pt.psi)&&pt.psi>0&&!(pt.psiMethod===2&&d.flags.regional===false)?fmtN(pt.psi)+" psi ("+EST+"; method "+pt.psiMethod+")":null],["Source",pt.source==="ref"?"Reference":NOTREF]]);
   if(opts.others?.length){const D=el("details",null,null,I);el("summary",null,"Other formation points within "+NEAR_FT+" ft ("+opts.others.length+")",D);D.open=opts.others.length<=6;
    for(const p of opts.others.slice(0,60)){const b=item(D,p.name+" ["+p.key+"] · "+(Number.isFinite(p.top)?fmtN(p.top,1)+" ft":"no top"),["API "+(p.api||"none")+" · "+p.label],()=>opts.openOther(p));b.dataset.point=p.id;}
    if(opts.others.length>60)el("div","mcp-note","Nearest 60 listed.",D);}
  }
  // 1 Location / legal section
  const L1=section("Location / legal section","location");
  const s=d.location.section,secOn=d.flags.sections,twpOn=d.flags.townships;
   const county=(!d.onMap||$("lyCounty")?.checked)&&d.location.county;
  rows(L1,[["PLSS section",pt&&secOn?(pt.cell||"none — outside the schematic PLSS grid"):null],
   [pt?"Records section":"Section",secOn&&s?"Sec "+s.sec:null],["Township / range",twpOn?d.location.township:null],
   ["County",county?county+" County":null],["PLSS key",secOn?s?.key:null],["PLSS ID",secOn?s?.plssid:null],
   ["Source",secOn||twpOn||county?[secOn||twpOn?"BLM PLSS":null,county?"bundled county boundaries":null].filter(Boolean).join(" · "):null],
   ["Coordinates",Number.isFinite(d.lat)?d.lat.toFixed(5)+", "+d.lon.toFixed(5)+" (WGS84)":null],...(opts.locationRows||[])]);
  if((secOn||twpOn)&&!s&&!d.location.township)none(L1,"Outside the bundled PLSS grid.");
  if(d.facilities.length){
   const F=section("OCD facilities at this point ("+d.facilities.length+")","facilities");
   for(const h of d.facilities){
    const f=h.feature.properties;
    const row=recordRow(F,f.name||f.id,[f.type,f.status],null,box=>{
     const outside=f.county==="CHECK"&&window.NM_COUNTIES?.features?.length&&
      !cntIdx.find(f.longitude,f.latitude).length;
     rows(box,[["Facility ID",f.id],["Name",f.name],["Type",f.type],["Status",f.status],
      ["Operator (OGRID name)",opNote(f.ogrid_name,f.ogrid_name_recorded)||"Not recorded"],["District",f.district||f.district_code],
      ["County",f.county],["ULSTR",f.ulstr||"Not recorded"],["Latitude",f.latitude],["Longitude",f.longitude],
      ["County check",outside?"OCD coordinates fall outside all mapped New Mexico counties. Verify the location with OCD before assigning a county.":null],
      ["Coordinate note",f.coordinateNote]]);
     if(window.NMSourceFlag)NMSourceFlag.show(box,"facilities",f);
    });
    if(!refreshing&&h===d.facilities[0])row.restore();
   }
  }
  // Tops at this well, from the shared point set
  if(d.tops?.length||d.topsError){const T=section("Formation tops at this well"+(d.api10?" · API "+d.api10:""),"tops");
   if(d.topsError)none(T,"tops could not load: "+d.topsError);
   else if(!d.tops?.length)none(T,"none — no formation top carries this API");
   else{const tb=el("table",null,null,T),hr=el("tr",null,null,tb);for(const h of ["Formation","Top ft","Pressure psi (estimate)","Source"])el("td",null,h,hr).style.fontWeight="600";
    for(const x of d.tops){const tr=el("tr",null,null,tb);tr.dataset.point=x.id;if(pt&&x.id===pt.id)tr.style.background="#e6f3f1";
     el("td",null,x.name+" ["+x.key+"]",tr);el("td",null,Number.isFinite(x.top)?fmtN(x.top,1):"no value",tr);el("td",null,Number.isFinite(x.psi)&&x.psi>0&&!(x.psiMethod===2&&d.flags.regional===false)?fmtN(x.psi):"no value",tr);el("td",null,x.source==="ref"?"Reference":NOTREF,tr);}
    el("div","mcp-note","As-reported feet; datum and MD/TVD unverified. Pressure: "+EST+".",T);}
  }
  // Surfaces that are on
  if(d.surfaceError)none(section("Formation surfaces on","surface"),"surfaces could not be read: "+d.surfaceError);
  else if(d.surfaces?.length){const F=section("Formation surfaces on ("+d.surfaces.length+")","surface");

   const pressureMetric=d.pressureMetric;
   for(const x of d.surfaces){
    const rep=x.reported,where=rep?NOTREF:"Reference",psi=(v,st,reg)=>v!=null?fmtN(v)+" psi ("+EST+(reg?"; includes a regional estimate":"")+")":"no value — "+(WHY[st]||"no source estimate here");
    const t=rows(F,[["Surface",x.name+" ["+x.key+"]"],...(d.flags.surfaces?[
     [x.value==null?"At this point":"Depth here",x.value==null?"no value — this surface does not cover the point":fmtN(x.value)+" ft, positive down ("+where+")"],
     ["Pressure here",x.value==null||x.regional&&d.flags.regional===false?null:psi(x.psi,x.psiStatus,x.regional)]]:[]),
     ["PLSS overlay (section center)",!d.overlayOn?null:x.inGrid===false?"no value — no schematic grid cell for this section":x.sectionValue==null?"no value — the surface does not cover the section center":
      fmtN(x.sectionValue)+" ft"+(x.sectionReported?" ("+NOTREF+")":"")+" · "+(x.sectionPsi!=null&&!(x.sectionRegional&&d.flags.regional===false)?fmtN(x.sectionPsi)+" psi (source estimate)":"no pressure value")+(pressureMetric?" · shaded by pressure":" · shaded by depth")]]);
    t.dataset.surface=x.key;t.style.borderTop="1px solid #eee7d8";
   }
   if(d.surfaces.length)el("div","mcp-note","Surfaces are schematic; datum unverified."+(d.surfaces.some(x=>x.reported)?" "+(window.NMReferenceFaces.binding().reportedCaveat||"")+".":""),F);
  }
  // 2 Wells
  if(d.showWells){
  const W=d.wells;
  const S=section(W?.list?.length?(W.at?"Wells at this point ("+W.list.length+")":"Nearest well"):"Wells","wells");
  if(W?.list?.length){
   const direct=W.at&&W.list.find(w=>Number.isFinite(w.px));
   for(const w of W.list){const p=w.p;
    const row=recordRow(S,p.manual?p[3]+" · "+NMManualWells.label(p.manual):(p[3]||"OCD well")+" · API "+p[2],["Operator: "+(opNote(p[6],opRecorded(p))||"—")+" · Status: "+((p.manual?window.NMManualWells.shownStatus(p):p[5])||"—")+(p[4]?" · "+p[4]:""),W.at?null:"≈"+fmtN(w.m)+" m from the point"],()=>d.onMap&&!p.manual&&api.openWell?.(String(p[2]).replace(/-/g,""),p),box=>wellRecord(box,p),
     shown=>{if(!d.onMap)return;if(shown)wellOpened(p[2]);else if(openedWell===p[2])wellOpened(null);});
    row.dataset.wellApi=p[2];
    if(!refreshing&&w===direct){row.restore();if(d.onMap)wellOpened(p[2]);}
   }
   if(W.note)el("div","mcp-note",W.note,S);
  }else none(S,"none — no OCD well at or near this point");
  }
  // Production and DCA of this one well
  if(d.api10&&d.showProduction){const Q=section("Well production and DCA · API "+d.api10,"wellprod"),w=d.summary;
   if(d.summaryError)none(Q,"production summary could not load: "+d.summaryError);
   else if(!w)none(Q,"CHECK · No matched GO-TECH production summary for this API.");
   else rows(Q,[["Cumulative",(w.cum_oil==null?"CHECK · unavailable":fmtN(w.cum_oil))+" bbl oil · "+(w.cum_gas==null?"CHECK · unavailable":fmtN(w.cum_gas))+" Mcf gas"],["Last 12 months",(w.oil12==null?"CHECK · unavailable":fmtN(w.oil12))+" bbl · "+(w.gas12==null?"CHECK · unavailable":fmtN(w.gas12))+" Mcf"],
    ["Last report / 3-mo avg",(w.last_ym||"—")+" · "+(w.cur_oil==null?"CHECK · unavailable":fmtN(w.cur_oil))+" bbl · "+(w.cur_gas==null?"CHECK · unavailable":fmtN(w.cur_gas))+" Mcf"],["First month",w.first_ym],["Reporting group",(w.formations||[]).join(", ")]]);
   if(AF&&w){const holder=el("div",null,null,Q);dcaBlock(holder,null,null,"well");
    AF.loadData().then(()=>{const X=AF._internals;holder.replaceChildren();dcaBlock(holder,{res:X.rollupFull([d.api10],X.data().wells,X.ext().wells,X.params()),horizon:AF.horizon(owner)},()=>{if(owner==="map2d")AF.selectWell(d.api10);AF.openWellPlot(d.api10,owner);},"well");}).catch(e=>{holder.textContent="Auto-fit unavailable: "+(e.message||e);});}
  }
  // 3 Surface ownership — drawing and raw lookup stay independent of popup visibility.
  if(d.showOwner){
  const O=section("Surface owner","owner");
  if(!d.ownerLoaded)none(O,"surface ownership data could not load").dataset.state="not-loaded";
  else if(!d.owners.length){const n=none(O,"No enabled SMA category covers this point.");n.dataset.state="none";}
  else for(const o of d.owners){const r=el("div",null,null,O);r.dataset.state="owner";r.dataset.category=o.category;const sw=el("span","sw",null,r);sw.style.background=CAT_COLOR[o.category]||"#777";
   el("span",null,o.category+" · "+o.ADMIN_AGENCY_CODE+(o.ADMIN_UNIT_NAME?" · "+o.ADMIN_UNIT_NAME:""),r);}
  if(d.ownerLoaded&&d.owners.length>1)el("div","mcp-note","More than one agency polygon covers this point after simplification (boundary).",O);
  if(d.owners.length){el("div","mcp-note","Source: BLM Surface Management Agency (SMA)",O);
   if(window.NMSourceFlag)NMSourceFlag.show(O,"surface_ownership");}
  }
  // 4 Leases (numbers + lessee)
  if(d.recordsError)none(section("Leases and agreements","records"),"Records could not load: "+d.recordsError);
  if(d.onMap?api.caseOn?.("leases")||$("lyStateLeases")?.checked:d.leases.length){
  const LS=section("Leases ("+d.leases.length+")","leases");
  if(d.onMap&&$("lyStateLeases")?.checked&&d.sloError)none(LS,"State lease data could not load: "+d.sloError);
  else if(!d.leases.length)none(LS,window.NMNationalCases?.message("leases")||"No enabled lease covers this point.");
  for(const x of d.leases){
   const kind=x.kind==="state"?"stateLease":"leases";
   const b=recordRow(LS,(x.kind==="state"?"State lease (SLO) ":"BLM lease ")+x.nr,[
    x.kind==="state"?"Lessee: "+(x.lessee||"not recorded"):"Lessee: not in the bundled MLRS extract"+(x.name?" · "+x.name:""),
    [x.disp,x.acres!=null?fmtN(x.acres,2)+" acres":null,x.prod].filter(Boolean).join(" · ")],()=>d.onMap&&api.openCase?.(kind,x.feature),box=>caseRecord(box,kind,x.feature.properties));
   if(kind==="leases")srpLink(b,x.nr);
   b.dataset.lease=x.nr;b.dataset.leaseKind=x.kind;
   if(AF&&x.feature?.properties?.source!=="BLM MLRS national service"){const holder=el("div",null,null,LS);AF.summaryFor("lease",x.id,owner).then(sm=>{holder.replaceChildren();dcaBlock(holder,sm,()=>AF.selectLease(x.id,owner),"lease");}).catch(()=>{});}
  }
  }
  // 5 Agreements (numbers + name)
  if(d.onMap?api.caseOn?.("agreements"):d.agreements.length){
  const AG=section("Agreements ("+d.agreements.length+")","agreements");
  if(!d.agreements.length)none(AG,window.NMNationalCases?.message("agreements")||"No enabled agreement covers this point.");
  for(const x of d.agreements){
   const b=recordRow(AG,"Agreement "+x.nr+(x.name?" — "+x.name:""),[[x.disp,x.prod,x.acres!=null?fmtN(x.acres,2)+" acres":null].filter(Boolean).join(" · ")],()=>d.onMap&&api.openCase?.("agreements",x.feature),box=>caseRecord(box,"agreements",x.feature.properties));
   srpLink(b,x.nr);
   b.dataset.agreement=x.nr;
   if(AF&&x.feature?.properties?.source!=="BLM MLRS national service"){const holder=el("div",null,null,AG);AF.summaryFor("agreement",x.id,owner).then(sm=>{holder.replaceChildren();dcaBlock(holder,sm,()=>AF.selectAgreement(x.id,owner),"agreement");}).catch(()=>{});}
  }
  }
  if(d.cases.length){
   const B=section("BLM cases ("+d.cases.length+")","cases");
   for(const x of d.cases){
    const p=x.feature.properties;
    const r=recordRow(B,api.caseLabels[x.slot]+" · "+(x.nr||x.name||x.prod),
     [p.prod,[p.disp,p.cmmdty,p.acres!=null?fmtN(p.acres,2)+" acres":null].filter(Boolean).join(" · ")],
     ()=>d.onMap&&api.openCase?.(x.slot,x.feature),box=>caseRecord(box,x.slot,p));
    r.dataset.case=x.slot;r.dataset.serial=x.nr;srpLink(r,x.nr);
   }
  }
  // 6 Production cell + section auto-fit DCA
  if(d.showProduction){
  const G=section(d.grid?"Production cell · "+d.grid.metric:"Production cell","production");
  if(d.grid){
   // Section cell -> that section's auto-fit DCA; township cell (township grid mode) -> that township's (Amendment 3: every level).
   const lbl=d.grid.label||"",cellKind=lbl.startsWith("Section ")?"sections":lbl.startsWith("Township ")?"townships":null;
   const cellKey=cellKind==="sections"?lbl.slice(8):cellKind==="townships"?lbl.slice(9):null,cellWhat=cellKind==="townships"?"township":"section";
   const cellBtn=item(G,d.grid.label,["Reported: "+d.grid.value,d.grid.count,d.grid.source],
    cellKey&&AF?()=>{AF.selectCell(cellKind,cellKey,owner);d.grid.open?.();raisePane();}:d.grid.open);
   cellBtn.dataset.cell=d.grid.label;
   if(cellKey&&AF){const holder=el("div",null,null,G);dcaBlock(holder,null,null,cellWhat);
    AF.summaryFor(cellKind,cellKey,owner).then(sm=>{holder.replaceChildren();dcaBlock(holder,sm,()=>{AF.selectCell(cellKind,cellKey,owner);},cellWhat);}).catch(e=>{holder.textContent="Auto-fit unavailable: "+(e.message||e);});}
  }else none(G,"CHECK · No production grid cell at this point.");
  }
  for(const blk of opts.after||[])blk(body,helpers);
  // 8 Other enabled features
  if(opts.far?.length){const X=section("Also under this click at this zoom ("+opts.far.length+")","other");
   for(const p of opts.far.slice(0,30))item(X,p.name+" ["+p.key+"] · "+(Number.isFinite(p.top)?fmtN(p.top,1)+" ft":"no top"),["API "+(p.api||"none")+" · "+p.label],()=>opts.openOther(p)).dataset.point=p.id;
   if(opts.far.length>30)el("div","mcp-note","First 30 listed. Zoom in to separate the rest.",X);}
  if(d.other?.length){
   const X=section("Other features at this point","other");
   for(const h of d.other){
    const values=h.records||[h.record?.()];
    for(const record of values){
     const title=h.records?"Startup rate · API "+record.api:h.label;
     const preview=h.records?[record.name,record.month]:h.preview||[];
     if(!record){el("div","mcp-note",[title,...preview].filter(Boolean).join(" · "),X);continue;}
     const r=recordRow(X,title,preview,h.open,box=>{
      el("div","mcp-note","Source: "+h.source,box);
      if(window.NMSourceFlag)NMSourceFlag.show(box,h.sourceId||h.kind,record);
      const fields=Object.entries(record).filter(([,v])=>v!=null&&v!=="");
      rows(box,fields.map(([k,v])=>[k.replace(/_/g," "),typeof v==="object"?JSON.stringify(v):String(v)]));
     });
     r.dataset.kind=h.kind;
    }
   }
  }
 }
 // Rerender from the same pick, preserving open records, scroll and placement.
 // Closures for a late DCA response only write into their original, detached holder.
 let refreshQueued=false;
 function refresh(){
  if(panel.hidden||!current||refreshQueued)return;
  refreshQueued=true;
  queueMicrotask(()=>{
   refreshQueued=false;
   if(panel.hidden||!current)return;
   const {raw,options}=current,y=body.scrollTop;
   const expanded=new Set([...body.querySelectorAll(".mcp-item[aria-expanded=true]")].map(b=>b.textContent));
   if(panel.dataset.view==="map2d"&&raw.location&&$("lyProduction")?.checked&&raw.grid){
    raw.grid=api.gridInfo(raw.sec,raw.twp);
   }
   render(raw,options,true);
   for(const row of body.querySelectorAll(".mcp-row"))if(expanded.has(row.firstChild.textContent))row.restore?.();
   // A filter can remove the opened well's row; its record is then closed.
   if(openedWell&&![...body.querySelectorAll(".mcp-row")].some(row=>row.dataset.wellApi===openedWell&&row.firstChild.getAttribute("aria-expanded")==="true"))wellOpened(null);
   body.scrollTop=y;clampToHost();
  });
 }
 const refreshMap=()=>{if(panel.dataset.view==="map2d")refresh();};
 document.addEventListener("change",e=>{
  if(e.target?.matches?.('input[type=checkbox],input[name=grid],select')&&!panel.contains(e.target)&&
     !e.target.closest("#nm-contour,#nm-3d-workbench,#sl-panel"))refreshMap();
 });
 ownListeners.add(refreshMap);
 window.NMSublayers?.watch(refreshMap);
 for(const [view,store] of Object.entries(window.NMMapStates)){
  store.subscribe(()=>{if(panel.dataset.view===view)refresh();});
 }
 window.addEventListener("nm-ref-faces-change",refreshMap);
 async function open(e){
  useHost(map.getContainer());panel.style.zIndex="";
  const t=++ticket;last={lat:e.latlng.lat,lng:e.latlng.lng};current=null;
  if(pin)map.removeLayer(pin);
  pin=L.circleMarker(e.latlng,{pane:"nmClickPin",radius:6,weight:2,color:"#c2410c",fill:false,interactive:false}).addTo(map);
  const cp=(e&&e.latlng&&map.latLngToContainerPoint)?(()=>{const pt=map.latLngToContainerPoint(e.latlng),hr=hostRect();return {x:hr.left+pt.x,y:hr.top+pt.y};})():null;panel.hidden=false;place(cp);body.replaceChildren();el("div","mcp-note","Reading the map's records at this point…",body);
  sub.textContent=e.latlng.lat.toFixed(5)+", "+e.latlng.lng.toFixed(5);
  try{
   const hits=api.geoPointsAt?.(e.layerPoint||map.latLngToLayerPoint(e.latlng))||[];
   if(!e.manualId&&hits.length){await fillPoint(hits[0],hits.slice(1),t,{cp,view:"map2d",layerPoint:e.layerPoint});return;}
   const d=await collect(e.latlng,e.layerPoint,{manualId:e.manualId});if(t!==ticket)return;render(d);place(cp);
   if(e.manualId){
    const row=[...body.querySelectorAll(".mcp-row")].find(r=>r.dataset.wellApi===e.manualId);
    if(row)body.scrollTop+=row.getBoundingClientRect().top-body.getBoundingClientRect().top-6;
   }
   panel.dataset.ready=String(t);} // re-place at full height so it stays inside the map
  catch(err){if(t===ticket){body.replaceChildren();el("div","mcp-note","Could not read this point: "+(err.message||err),body);}}
 }
 /* Legal records use the OCD well point when the API joins, otherwise the pick's
    registered position. Visible formations always belong to the caller. */
 const NEAR_FT=300;
 // Measure distance on the ground within the host's visible formation set.
 async function nearPoints(p,extra,view){
  const G=window.NMGeologyPoints,keys=[...new Set([p.key,...G.shownKeys(window.NMMapStates[view]),...(extra||[]).map(m=>m?.key).filter(Boolean)])];
  return (await Promise.all(keys.map(G.load))).flat().filter(q=>q.id!==p.id).map(q=>({q,d:Math.hypot(q.x-p.x,q.y-p.y)})).filter(h=>h.d<=NEAR_FT)
   .sort((a,b)=>a.d-b.d||a.q.id.localeCompare(b.q.id)).map(h=>h.q);
 }
 // under = points overlapping the click on screen that are farther away than that (2D map, zoomed out).
 async function fillPoint(p,under,t,o){
  const others=await nearPoints(p,o.extra,o.view),near=new Set(others.map(q=>q.id)),far=under.filter(q=>q.id!==p.id&&!near.has(q.id));
  const wellsOn=()=>o.view!=="map2d"||$("lyWells")?.checked;
  const ocd=p.api10&&wellsOn()?await pointForApi(p.api10):null,own=p.lat==null?null:L.latLng(p.lat,p.lng);
  // On the 2D canvas retain the actual hit position, even when a schematic
  // formation point and its API-joined well have different coordinates.
  const latlng=o.layerPoint?map.layerPointToLatLng(o.layerPoint):ocd?.latlng||own;
  const wells=ocd?{at:true,list:ocd.list.map(q=>({p:q,m:0})),note:"Joined by API to the OCD well inventory."}:null;
  const nearby=o.layerPoint?await api.wells?.(latlng,o.layerPoint):null;
  const combined=wells&&nearby?.at?{...wells,list:[...nearby.list,...wells.list.filter(w=>!nearby.list.some(h=>apiOf(h.p)===apiOf(w.p)))],note:nearby.list.some(w=>w.p.manual)?"Displayed wells and matching API records. Manual wells are labeled MANUAL.":"Displayed OCD wells and matching API records."}:wells||nearby;
  const d=await collect(latlng,o.layerPoint,{view:o.view,point:p,wells:combined,extra:o.extra});if(t!==ticket)return;
  render(d,{view:o.view,extra:o.extra,before:o.before,title:p.name+" · "+(p.api10?"API "+p.api10:"point "+p.id),subtitle:"Point "+p.id,others,
   openOther:q=>showPoint({point:q,hostEl:o.hostEl,view:o.view,at:o.cp,extra:o.extra,leave:o.leave}),
   locationRows:()=>[["Records read at",o.layerPoint?"Clicked map location":ocd?(wellsOn()?"OCD well point for this API":"Geographic registration of this pick"):own?"Schematic position":"No map position"]],
   far,after:o.view!=="map2d"&&latlng?[b=>{const go=el("button","mcp-item","Show on 2D map",b);go.type="button";go.dataset.showOn2d="1";go.onclick=()=>{o.leave?.();showPointOnMap(p);};}]:null});
  place(o.cp);panel.dataset.ready=String(t);last=latlng?{lat:latlng.lat,lng:latlng.lng}:null;
 }
 async function showPoint({point,pointId,others=[],hostEl=null,view="map2d",at=null,extra=null,leave=null,before=null}={}){
  useHost(hostEl||map.getContainer(),view);const onMap=host===map.getContainer();panel.style.zIndex=onMap?"":"10060";
  const t=++ticket;current=null;if(pin){map.removeLayer(pin);pin=null;}if(hl){map.removeLayer(hl);hl=null;}
  panel.hidden=false;place(at);body.replaceChildren();el("div","mcp-note","Reading this point…",body);
  try{
   if(!point){const [k,i]=String(pointId).split(":");point=(await window.NMGeologyPoints.load(k))[Number(i)];if(!point)throw Error("No formation point "+pointId);}
   if(t!==ticket)return;
   if(onMap&&point.lat!=null){const ll=L.latLng(point.lat,point.lng),q=map.latLngToContainerPoint(ll),r=hostRect();pin=L.circleMarker(ll,{pane:"nmClickPin",radius:6,weight:2,color:"#c2410c",fill:false,interactive:false}).addTo(map);at=at||{x:r.left+q.x,y:r.top+q.y};}
   await fillPoint(point,others,t,{cp:at,view,hostEl,extra,leave,before});
  }catch(err){if(t===ticket){body.replaceChildren();el("div","mcp-note","Could not read this point: "+(err.message||err),body);}}
 }
 async function showPointOnMap(p){
  if(p.lat!=null){map.setView([p.lat,p.lng],Math.max(map.getZoom(),14),{animate:false});await new Promise(r=>setTimeout(r,60));return showPoint({point:p});}
  const ocd=p.api10&&await pointForApi(p.api10);if(ocd)return showOnMap(ocd.latlng);
 }
 /* Same single panel for another view: records for a geographic point (or none), floated over hostEl. */
 async function showRecords({latlng=null,xy=null,extra=null,at=null,hostEl=null,title,subtitle,view,before,after,locationRows,wellsList,isolated=false}={}){
  useHost(hostEl||map.getContainer(),view);
  panel.style.zIndex=isolated?"52050":host===map.getContainer()?"":"10060"; // above the full-screen 3D (6000) and contour (10020) views
  const t=++ticket;current=null;if(pin){map.removeLayer(pin);pin=null;}if(hl){map.removeLayer(hl);hl=null;}
  const cp=(latlng&&host===map.getContainer()&&map.latLngToContainerPoint)?(()=>{const pt=map.latLngToContainerPoint(latlng),hr=hostRect();return {x:hr.left+pt.x,y:hr.top+pt.y};})():null;panel.hidden=false;place(cp);if(at)place(at);body.replaceChildren();el("div","mcp-note","Reading the map's records…",body);
  try{
   let d;
   // Without xy the caller lists its own surface values (they belong to its schematic position, not to latlng).
   d=isolated?{}:await collect(latlng,null,{view,xy,extra,noSurfaces:!xy,noTops:true,wells:wellsList||null});
   if(t!==ticket)return;render(d,{title,subtitle,view,before,after,locationRows,extra,isolated,noTops:true});place(at||cp);panel.dataset.ready=String(t);last=latlng?{lat:latlng.lat,lng:latlng.lng}:null;
  }catch(err){if(t===ticket){body.replaceChildren();el("div","mcp-note","Could not read the records: "+(err.message||err),body);}}
 }
 /* Joins used by the other views (3D pick, 2D contours): API -> the 2D map's OCD well point; legal section lookups. */
 async function pointForApi(id10){
  const pts=await api.wellPoints?.()||[];
  const list=pts.filter(p=>!p.manual&&String(p[2]??"").replace(/-/g,"").slice(0,10)===id10&&Number.isFinite(p[0])&&Number.isFinite(p[1]));
  if(!list.length)return null;
  const xy=[...new Set(list.map(p=>p[0]+","+p[1]))];
  return {latlng:L.latLng(list[0][1],list[0][0]),list,distinctPoints:xy.length};
 }
 function sectionAt(latlng){lazyIdx();return secIdx.find(latlng.lng,latlng.lat)[0]?.properties?.key||null;}
 function sectionCentroid(key){
  const f=(window.NM_SECTIONS?.features||[]).find(x=>x.properties?.key===key);if(!f)return null;
  try{return L.geoJSON(f).getBounds().getCenter();}catch{return null;}
 }
 let hl=null;
 $("lyProduction")?.addEventListener("change",()=>{
  if(hl&&!$("lyProduction").checked){map.removeLayer(hl);hl=null;}
 });
 async function showOnMap(latlng,{zoom=14}={}){
  const ll=L.latLng(latlng);
  map.setView(ll,Math.max(map.getZoom(),zoom),{animate:false});
  await new Promise(r=>setTimeout(r,60));
  lazyIdx();const sec=secIdx.find(ll.lng,ll.lat)[0];
  if(hl){map.removeLayer(hl);hl=null;}
  if(sec&&$("lyProduction")?.checked)hl=L.geoJSON(sec,{pane:"nmClickPin",interactive:false,style:{color:"#c2410c",weight:3,dashArray:"6 4",fill:true,fillColor:"#f97316",fillOpacity:.08}}).addTo(map);
  await open({latlng:ll,layerPoint:map.latLngToLayerPoint(ll)});
  return sec?.properties?.key||null;
 }
 // Close when the 2D map is hidden and the panel belongs to the map.
 new MutationObserver(()=>{if(map.getContainer().hidden&&!panel.hidden&&(!host||host===map.getContainer()))hide();}).observe(map.getContainer(),{attributes:true,attributeFilter:["hidden"]});
 return {open,hide,refresh,showRecords,showPoint,showPointOnMap,pointForApi,sectionAt,sectionCentroid,showOnMap,highlighted:()=>hl?1:0,register:fn=>providers.push(fn),ownersAt,ensureOwnership,ensureRecords,recordsAt,
  ownershipBase:ownBase,ownershipCategories:()=>({...catOn}),setOwnershipCategory:(c,on)=>{setCat(c,on);restyle();buildLegend();},
  ownershipVisibleCats:()=>ownLayer&&map.hasLayer(ownLayer)?TOGGLE_CATS.filter(c=>catOn[c]):[],onOwnership:f=>ownListeners.add(f),CATS,
  ownershipDrawnCounts:()=>{const out={};if(!ownLayer||!map.hasLayer(ownLayer))return out;ownLayer.eachLayer(l=>{const c=l.feature.properties.category;const vis=l.options.fill!==false&&l.options.fillOpacity>0;out[c]=(out[c]||0)+(vis?1:0);});return out;},
  basemapMode:()=>basemapMode,
  status:()=>({open:!panel.hidden,last,ready:panel.dataset.ready===String(ticket),ownershipLoaded:!!ownData,ownershipOn:!!(ownLayer&&map.hasLayer(ownLayer)),basemap:basemapMode,view:panel.dataset.view,sections:[...body.querySelectorAll("section")].map(s=>s.dataset.section)})};
}
window.NMClickPanel={mount};
})();
