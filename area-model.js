/* Exploratory history only. Never calls a well forecast or consumes a grid fit. */
(function(global){
"use strict";
const math=typeof module==="object"?require("./dca-math.js"):global.NMDCAMath;
const manifest="33564b3fc0519863489537cb236af7ce813331c1a4b4778d603a9359c9e1750c";
const cutoff="2026-10", counties=["Bernalillo", "Catron", "Chaves", "Cibola", "Colfax", "Curry", "De Baca", "Do\u00f1a Ana", "Eddy", "Grant", "Guadalupe", "Harding", "Hidalgo", "Lea", "Lincoln", "Los Alamos", "Luna", "McKinley", "Mora", "Otero", "Quay", "Rio Arriba", "Roosevelt", "San Juan", "San Miguel", "Sandoval", "Santa Fe", "Sierra", "Socorro", "Taos", "Torrance", "Union", "Valencia"], countyCode={"30028": "Los Alamos", "30025": "Lea", "30041": "Roosevelt", "30037": "Quay", "30005": "Chaves", "30049": "Santa Fe", "30017": "Grant", "30057": "Torrance", "30061": "Valencia", "30023": "Hidalgo", "30053": "Socorro", "30043": "Sandoval", "30015": "Eddy", "30031": "McKinley", "30029": "Luna", "30019": "Guadalupe", "30033": "Mora", "30045": "San Juan", "30035": "Otero", "30003": "Catron", "30047": "San Miguel", "30013": "Do\u00f1a Ana", "30039": "Rio Arriba", "30011": "De Baca", "30027": "Lincoln", "30007": "Colfax", "30051": "Sierra", "30006": "Cibola", "30021": "Harding", "30009": "Curry", "30059": "Union", "30055": "Taos", "30001": "Bernalillo"}, nmManifest="360e53d544bdeb80f11e85c1e30e5613fcd598f34b052579d4c4bdb2158673ab";
const reason={
 interval:"Annual reporting pool is outside this Recovery interval",
 otherPool:"Different GO-TECH reporting pool",
 missing:"No annual archive row", multiple:"Multiple annual rows", malformed:"Malformed record",
 county:"County or API conflict", identity:"Unresolved pool or operator", changed:"Pool or operator changed",
 flag:"Unqualified month flag", days:"Incomplete producing days", zero:"Stored phase zero",
 invalid:"Invalid phase volume", cutoff:"Past reporting cutoff", jump:"Adjacent rates differ by more than 2×",
 duplicate:"Duplicate well index", shape:"Unrecognized source record"
};
function calendar(end,length){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(end)||end>cutoff||![12,18,24,36,48,60,120].includes(length))
   throw Error("Choose 12, 18, 24, 36, 48, 60 or 120 months ending by October 2026.");
 const first=Number(end.slice(0,4))*12+Number(end.slice(5))-length;
 if(first<1993*12)throw Error("The whole window must start in January 1993 or later. Earlier bins may include carried volumes.");
 let t=0;
 return Array.from({length},(_,i)=>{
   const k=first+i,year=Math.floor(k/12),m=k%12,month=year+"-"+String(m+1).padStart(2,"0");
   const days=new Date(Date.UTC(year,m+1,0)).getUTCDate(),a=t/365.2425;
   t+=days;return {year,m,month,days,a,z:t/365.2425};
 });
}
function indexWells(wells){
 if(!Array.isArray(wells))throw Error("Well index unavailable.");
 const seen=new Set(),dups=new Set();
 for(const w of wells){if(seen.has(w.api))dups.add(w.api);seen.add(w.api);}
 return {wells,dups};
}
function select(scope,index){
 const fmStr=String(scope.formation);
 const byMulti=fmStr.startsWith("multi:");
 const multiParts=byMulti?fmStr.slice(6).split("|").filter(Boolean):null;
 const byInterval=!byMulti&&fmStr.startsWith("interval:");
 if(byInterval&&!global.NMIntervals?.choices?.some(([v])=>v===scope.formation))throw Error("Unrecognized or unavailable Recovery interval.");
 if(byMulti){for(const p of multiParts)if(p.startsWith("interval:")&&!global.NMIntervals?.choices?.some(([v])=>v===p))throw Error("Unrecognized or unavailable Recovery interval.");}
 const field={sections:"sec_key",townships:"twp_key",county:"county"}[scope.kind];
 if(!field||!scope.key||!scope.formation||scope.county&&!counties.includes(scope.county)||
   scope.kind==="county"&&(!counties.includes(scope.key)||scope.county&&scope.key!==scope.county))
   throw Error("Choose a specific section, township/range or county.");
 if(scope.kind==="townships"&&["T21S R25E","T21S R26E"].includes(scope.key))
   throw Error("Township geometry is awaiting join verification.");
 const rows=[],areas=new Set(),seen=new Set();
 const counts={indexed:0,outsideCounty:0,otherFormation:0,mixed:0,matched:0};
 for(const w of index.wells){
   if(w[field]!==scope.key||seen.has(w.api))continue;
   seen.add(w.api);counts.indexed++;
   if(scope.county&&scope.county!==w.county){counts.outsideCounty++;continue;}
   if(byMulti){
     const ok=multiParts.some(p=>p.startsWith("interval:")?global.NMIntervals?.has(p,w.api):(Array.isArray(w.formations)&&w.formations.includes(p)));
     if(!ok){counts.otherFormation++;continue;}
   }else if(byInterval){
     if(!global.NMIntervals.has(scope.formation,w.api)){counts.otherFormation++;continue;}
   }else if(scope.formation!=="All"){
     if(!w.formations?.includes(scope.formation)){counts.otherFormation++;continue;}
     if(!Array.isArray(w.formations)||w.formations.length!==1){counts.mixed++;continue;}
   }
   counts.matched++;
   const issue=index.dups.has(w.api)?"duplicate":
     !/^30\d{8}$/.test(w.api)||w.county!==countyCode[w.api.slice(0,5)]?"county":null;
   if(!issue)areas.add(w.county);
   rows.push({w,issue});
 }
 return {rows,areas:[...areas],counts};
}
function plan(request,index){
 if(!["oil","gas"].includes(request.phase))throw Error("Choose oil or gas.");
 const axis=calendar(request.end,request.length),group=select(request.scope,index);
 const years=[...new Set(axis.map(x=>x.year))];
 return {request,axis,group,needed:group.areas.flatMap(county=>years.map(year=>county+"-"+year))};
}
const mean=xs=>xs.reduce((s,v)=>s+v,0)/xs.length;
const med=xs=>xs.slice().sort((a,b)=>a-b)[1];
const rms=xs=>Math.sqrt(mean(xs.map(x=>x*x)));
// Conditional on shape, the mean log difference is the least-squares log qi.
// Profile D for each b. Keep both edges in contention during bounded refinement.
function minimize(f,lo,hi,n){
 let best=null,pos=0;
 for(let i=0;i<=n;i++){
   const x=lo+(hi-lo)*i/n,p=f(x);
   if(!best||p.cost<best.cost){best=p;pos=i;}
 }
 let l=lo+(hi-lo)*Math.max(0,pos-1)/n,r=lo+(hi-lo)*Math.min(n,pos+1)/n;
 for(let i=0;i<34;i++){
   const u=(2*l+r)/3,v=(l+2*r)/3,a=f(u),b=f(v);
   if(a.cost<best.cost)best=a;
   if(b.cost<best.cost)best=b;
   if(a.cost<b.cost)r=v;else l=u;
 }
 return best;
}
function averages(points,di,b){
 const p={model:"arps",qi:1,nominalDecline:di,b};
 return points.map(x=>math.intervalVolume(p,x.a,x.z)/x.days);
}
function solve(points){
 function profile(b){
   return minimize(logD=>{
     const di=Math.exp(logD),v=averages(points,di,b);
     const delta=v.map((y,i)=>Math.log(points[i].rate/y)),logQ=mean(delta);
     return {di,b,qi:Math.exp(logQ),cost:rms(delta.map(z=>z-logQ))};
   },Math.log(.0001),Math.log(8),20);
 }
 return minimize(profile,0,1,12);
}
function fitRates(points){
 const hold=reason=>({ok:false,reason});
 if(points.length<12||points.some(x=>!Number.isFinite(x.rate)||x.rate<=0))
   return hold("At least 12 consecutive full, positive months are required.");
 const y=points.map(x=>x.rate),fall=1-med(y.slice(-3))/med(y.slice(0,3));
 if(fall<.02)return hold("The last three months’ median rate fell less than 2% from the first three, or increased. No clear decline in this window.");
 if(!math?.intervalVolume)throw Error("Calendar integration module unavailable.");
 const {di,b,qi,cost}=solve(points),pred=averages(points,di,b).map(v=>v*qi);
 if(![di,b,qi,cost,...pred].every(Number.isFinite))return hold("No finite model within the stated limits.");
 const residuals=y.map((v,i)=>pred[i]-v),rmse=rms(residuals),mu=mean(y);
 const r2=1-rmse**2/mean(y.map(v=>(v-mu)**2));
 if(!(r2>0))return hold("The constrained curve explains no more variation than a constant mean rate.");
 // Separate retrospective check. Membership still requires full reporting in all months.
 const earlier=solve(points.slice(0,-3));
 const checkPred=averages(points.slice(-3),earlier.di,earlier.b).map(v=>v*earlier.qi);
 const persistence=mean(y.slice(-6,-3)),last=y.slice(-3);
 const check={trained:points.length-3,rmse:rms(last.map((v,i)=>checkPred[i]-v)),
   baselineRMSE:rms(last.map(v=>persistence-v)),predicted:checkPred};
 const warnings=[];
 if(r2<.5)warnings.push("Weak in-window fit (R² below 0.50).");
 if(check.rmse>check.baselineRMSE)warnings.push("The separate three-month check was worse than a flat baseline.");
 if(b<.001||b>.999)warnings.push("The exponent is at or near a search bound.");
 if(di<.000101||di>7.99)warnings.push("Initial decline is near a search bound.");
 return {ok:true,qi,di,b,r2,rmse,logRMSE:cost,fall,predicted:pred,check,warnings,
   mape:mean(residuals.map((v,i)=>Math.abs(v/y[i])))};
}
function datesManifest(c){return ["Lea","Eddy"].includes(c)?manifest:nmManifest;}
function readPacket(p){
 if(!p||p.cutoff!==cutoff||p.manifest!==(datesManifest(p.county))||!counties.includes(p.county)||
    !Number.isInteger(p.year)||!p.rows||typeof p.rows!=="object"||Array.isArray(p.rows))
   throw Error("The local archive projection does not match the pinned source.");
 return p.county+"-"+p.year;
}
function run({request,axis,group,needed},packets){
 const source=new Map();
 for(const p of packets){
   const key=readPacket(p);
   if(source.has(key))throw Error("Duplicate archive packet for "+key+".");
   source.set(key,p.rows);
 }
 for(const key of needed)if(!source.has(key))throw Error("Missing archive packet for "+key+".");
 const gas=request.phase==="gas",unit=gas?"Mcf":"bbl",counts={...group.counts,any:0,complete:0};
 const monthly=axis.map(x=>({...x,reporters:0,rejected:{},volume:null,rate:null})),excluded={},members=[],exclusions=[];
 const validName=v=>typeof v==="string"&&!!v.trim()&&!/^(?:none|null|unknown|unassigned|n[ /]?a|0|-)$|do\s+not\s+use|use\s+pool\s*id/i.test(v.trim());
 for(const {w,issue} of group.rows){
   let pool,operator,first=null,change=null,jump=null,prev=null,n=0;
   const volumes=[],receipts={};
   for(const x of monthly){
     const key=w.county+"-"+x.year,rec=issue||source.get(key)[w.api];
     let bad=null,v;
     if(rec===undefined)bad="missing";
     else if(typeof rec==="string")bad=Object.hasOwn(reason,rec)?rec:"shape";
     else if(!Array.isArray(rec)||!Array.isArray(rec[3])||rec[3].length!==12||!Number.isSafeInteger(rec[2])||rec[2]<2)bad="shape";
     else if(!validName(rec[0])||!validName(rec[1]))bad="identity";
     else if(request.scope.formation.startsWith("interval:")&&!global.NMIntervals.matches(request.scope.formation,w.api,rec[0]))bad="interval";
     else if(request.scope.formation.startsWith("multi:")){const _ps=request.scope.formation.slice(6).split("|").filter(Boolean);const _hasGrp=_ps.some(p=>!p.startsWith("interval:")&&w.formations?.includes(p));if(!_hasGrp&&!_ps.some(p=>p.startsWith("interval:")&&global.NMIntervals?.matches(p,w.api,rec[0])))bad="interval";}
     else{
       const bin=rec[3][x.m];
       if(!Array.isArray(bin))bad=typeof bin==="string"&&Object.hasOwn(reason,bin)?bin:"shape";
       else{
         v=bin[gas?1:0];
         if(bin.length!==2||!Number.isSafeInteger(v)||v<=0)bad=v==="zero"||v===0?"zero":"invalid";
       }
     }
     if(bad){
       x.rejected[bad]=(x.rejected[bad]||0)+1;
       first??={code:bad,month:x.month};
       prev=null;continue;
     }
     n++;x.reporters++;
     if(pool===undefined){pool=rec[0];operator=rec[1];}
     if(pool!==rec[0]||operator!==rec[1])change??={code:"changed",month:x.month};
     const rate=v/x.days;
     if(prev!==null&&Math.max(prev/rate,rate/prev)>2)jump??={code:"jump",month:x.month};
     prev=rate;volumes.push(v);
     receipts[x.year]="GOTECH-"+key+":"+rec[2];
   }
   if(n)counts.any++;
   if(!first&&!change)counts.complete++;
   const loss=first||change||jump;
   if(loss){
     excluded[loss.code]=(excluded[loss.code]||0)+1;
     exclusions.push({api:w.api,reported:n,...loss});continue;
   }
   members.push({api:w.api,section:w.sec_key,formations:w.formations,pool,operator,receipts,volumes});
 }
 const pools=new Map();
 for(const r of members)pools.set(r.pool,1+(pools.get(r.pool)||0));
 counts.beforePool=members.length;
 if(request.pool){
  const include=[];
  for(const r of members){
   if(r.pool===request.pool)include.push(r);
   else{excluded.otherPool=(excluded.otherPool||0)+1;exclusions.push({api:r.api,code:"otherPool",reported:axis.length,pool:r.pool});}
  }
  members.length=0;members.push(...include);
 }
 if(members.length)for(const [i,x] of monthly.entries()){
   const v=members.reduce((s,r)=>s+r.volumes[i],0);
   if(!Number.isSafeInteger(v)||v<=0)throw Error("Invalid aggregate volume. No fit.");
   x.volume=v;x.rate=v/x.days;
 }
 let why;
 if(!counts.indexed)why="No well index records for this area.";
 else if(counts.outsideCounty===counts.indexed)why="This grid has no indexed wells in the selected county. Change the county filter.";
 else if(!counts.matched)why="No unambiguous well records match the formation and county filters.";
 else if(members.length<2)why="Only "+members.length+" eligible well"+(members.length===1?"":"s")+" across the full window. At least two unchanged, continuously reporting streams are needed. Review coverage or choose another window.";
 const fit=why?{ok:false,reason:why}:request.fit===false?{ok:false,disabled:true,reason:"Automatic fit is off."}:fitRates(monthly);
 return {request,poolChoices:[...pools].sort(([a],[b])=>a.localeCompare(b)),unit,rateUnit:unit+"/day",cutoff,manifest:datesManifest(group.areas[0]),files:needed,counts,monthly,members,excluded,exclusions,reason,fit,
   method:"Descriptive conventional Arps, same exact APIs with fixed raw pool and operator per API. Full calendar days, positive phase, no adjacent rate change over 2x. Equal-month log errors on integrated average rates. qi at first day, Di nominal per 365.2425 days [0.0001,8], b [0,1]. At least 2% decline between first and last three-month medians and positive rate R². Final fit uses every month. Separate last-three check uses earlier months and compares against their final three-month mean. Cohort selection uses the entire window.",
   scopeNote:"GoTech well summary geography. Named GO-TECH groups require a single summary label. Recovery intervals require exact well and source-year pool membership independently of broad labels. Only a screened subset of indexed wells. Survivorship and mixed vintages limit interpretation. The historical curve ends at the window boundary. Any separate scenario is conditional. No physical flow inference."};
}
function analyze(request,wells,packets){return run(plan(request,indexWells(wells)),packets);}
const api={manifest,datesManifest,cutoff,calendar,indexWells,plan,readPacket,run,analyze};
if(typeof module==="object")module.exports=api;
else global.NMAreaModel=api;
})(globalThis);

