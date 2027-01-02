/* Shared details for independent 2D point sources. A marker is a source record,
   never a coordinate-based production join. Only complete API-10 values enter
   the separate well-context provider. */
(()=>{
"use strict";
const make=(parent,tag,txt,cls)=>{
 const n=document.createElement(tag);
 if(txt!=null)n.textContent=String(txt);
 if(cls)n.className=cls;
 parent.append(n);return n;
};
const display=v=>v==null||typeof v==="string"&&!v.trim()?"Not supplied":String(v);
const fmt=x=>x.toLocaleString("en-US",{maximumFractionDigits:4});
function exactApi(value){
 const s=String(value??"").trim();
 return /^(?:30\d{3}\d{5}|30-\d{3}-\d{5})$/.test(s)?s.replaceAll("-",""):null;
}
function attributes(node,data,title="Source fields and identifiers"){
 const d=make(node,"details",null,"nm-point-fields");
 make(d,"summary",title);
 const list=make(d,"dl");
 for(const [key,v] of Object.entries(data)){
  make(list,"dt",key.replaceAll("_"," "));
  const dd=make(list,"dd");
  if(v&&typeof v==="object")make(dd,"pre",JSON.stringify(v,null,2));
  else dd.textContent=display(v);
 }
 return d;
}
// Draw only the chosen stream. Raw times are stored calendar slots, possibly
// padding. Do not infer an interval, join across gaps or use the other source.
async function recoveryStream(node,row){
 const id=row.source_stream_index, source=window.NM_REF_PRODUCTION?.records?.[id];
 const card=make(node,"section",null,"nm-stream-chart");
 card.dataset.stream=String(id);
 make(card,"strong","Lea and Eddy Recovery stream "+id+" · "+display(row.pool));
 const state=make(card,"p","Reading this stream’s local monthly rows…");
 try{
  if(!source||source[0]!==row.api10||window.NM_REF_PRODUCTION.pools[source[4]]!==row.pool)
    throw Error("Stream identity does not match the selected record.");
  const rows=await window.LeaEddyRecovery._monthly(id);
  if(!card.isConnected)return;
  const end="2026-09",visible=rows.filter(r=>r[0]<=end);
  const month=v=>+v.slice(0,4)*12+Number(v.slice(-2))-1;
  if(!visible.every((r,i)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(r[0])&&(!i||r[0]>visible[i-1][0])))throw Error("Month order or uniqueness is unresolved.");
  state.textContent="Native units unverified. Pre-1993 slots may include annual or carry-in amounts. No startup rate is calculated. Positive stored amounts through September 2026 only. Zero or absent slots leave gaps. No daily conversion. "+(rows.length-visible.length)+" later slots excluded.";
  if(source[15]!==1)make(card,"p","Historical overlap unresolved. Raw stream only, cumulative totals withheld.","point-caution");
  const phase=make(card,"select");
  phase.setAttribute("aria-label","Recovery point phase");
  phase.add(new Option("Oil · native amount","1"));phase.add(new Option("Gas · native amount","2"));
  const legend=make(card,"p");
  const frame=make(card,"div",null,"nm-stream-frame");
  const raw=make(card,"details");
  make(raw,"summary","All stored slots · "+fmt(rows.length));
  raw.ontoggle=()=>{
   if(raw.open&&!raw.querySelector("pre"))make(raw,"pre","Month\tOil\tGas\n"+rows.map(r=>r.join("\t")).join("\n"));
  };
  const paint=()=>{
   frame.replaceChildren();
   const k=Number(phase.value),name=k===1?"Oil":"Gas";
   const pts=visible.filter(r=>Number.isFinite(r[k])&&r[k]>0);
   if(!pts.length){legend.textContent="No positive "+name.toLowerCase()+" amounts within the cutoff.";return;}
   const a=month(pts[0][0]),b=month(pts.at(-1)[0]),peak=Math.max(...pts.map(r=>r[k]));
   legend.textContent=fmt(pts.length)+" positive "+name.toLowerCase()+" slots · peak "+fmt(peak)+" native units";
   const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
   const draw=(tag,attrs,text)=>{
    const p=document.createElementNS(svg.namespaceURI,tag);
    for(const [key,v] of Object.entries(attrs))p.setAttribute(key,String(v));
    if(text!=null)p.textContent=text;
    svg.append(p);return p;
   };
   svg.setAttribute("role","img");svg.setAttribute("aria-label",name+" for Recovery stream "+id+" · native units, unverified");
   svg.setAttribute("viewBox","0 0 300 145");frame.append(svg);
   for(const y of [12,65,118])draw("path",{d:"M8 "+y+" H292",stroke:"#ccdadd",fill:"none"});
   const x=r=>a===b?150:8+(month(r[0])-a)*284/(b-a);
   const y=r=>118-106*r[k]/peak;
   const ink=k===1?"#007369":"#225f97";
   const line=pts.map((r,i)=>(i&&month(r[0])===month(pts[i-1][0])+1?"L":"M")+x(r)+" "+y(r)).join(" ");
   draw("path",{d:line,stroke:ink,fill:"none","stroke-width":1.6});
   for(const r of pts){
    const dot=draw("circle",{cx:x(r),cy:y(r),r:pts.length>90?1.25:2.4,fill:ink});
    const title=document.createElementNS(svg.namespaceURI,"title");
    title.textContent=r[0]+" · "+name+" "+fmt(r[k])+" native units";dot.append(title);
   }
   draw("text",{x:8,y:137},pts[0][0]);if(b!==a)draw("text",{x:292,y:137,"text-anchor":"end"},pts.at(-1)[0]);
  };
  const store=window.NMMapStates[card.closest("#mcp-panel")?.dataset.owner||"map2d"];
  if(store.read("recoveryProducts")[id]==="2")phase.value="2";
  phase.onchange=()=>{store.save("recoveryProducts",{[id]:phase.value});paint();};paint();
 }catch(err){if(card.isConnected)state.textContent="Recovery graph unavailable. "+err.message;}
}
function enrich(node,row){
 if(!node.isConnected||!row)return;
 node.classList.add("nm-point-report");
 if(window.NMSourceFlag)window.NMSourceFlag.show(node,row.source_id||row.sourceId||null,row);
 attributes(node,row);
 if(row.layer==="Reference production")recoveryStream(node,row);
 const id=exactApi(row.api10??row.api);
 if(!id||row.history_block){
  make(node,"p",row.history_block||"No unique API-10 for a well history. No nearby well was substituted.","point-caution");
  return;
 }
 make(node,"p","Separate GoTech API-10 context · "+id+". This well history cannot identify the selected pool, branch, formation or station.","nm-point-basis");
 const host=make(node,"div",null,"nm-feature-history");
 const fail=()=>{if(host.isConnected)host.textContent="Well history unavailable for API "+id+".";};
 try{
  if(!window.NMFeatureHistory?.attach)return fail();
  Promise.resolve(window.NMFeatureHistory.attach(host,id)).catch(fail);
 }catch{fail();}
}
window.NMPointDetails={enrich,exactApi,attributes,recoveryStream};
})();
