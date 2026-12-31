/* Historical context only. Sparse positive amounts screened from dca-data.
   The monthly population may change and is never handed to a decline model. */
(function(global){
"use strict";
const node=typeof module==="object"&&!!module.exports;
const M=node?require("./area-model.js"):global.NMAreaModel;
const base=node?null:new URL("area-history-data/",document.currentScript.src);
const cache=new Map(),pending=new Map();
function accept(packet){
 const p=pending.get(packet?.county);
 if(!p||!node&&document.currentScript?.src!==p.src)return;
 if(p.packet)p.invalid=true;
 p.packet=packet;
}
function load(county){
 if(cache.has(county))return cache.get(county);
 const p={};pending.set(county,p);
 const promise=new Promise((resolve,reject)=>{
  const done=()=>{
   pending.delete(county);
   const d=p.packet;
   if(!d||p.invalid||d.version!==1||d.manifest!==M.datesManifest(county)||d.cutoff!==M.cutoff||
      d.county!==county||!Array.isArray(d.pools)||!d.rows)
    reject(Error("Missing or inconsistent history index for "+county+"."));
   else resolve(d);
  };
  if(node){require("./area-history-data/"+county+".js");done();return;}
  const tag=document.createElement("script");p.src=tag.src=new URL(county+".js",base).href;
  tag.onload=tag.onerror=()=>{tag.remove();done();};document.head.append(tag);
 }).catch(e=>{pending.delete(county);cache.delete(county);throw e;});
 cache.set(county,promise);return promise;
}
function axis(){
 return Array.from({length:682},(_,i)=>{
  const y=1970+Math.floor(i/12),m=i%12,legacy=y<1993;
  return {month:y+"-"+String(m+1).padStart(2,"0"),legacy,...(legacy?{openStarts:0,spanFrom:null}:{}),
   days:legacy?null:new Date(Date.UTC(y,m+1,0)).getUTCDate(),
   volume:null,rate:null,reporters:0,partialVolume:null,partialReporters:0};
 });
}
function read(encoded,dict,oil,filter,totals,pools,interval,api,visitor){
 const data=atob(encoded),seen=new Set();
 let i=0,lastYear=-1,flags=0,before=-1; // before = this well's previous reported bin
 const fail=()=>{throw Error("Invalid or duplicate history record. No aggregate calculated.");};
 const next=()=>{
  let n=0,m=1,c;
  do{if(i>=data.length||m>2**49)fail();c=data.charCodeAt(i++);n+=(c&127)*m;m*=128;}while(c&128);
  if(!Number.isSafeInteger(n))fail();
  return n;
 };
 while(i<data.length){
  const y=next(),pool=dict[next()],receipt=next(),n=next();
  if(y<=lastYear||y>56||!pool||receipt<2||!n||n>12)fail();
  const matched=!interval||(interval.startsWith("multi:")?interval.slice(6).split("|").some(p=>p.startsWith("interval:")&&global.NMIntervals?.matches(p,api,pool)):global.NMIntervals.matches(interval,api,pool));
  lastYear=y;let lastMonth=-1;
  for(let k=0;k<n;k++){
   const code=next(),m=Math.floor(code/8),partial=!!(code&4);
   const row=totals[12*y+m];
   if(m<=lastMonth||m>11||!row||!(code&3)||row.legacy&&partial)fail();
   lastMonth=m;
   const a=code&1?next():null,b=code&2?next():null,v=oil?a:b;
   if(a===0||b===0)fail();
   const at=12*y+m,previous=before;if(v!==null)before=at;
   if(v===null||!matched)continue;
   if(visitor)visitor(row.month,pool,v);
   if(!seen.has(pool)){pools.set(pool,1+(pools.get(pool)||0));seen.add(pool);}
   if(filter&&pool!==filter)continue;
   flags|=row.legacy?4:partial?2:1;
   const key=partial?"partialVolume":"volume";
   row[key]=row[key]===null?v:row[key]+v;
   if(!Number.isSafeInteger(row[key]))fail();
   if(partial)row.partialReporters++;else row.reporters++;
   if(row.legacy){
    const from=previous<0?null:totals[previous+1].month;
    if(from===null)row.openStarts++;else if(row.spanFrom===null||from<row.spanFrom)row.spanFrom=from;
   }
  }
 }
 return flags;
}
// An EUR baseline needs the history of exactly these members, including months before the fit.
// Verify each API independently. Never add summary volumes to the reconstructed amounts.
async function baseline(data,index){
 const {members,request,cutoff}=data,phase=request.phase;
 const fail=reason=>({eligible:false,reason,cutoff,phase});
 if(!members.length||new Set(members.map(m=>m.api)).size!==members.length)return fail("Missing or duplicate cohort identities.");
 const look=new Map(index.wells.map(w=>[w.api,w])),packets={},apis=[],lines=[];
 let total=0;
 for(const member of members){
  const w=look.get(member.api);
  if(!w||index.dups.has(w.api)||!w.first_ym||w.first_ym<"1993-01"||w.last_ym!==cutoff||!Number.isSafeInteger(w["cum_"+phase]))return fail("No continuously supported modern summary for "+member.api+".");
  const p=packets[w.county]??=await load(w.county);
  const raw=p.rows[w.api];if(!raw)return fail("Missing member history for "+w.api+".");
  const origins=new Set(),bins=axis();let amount=0,n=0,first,last;
  read(raw,p.pools,phase==="oil","",bins,new Map(),null,w.api,(month,pool,v)=>{
   origins.add(pool);amount+=v;n++;first??=month;last=month;
  });
  const expected=12*(+cutoff.slice(0,4)- +w.first_ym.slice(0,4))+(+cutoff.slice(5)- +w.first_ym.slice(5))+1;
  if(origins.size!==1||!origins.has(member.pool)||first!==w.first_ym||last!==cutoff||n!==expected||amount!==w["cum_"+phase])
   return fail("Member "+w.api+" has gaps, an earlier pool or a summary difference. The selected window alone cannot establish lifetime recovery.");
  total+=amount;apis.push(w.api);lines.push({api:w.api,first,last,pool:member.pool,amount,months:n});
 }
 return {eligible:true,apis,lines,total,phase,cutoff,source:"GO-TECH annual records reconciled to each summary, including reported partial-month volume."};
}
async function history(request,index){
 const {scope,phase,pool}=request;
 const {group}=M.plan({scope,phase,end:M.cutoff,length:12},index);
 const packets=new Map(await Promise.all(group.areas.map(async k=>[k,await load(k)])));
 const all=axis(),pools=new Map(),counts={...group.counts,reporting:0,full:0,partial:0,legacy:0};
 let nextYield=Date.now()+25;
 for(const {w,issue} of group.rows){
  if(issue)continue;
  const p=packets.get(w.county),raw=p.rows[w.api];if(!raw)continue;
  const _ivArg=scope.formation.startsWith("interval:")?scope.formation:(scope.formation.startsWith("multi:")&&!scope.formation.slice(6).split("|").some(p=>!p.startsWith("interval:")&&w.formations?.includes(p))?scope.formation:null);
  const flags=read(raw,p.pools,phase==="oil",pool,all,pools,_ivArg,w.api);
  if(flags)counts.reporting++;
  if(flags&1)counts.full++;
  if(flags&2)counts.partial++;
  if(flags&4)counts.legacy++;
  if(!node&&Date.now()>nextYield){
   await new Promise(r=>setTimeout(r,0));nextYield=Date.now()+25;
  }
 }
 for(const r of all)if(!r.legacy&&r.volume!==null)r.rate=r.volume/r.days;
 const unit=phase==="oil"?"bbl":"Mcf";
 const unassigned=[];
 if(scope.formation==="All"&&!pool&&global.NMUnassigned?.rows){
  const allowed=new Map(group.rows.filter(g=>!g.issue).map(g=>[g.w.api,g.w]));
  const seen=new Set();
  for(const r of global.NMUnassigned.rows){
   const w=allowed.get(r.api),k=r.api+"/"+r.month;
   if(!w||r.section!==w.sec_key||r.county!==w.county||r.pool!=="None"||seen.has(k)||!(r[phase]>0))continue;
   seen.add(k);unassigned.push(r);
  }
 }
 return {scope,phase,pool:pool||null,counts,unit,unassigned,rateUnit:unit+"/day",cutoff:M.cutoff,manifest:M.datesManifest(group.areas[0]),
  files:group.areas.map(c=>"area-history-data/"+c+".js"),
  poolChoices:[...pools].sort(([a],[b])=>a.localeCompare(b)),rows:all.slice(276),legacyRows:all.slice(0,276),
  scopeNote:"Changing reporters. One unique, named GoTech API, pool and operator record per source year. Positive amounts only. Broad groups require a single summary label. Recovery intervals compare the exact API and raw annual pool against eligible reference streams, independent of broad groups. No branch or completion inference. The pool filter matches the exact source-year label. From 1993, full months and partial producing days are separate. Only full months have rates. Earlier bins may include carry-in volumes or annual totals. Missing and excluded observations remain gaps. This series is independent of the fitted cohort."};
}
global.NMFullArea={history,accept,baseline};
if(node)module.exports=global.NMFullArea;
})(typeof window!=="undefined"?window:globalThis);
