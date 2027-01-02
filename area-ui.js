(()=>{
"use strict";
const by=id=>document.getElementById(id),M=window.NMAreaModel;
// Display only: consolidated operator name, plus the recorded name when it differs (operator-links.js).
const opName=name=>window.NMOperatorLinks?.consolidate?.(name)??name;
const opText=r=>{const rec=r.operatorRecorded??r.operator,cons=opName(rec);return rec&&rec!==cons?cons+" (recorded as "+rec+")":cons;};
const pending=new Map(),cache=new Map();
const root=new URL("area-data/",document.currentScript.src);
window.NMAreaData={accept(p){
 const job=pending.get(document.currentScript?.src);
 if(!job)return;
 if(job.value)job.bad=true;
 job.value=p;
}};
function get(key){
 if(cache.has(key))return Promise.resolve(cache.get(key));
 const src=new URL(key+".js",root).href;
 if(pending.has(src))return pending.get(src).promise;
 const job={};pending.set(src,job);
 job.promise=new Promise((resolve,reject)=>{
   const s=document.createElement("script");s.src=src;s.charset="utf-8";
   const clean=()=>{s.remove();pending.delete(src);};
   s.onload=()=>{
     clean();
     try{
       if(job.bad||M.readPacket(job.value)!==key)throw Error("Unexpected archive response for "+key);
       cache.set(key,job.value);if(cache.size>8)cache.delete(cache.keys().next().value);
       resolve(job.value);
     }catch(e){reject(e);}
   };
   s.onerror=()=>{clean();reject(Error("Could not load the local "+key+" archive. Check the area-data folder."));};
   document.head.append(s);
 });
 return job.promise;
}
const f=(x,max=2)=>Number.isFinite(x)?x.toLocaleString("en-US",{maximumFractionDigits:max}):"—";
function el(p,tag,t,cls){
 const x=document.createElement(tag);if(cls)x.className=cls;
 if(t!=null)x.textContent=t;p.append(x);return x;
}
function group(p,title){
 const g=el(p,"details");el(g,"summary",title);
 const key=title.startsWith("Inspect ")?"members":title;
 const store=window.NMMapStates.map2d;
 if(store.read("areaPanels")[key]===true)g.open=true;
 g.addEventListener("toggle",()=>store.save("areaPanels",{[key]:g.open}));
 return g;
}
function metric(parent,heading,value){el(parent,"dt",heading);el(parent,"dd",value);}
function download(data){
 const {scope,phase,end}=data.request;
 const a=document.createElement("a");
 a.download=["area",scope.key,scope.formation,phase,end].join("-").replace(/[ :]/g,"-")+".json";
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
 a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function mount({summary,goWell,reveal}){
 const panel=by("areaPanel"),top=by("areaAuto"),mapFormation=by("formation");
 panel.innerHTML='<div class="area-title"><span id="areaKind"></span><b id="areaKey"></b></div>'+
   '<div class="area-fields"><label>Phase<select id="areaPhase"><option value="oil">Oil</option><option value="gas">Gas</option></select></label>'+
   '<label>Formation<select id="areaFormation"></select></label>'+
   '<label>Fit window<select id="areaLength"><option value="12">12 months</option><option value="18">18 months</option><option value="24">24 months</option><option value="36">36 months</option><option value="48">48 months</option><option value="60">60 months</option><option value="120">120 months</option></select></label>'+
   '<label>Through<input id="areaEnd" type="month" min="1993-12" max="2026-10" value="2026-10"></label></div>'+
   '<div class="muted">The six GO-TECH formation groups cover only Lea and Eddy. Other counties use reported pool names.</div>'+
   '<label class="pool-label">GO-TECH pool · historical APIs / fit-eligible<select id="areaPool"><option value="">All eligible pools</option></select></label>'+
   '<div class="area-switch"><label><input type="checkbox" id="areaEnabled"> Auto-fit Arps</label><button type="button" id="areaLatest">Latest 12 months</button></div>'+
   '<div id="areaStatus" role="status"></div><div id="areaResults"></div>';
 const phase=by("areaPhase"),len=by("areaLength"),end=by("areaEnd"),formation=by("areaFormation");
 // The area menu follows the selected township, section or county. A map pan
 // can refresh the grid menu independently of this selection.
 let previousScope="",localIntervals=[];
 function syncFormations(){
   if(!selection)return;
   const county=selection.kind==="county"?selection.key:by("fCounty").value;
   const area=selection.kind==="county"?{kind:"townships",county}:{...selection,county};
   const groups=window.NMLocalFormationChoices(area);
   // County analysis includes unsectioned records that cannot have a polygon.
   if(index&&selection.kind==="county"){
     const names=new Set(groups.map(([v])=>v));
     for(const w of index.wells)if(w.county===county)for(const tag of w.formations||[])names.add(tag);
     groups.splice(0,groups.length,...[...names].sort().map(v=>[v,v]));
   }
   const items=document.createDocumentFragment();
   items.append(new Option("All formations","All"));
   for(const [value,label] of groups)items.append(new Option(label,value));
   // Recovery rows have an independent, regional API/pool crosswalk.
   const scopeKey=JSON.stringify([selection.kind,selection.key,county,!!index]);
   if(scopeKey!==previousScope){
     previousScope=scopeKey;
     const field={county:"county",sections:"sec_key",townships:"twp_key"}[selection.kind];
     const regional=index&&(!county||county==="Lea"||county==="Eddy")?
       index.wells.filter(w=>NMProductionGrid.canonical(w[field])===selection.key&&(!county||w.county===county)&&(w.county==="Lea"||w.county==="Eddy")):[];
     localIntervals=regional.length?(window.NMIntervals?.choices||[]).filter(([v])=>regional.some(w=>window.NMIntervals.has(v,w.api))):[];
   }
   if(localIntervals.length){
     const group=document.createElement("optgroup");group.label="Recovery reporting intervals (Lea and Eddy only)";
     for(const [key,name] of localIntervals)group.append(new Option("Recovery · "+name,key));
     items.append(group);
   }
   const chosen=window.NMFormationSelection?.get?.()||[];
   const value=chosen.length>1?"multi:"+chosen.join("|"):chosen[0]||mapFormation.value||"All";
   formation.replaceChildren(items);
   // Keep an explicitly filtered area empty when the current map filter
   // has no local members. Never silently display the unfiltered history.
   if(![...formation.options].some(o=>o.value===value)){
     const names=chosen.map(k=>window.NMFormationSelection.labelOf(k)).join(" + ");
     formation.add(new Option("Map filter · "+(names||value),value));
   }
   formation.value=value;
 }
 window.addEventListener("nm-formation-options",syncFormations,true);
 mapFormation.addEventListener("gridformation",syncFormations);
 const status=by("areaStatus"),box=by("areaResults"),enabled=by("areaEnabled");
 const pool=by("areaPool");let lastKey=null,historyRequest=null,historyPromise=null;
 let token=0,selection=null,view=null,index=null;
 function empty(){
   token++;
   view?.destroy();view=null;box.replaceChildren();status.replaceChildren();
   delete box.dataset.state;
 }
 function clear(){
   lastKey=null;empty();selection=null;panel.hidden=true;
   by("areaKey").textContent="";by("areaKind").textContent="";
 }
 const store=window.NMMapStates.map2d;
 const areaSettings=store.read("area");
 if(["oil","gas"].includes(areaSettings.phase))phase.value=areaSettings.phase;
 if([...len.options].some(o=>o.value===areaSettings.length))len.value=areaSettings.length;
 if(typeof areaSettings.end==="string")end.value=areaSettings.end;
 let pendingPool="";
 function select(kind,key,settings){
   pendingPool=null;
   if(settings){
     if(["oil","gas"].includes(settings.phase))phase.value=settings.phase;
     if([...len.options].some(o=>o.value===settings.length))len.value=settings.length;
     if(typeof settings.end==="string")end.value=settings.end;
     if(typeof settings.fit==="boolean")top.checked=settings.fit;
     if(typeof settings.pool==="string")pendingPool=settings.pool;
   }
   selection={kind,key};panel.hidden=false;
   by("areaKey").textContent=key+(kind==="county"?" County":"");
   by("areaKind").textContent=({county:"County",sections:"Section",townships:"Township / range"})[kind]+" · Exploratory";
   refresh();
 }
 async function refresh(){
   if(!selection)return;
   const preferred=view?.unit;
   empty();const current=token;
   enabled.checked=top.checked;
   // County selection and the in-panel switch also change the top checkbox directly.
   store.save("map",{areaAuto:top.checked});
   syncFormations();
   const scope={...selection,county:by("fCounty").value,formation:formation.value};
   if(scope.formation.startsWith("interval:")){
     scope.referenceInterval=formation.selectedOptions[0]?.textContent;
     scope.assignment="Lea and Eddy Recovery catalog matched to GO-TECH API-10, county and exact annual pool. Reporting context only.";
   }
   const request={scope,phase:phase.value,end:end.value,length:+len.value,fit:enabled.checked};
   const k=JSON.stringify([scope,request.phase]);
   if(k!==lastKey){
     pool.replaceChildren(new Option("All eligible pools",""));lastKey=k;
     if(pendingPool===null)pendingPool=store.read("areaPools")[k]||"";
   }
   request.pool=pendingPool||pool.value;pendingPool=null;pool.disabled=true;
   status.textContent="Checking monthly coverage…";box.dataset.state="loading";
   try{
     M.calendar(request.end,request.length);
     if(!index){
       const wells=await summary();
       if(token!==current)return;
       if(wells.length!==88118)throw Error("The local well index is missing or incomplete.");
       index=M.indexWells(wells);syncFormations();
     }
     const plan=M.plan(request,index);
     const historyKey=JSON.stringify([scope,request.phase,request.pool]);
     if(!historyPromise||historyRequest!==historyKey){
       historyRequest=historyKey;
       historyPromise=NMFullArea.history(request,index).catch(e=>{if(historyRequest===historyKey)historyPromise=null;throw e;});
     }
     const [files,h]=await Promise.all([Promise.all(plan.needed.map(get)),historyPromise]);
     if(token!==current)return;
     const data=M.run(plan,files);
     data.sourceHistory=h;
     if(!NMVolume.areaGate(data))data.scenarioBasis=await NMFullArea.baseline(data,index);
     if(token!==current)return;
     draw(data,preferred||"month");
   }catch(e){
     if(current!==token)return;
     empty();box.dataset.state="error";status.textContent="CHECK · Area history unavailable. "+e.message;
   }
 }
 function draw(data,preferred){
   const {fit,request,monthly,members,counts,rateUnit,unit,excluded}=data;
   const {scope}=request;
   const h=data.sourceHistory;
   const fitByPool=new Map(data.poolChoices);
   const reporting=new Map(h.poolChoices);
   const options=[...new Set([...reporting.keys(),...fitByPool.keys()])].sort((a,b)=>(fitByPool.get(b)||0)-(fitByPool.get(a)||0)||a.localeCompare(b));
   const fragment=document.createDocumentFragment();
   fragment.append(new Option("All reporting pools · "+f(h.counts.reporting)+" / "+f(counts.beforePool),""));
   for(const name of options)fragment.append(new Option(name+" · "+f(reporting.get(name)||0)+" / "+f(fitByPool.get(name)||0),name));
   if(request.pool&&!options.includes(request.pool)){
     // Recompute both the history and the fit with the same cleared filter.
     pool.replaceChildren(new Option("All reporting pools",""));
     store.save("areaPools",{[lastKey]:""});
     refresh();return;
   }
   pool.replaceChildren(fragment);pool.value=request.pool;pool.disabled=!options.length&&!request.pool;
   const dates=monthly[0].month+" – "+monthly.at(-1).month;
   const n=members.length,reporters=monthly.map(x=>x.reporters);
   const pct=counts.matched?f(100*n/counts.matched,1)+"%":"—";
   const title=scope.key+" · "+(request.phase==="oil"?"Oil":"Gas");
   const label=scope.formation==="All"?"All formations":scope.referenceInterval||("GO-TECH · "+scope.formation);
   const area=scope.kind!=="county"&&scope.county?" · "+scope.county+" only":"";
   status.textContent="Fit window · "+dates+" · "+label+area+(request.pool?" · "+request.pool:"");
   const band=el(box,"div",null,"area-count");
   el(band,"b",f(n)+" of "+f(counts.matched)+" wells · "+pct);
   const observed=[...h.legacyRows,...h.rows].filter(x=>x.volume>0||x.partialVolume>0);
   const first=observed[0]?.month,last=observed.at(-1)?.month;
   const shown=h.rows.filter(r=>first&&r.month>=first&&r.month<=last);
   const old=h.legacyRows.filter(r=>first&&r.month>=first&&r.month<=last);
   const activeHistory=h.rows.filter(r=>r.month>=monthly[0].month&&r.month<=monthly.at(-1).month);
   const fullCounts=activeHistory.map(r=>r.reporters);
   const empty=activeHistory.filter(r=>!r.reporters).map(r=>r.month);
   el(band,"span","Fixed group for the fit · "+f(n)+" wells. In the window, "+f(Math.min(...fullCounts))+"–"+f(Math.max(...fullCounts))+" APIs reported full months before continuity screening.");
   if(!n&&empty.length)el(band,"span","No full-month reporters in "+empty.slice(0,4).join(", ")+(empty.length>4?" and "+(empty.length-4)+" more months.":".")+" Partial amounts can still appear.");
   if(scope.referenceInterval)el(band,"span","Annual pool matched by exact API and county. Summary groups may differ. No producing completion or branch inferred.");
   if(first)el(band,"span","Available history · "+first+" – "+last+" · "+f(h.counts.reporting)+" distinct reporting APIs over time.");
   if(n>0||first){
     const host=el(box,"div");
     view=NMHistoryChart.mount(host,{title,phase:request.phase,area:true,preferred,historyRows:shown,legacyRows:old,
       rows:monthly.map((r,i)=>({month:r.month,days:r.days,volume:r.volume,members:n,
         fittedVolume:fit.ok?fit.predicted[i]*r.days:null})),
       context:label+area+" · "+f(n)+" fixed wells · "+dates+". Historical subset only. "+(fit.ok?"Arps over all "+monthly.length+" months. R² "+f(fit.r2,3)+".":fit.reason)});
   }
   NMVolume.renderArea(box,data,data.scenarioBasis,window.NMDCAMath);
   if(scope.formation==="All"&&!request.pool){
     const all=group(box,"All formations · reporting scope");
     el(all,"p","All includes local GO-TECH groups and reported pools, mixed tags and wells outside the regional Recovery intervals. Each API is counted once. A named interval requires a supported exact API and pool. Geological picks do not assign production.");
     el(all,"p","GO-TECH · "+f(counts.matched)+" indexed APIs in scope. "+f(h.counts.reporting)+" have a screened positive "+request.phase+" bin in the source history, including eligible older bins. The fixed group uses the narrower full-window screen.");
     if(h.unassigned?.length){
       el(all,"p","Unassigned GO-TECH records cover only four Eddy County wells in November and December 2011. In this selection · "+f(h.unassigned.reduce((a,r)=>a+r[request.phase],0))+" "+unit+" across "+h.unassigned.length+" API-months. GO-TECH recorded a unique row without a pool. Kept separately from named series, cumulative curves and fits.");
       for(const r of h.unassigned)el(all,"p",r.api+" · "+r.month+" · "+f(r[request.phase])+" "+unit+" · "+r.days+" reported days · "+opText(r)+" · "+r.receipt);
     }
   }
   if(fit.ok){
     el(box,"h4","Arps · Historical fit");
     const stats=el(box,"dl",null,"area-stats");
     metric(stats,"Initial rate qᵢ",f(fit.qi)+" "+rateUnit);
     metric(stats,"Nominal Dᵢ",f(fit.di*100,2)+"%/yr");
     metric(stats,"Exponent b",f(fit.b,4));
     metric(stats,"Rate R²",f(fit.r2,3));
     metric(stats,"Rate RMSE",f(fit.rmse)+" "+rateUnit);
     metric(stats,"MAPE",f(100*fit.mape,1)+"%");
     for(const warning of fit.warnings)el(box,"p",warning,"area-warn");
     const check=group(box,"Three-month check");
     el(check,"p","A separate curve uses the first "+fit.check.trained+" months. Over the final three, its RMSE was "+f(fit.check.rmse)+" "+rateUnit+" versus "+f(fit.check.baselineRMSE)+" "+rateUnit+" for the preceding three-month average. Membership uses all months, so this is a retrospective comparison.");
   }else if(!fit.disabled)el(box,"p","CHECK · Fit unavailable. "+fit.reason,"area-warn");
   else el(box,"p","Turn on Auto-fit Arps to fit this fixed group.");
   if(first){
     const monthlyHistory=group(box,"Monthly source coverage · all available years");
     el(monthlyHistory,"p",h.scopeNote);
     el(monthlyHistory,"p","The two counts below are full-month and partial-day APIs. Earlier source bins have one count and no verified reporting interval. A dash indicates no admitted amount.");
     const wrap=el(monthlyHistory,"div");wrap.style.cssText="max-height:285px;overflow:auto";
     monthlyHistory.addEventListener("toggle",()=>{
       if(!monthlyHistory.open||wrap.firstChild)return;
       const table=el(wrap,"table"),head=el(table,"tr");
       for(const t of ["Month","APIs","Full "+unit,"Partial "+unit,"Bin "+unit])el(head,"th",t);
       for(const x of [...old,...shown].reverse()){
         const row=el(table,"tr");
         for(const v of [x.month,x.legacy?f(x.reporters):f(x.reporters)+" / "+f(x.partialReporters),x.legacy?"—":f(x.volume),x.legacy?"—":f(x.partialVolume),x.legacy?f(x.volume):"—"])el(row,"td",v);
       }
     });
   }else el(box,"p","CHECK · No admissible positive source bins for these filters. No missing value was set to zero.");
   const pools=new Set(members.map(x=>x.pool)),ops=new Set(members.map(x=>opName(x.operator)));
   const formations=new Map();
   for(const r of members){
     const label=r.formations.length===1?r.formations[0]:"Multiple / unknown";
     formations.set(label,(formations.get(label)||0)+1);
   }
   if(n)el(box,"p","GO-TECH summary tags · "+[...formations.entries()].sort((a,b)=>b[1]-a[1]).map(([label,total])=>label+" "+f(total)).join(" · "));
   if(n)el(box,"p","Selected wells span "+f(pools.size)+" pool label"+(pools.size===1?"":"s")+" and "+f(ops.size)+" operator"+(ops.size===1?"":"s")+". Continuous reporting favors steady producers. Different vintages can contribute. Results apply only to this group.");
   if(counts.mixed)el(box,"p",f(counts.mixed)+" mixed-formation histories excluded.");
   el(box,"p","Exploratory history. Any selected scenario is conditional. No reserves or physical flow diagnosis.","area-limit");
   const coverage=group(box,"Coverage and exclusions");
   const stats=el(coverage,"dl",null,"area-stats");
   for(const [key,value] of [["Indexed in area",counts.indexed],["Outside county",counts.outsideCounty],["Other formations",counts.otherFormation],["Mixed tags excluded",counts.mixed],["After filters",counts.matched],["Any qualified month",counts.any],["Stable full history",counts.complete],["In group",n]])metric(stats,key,f(value));
   if(Object.keys(excluded).length){
     el(coverage,"p","One exclusion per well, taking the first invalid month before identity and rate checks.");
     const lost=el(coverage,"dl",null,"area-stats");
     for(const [k,v] of Object.entries(excluded))metric(lost,data.reason[k],f(v));
   }
   const table=el(coverage,"table"),head=el(table,"tr");
   for(const t of ["Month","Reporters",unit+"/mo",unit+"/day"])el(head,"th",t);
   for(const r of monthly){
     const row=el(table,"tr");
     for(const v of [r.month,f(r.reporters),f(r.volume),f(r.rate)])el(row,"td",v);
   }
   el(coverage,"p","Reporter counts precede the fixed group and exact pool screen. Volumes and rates use only the fixed group, with "+f(n)+" wells in every month. A dash means no qualified total.");
   if(n){
     const roster=group(box,"Inspect "+f(n)+" member"+(n===1?"":"s"));
     const labels=el(roster,"select");labels.setAttribute("aria-label","Member API");
     for(const r of members)labels.add(new Option(r.api+" · "+r.section,r.api));
     const meta=el(roster,"p");
     function identify(){
       const r=members[labels.selectedIndex];
       meta.textContent=r.pool+" · "+opText(r)+" · "+Object.values(r.receipts).join(", ");
     }
     const savedMember=store.read("areaMembers")[lastKey];
     if(members.some(r=>r.api===savedMember))labels.value=savedMember;
     labels.onchange=()=>{store.save("areaMembers",{[lastKey]:labels.value});identify();};identify();
     const open=el(roster,"button","Open exact well");open.type="button";open.onclick=()=>goWell(labels.value,request.phase);
   }
   window.NMReferenceVolume?.attach(box,scope);
   const about=group(box,"Method and limits");
   el(about,"p","GoTech archive through October 2026, indexed by the production summary’s reported location. Named GO-TECH groups require one matching summary tag. Recovery choices cover Lea and Eddy only. They link an exact API, county and annual pool name. These labels are independent of geological picks. Pool choices show distinct reporting APIs across all available years and the fixed count in the chosen fit window. A historical observation must carry the exact pool label in that year. A fit requires the label to stay unchanged throughout. The pool choice narrows chart observations independently of grid shading. The All option may include several formations. Well-layer status, spud, idle and startup filters do not restrict area history.");
   el(about,"p","Only one named API / pool / operator row per year, unchanged per well. Each selected phase needs a positive verified volume and every calendar day reported in every month. Missing, partial, ambiguous and zero entries exclude that well. A rate change greater than 2× between months also excludes it. No interpolation.");
   el(about,"p","At least two wells. Sum their monthly volumes and divide once by calendar days. Fit q(t) = qᵢ(1 + bDᵢt)^(−1/b), with the exponential limit at b = 0. Minimize equal-month log errors using integrated monthly averages over the chosen fit window. qᵢ is instantaneous at the window start. Dᵢ ranges from 0.0001 to 8 per 365.2425-day year and b from 0 to 1. Require a 2% drop between first and last three-month medians and positive rate R².");
   el(about,"p","Short histories can leave the exponent poorly determined. R², RMSE and MAPE describe in-window daily averages. Changing a window or phase reselects the cohort. Chart navigation only changes the view.");
   const save=el(box,"button","Export group and evidence · JSON","area-export");
   save.type="button";save.onclick=()=>download(data);
   box.dataset.state=fit.ok?"fit":fit.disabled?"history":"withheld";
 }
 top.addEventListener("change",()=>{refresh();if(selection)reveal();});
 enabled.onchange=()=>{top.checked=enabled.checked;refresh();};
 pool.onchange=phase.onchange=len.onchange=refresh;
 let priorEnd;
 end.oninput=()=>{priorEnd=end.value;refresh();};
 end.onchange=()=>{if(priorEnd!==end.value)refresh();priorEnd=null;};
 formation.onchange=()=>{
   const v=formation.value;
   window.NMFormationSelection.set(v==="All"?[]:v.startsWith("multi:")?v.slice(6).split("|"):[v]);
 };
 by("areaLatest").onclick=()=>{len.value="12";end.value=M.cutoff;refresh();};
 const remember=()=>{
   store.save("area",{phase:phase.value,length:len.value,end:end.value});
   if(lastKey)store.save("areaPools",{[lastKey]:pool.value});
 };
 for(const field of [phase,len,end,pool])field.addEventListener("change",remember);
 end.addEventListener("input",remember);
 by("areaLatest").addEventListener("click",remember);
 return {clear,select,refresh,isGrid:()=>!!selection&&selection.kind!=="county",isCounty:()=>selection?.kind==="county"};
}
window.NMAreaUI={mount};
})();

