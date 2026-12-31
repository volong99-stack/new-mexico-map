(() => {
"use strict";
let sublayers,resizeObserver;
window.NM_SURFACE_LINKS=Object.create(null);window.NM_LINK_PRODUCTION=Object.create(null);
const SOURCE_AGE={
 plss:"Bundled BLM PLSS; individual survey dates vary.",
 leases:"Bundled BLM MLRS exhibit, Dec 19, 2026; boundaries from legal land descriptions.",
 agreements:"Bundled BLM MLRS exhibit, Dec 19, 2026; boundaries from legal land descriptions.",
 ose:"Historical NMOSE points of diversion, June 30, 2026; not OCD wells."
};
const FIELDS=[
 ["plss","BLM section grid","data/sections.js","NM_SECTIONS","#597e8b"],
 ["plssNow","Current BLM PLSS (four checked sample polygons)","surface-link/current-public.js","NM_LINK_UPDATES","#285799"],
 ["leases","BLM leases (bundled)","data/leases.js","NM_LEASES","#b66936"],
 ["leases2026","BLM leases (current bounded sample)","surface-link/current-public.js","NM_LINK_UPDATES","#d27024"],
 ["agreements","BLM agreements","data/agreements.js","NM_AGREEMENTS","#8939a0"],
 ["agreementsNow","BLM agreements (current bounded sample)","surface-link/current-public.js","NM_LINK_UPDATES","#a23489"],
 ["participating","Participating areas","data/participating.js","NM_PARTICIPATING","#197e7e"],
 ["row","Rights of way","data/rights-of-way.js","NM_RIGHTS_OF_WAY","#a78519"],
 ["minmat","Mineral materials","data/mineral-materials.js","NM_MINERAL_MATERIALS","#8d5840"],
 ["nonenergy","Non-energy leasables","data/non-energy-leasables.js","NM_NON_ENERGY","#874067"],
 ["acq","Acquisitions","data/acquisitions.js","NM_ACQUISITIONS","#278a56"],
 ["lpe","LUA leases/permits/easements","data/lua-lpe.js","NM_LUA_LPE","#6663ae"],
 ["mining","Mining claims","data/mining-claims.js","NM_MINING_CLAIMS","#946612"],
 ["geo","Geothermal leases","data/geothermal.js","NM_GEOTHERMAL","#b86138"],
 ["loc","Locatable plans","data/locatable-plans.js","NM_LOCATABLE_PLANS","#43a548"],
 ["ose","Historical OSE diversions","OSE-Overlay-QA/ose-layer.js","OSE_LOCAL","#197baa"],
];
const BLM_NOTE="Bundled BLM map, Dec 19, 2026; not a surveyed boundary or lease-interest determination.";
const WGS_NOTE="OCD approximate reported surface point; not a surveyed pick location, elevation, or well path.";
const h=(p,k,v)=>{const e=document.createElement(k);if(v!=null)e.textContent=v;p.append(e);return e};
const aid=v=>{const t=String(v??"").replace(/[\s-]/g,"");return /^30\d{3}\d{5}$/.test(t)?t:null;};
const legal=s=>{const m=String(s||"").toUpperCase().match(/(?:^|-)(\d{1,2})-0*(\d{1,2})S-0*(\d{1,2})E$/);return m?"T"+(+m[2])+"S R"+(+m[3])+"E S"+(+m[1]):null};
const canonicalSection=s=>String(s||"").trim().toUpperCase().replace(/\b([TRS])0+(?=\d)/g,"$1");
function sourceSections(g,p){
 if(!g||!Array.isArray(g.cells)||g.origin_ft?.length!==2||!Number.isFinite(p?.x)||!Number.isFinite(p?.y))return [];
 const [dx,dy]=g.origin_ft, all=new Map();
 for(const c of g.cells){
  const bounds=[c.x0+dx,c.y0+dy,c.x1+dx,c.y1+dy];
  if(bounds.every(Number.isFinite)&&p.x>=bounds[0]&&p.x<=bounds[2]&&p.y>=bounds[1]&&p.y<=bounds[3]){
   const key=canonicalSection(c.township+" "+c.range+" S"+c.section);
   all.set(key+"|"+bounds.join(","),{key,bounds});
  }
 }
 return [...all.values()];
}
const poly=g=>g?.type==="Polygon"?[g.coordinates]:g?.type==="MultiPolygon"?g.coordinates:[];
const rings=(x,y,p)=>{let odd=false;for(let i=0,j=p.length-1;i<p.length;j=i++){
 const a=p[i],b=p[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])odd=!odd;
 }return odd};
const inPoly=(x,y,g)=>poly(g).some(r=>r.length&&rings(x,y,r[0])&&!r.slice(1).some(t=>rings(x,y,t)));
function bounds(g){
 let b=[Infinity,Infinity,-Infinity,-Infinity];function add(a){
 if(typeof a?.[0]==="number"&&Number.isFinite(a[0])&&Number.isFinite(a[1])){b[0]=Math.min(b[0],a[0]);b[1]=Math.min(b[1],a[1]);b[2]=Math.max(b[2],a[0]);b[3]=Math.max(b[3],a[1]);}
 else if(Array.isArray(a))a.forEach(add);
 }add(g?.coordinates);return b
}
const overlap=(a,b)=>a[0]<=b[2]&&b[0]<=a[2]&&a[1]<=b[3]&&b[1]<=a[3];
const put=(p,text)=>{if(text!=null)p.textContent=text};
let panel=null,loadApi=null,epoch=0,drawEpoch=0,cur=null,marker=null,renderRecords=[],pending=true,selectedOld=null;
const cache=new Map(),layerCache=new Map(),controls=new Map();
let root,title,status,details,map,layers,limit,caseList,axis,refRaw,pointUI,age,selectedCase,prod,linkedBlm;
const linkedPanels=[];
let observer=null,activeDock=null,nativeOutline,contextOpacity;
let focusControl;
function mountDock(dock,notify,onFocus){
 activeDock=dock||null;observer=typeof notify==="function"?notify:null;
 (dock||document.body).append(root);root.classList.toggle("sl-docked",!!dock);
 if(nativeOutline)nativeOutline.closest("label").hidden=!dock;
 focusControl.hidden=!dock;focusControl.disabled=true;focusControl.onclick=()=>onFocus?.();
}
function publish(report=[]){
 if(!observer)return;
 const v=visiblePoint();focusControl.disabled=!v||!nativeOutline?.checked;
 observer({open:!root.hidden,pending,cur,can:!!cur?.can,activeGeographicPoint:v,outline:!!nativeOutline?.checked,report:report.map(({id,name,hits,visible,error})=>({id,name,hits,visible,error}))});
}
const labels=x=>Array.isArray(x)?x.join(" / "):String(x??"");
function asset(path,key){if(!cache.has(path))cache.set(path,loadApi(path).then(()=>{const v=window[key];if(!v)throw Error("Local source asset unavailable.");return v}).catch(e=>{cache.delete(path);throw e}));return cache.get(path)}
function close(opts={}){if(!root)return;clearContextPick();++epoch;++drawEpoch;root.hidden=true;renderRecords=[];selectedCase=null;pending=true;cur=null;publish();observer=null;if(opts.returnFocus!==false)pointUI?.focus?.()}
function button(p,v,c){const b=h(p,"button",v);b.type="button";b.addEventListener("click",c);return b}
function check(p,key,name,on){
 const l=h(p,"label"),c=h(l,"input");c.type="checkbox";c.checked=on;c.setAttribute("aria-label",name);h(l,"span",name);controls.set(key,c);
 c.onchange=()=>{selectedCase=null;linkedPanels.forEach(f=>f());if(key==="production")renderProduction();else drawAsync();refreshContextPick()};
 return c
}
// This companion can be launched from two different viewers. Recreate its
// controls when the owner changes, keeping only the loaded source data shared.
function prepare(owner){
 if(root?.dataset.owner===owner)return;
 if(root){
  close({returnFocus:false});resizeObserver.disconnect();root.remove();
  controls.clear();linkedPanels.length=0;
 }
 sublayers=window.NMSublayers.create(owner,"linkedSublayers");
 const store=window.NMMapStates[owner],saved=store?.read("linkedSurface")||{};
 root=h(document.body,"section");root.id="sl-panel";root.hidden=true;root.setAttribute("aria-label","Surface context linked to the selected reference record");
 root.dataset.owner=owner;
 const head=h(root,"header");title=h(head,"strong","Reference point / surface context");const actions=h(head,"div");focusControl=button(actions,"Focus linked section",()=>{});button(actions,"Close surface context",close);
 const body=h(root,"div");body.className="sl-body";
 const rail=h(body,"aside"),view=h(body,"div");view.className="sl-view";
 status=h(rail,"p");status.setAttribute("role","status");
 details=h(rail,"div");refRaw=h(rail,"p");age=h(rail,"small");
 const opts=h(rail,"details");opts.open=saved.expanded!==false;h(opts,"summary","Surface layers and filters");
 opts.addEventListener("toggle",()=>store?.save("linkedSurface",{expanded:opts.open}));
 nativeOutline=check(opts,"nativeOutline","Show verified legal-section outline on schematic plane",true);
 const op=h(opts,"label");h(op,"span","Geographic overlay opacity");
 contextOpacity=h(op,"input");Object.assign(contextOpacity,{type:"range",min:.05,max:.7,step:.05,value:.25});contextOpacity.setAttribute("aria-label","Geographic overlay opacity");contextOpacity.oninput=()=>draw();
 check(opts,"old","Bundled OCD approximate point",true);
 check(opts,"current","Public OCD checked point",true);
 for(const [key,name] of FIELDS)check(opts,key,name,["plss","leases","agreements"].includes(key));
 const blmKeys=FIELDS.map(x=>x[0]).filter(x=>!["plss","plssNow","ose"].includes(x));
 const at=document.createElement("div");controls.get(blmKeys[0]).closest("label").before(at);
 linkedBlm=sublayers.group(at,"BLM cases",blmKeys.map(k=>controls.get(k).closest("label")),()=>{linkedPanels.forEach(f=>f());drawAsync();refreshContextPick()});
 for(const key of ["leases","agreements"]){
  const host=document.createElement("div");controls.get(key).closest("label").after(host);
  linkedPanels.push(sublayers.panel(host,[key],{context:"linked-surface",enabled:()=>linkedBlm.on()&&(controls.get(key).checked||controls.get(key==="leases"?"leases2026":"agreementsNow").checked)}));
 }
 const wh=document.createElement("div");controls.get("current").closest("label").after(wh);
 linkedPanels.push(sublayers.panel(wh,["status"],{context:"linked-surface",enabled:()=>controls.get("old").checked||controls.get("current").checked}));
 sublayers.watch(key=>{if(!root.hidden){drawAsync();refreshContextPick();}});
 check(opts,"only","Show only polygons containing the linked point",false);
 check(opts,"production","Show current GO-TECH 2026 API/pool rows",false);
 const z=h(rail,"label");h(z,"span","Geographic context radius");limit=h(z,"select");for(const [k,v] of [[.008,"Local"],[.025,"Area"],[.065,"Wide"]])limit.add(new Option(v,k));limit.value="0.025";limit.onchange=()=>{selectedCase=null;clearContextPick();drawAsync()};
 for(const [key,c] of controls){
  if(typeof saved[key]==="boolean")c.checked=saved[key];
  c.addEventListener("change",()=>store?.save("linkedSurface",{[key]:c.checked}));
 }
 linkedPanels.forEach(f=>f());
 if([...limit.options].some(o=>o.value===saved.radius))limit.value=saved.radius;
 if(typeof saved.opacity==="string")contextOpacity.value=saved.opacity;
 limit.addEventListener("change",()=>store?.save("linkedSurface",{radius:limit.value}));
 for(const type of ["input","change"])contextOpacity.addEventListener(type,()=>store?.save("linkedSurface",{opacity:contextOpacity.value}));
 h(view,"h2","Geographic surface overlays (separate coordinates)");map=h(view,"canvas");map.setAttribute("aria-label","Geographic surface context for the linked public point");
 map.addEventListener("click",pickContext);
 axis=h(view,"p");prod=h(view,"section");prod.hidden=true;caseList=h(view,"section");caseList.setAttribute("aria-label","Visible layer findings");
 resizeObserver=new ResizeObserver(()=>{if(!root.hidden)draw()});resizeObserver.observe(map);
 root.addEventListener("keydown",ev=>{if(ev.key==="Escape")close()});
}
function stockLayer(key,file,global){
 if(!layerCache.has(key)){
  const p=asset(file,global).then(value=>{
   if(["leases2026","agreementsNow","plssNow"].includes(key)){
    const dataset=key==="leases2026"?"leases":key==="agreementsNow"?"agreements":"plss";
    return (value[dataset]?.features||[]).map(f=>({f,b:bounds(f.geometry)}));
   }
   const isOse=key==="ose";const raw=isOse?value.map(r=>({geometry:{type:"Point",coordinates:[r.longitude_nad83,r.latitude_nad83]},properties:r})):value.features;
   if(!Array.isArray(raw))throw Error("Unexpected feature collection.");
   return raw.map(f=>({f,b:bounds(f.geometry)})).filter(q=>q.b.every(Number.isFinite));
  }).catch(e=>{layerCache.delete(key);throw e});
  layerCache.set(key,p);
 }return layerCache.get(key)
}
function detailsFor(q){
 details.replaceChildren();const dl=h(details,"dl");const line=(k,v)=>{h(dl,"dt",k);h(dl,"dd",v??"Not available")};
 line("Reference point",String(q.pick.rawId)+" • "+q.pick.name);
 line("Schematic x / y (ft)",[q.pick.x,q.pick.y].join(" / "));
 line("Reference section",labels(q.ref?.[2])||"No unique section");
 line("Link result",q.reason);
 if(q.schematicCandidates?.length)line("All supplied section candidates at reference XY",q.schematicCandidates.map(x=>x.key).join(" / "));
 if(q.old){
  line("Bundled API / well",String(q.old[2])+" • "+q.old[3]);line(q.can?"Bundled well-point proxy":"Unlinked OCD candidate (not plotted)",q.old.slice(0,2).join(", "));line("Bundled section / status",q.old[7]+" • "+q.old[6]);
 }
 if(q.probe){
  line("Current endpoint result",q.probe.checked?"Same unique API-10 checked ("+q.probe.checked+")":"Read-only public sample");
  line("Current reported section / status",labels([q.probe.legal||"unknown",q.probe.status||"unknown"]));
  if(q.changed!=null)line("Coordinate delta from bundle",q.changed.toFixed(3)+" m (rounding and data versions can differ)");
  if(q.currentIssue)line("Coordinate not plotted",q.currentIssue);
 }else line("Fresh snapshot","No current public record in this bounded sample.");
}
async function open({pick,loadScript,opener,dock,onState,onFocus,owner=dock?"reference3d":"contour2d"}){
 clearContextPick();
 prepare(owner);mountDock(dock,onState,onFocus);loadApi=loadScript;pointUI=opener||document.activeElement;
 root.hidden=false;const ticket=++epoch;++drawEpoch;prod.hidden=true;prod.replaceChildren();pending=true;cur=null;selectedCase=null;renderRecords=[];details.replaceChildren();caseList.replaceChildren();
 put(title,"Reference point / surface context");put(status,"Checking the source API and legal section...");put(refRaw,"The schematic reference point remains unchanged. Neither coordinate becomes a wellbore trajectory or survey fix.");draw();
 const api=aid(pick.rawId);
 if(!api){if(ticket!==epoch)return;pending=false;cur={pick,reason:"Unmatched: link requires an exact scoped API-10. A full UWI is not shortened.",old:null};detailsFor(cur);put(status,cur.reason);draw();return}
 const sources=await Promise.allSettled([asset("surface-link/link-"+api.slice(0,5)+".js","NM_SURFACE_LINKS"),asset("surface-link/current-public.js","NM_LINK_UPDATES")]);
 if(ticket!==epoch)return;
 const row=window.NM_SURFACE_LINKS[api.slice(0,5)]?.[api];
 const ref=row?.[1]?.find(v=>v[0]===pick.x&&v[1]===pick.y);
 const eligibleByOldLink=!!row?.[0]&&ref?.[3]==="linked, approximate public surface point only";
 let schematicCandidates=[],geometryIssue="";
 if(eligibleByOldLink){
  try{const grid=await asset("workbench-data/schematic-grid.js","NM_WORKBENCH_SCHEMATIC_GRID");schematicCandidates=sourceSections(grid,pick);}
  catch{geometryIssue="supplied schematic grid could not be checked";}
  if(ticket!==epoch)return;
  if(!geometryIssue){
   if(!schematicCandidates.length)geometryIssue="no supplied schematic section contains this reference point";
   else if(schematicCandidates.length!==1)geometryIssue="ambiguous schematic section ("+schematicCandidates.map(x=>x.key).join(" / ")+")";
   else if(schematicCandidates[0].key!==canonicalSection(ref[2]?.[0])||ref[2]?.length!==1)geometryIssue="unique supplied schematic section does not agree with the reviewed public/legal match";
  }
 }
 const can=eligibleByOldLink&&!geometryIssue;
 const probe=window.NM_LINK_UPDATES?.wells?.[api]||null, old=row?.[0]||null;
 let fresh=null,changed=null,currentIssue=null;
 if(probe&&can){
  const {x,y}=probe;
  const legalCheck=legal(probe.legal);
  if(!Number.isFinite(x)||!Number.isFinite(y)||probe.epsg!==4326)currentIssue="Current response has no validated EPSG:4326 coordinate.";
  else if(legalCheck!==old[7])currentIssue="Current point’s reported PLSS does not match the reference and bundled public legal section.";
  else{
   let geoms=[];try{const s=await asset("data/sections.js","NM_SECTIONS");geoms=(s.features||[]).filter(z=>z.properties.key===legalCheck)}catch{}
   if(ticket!==epoch)return;
   if(geoms.length!==1||!inPoly(x,y,geoms[0].geometry))currentIssue="Current point is not inside a unique published geographic polygon for the same legal section.";
   else{
    fresh=[x,y];changed=Math.hypot((x-old[0])*111320*Math.cos(y*Math.PI/180),(y-old[1])*111132);
   }
  }
 }
 cur={pick,api,ref,old,can,probe,fresh,changed,currentIssue,schematicCandidates,reason:can?"Matched API-10 and matching legal section; approximate OCD point only, no schematic-to-geographic transform.":("No geographic placement: "+(geometryIssue||ref?.[3]||(sources[0].status==="rejected"?"local crosswalk unavailable":"reference point not in this crosswalk"))+".")};
 pending=false;detailsFor(cur);put(status,cur.reason);put(age,"Official and bundled source scope, age, failures and exclusions: audit/source-age-ledger.json. A lookup at the endpoint is not a dataset modification date.");
 drawAsync();renderProduction();
}
let prodSeq=0;
async function renderProduction(){
 const n=++prodSeq,v=cur;
 prod.replaceChildren();prod.hidden=!controls.get("production").checked;
 if(prod.hidden)return;
 if(!v?.api){h(prod,"p","No scoped API-10: no public production join. A location is not inferred.");return;}
 h(prod,"p","Loading preserved 2026 county rows for "+v.api+"...");
 try{
  const pref=v.api.slice(0,5);const d=await asset("surface-link/production-"+pref+".js","NM_LINK_PRODUCTION");
  if(n!==prodSeq||root.hidden||cur!==v||!controls.get("production").checked)return;
  const rows=d[pref]?.[v.api]||[];
  refreshContextPick();
  prod.replaceChildren();h(prod,"strong","GO-TECH 2026 • "+rows.length+" API/pool rows");
  h(prod,"p","Dec 19 county archives. October is the latest broadly populated month. November is partial, December is unreported. Match is API-10, not the source UWI or a known identical reference reporting stream. No rows are combined.");
  if(!rows.length){h(prod,"p","No exact API match in either preserved 2026 ZIP.");return}
  const store=window.NMMapStates[root.dataset.owner],periods=store?.read("linkedPeriods")||{};
  for(const [index,r] of rows.entries()){
   const id=JSON.stringify([v.api,index,r[0],r[2],r[4]]);
   const q=h(prod,"details");h(q,"summary",r[0]+" • "+r[4]+" • "+r[2]);
   const hv=h(q,"label","2026 period (source cells, no inference) "),m=h(hv,"select");
   for(let i=0;i<12;i++)m.add(new Option(String(i+1).padStart(2,"0"),i));
   m.value=[...m.options].some(o=>o.value===periods[id])?periods[id]:"9";
   m.addEventListener("change",()=>store?.save("linkedPeriods",{[id]:m.value}));
   const val=h(q,"p"),set=()=>{const i=+m.value;const warning=i===11?" December annual placeholders are not production.":i===10?" November is incomplete.":"";
    val.textContent="Oil "+(r[6+i]||"blank")+" bbl · gas "+(r[18+i]||"blank")+" Mcf · water "+(r[30+i]||"blank")+" bbl · reporting days "+(r[54+i]||"blank")+"."+warning;
   };m.onchange=set;set();
  }
 }catch{if(n===prodSeq&&cur===v){prod.replaceChildren();h(prod,"p","Preserved county file could not be loaded; no replacement used.");}}
}
function eligibleMarker(k){
 if(!cur?.can||!controls.get(k)?.checked)return false;
 return sublayers.choice("status",k==="old"?cur.old?.[6]:cur.probe?.status);
}
function visiblePoint(){
 if(!cur?.can)return null;
 return controls.get("current").checked&&cur.fresh?cur.fresh:controls.get("old").checked&&cur.old?cur.old.slice(0,2):null;
}
// The geographic companion has its own extent and switches. Only records that
// passed its drawing filters can participate in a hit, even over the 2D map.
let frame=null,contextPick=null;
function clearContextPick(){
 if(contextPick&&window.NMClickPanelUI?.status().view==="surface-link")window.NMClickPanelUI.hide();
 contextPick=null;
}
function dispositionAllowed(id,p){
 const key=["leases","leases2026"].includes(id)?"leases":["agreements","agreementsNow"].includes(id)?"agreements":null;
 return !key||sublayers.choice(key,p.disp??p.CSE_DISP);
}
function activeHits(pick){
 const pt=visiblePoint();
 if(!pt||pick.record!==cur)return [];
 return pick.hits.filter(({id,f})=>{
  if(!f)return eligibleMarker(id);
  if(!controls.get(id).checked||!dispositionAllowed(id,f.properties))return false;
  if(!linkedBlm.on()&&!["plss","plssNow","ose"].includes(id))return false;
  return !controls.get("only").checked||inPoly(...pt,f.geometry);
 });
}
function refreshContextPick(){
 const ui=window.NMClickPanelUI;
 if(!contextPick||!ui?.status().open||ui.status().view!=="surface-link")return;
 if(!activeHits(contextPick).length)clearContextPick();
 else ui.refresh();
}
function pickContext(ev){
 const ui=window.NMClickPanelUI;
 if(!frame||!ui)return;
 const {w,h0,pt,scale,ratio,items}=frame,b=map.getBoundingClientRect();
 const x=pt[0]+(ev.clientX-b.left-w/2)*scale,y=pt[1]+(h0/2-ev.clientY+b.top)*scale*ratio;
 const hits=items.filter(({f,point,radius})=>point?
   Math.hypot((point[0]-x)/scale,(point[1]-y)/(scale*ratio))<=radius:inPoly(x,y,f.geometry));
 if(!hits.length){clearContextPick();return;}
 const pick=contextPick={record:cur,hits};
 ui.showRecords({view:"surface-link",isolated:true,hostEl:root,at:{x:ev.clientX,y:ev.clientY},
  title:"Geographic surface context",subtitle:y.toFixed(5)+", "+x.toFixed(5),
  before:[(_,helpers)=>renderContext(pick,helpers)]});
}
function renderContext(pick,{section,rows,recordRow,srpLink,caseRecord}){
 const hits=activeHits(pick),v=pick.record;
 if(!hits.length)return;
 const dest=section("Source records at the click","context");
 function add(id,label,preview,values,source){
  const row=recordRow(dest,label,preview,null,box=>{
   rows(box,Object.entries(values));h(box,"small","Source: "+source);
  });
  row.dataset.contextLayer=id;
  return row;
 }
 for(const {id,n,f} of hits){
  if(!f){
   const old=id==="old",p=v.old;
   const data=old?{API:p[2],Name:p[3],County:p[4],ULSTR:p[5],Status:p[6],Section:p[7],Longitude:p[0],Latitude:p[1]}:v.probe;
   add(id,(old?"Bundled OCD":"Public OCD")+" · API "+v.api,[old?p[3]:v.probe.legal,old?p[6]:v.probe.status],data,old?WGS_NOTE:"Bounded public OCD snapshot. "+WGS_NOTE);
   continue;
  }
  const p=f.properties,serial=String(p.nr??p.CSE_NR??"").trim();
  const ident=serial||p.key||p.pod_rec_nb||p.OBJECTID;
  const preview=[p.prod||p.pod_file||p.PLSSID,p.disp||p.CSE_DISP||p.pod_status||p.county];
  const label=n+" · "+ident;
  let row;
  if(p.nr){
   row=recordRow(dest,label,preview,null,box=>caseRecord(box,id,p));
   row.dataset.contextLayer=id;
  }else row=add(id,label,preview,p,SOURCE_AGE[id]||"Bounded public BLM sample. "+BLM_NOTE);
  if(serial)srpLink(row,serial);
 }
 if(controls.get("production").checked&&hits.some(q=>!q.f)){
  const records=window.NM_LINK_PRODUCTION[v.api.slice(0,5)]?.[v.api]||[];
  for(const r of records){
   const row=recordRow(dest,"GO-TECH 2026 · "+v.api+" · "+r[0],[r[2],r[3]],null,box=>{
    rows(box,[["API",v.api],["Pool",r[0]],["Well",r[2]],["Operator",r[3]],["County",r[4]]]);
    const table=h(box,"table"),tr=h(table,"tr");
    for(const label of ["Month","Oil","Gas","Water","Days"])h(tr,"th",label);
    for(let i=0;i<12;i++){const tr=h(table,"tr");h(tr,"td",String(i+1));for(const k of [6,18,30,54])h(tr,"td",r[k+i]||"—");}
    h(box,"small","Source: GO-TECH county archive, Dec 19. November is incomplete. December cells are placeholders.");
   });
   row.dataset.contextLayer="production";
  }
 }
}
async function drawAsync(){
 const v=cur,t=++drawEpoch;renderRecords=[];draw();
 if(!v?.can||!visiblePoint()){draw();return}
 const enabled=FIELDS.filter(([key])=>controls.get(key).checked&&(linkedBlm.on()||["plss","plssNow","ose"].includes(key)));
 put(axis,"Loading enabled surface layers...");
 const layers=await Promise.all(enabled.map(async(key)=>{const [id,n,file,g,c]=key;try{return {id,n,c,rows:await stockLayer(id,file,g)}}catch{return {id,n,c,error:true,rows:[]}}}));
 if(t!==drawEpoch||v!==cur||root.hidden)return;
 renderRecords=layers;draw();
}
function isFreshBound(point,windows){
 if(!Array.isArray(windows))return false;
 return windows.some(b=>overlap([point[0],point[1],point[0],point[1]],b));
}
function draw(){
 frame=null;
 if(!map||root.hidden)return;
 const b=map.getBoundingClientRect(),w=b.width,h0=b.height;if(w<2||h0<2)return;
 const d=Math.min(devicePixelRatio||1,2);map.width=Math.round(w*d);map.height=Math.round(h0*d);
 const c=map.getContext("2d");c.scale(d,d);c.fillStyle="#eaf2f2";c.fillRect(0,0,w,h0);
 caseList.replaceChildren();
 const pt=visiblePoint();
 if(!pt){
  c.fillStyle="#25434a";c.font="bold 14px system-ui";c.fillText(pending?"Verifying reference link…":cur?.can?"Both geographic point layers are off.":"No geographic placement for this reference point.",12,26,w-25);
  put(axis,pending?"No old or unmatched geometry displayed while lookup is pending.":cur?.can?"Turn on a usable point layer to show the linked surface context.":"Layer switches do not assign geography to unmatched or conflicting reference points.");
  publish();return
 }
 const radius=Number(limit.value);if(!Number.isFinite(radius)||radius<=0){put(axis,"No valid geographic display radius.");publish();return;}
 const scale=radius/Math.max(1,w),ratio=Math.cos(pt[1]*Math.PI/180);
 const bbox=[pt[0]-w/2*scale,pt[1]-h0/2*scale*ratio,pt[0]+w/2*scale,pt[1]+h0/2*scale*ratio];
 const px=(x,y)=>[(x-pt[0])/scale+w/2,h0/2-(y-pt[1])/(scale*ratio)];
 frame={pt,w,h0,scale,ratio,items:[]};
 const trace=(a)=>a.forEach((v,i)=>{const z=px(...v);if(i)c.lineTo(...z);else c.moveTo(...z)});
 const report=[];
 for(const g of renderRecords){
  let visible=0,hit=0,matchCases=[];
  for(const r of g.rows){
   if(!overlap(r.b,bbox))continue;
   if(!dispositionAllowed(g.id,r.f.properties||{}))continue;
   const geom=r.f.geometry,p=poly(geom),at=!!p.length&&inPoly(...pt,geom);
   if(controls.get("only").checked&&!at)continue;
   if(p.length){
    c.strokeStyle=g.c;c.fillStyle=g.c;c.lineWidth=at?1.8:.75;c.beginPath();
    for(const q of p)for(const s of q){trace(s);c.closePath()}
    c.globalAlpha=Number(contextOpacity.value)*(at?1:.55);c.fill("evenodd");c.globalAlpha=.85;c.stroke();c.globalAlpha=1;
   }else if(geom.type==="LineString"||geom.type==="MultiLineString"){
    c.beginPath();for(const s of geom.type==="LineString"?[geom.coordinates]:geom.coordinates)trace(s);c.strokeStyle=g.c;c.lineWidth=1.2;c.stroke();
   }else if(geom.type==="Point"){const a=px(...geom.coordinates);c.beginPath();c.arc(a[0],a[1],3,0,2*Math.PI);c.fillStyle=g.c;c.fill();}
   const data=r.f.properties;
   if(data&&(data.nr||data.CSE_NR||data.key||data.pod_rec_nb||data.OBJECTID))frame.items.push({id:g.id,n:g.n,f:r.f,point:geom.type==="Point"?geom.coordinates:null,radius:4});
   visible++;if(at){hit++;matchCases.push(r.f.properties||{});}
  }
  const boxes=g.id==="leases2026"?window.NM_LINK_UPDATES?.leaseWindows:g.id==="agreementsNow"?window.NM_LINK_UPDATES?.agreementWindows:null;
  const tax=boxes&&!isFreshBound(pt,boxes)?"anchor outside sample windows: zero shown does not mean no feature":null;
  report.push({id:g.id,name:g.n,visible,hits:hit,sampleOutside:tax,matchCases,error:g.error||false});
 }
 for(const [k,q,color,caption] of [
  ["old",cur.old?.slice(0,2),"#244f88","Bundled"],["current",cur.fresh,"#b63d18","Public endpoint check"]
 ]){
  if(!q||!eligibleMarker(k))continue;
  frame.items.push({id:k,point:q,radius:k==="old"?8:5.5});
  const z=px(...q);c.beginPath();c.arc(z[0],z[1],k==="old"?7:4.3,0,2*Math.PI);c.strokeStyle=color;c.lineWidth=2.1;c.stroke();
  c.font="bold 11px system-ui";c.fillStyle=color;c.fillText(caption+" "+cur.api,z[0]+10,z[1]+(k==="old"?20:-10),Math.max(45,w/2-18));
 }
 put(axis,(!eligibleMarker("old")&&!eligibleMarker("current")?"No linked well marker matches the enabled OCD statuses; surface context retained. ":"")+"EPSG:4326 companion view, locally scaled for drawing. Polygon counts are geometric containment, not proof of ownership or well/lease assignment. Schematic coordinates and geographic coordinates never share an axis.");
 publish(report);
 const h3=h(caseList,"strong","Enabled layer checks");
 for(const a of report){
  const s=h(caseList,"details");s.dataset.layer=a.id;h(s,"summary",a.name+" · "+(a.error?"source unavailable":a.sampleOutside?"outside current sample windows":a.visible+" displayed, "+a.hits+" contain point"));
  h(s,"p",SOURCE_AGE[a.id]||BLM_NOTE);
  for(const row of a.matchCases.slice(0,50)){const val=row.nr??row.CSE_NR??row.key??row.SERIAL_NUMBER??row.BLM_PROD??"Source property";button(s,String(val),()=>{const q=document.createElement("pre");q.textContent=JSON.stringify(row,null,2);s.append(q)})}
 }
}
async function openRecovery({rawId,name,loadScript,opener}){
 clearContextPick();
 prepare("recovery");mountDock(null,null);loadApi=loadScript;pointUI=opener||document.activeElement;
 root.hidden=false;const ticket=++epoch;++drawEpoch;cur=null;renderRecords=[];pending=true;prod.hidden=true;prod.replaceChildren();
 details.replaceChildren();caseList.replaceChildren();put(status,"Looking for an exact API-10 in the supplied formation reference...");put(refRaw,"Recovery stream positions are not converted or replaced. Choose a separate original mapped formation point if one is available.");
 draw();
 const api=aid(rawId);
 if(api){try{await asset("surface-link/link-"+api.slice(0,5)+".js","NM_SURFACE_LINKS")}catch{}}
 if(ticket!==epoch)return;
 pending=false;const options=api?window.NM_SURFACE_LINKS[api.slice(0,5)]?.[api]?.[1]||[]:[];
 put(status,options.length?"Choose an original mapped formation point associated with this API-10. No Recovery coordinate was substituted.":"No original mapped formation point matched this API. The Recovery record and raw coordinates stay unchanged.");
 for(const r of options)button(details,labels(r[2])+" • "+r[0]+", "+r[1]+" schematic ft • "+r[3],()=>open({pick:{rawId,x:r[0],y:r[1],name:"Mapped formation point linked by API to "+name},loadScript,opener,owner:"recovery"}));
 draw();
}
window.NMReferenceSurfaceLink={open,openRecovery,close,diagnostics:()=>({cur,visiblePoint:visiblePoint(),visibleMarkers:["old","current"].filter(k=>eligibleMarker(k)&&(k==="old"?cur?.old:cur?.fresh)),enabled:[...controls].filter(([,v])=>v.checked).map(([k])=>k),rendered:renderRecords.map(x=>x.id)})};
})();
