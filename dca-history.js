(()=>{"use strict";
const here=new URL(".",document.currentScript.src), base=new URL("dca-data/",here);
const pending=new Map(),cache=new Map();
function accept(key,obj){
 const p=pending.get(document.currentScript?.src);if(!p||p.key!==key)return;
 if(p.accepted)p.bad=true;p.accepted=true;p.obj=obj;
}
function obtain(key){
 const url=new URL(key+".js",base).href;
 if(cache.has(key))return Promise.resolve(cache.get(key));
 if(pending.has(url))return pending.get(url).promise;
 const reg={key};pending.set(url,reg);
 reg.promise=new Promise((resolve,reject)=>{
  const s=document.createElement("script");s.async=true;s.charset="utf-8";s.src=url;
  const done=()=>{s.remove();pending.delete(url);};
  s.onload=()=>{done();if(reg.bad||!reg.accepted){reject(Error("Invalid decline archive envelope "+key));return;}
   cache.set(key,reg.obj);if(cache.size>8){const old=[...cache.keys()].find(k=>k!=="catalog");cache.delete(old);}
   resolve(reg.obj);
  };
  s.onerror=()=>{done();reject(Error("Could not load local decline archive "+key));};
  document.head.append(s);
 });
 return reg.promise;
}
const poolOkay=s=>typeof s==="string"&&!!s.trim()&&!/^(?:none|null|unknown|unassigned|n[ /]?a|0|-)$|do\s+not\s+use|use\s+pool\s*id/i.test(s.trim());
const integer=v=>typeof v==="string"&&/^\s*\+?\d+\s*$/.test(v)&&Number.isSafeInteger(Number(v))?+v:null;
async function load(api){
 api=String(api??"");
 if(!/^30\d{3}\d{5}$/.test(api))throw Error("Select one exact New Mexico API-10; no suffix inference.");
 const catalog=await obtain("catalog"), shard=api.slice(0,7);
 const inventory=catalog.shards[shard]?await obtain(shard):null, rr=inventory&&Object.hasOwn(inventory,api)?inventory[api]:null;
 const years=new Map();
 for(const [sid,i,pool,operator,codes,months,malformed] of rr||[]){
  const a=catalog.sources[sid];
  if(!a||!Array.isArray(months)||months.length!==12||codes.length!==12)throw Error("Malformed local source-envelope");
  const x={archive:a,ordinal:i,pool,operator,source_api:api,codes,months,malformed:Boolean(malformed)};
  if(!years.has(a.year))years.set(a.year,[]);years.get(a.year).push(x);
 }
 const oil=[],gas=[], notes=[catalog.window_policy,catalog.identity_rule,"A monthly volume and a reported producing-days field are not an IP test and do not identify a physical transition from transient to boundary-dominated flow."];
 const allYears=[...years.keys()].sort((a,b)=>a-b);
 const cutoff=catalog.latest_qualified_calendar_month;
 const latestYear=Number(cutoff.slice(0,4)), sourceEndYear=allYears.at(-1);
 const lastYear=Math.max(latestYear,sourceEndYear??latestYear);
 const returnRaw=(a,m)=>({archive:a.archive.archive,member:a.archive.member,archiveSha256:a.archive.sha256,archiveURL:a.archive.url,rowOrdinal:a.ordinal,receiptId:a.archive.id+":"+a.ordinal+":"+String(m).padStart(2,"0"),sourceApi:api,rawPool:a.pool,rawOperator:a.operator,storedFlag:a.codes[m-1],rawOil:a.months[m-1][0],rawGas:a.months[m-1][1],rawDays:a.months[m-1][2],malformed:a.malformed});
 let admitted={oil:0,gas:0};
 if(!allYears.length)notes.unshift("No county archive rows for this exact API in the sealed source collection. This does not establish no production.");
 for(let y=(allYears[0]??lastYear+1);y<=lastYear;y++){
  const group=years.get(y)||[];
  for(let m=1;m<=12;m++){
   const month=y+"-"+String(m).padStart(2,"0");
   if(y===lastYear&&m>Number(cutoff.slice(5))&&group.length===0)break;
   const raw=group.map(g=>returnRaw(g,m));
   const only=group.length===1?group[0]:null;
   const rec=raw.length===1?raw[0]:null;
   const days=rec&&integer(rec.rawDays), fullDays=new Date(Date.UTC(y,m,0)).getUTCDate();
   const unique=Boolean(only&&poolOkay(only.pool)&&only.operator?.trim());
   let why=null;
   if(!group.length)why="No archive row for this calendar month; not zero.";
   else if(y<1993)why="Legacy month-coded bin; reporting interval and carry-in period not resolved.";
   else if(month>cutoff)why="After October 2026 reporting cutoff; archive slot retained but not fitted.";
   else if(group.length!==1)why="Multiple source annual rows for this API and year; pool/operator overlap or amendment lineage unresolved, no sum.";
   else if(only.malformed)why="Original archive line recovered from malformed CSV; retained without rate.";
   else if(!unique)why="Unassigned or caution source pool/operator label; kept without forecast input.";
   else if(rec.storedFlag!=="M")why="Source month/volume/days not qualified ("+rec.storedFlag+"); zero may mean missing.";
   else if(days!==fullDays)why="Partial or unknown reported producing days ("+(days??"unknown")+" of "+fullDays+"); no rate inferred.";
   for(const [phase,unit,k,dst] of [["oil","bbl","rawOil",oil],["gas","Mcf","rawGas",gas]]){
    const value=rec?integer(rec[k]):null;
    const reason=why||(value===null?"Unverified or correction-like source volume.":value===0?"Source zero retained, not assumed continuous production; withheld from positive decline fit.":null);
    const src=rec?rec.archive+" | "+rec.member+" | CSV logical row "+rec.rowOrdinal+" (header=1) | "+rec.receiptId:"No resolvable unique source row";
    const row={month,volume:reason?null:value,producingDays:days,volumeUnit:unit,intervalVerified:!why,identityVerified:unique,usable:!reason,reason,
     sourceRef:src,pool:only?.pool??null,operator:only?.operator??null,identity:unique?JSON.stringify([only.pool,only.operator]):null,raw};
    if(row.usable)admitted[phase]++;
    dst.push(row);
   }
  }
 }
 return {api,oil,gas,notes,archiveSpan:allYears.length?[allYears[0],allYears.at(-1)]:null,archiveYears:allYears,sourceRows:rr?.length??0,admitted,cutoff,sourceManifest:catalog.source_manifest_sha256};
}
window.LeaEddyDcaHistory={accept,load};
})();

