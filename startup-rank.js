
(()=>{"use strict";
function mount(host){
 const panel=document.getElementById("startupRankPanel"),body=document.getElementById("startupRankBody");
 const layerOn=document.getElementById("lyStartupRank"),active=()=>layerOn.checked&&panel.open;
 panel.hidden=!layerOn.checked;
 const {L,map}=host;
 const mk=(p,t,v)=>{const e=document.createElement(t);if(v!=null)e.textContent=String(v);p.append(e);return e;};
 const btn=(p,label,fn)=>{const e=mk(p,"button",label);e.type="button";e.onclick=fn;return e;};
 const opt=(p,v,t)=>{const e=mk(p,"option",t);e.value=v;};
 const input=(label,t,id)=>{const l=mk(body,"label",label),e=mk(l,t);if(id)e.id=id;return e;};
 const num=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:6});
 const norm=s=>String(s??"").toLowerCase();
 const api=s=>String(s).replaceAll("-","");
 const exact=s=>/^30\d{3}\d{5}$/.test(s);
 mk(body,"p","This first reported monthly rate is a startup proxy. It divides monthly volume by reported producing days. Actual initial production (IP) is unverified. A short reporting period can push a well up the list.");
 const fixture=mk(body,"p","Source check: Cedar Canyon 16 State #007H has a separate 24-hour completion test. ");
 btn(fixture,"Show Cedar Canyon oil example (reset filters)",()=>{
  metric.value="oil";metric.dispatchEvent(new Event("change",{bubbles:true}));
  op.value="";cnt.value="";days.value="1";minRate.value=maxRate.value="";thresholds.oil=["",""];
  q.value="3001541251";q.dispatchEvent(new Event("input",{bubbles:true}));
 });
 const metric=input("Product","select","startup-product");opt(metric,"oil","Oil (bbl / reported producing day)");opt(metric,"gas","Gas (Mcf / reported producing day)");
 const range=mk(body,"fieldset");range.className="startup-rate-range";
 const rateLabelText=mk(range,"legend"),boundFields=mk(range,"div");
 function boundInput(name,id){
  const e=mk(mk(boundFields,"label",name),"input");e.id=id;
  // Numeric inputs can silently turn a malformed paste into an empty, unrestricted bound.
  e.type="text";e.inputMode="decimal";e.autocomplete="off";e.placeholder="No "+name.toLowerCase();
  e.setAttribute("aria-describedby","startup-rate-hint startup-rate-error");return e;
 }
 const minRate=boundInput("Minimum","startup-min-rate"),maxRate=boundInput("Maximum","startup-max-rate");
 const rateHint=mk(range,"small","Both limits include the entered value. Leave either blank for no limit. Filters use unrounded rates and keep separate oil and gas ranges.");rateHint.id="startup-rate-hint";
 const rateError=mk(range,"small");rateError.id="startup-rate-error";rateError.setAttribute("role","alert");
 btn(range,"Clear range",()=>{minRate.value=maxRate.value="";minRate.dispatchEvent(new Event("input",{bubbles:true}));});
 const op=input("Operator on GoTech source row","select","startup-operator"),cnt=input("County","select","startup-county");
 opt(cnt,"","All counties");for(const name of NMCountyNames)opt(cnt,name,name);
 const days=input("Minimum reported producing days","select","startup-days");
 for(const v of [1,7,15,28])opt(days,String(v),v+" days");
 const q=input("Filter by API-10, well name or pool","input","startup-search");q.type="search";q.placeholder="Exact API-10 or text";
 const mapControl=mk(body,"label");mapControl.className="startup-map-control";const mapOn=mk(mapControl,"input");mapOn.type="checkbox";mapOn.id="startup-map-on";mk(mapControl,"span","Show all mapped matches");
 const method=mk(body,"details");mk(method,"summary","Method, source and gaps");const rules=mk(method,"p"),coverage=mk(method,"pre");
 const stat=mk(body,"p");stat.id="startup-results-status";stat.setAttribute("role","status");
 const counts=mk(body,"p");counts.id="startup-map-counts";counts.setAttribute("aria-live","polite");
 const addAll=btn(body,"Add all shown (0)",()=>{
  if(active()&&rows.length)host.addPicked(rows.map(r=>r.api));
 });
 addAll.id="startup-add-all";addAll.className="nm-pick";addAll.title="Add matches from every page to My wells";
 const list=mk(body,"ol");list.className="startup-list";
 const nav=mk(body,"div");nav.className="startup-nav";
 const prev=btn(nav,"Previous",()=>{if(page){page--;renderRows();}}),next=btn(nav,"Next",()=>{page++;renderRows();});
 const evidence=mk(body,"div");evidence.className="startup-evidence";evidence.setAttribute("aria-live","polite");
 const chooser=mk(evidence,"div");chooser.id="startup-marker-choices";const selected=mk(evidence,"div");selected.id="startup-selected-evidence";
 const pane=map.createPane("startupRankPoints");pane.style.zIndex="465";pane.style.pointerEvents="none";
 const chosen=L.layerGroup().addTo(map);
 let d=null,pending=null,page=0,generation=0,withheldPromise=null,searchGeneration=0,index=null,indexLoading=null,indexError=false;
 let phase="oil",thresholds={oil:["",""],gas:["",""]},refs={oil:[],gas:[]},rows=[],mapped=[],rankControls=null;
 let wellFilter=null,filterGeneration=0;
 const store=window.NMMapStates.map2d,saved=store.read("startupRank");
 if(saved.product==="gas")metric.value=phase="gas";
 for(const product of ["oil","gas"]){
  const limits=saved.thresholds?.[product];
  if(Array.isArray(limits)&&limits.length===2)thresholds[product]=limits;
 }
 if(NMCountyNames.includes(saved.county))cnt.value=saved.county;
 if([...days.options].some(o=>o.value===saved.days))days.value=saved.days;
 if(typeof saved.search==="string")q.value=saved.search;
 if(typeof saved.operator==="string")opt(op,saved.operator,saved.operator);
 if(Number.isInteger(saved.page)&&saved.page>=0)page=saved.page;
 mapOn.checked=saved.mapOn===true;
 function remember(){
  store.save("startupRank",{product:phase,thresholds,operator:op.value,county:cnt.value,days:days.value,search:q.value,mapOn:mapOn.checked,page});
 }
 const unit=()=>metric.value==="oil"?"bbl":"Mcf", color=()=>metric.value==="oil"?"#65335f":"#146181";
 const mapRadius=4,hitRadius=mapRadius+1;
 const canvasLayer=new (L.Layer.extend({
  options:{pane:"startupRankPoints"},
  onAdd(map){this._map=map;this.cv=L.DomUtil.create("canvas","startup-match-canvas",this.getPane());this.cv.style.pointerEvents="none";this.cv.setAttribute("aria-hidden","true");this.refresh();},
  onRemove(){cancelAnimationFrame(this.frame);this.cv.remove();this.cv=null;this.bins=null;this.drawn=0;},
  getEvents(){return {moveend:this.refresh,zoomend:this.refresh,zoomstart:this.hide,resize:this.refresh};},
  set(items,paint){this.items=items;this.paint=paint;this.bins=null;this.drawn=0;if(this.cv)this.cv.hidden=true;if(this._map&&this.cv)this.refresh();},
  hide(){if(this.cv)this.cv.hidden=true;this.bins=null;},
  refresh(){cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(()=>this.draw());},
  draw(){
   if(!this.cv||!this._map)return;
   const size=this._map.getSize(),ratio=Math.max(1,devicePixelRatio||1),cv=this.cv;
   this.drawn=0;this.bins=new Map();
   if(!size.x||!size.y){cv.hidden=true;return;}
   cv.width=Math.ceil(size.x*ratio);cv.height=Math.ceil(size.y*ratio);cv.style.width=size.x+"px";cv.style.height=size.y+"px";
   L.DomUtil.setPosition(cv,this._map.containerPointToLayerPoint([0,0]));
   const ctx=cv.getContext("2d");ctx.scale(ratio,ratio);ctx.fillStyle=this.paint||"#65335f";ctx.globalAlpha=.82;ctx.beginPath();
   for(const item of this.items??[]){
    const p=this._map.latLngToContainerPoint(item.point),x=p.x,y=p.y;
    if(x+mapRadius<0||y+mapRadius<0||x-mapRadius>size.x||y-mapRadius>size.y)continue;
    ctx.moveTo(x+mapRadius,y);ctx.arc(x,y,mapRadius,0,2*Math.PI);
    const bin=Math.floor(x/12)+"/"+Math.floor(y/12);
    if(!this.bins.has(bin))this.bins.set(bin,[]);this.bins.get(bin).push({x,y,item});this.drawn++;
   }
   ctx.fill();cv.hidden=false;
  },
  at(layerPoint){
   if(!this.cv||this.cv.hidden||!this.bins||!map.hasLayer(this))return [];
   const p=this._map.layerPointToContainerPoint(layerPoint),x=p.x,y=p.y,inside=[],edge=[];
   for(let ix=Math.floor((x-hitRadius)/12);ix<=Math.floor((x+hitRadius)/12);ix++)for(let iy=Math.floor((y-hitRadius)/12);iy<=Math.floor((y+hitRadius)/12);iy++){
    for(const k of this.bins.get(ix+"/"+iy)||[]){
     const dt=(x-k.x)**2+(y-k.y)**2;
     if(dt<=hitRadius**2)(dt<=mapRadius**2?inside:edge).push({row:k.item.row,dt});
    }
   }
   // Allow one CSS pixel for scaled canvas edges and integer pointer positions.
   // A direct hit takes priority over neighboring dots in the margin.
   const found=inside.length?inside:edge;
   return found.sort((a,b)=>a.dt-b.dt||String(a.row.api).localeCompare(String(b.row.api))).map(x=>x.row);
  }
 }))();
 function clearPick(){generation++;chosen.clearLayers();chooser.replaceChildren();selected.replaceChildren();}
 function syncRate(){
  rateLabelText.textContent="Startup rate ("+unit()+" / reported producing day)";
  [minRate.value,maxRate.value]=thresholds[metric.value];
 }
 // Compare typed decimal limits as fractions. For example, 1/3 remains
 // greater than an upper limit of 0.3333333333333333, even in a JS browser.
 function bound(text){
  const s=text.trim();
  if(!s)return null;
  const parts=/^\+?(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(s);
  if(!parts||!Number.isFinite(Number(s)))return false;
  const digits=parts[1].replace(".","");
  if(!/[1-9]/.test(digits))return [0n,1n];
  if(Number(s)===0)return false;
  const scale=(parts[1].split(".")[1]?.length??0)-Number(parts[2]??0);
  return scale>0?[BigInt(digits),10n**BigInt(scale)]:[BigInt(digits)*10n**BigInt(-scale),1n];
 }
 function readRange(){
  const lo=bound(minRate.value),hi=bound(maxRate.value);
  const inverted=Boolean(lo&&hi&&lo[0]*hi[1]>hi[0]*lo[1]);
  const issue=lo===false||hi===false?"Enter a nonnegative decimal rate in each field, or leave it blank.":
   inverted?"Minimum rate cannot exceed maximum rate.":"";
  for(const [field,val] of [[minRate,lo],[maxRate,hi]]){
   const error=val===false||inverted;
   field.setCustomValidity(error?issue:"");field.setAttribute("aria-invalid",String(error));
  }
  rateError.textContent=issue;
  return issue?null:{lo,hi};
 }
 function inRange(row,{lo,hi}){
  if(!lo&&!hi)return true;
  const volume=row.amount??row.volume;
  const pair=Number.isSafeInteger(volume)&&Number.isSafeInteger(row.days)&&row.days>0?
   [BigInt(volume),BigInt(row.days)]:bound(String(row.rate));
  if(!pair)return false;
  const [n,d]=pair;
  return (!lo||n*lo[1]>=d*lo[0])&&(!hi||n*hi[1]<=d*hi[0]);
 }
 function opfill(){
  const old=op.value,a=[...new Set(refs[metric.value].map(r=>r.operator||""))].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  op.replaceChildren();opt(op,"","All operators");for(const s of a)opt(op,s,s);if(a.includes(old))op.value=old;
 }
 const compare=(a,b)=>b.rate-a.rate||String(a.api).localeCompare(String(b.api))||String(a.pool).localeCompare(String(b.pool));
 function pointFor(r){
  if(!index||!exact(String(r.api))||!Number.isFinite(r.lat)||!Number.isFinite(r.lon))return null;
  const p=index(String(r.api),r.county);
  return p&&p[0]===r.lat&&p[1]===r.lon?p:null;
 }
 function updateMap(){
  if(!wellFilter||!active())return;
  mapped=index?rows.flatMap(row=>{const point=pointFor(row);return point?[{row,point}]:[];}):[];
  canvasLayer.set(mapped,color());
  if(mapOn.checked&&index&&mapped.length){if(!map.hasLayer(canvasLayer))canvasLayer.addTo(map);}
  else if(map.hasLayer(canvasLayer))map.removeLayer(canvasLayer);
  if(rateError.textContent){counts.textContent="";return;}
  if(index)counts.textContent=num(rows.length)+" matched ranking rows; "+num(mapped.length)+" mapped with an admitted OCD point; "+num(rows.length-mapped.length)+" without an admitted point. Map layer "+(mapOn.checked?"on.":"off.");
  else counts.textContent=num(rows.length)+" matched ranking rows. "+(indexError?"OCD location inventory unavailable; no map markers loaded.":"OCD location verification loading; mapped and without-point counts pending.");
 }
 function loadLocations(){
  if(index||indexLoading||indexError)return;
  indexLoading=host.locationIndex().then(fn=>{if(typeof fn!=="function")throw Error("invalid OCD index");index=fn;updateMap();}).catch(()=>{indexError=true;updateMap();}).finally(()=>{indexLoading=null;});
 }
 async function selectRow(r){
  if(!active()||!rows.includes(r))return;
  clearPick();const here=generation,units=unit(),amount=r.amount??r.volume;
  host.selectStartup?.(String(r.api));
  if(!host.selectStartup)requestAnimationFrame(()=>{if(here===generation)selected.scrollIntoView({block:"nearest"});});
  const h=mk(selected,"h4",(r.name||"Well")+" | "+r.api);h.dataset.api=r.api;
  mk(selected,"p","First reported monthly proxy for "+r.month+" | "+num(amount)+" "+units+" / "+r.days+" reported producing day(s) in that month = "+num(r.rate)+" "+units+" / producing day. Actual IP is unverified.");
  mk(selected,"p","Operator on GoTech source row: "+(r.operator||"not verified")+" | Pool: "+(r.pool??"see filing")+" | "+r.county);
  if(r.spud_date)mk(selected,"p","Independent source spud date: "+r.spud_date+" (a timing check, not a production date).");
  if(r.days<=7)mk(selected,"p","Short denominator: "+r.days+" reported producing day(s). The export does not identify which days, and a small denominator can make this figure unusually high.").className="startup-short-days";
  if(r.api==="3001541251"&&r.month==="2013-08"){
   const box=mk(selected,"aside");box.className="startup-measure-note";box.setAttribute("aria-label","Cedar Canyon measure reconciliation");
   mk(box,"h4","Cedar Canyon: two different measures");
   mk(box,"p","GoTech August 2013 monthly record: 6,383 bbl oil, 0 Mcf gas and 218 bbl water over 1 reported producing day. The oil ranking uses 6,383 / 1.");
   mk(box,"p","OCD Form C-105: first production August 4, 2013; separate 24-hour test August 26, 2013: 383 bbl oil, 434 Mcf gas and 347 bbl water. This is one test, not an August total.");
   mk(box,"p","The local OCD-format C-115 extract agrees on 6,383 bbl oil, 218 bbl water and 1 reported day (pool 96473; OGRID 16696). The FTP snapshot was not authenticated against the publisher. The C-105 does not verify the monthly day count or reconcile the monthly gas value.");
   const a=mk(box,"a","Read OCD C-105, page 1");a.href="https://ocdimage.emnrd.nm.gov/Imaging/FileStore/artesia/wf/253887/30015412510000_9_wf.pdf#page=1";a.target="_blank";a.rel="noopener noreferrer";
   mk(box,"p","Full source and cross-check receipts: CEDAR-CANYON-MEASURE-QA.md and audit/cedar-measure.");
  }
  const x=mk(selected,"details");mk(x,"summary","Filing receipt and eligibility evidence");
  const keys=Array.isArray(r.source_receipt_ids)?r.source_receipt_ids:[r.source_receipt_ids];
  mk(x,"pre",JSON.stringify({source_receipts:r.source_receipts??keys.filter(v=>v!=null).map(k=>d.source_receipts?.[k]??k),evidence:r.evidence},null,2));
  const loc=mk(selected,"p","Checking exact OCD well location.");
  if(!index&&indexLoading)await indexLoading;if(here!==generation)return;
  const p=pointFor(r);
  if(!p){loc.textContent="CHECK · No unique verified OCD inventory point admitted by the location screen. well remains ranked without a map marker.";return;}
  loc.textContent="OCD inventory point "+p[0]+", "+p[1]+" (well point; not bottomhole).";
  const marker=L.circleMarker(p,{radius:8,color:"#111d29",fillColor:color(),fillOpacity:.9,weight:2,interactive:false}).addTo(chosen);
  map.setView(p,Math.max(map.getZoom(),12),{animate:false});
  btn(selected,"Open well detail",()=>host.showWell(String(r.api)));
 }
 function chooseMarkers(matches){
  clearPick();
  if(matches.length===1){selectRow(matches[0]);return;}
  const here=generation;
  requestAnimationFrame(()=>{if(here===generation)chooser.scrollIntoView({block:"nearest"});});
  mk(chooser,"strong",num(matches.length)+" matched well markers overlap. Choose an exact API; no well is selected yet.");
  const buttons=mk(chooser,"ul");
  for(const r of matches){const e=btn(mk(buttons,"li"),r.api+" | "+(r.name||"Well")+" | "+num(r.rate)+" "+unit()+"/day",()=>{if(generation===here)selectRow(r);});e.dataset.api=r.api;}
 }
 function syncPicks(){
  for(const pick of list.querySelectorAll(".nm-pick")){
   const picked=host.isPicked(pick.dataset.pickApi);
   pick.disabled=picked;pick.classList.toggle("is-picked",picked);
   pick.textContent=picked?"In My wells":"Add to My wells";
  }
 }
 function renderRows(){
  const token=++searchGeneration;list.replaceChildren();
  addAll.textContent="Add all shown ("+num(rows.length)+")";addAll.disabled=!rows.length;
  if(!wellFilter){prev.disabled=next.disabled=true;return;}
  if(page*20>=rows.length)page=0;
  const from=page*20,to=Math.min(rows.length,from+20),s=q.value.trim(),key=api(s),badID=/^[\d-]+$/.test(s)&&!exact(key);
  list.start=from+1;
  stat.textContent=rows.length?"Showing "+(from+1)+"-"+to+" of "+num(rows.length)+" qualified wells in this filter.":
   rateError.textContent|| (badID?"Use exact New Mexico API-10. A longer UWI is not shortened.":"CHECK · No qualified ranking rows for this filter. This does not establish zero production.");
  if(!rows.length&&exact(key)&&!rateError.textContent){
   const k=metric.value;
   if(refs[k].some(x=>String(x.api)===key))stat.textContent+=" This API has a qualified row outside the active filters.";
   else{
    withheldPromise??=host.loadScript("startup-data/withheld.js").then(()=>window.NMStartupWithheld).catch(()=>null);
    withheldPromise.then(w=>{
     if(token!==searchGeneration||!active())return;
     const item=(w?.api??w)?.[key]?.[k];
     if(item)stat.textContent+=" Archive screening for "+key+" ("+k+"): "+(typeof item==="string"?item:w.reason_labels?.[item.reason]??item.reason)+(item.first_positive_month?" First positive archived month: "+item.first_positive_month+".":".");
     else stat.textContent+=w?" "+key+" does not appear in the exact archive or OCD coverage index.":" The per-API coverage index is unavailable.";
    });
   }
  }
  for(const r of rows.slice(from,to)){
   const li=mk(list,"li"),b=btn(li,(r.name||"Well")+" | "+r.api,()=>selectRow(r));
   b.dataset.api=r.api;b.setAttribute("aria-label","Locate "+r.api+" and show ranking evidence");
   mk(li,"small",num(r.rate)+" "+unit()+"/producing day | "+r.month+" | "+(r.operator||"operator not verified"));
   const pick=btn(li,null,()=>{if(active()&&!pick.disabled&&rows.includes(r))host.addPicked([r.api]);});
   pick.className="nm-pick";pick.dataset.pickApi=r.api;
  }
  syncPicks();
  prev.disabled=page===0;next.disabled=to>=rows.length;
 }
 function render(){
  clearPick();const limits=readRange();if(!wellFilter||!active())return;
  const key=q.value.trim(),n=norm(key),a=api(key), k=metric.value;
  rows=limits?refs[k].filter(x=>{
   if(op.value&&x.operator!==op.value||cnt.value&&x.county!==cnt.value||x.days<Number(days.value)||!inRange(x,limits))return false;
   return /^[\d-]+$/.test(key)?exact(a)&&String(x.api)===a:!key||[x.name,x.pool,x.api].some(v=>norm(v).includes(n));
  }):[];
  // Filter the ranking's own results before pagination and the stricter map-location screen.
  rows=rows.filter(r=>{
   const point=host.wellRecord(r.api);
   return point?wellFilter.test(point):!wellFilter.active;
  });
  updateMap();renderRows();
 }
 async function refreshWellFilter(){
  // Invalidate old hits and list actions while a newly selected filter loads its data.
  const ticket=++filterGeneration;
  wellFilter=null;rows=[];mapped=[];clearPick();renderRows();
  counts.textContent="";
  if(map.hasLayer(canvasLayer))map.removeLayer(canvasLayer);
  window.NMClickPanelUI?.refresh?.();
  if(!active()||!d)return;
  stat.textContent="Applying well filters…";
  let snapshot;
  try{snapshot=await host.wellFilterSnapshot();}
  catch{
   if(ticket===filterGeneration&&active())stat.textContent="Well filters unavailable. Reopen the ranking to retry.";
   return;
  }
  if(ticket!==filterGeneration||!active())return;
  wellFilter=snapshot;render();
 }
 function unpack(){
  refs={oil:d.rows.oil.slice().sort(compare),gas:d.rows.gas.slice().sort(compare)};
  opfill();rules.textContent=(typeof d.method==="string"?d.method:Object.values(d.method??{}).filter(x=>typeof x==="string").join(" ")).replaceAll("\u2013","-").replaceAll("\u2265",">=").replaceAll("\u00d7","x");
  coverage.textContent=JSON.stringify(d.coverage??{},null,2);
 }
 async function load(){
  if(!active()){refreshWellFilter();return;}
  if(d){loadLocations();refreshWellFilter();return;}if(pending)return;
  stat.textContent="Loading verified ranking snapshot.";
  body.querySelector(".startup-retry")?.remove();
  pending=host.loadScript("startup-data/ranking.js");
  try{await pending;d=window.NMStartupRanking;if(!d||!Array.isArray(d.rows?.oil)||!Array.isArray(d.rows?.gas))throw Error("Invalid ranking snapshot");
   unpack();if(active()){loadLocations();refreshWellFilter();}
  }catch(e){d=null;stat.textContent="Startup-rate ranking unavailable: "+(e?.message||"local ranking file did not load");btn(body,"Retry ranking",load).className="startup-retry";}
  finally{pending=null;}
 }
 metric.addEventListener("change",()=>{thresholds[phase]=[minRate.value,maxRate.value];phase=metric.value;syncRate();page=0;if(d)opfill();render();});
 for(const control of [op,cnt,days])control.addEventListener("change",()=>{page=0;render();});
 for(const field of [minRate,maxRate])field.addEventListener("input",()=>{thresholds[phase]=[minRate.value,maxRate.value];page=0;render();});
 q.addEventListener("input",()=>{page=0;render();});
 mapOn.addEventListener("change",()=>{clearPick();updateMap();});
 for(const field of [metric,op,cnt,days,mapOn])field.addEventListener("change",remember);
 for(const field of [minRate,maxRate,q])field.addEventListener("input",remember);
 for(const b of [prev,next])b.addEventListener("click",remember);
 panel.addEventListener("toggle",load);syncRate();renderRows();
 layerOn.addEventListener("change",()=>{panel.hidden=!layerOn.checked;load();});
 host.watchWellFilter(()=>{if(active()&&d)refreshWellFilter();});
 host.watchPicked(syncPicks);
 if(layerOn.checked&&new URLSearchParams(location.search).get("startup")==="1"){panel.open=true;load();requestAnimationFrame(()=>{if(active())panel.scrollIntoView({block:"nearest"});});}
 rankControls={clearSelection:clearPick,pickAt(pt){
  if(!active()||!mapOn.checked)return null;
  const matches=canvasLayer.at(pt);if(!matches.length)return null;
  const snapshot=mapped;
  const available=()=>active()&&mapOn.checked&&snapshot===mapped&&map.hasLayer(canvasLayer);
  return {kind:"startup-rank",source:"GO-TECH startup ranking · "+metric.value+" · "+unit()+" per producing day",
   records:matches,available,
   api:matches.length===1?String(matches[0].api):null,count:matches.length,
   label:matches.length===1?"Startup rate | API "+matches[0].api:matches.length+" startup-rate markers overlap",
   preview:matches.length===1?[num(matches[0].rate)+" "+unit()+"/producing day",matches[0].month]:["Choose an exact API before inspecting evidence"],
   open:()=>{if(available())chooseMarkers(matches);}};
 },counts:()=>({total:rows.length,mapped:index?mapped.length:null,without:index?rows.length-mapped.length:null,layerFeatures:map.hasLayer(canvasLayer)?canvasLayer.items.length:0,drawn:map.hasLayer(canvasLayer)?canvasLayer.drawn||0:0,enabled:layerOn.checked&&mapOn.checked,product:metric.value,threshold:minRate.value,maximum:maxRate.value})};
 return rankControls;
}
window.NMStartupRank={mount};
})();

