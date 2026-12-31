/* Monthly source-volume arithmetic. Never infer an amount from a sampled rate. */
(function(root){
"use strict";
const month=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?12*Number(s.slice(0,4))+Number(s.slice(5))-1:null;
function cumulative(rows){
 const seen=new Set(),duplicates=new Set();
 for(const r of rows){if(seen.has(r.month))duplicates.add(r.month);seen.add(r.month);}
 let total=null,inc=0,from=null,to=null,last=null,gaps=0,breakNext=false,partials=0;
 const result=rows.map(r=>{
  const k=month(r.month);
  if(k!==null&&last!==null&&k<last)throw Error("Out-of-order volume history.");
  const between=k!==null&&last!==null?Math.max(0,k-last-1):0;
  gaps+=between;const gapBefore=breakNext||between>0;
  const allowed=k!==null&&!duplicates.has(r.month)&&Number.isFinite(r.volume)&&r.volume>0&&r.usable!==false&&r.rejected!==true;
  if(allowed){
   total=total===null?r.volume:total+r.volume;
   if(!Number.isFinite(total)||total>Number.MAX_SAFE_INTEGER)throw Error("Reported total outside supported range.");
   inc++;from??=r.month;to=r.month;if(r.partial)partials++;
  }else if(k===null||last!==k)gaps++;
  if(k!==null)last=k;
  breakNext=!allowed;
  return {month:r.month,cumulative:allowed?total:null,gapBefore,included:inc};
 });
 return {rows:result,total,from,to,included:inc,gaps,partials,duplicateMonths:[...duplicates]};
}
const unitFor=p=>p==="oil"?"bbl":p==="gas"?"Mcf":null;
const fmt=v=>Number.isFinite(v)?v.toLocaleString("en-US",{maximumFractionDigits:2}):"—";
function evidence({api,phase,summary,rows,cutoff,pools=[]}){
 const observed=cumulative(rows),unit=unitFor(phase);
 const valid=unit&&summary?.api===api&&/^30\d{3}\d{5}$/.test(api)&&summary.county===(globalThis.NMApiCounties||{"30028": "Los Alamos", "30025": "Lea", "30041": "Roosevelt", "30037": "Quay", "30005": "Chaves", "30049": "Santa Fe", "30017": "Grant", "30057": "Torrance", "30061": "Valencia", "30023": "Hidalgo", "30053": "Socorro", "30043": "Sandoval", "30015": "Eddy", "30031": "McKinley", "30029": "Luna", "30019": "Guadalupe", "30033": "Mora", "30045": "San Juan", "30035": "Otero", "30003": "Catron", "30047": "San Miguel", "30013": "Do\u00f1a Ana", "30039": "Rio Arriba", "30011": "De Baca", "30027": "Lincoln", "30007": "Colfax", "30051": "Sierra", "30006": "Cibola", "30021": "Harding", "30009": "Curry", "30059": "Union", "30055": "Taos", "30001": "Bernalillo"})[api.slice(0,5)];
 const published=valid&&Number.isSafeInteger(summary["cum_"+phase])&&summary["cum_"+phase]>=0?summary["cum_"+phase]:null;
 const first=valid?summary.first_ym:null,last=valid?summary.last_ym:null;
 const window=rows.filter(r=>r.month>=(first||observed.from||"")&&r.month<=cutoff);
 const span=cumulative(window);
 const expected=month(cutoff)!==null&&month(first)!==null?month(cutoff)-month(first)+1:null;
 const reasons=[];
 if(!valid||published===null)reasons.push("No matching GO-TECH well summary.");
 if(!observed.included)reasons.push("No screened positive monthly amounts.");
 if(published!==null&&published!==observed.total)reasons.push("Screened monthly subtotal differs from the source summary.");
 if(first<"1993-01"||last!==cutoff||observed.from!==first||observed.to!==cutoff||span.included!==expected||span.gaps||observed.duplicateMonths.length)reasons.push("Continuous positive reported amounts from the summary start through the archive cutoff are not established.");
 const sources=[...new Set(pools)];
 if(sources.length!==1||!sources[0]||sources[0]==="None")reasons.push("A single reporting pool over the supported history is not established.");
 return {api,phase,unit,source:"GO-TECH county archive · one screened API amount per month",cutoff,observed,reportedSummary:published,summaryStart:first,summaryEnd:last,reportedPools:sources,
   eligible:!reasons.length,reason:reasons.join(" "),coverageMonths:expected,missingWithinScope:expected===null?null:Math.max(0,expected-span.included)};
}
function wellProjection(ev,fit,forecast){
 const start=month(ev.cutoff);
 const next=start===null?"":new Date(Date.UTC(Math.floor(start/12),start%12+1,1)).toISOString().slice(0,10);
 const deny=reason=>({eligible:false,reason});
 if(!fit?.ok||fit.api!==ev.api||fit.status!=="accepted"||fit.historyEnd!==next||fit.holdoutEnd!==ev.cutoff||fit.phase!==ev.phase||fit.unit!==ev.unit)return deny("An accepted fit and holdout through the archive cutoff are required.");
 if(!forecast?.ok||forecast.api!==ev.api||forecast.forecastStartDate!==next||!(forecast.intervalDurationDays>0)||!Number.isFinite(forecast.intervalDurationDays)||!Number.isFinite(Date.parse(forecast.userRequestedStopDate))||forecast.userRequestedStopDate<next||forecast.phase!==ev.phase||forecast.unit!==ev.unit||forecast.historyEnd!==next||!forecast.hasForecastInterval||!Number.isFinite(forecast.cumulativeVolume)||forecast.cumulativeVolume<=0||!forecast.userRequestedStopDate)return deny("A positive, finite forecast interval is required.");
 if(!ev.eligible)return deny(ev.reason);
 if(!Number.isFinite(ev.observed.total)||ev.observed.total<=0||ev.observed.total!==ev.reportedSummary)return deny("Reported volume does not reconcile.");
 return {eligible:true,api:ev.api,phase:ev.phase,unit:ev.unit,source:ev.source,asOf:ev.cutoff,from:ev.observed.from,reported:ev.observed.total,increment:forecast.cumulativeVolume,
   scenarioEUR:ev.observed.total+forecast.cumulativeVolume,uptime:1,forecastStart:next,exclusiveEnd:forecast.exclusiveStopBoundaryUtc,stopDate:forecast.userRequestedStopDate,rateCutoff:forecast.economicRate,
   scope:"One historical API. Conditional estimate to the selected horizon or earlier rate cutoff, at 100% model uptime. No reserves classification."};
}
function areaGate(data){
 const {members,request,monthly,fit,cutoff}=data;
 if(!fit?.ok)return "No eligible area fit.";
 if(request.end!==cutoff||monthly.at(-1)?.month!==cutoff)return "Historical window only. No scenario beyond the archive cutoff.";
 if(!unitFor(request.phase)||unitFor(request.phase)!==data.unit)return "Unsupported phase or unit.";
 if(members.length<2||new Set(members.map(r=>r.api)).size!==members.length)return "A unique fixed cohort is required.";
 if(monthly.length<15)return "A scenario requires at least 12 training months plus three check months. Select an 18-month or longer window.";
 if(!fit.check||fit.check.trained<12||!Number.isFinite(fit.r2)||fit.r2<.5||!Number.isFinite(fit.check.rmse)||!Number.isFinite(fit.check.baselineRMSE)||fit.check.rmse>fit.check.baselineRMSE)return "The curve must explain at least half of in-window variation and the separate final-three-month check must match or beat a flat baseline.";
 if(fit.check.predicted?.length!==3||fit.check.predicted.some(x=>!Number.isFinite(x)||x<=0)||fit.check.predicted.reduce((acc,x,i)=>acc+Math.abs(x/monthly.at(i-3).rate-1),0)/3>.35)return "Three-month check error exceeds 35% or cannot be computed.";
 if(!Number.isFinite(fit.di)||fit.di<=.000101||fit.di>=7.99)return "Initial decline is at a search bound.";
 if(monthly.some((x,i)=>members.some(m=>!(m.volumes?.[i]>0)||!Number.isFinite(m.volumes[i]))||month(x.month)!==month(monthly[0].month)+i||!(x.volume>0)||!(x.rate>0)||!Number.isFinite(x.rate)||x.volume!==members.reduce((total,r)=>total+r.volumes[i],0)))return "Missing, inconsistent or discontinuous fixed-member history.";
 return null;
}
function areaProjection(data,baseline,horizon,math){
 const blocked=areaGate(data);
 if(blocked)return {eligible:false,reason:blocked};
 if(![12,24,36,60].includes(horizon))return {eligible:false,reason:"Select a finite scenario horizon."};
 const {fit,monthly,request,unit}=data;
 const dt=s=>Date.parse(s+"-01T00:00:00Z");
 const origin=dt(monthly[0].month),k=month(request.end)+1;
 const start=Date.UTC(Math.floor(k/12),k%12,1),end=Date.UTC(Math.floor(k/12),k%12+horizon,1);
 const yr=365.2425*86400000;
 const params={model:"arps",qi:fit.qi,nominalDecline:fit.di,b:fit.b};
 const increment=math.intervalVolume(params,(start-origin)/yr,(end-origin)/yr);
 if(!(increment>0&&Number.isFinite(increment)))return {eligible:false,reason:"No finite, positive forecast increment."};
 const matched=baseline?.eligible&&baseline.cutoff===data.cutoff&&baseline.phase===request.phase&&baseline.apis?.length===data.members.length&&baseline.lines?.length===data.members.length&&baseline.apis.every((api,i)=>api===data.members[i].api)&&Number.isSafeInteger(baseline.total)&&baseline.total>0&&
  baseline.lines.every((x,i)=>x.api===baseline.apis[i]&&x.pool===data.members[i].pool&&!!x.pool&&x.pool!=="None"&&
    x.last===data.cutoff&&month(x.first)!==null&&x.first>="1993-01"&&x.first<=monthly[0].month&&x.months===month(x.last)-month(x.first)+1&&
    Number.isSafeInteger(x.amount)&&x.amount>=data.members[i].volumes.reduce((a,b)=>a+b,0))&&
  baseline.lines.reduce((a,x)=>a+x.amount,0)===baseline.total;
 return {eligible:!!matched,reason:matched?null:baseline?.reason||"Member histories do not support a lifetime baseline.",phase:request.phase,unit,horizonMonths:horizon,
  forecastStart:new Date(start).toISOString().slice(0,10),exclusiveEnd:new Date(end).toISOString().slice(0,10),
  increment,uptime:1,rateCutoff:null,reported:matched?baseline.total:null,scenarioEUR:matched?baseline.total+increment:null,
  scope:"Same fixed members. Calendar-time Arps integrated through the selected horizon with 100% uptime. No replacements or added wells. Conditional estimate only."};
}
function append(host,t,text,cls=""){
 const e=document.createElement(t);e.className=cls;if(text!=null)e.textContent=text;host.append(e);return e;
}
function restoreDisclosure(node,key){
 const store=window.NMMapStates.map2d;
 node.open=store.read("volumePanels")[key]===true;
 node.addEventListener("toggle",()=>store.save("volumePanels",{[key]:node.open}));
}
function renderWell(host,ev){
 const x=ev.observed;host.replaceChildren();
 const basis=append(host,"details",null,"nm-cumulative-source");
 restoreDisclosure(basis,"well:"+ev.api+":"+ev.phase);
 append(basis,"summary",x.included?"Reported subtotal · "+fmt(x.total)+" "+ev.unit+" · "+x.included+" months":"Reported subtotal unavailable");
 append(basis,"p","GO-TECH · "+ev.api+" · "+ev.phase+" · "+(x.from?x.from+" – "+x.to:"no positive eligible months")+". "+x.partials+" partial months included at reported volume only. "+x.gaps+" missing or excluded bins across the modern archive axis, which may include time before first production.");
 append(basis,"p","Well summary · "+(ev.reportedSummary===null?"Unavailable":fmt(ev.reportedSummary)+" "+ev.unit+" · "+ev.summaryStart+" – "+ev.summaryEnd)+". This independent comparison is never added to the subtotal.");
 append(basis,"p",ev.eligible?"Screened monthly amounts reconcile from the reported start. Snapshot through "+ev.cutoff+".":"Incomplete or uncertain lifetime coverage. "+ev.reason);
 append(basis,"p","The cumulative curve sums admitted monthly volumes once, including qualifying partial-month amounts. It skips rejected bins and leaves gaps. Earlier legacy bins are not monthly observations.");
}
function renderArea(host,data,baseline,math){
 const {request,members,monthly,unit}=data;
 const obs=cumulative(monthly);
 data.cumulative={scope:"Fixed cohort in selected window only",phase:request.phase,unit,source:"GO-TECH county archive",memberCount:members.length,...obs};
 if(!members.length){append(host,"p","Cumulative and EUR unavailable without a continuous cohort. Changing monthly totals remain separate.","area-limit");return;}
 const card=append(host,"details",null,"nm-cumulative-source");
 restoreDisclosure(card,"area");
 append(card,"summary","Reported cumulative · "+fmt(obs.total)+" "+unit+" · "+members.length.toLocaleString("en-US")+" fixed wells");
 append(card,"p",request.scope.key+" · GO-TECH "+request.phase+" · "+obs.from+" – "+obs.to+" · "+obs.included+" full months. This is a window subtotal. It excludes other reporters and does not establish lifetime production.");
 const block=areaGate(data);
 if(block){append(card,"p","Scenario EUR withheld. "+block);data.eurWithheld=block;return;}
 data.scenarioBasis=baseline;
 const panel=append(host,"details",null,"nm-area-scenario");
 restoreDisclosure(panel,"scenario");
 append(panel,"summary","Fixed-cohort scenario · "+(baseline.eligible?"EUR estimate":"forecast increment only"));
 append(panel,"p","Snapshot through "+data.cutoff+". Arps decline continues in calendar time with 100% uptime, no replacements, no new wells and no economic cutoff. The final three months were checked on the same selected members. Estimates only. No reserves classification.");
 append(panel,"p",baseline.eligible?"All member histories reconcile to the summary from each reported start. The baseline includes the selected window once.":"EUR withheld. "+baseline.reason);
 const sel=append(append(panel,"label","Finite horizon from first unobserved month"),"select");sel.id="areaEurHorizon";
 for(const h of [12,24,36,60])sel.add(new Option(h+" months",String(h)));
 const run=append(panel,"button","Calculate scenario");run.type="button";run.id="areaEurRun";
 const result=append(panel,"div",null,"nm-estimate");result.id="areaEurResult";result.setAttribute("role","status");
 const store=window.NMMapStates.map2d,settings=store.read("area");
 if([...sel.options].some(o=>o.value===settings.horizon))sel.value=settings.horizon;
 sel.onchange=()=>{store.save("area",{horizon:sel.value});result.replaceChildren();delete data.scenario;};
 run.onclick=()=>{
   sel.onchange();const v=areaProjection(data,baseline,+sel.value,math);data.scenario=v;
   if(!v.increment){append(result,"p",v.reason);return;}
   append(result,"p",request.scope.key+" · "+v.phase+" · "+members.length+" fixed wells · "+v.forecastStart+" to "+v.exclusiveEnd+" exclusive.");
   append(result,"strong","Forecast increment · "+fmt(v.increment)+" "+unit);
   if(v.eligible){
    append(result,"p","Member cumulative through "+data.cutoff+" · "+fmt(v.reported)+" "+unit);
    append(result,"strong","Scenario EUR estimate · "+fmt(v.scenarioEUR)+" "+unit);
   }else append(result,"p","EUR withheld. "+v.reason);
 };
}
root.NMVolume={cumulative,evidence,wellProjection,areaGate,areaProjection,renderWell,renderArea};
if(typeof module==="object")module.exports=root.NMVolume;
})(globalThis);
