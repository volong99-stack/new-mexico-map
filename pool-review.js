(()=>{
"use strict";
const base=new URL(".",document.currentScript.src);
let pending;
function load(){
 if(!pending)pending=new Promise((yes,no)=>{
  const s=document.createElement("script");s.src=new URL("pool-index.js",base).href;
  s.onerror=()=>no(Error("Local pool crosswalk unavailable"));
  s.onload=()=>{
   const x=window.NMPoolIndex;
   if(!x?.rows?.length)return no(Error("No Recovery rows available"));
   x.byAPI=new Map();
   x.rows.forEach(([id],i)=>{if(!x.byAPI.has(id))x.byAPI.set(id,[]);x.byAPI.get(id).push(i);});
   yes(x);
  };document.head.append(s);
 });return pending;
}
function make(host,t,v,cls=""){const n=document.createElement(t);n.className=cls;if(v!=null)n.textContent=v;host.append(n);return n;}
function summary(host,api,{point,well,ambiguous,inside=false}={}){
 const panel=make(host,"div",null,"nm-cross");
 if(ambiguous)make(panel,"strong","Multiple OCD rows for this API. Only the selected point is shown. Production cannot be assigned to this point.");
 if(point||well){
  const d=make(panel,"details");make(d,"summary","Source fields · OCD and GO-TECH");
  const names=["Longitude","Latitude","Reported API","Well","Type","Status","Operator","County","ULSTR","Spud","Spud year","MD (ft)","TVD (ft)","Directional"];
  make(d,"pre",JSON.stringify({"OCD map point":point?Object.fromEntries(point.map((v,i)=>[names[i]||"Field "+i,v])):null,"GO-TECH map summary (oil bbl, gas Mcf)":well||null},null,2));
 }
 if(!/^30\d{3}\d{5}$/.test(api))return;
 const section=make(panel,"div","Loading local records…");
 window.NMGeologyJoin?.attach(panel,api);
 load().then(x=>{
  if(!panel.isConnected)return;
  const ids=x.byAPI.get(api)||[];
  section.replaceChildren();
   if(!ids.length){
     section.textContent=/^300(?:15|25)/.test(api)?"No Recovery stream for API "+api+" in the Lea and Eddy crosswalk. Missing history does not imply zero.":"The Recovery crosswalk covers only Lea and Eddy. See the separate GO-TECH history for this API where available.";
     return;
   }
  const r=x.rows[ids[0]],d=make(section,"details");
  const warn=ids.some(i=>["conflict","mixed","unclassified","missing"].includes(x.rows[i][4])||x.rows[i][5].length);
  make(d,"summary","Recovery (Lea and Eddy) · "+ids.length+" stream"+(ids.length>1?"s":"")+(r[7]>1?" · "+r[7]+" UWI candidates":"")+(warn?" · review labels":""));
  make(d,"p","Joined by API-10 only. Pools are reporting labels. No branch attribution, completion assignment or addition of stream volumes. Access row links refer to the staged snapshot.");
  make(d,"p","Access · GO-TECH summary row "+(r[8]||"unmatched")+" · OCD row "+(r[9]||"unmatched"));
   const rawAvailable=typeof window.NMReferenceStage?.production==="function"&&typeof window.LeaEddyRecovery?._monthly==="function";
   if(!inside&&!rawAvailable)make(d,"p","This public edition includes crosswalk labels only. Raw monthly Recovery streams are unavailable. GO-TECH history is a separate source.");
   for(const i of ids){
   const a=x.rows[i],box=make(d,"div",null,"nm-stream");
   make(box,"b","#"+i+" · "+(x.pools[a[1]]||"Unknown pool"));
   make(box,"div",(x.intervals[a[2]]||"Unknown interval")+" · "+(a[3]||"Unclassified")+" · map comparison "+a[4]);
   make(box,"div","Archive comparison "+a[10]+(a[5].length?" · "+a[5].join(", "):""));
     if(!inside&&rawAvailable){
    const raw=make(box,"details",null,"nm-raw-stream");
    make(raw,"summary","View source history");
    raw.ontoggle=async()=>{
     if(!raw.open||raw.dataset.loaded)return;
     raw.dataset.loaded="true";
     const note=make(raw,"p","Loading this stream…");
     try{
      const v=await window.NMReferenceStage.production();
      if(!raw.isConnected)return;
      const record=v.records[i],pool=x.pools[a[1]];
      if(!record||record[0]!==api||v.pools[record[4]]!==pool||v.intervals[record[3]]!==x.intervals[a[2]])throw Error("Stream key mismatch");
      note.remove();
      await window.NMPointDetails.recoveryStream(raw,{source_stream_index:i,api10:api,pool});
     }catch{if(raw.isConnected)note.textContent="Source identity or history unavailable. No other record selected.";}
    };
   }
  }
 }).catch(()=>{section.textContent="Local Recovery index unavailable. No match inferred.";});
}
async function attach(host,api,opts={}){
 const card=make(host,"div",null,"nm-linked");
 if(!/^30\d{3}\d{5}$/.test(api)){card.textContent="No unique, complete API-10 supplied. No production link.";return;}
 make(card,"strong","GO-TECH · API "+api+" · separate well history");
 make(card,"div","Whole API only. No allocation to a pool, formation, point or UWI branch.");
 const view=make(card,"div","Loading reported months…");
 summary(card,api,{...opts,inside:true});
 let records;
 try{records=await window.LeaEddyDcaHistory.load(api);}catch{view.textContent="Local monthly data unavailable for this API.";return;}
 if(!card.isConnected)return;
 view.replaceChildren();
 const phase=make(view,"select");phase.setAttribute("aria-label","Linked well product");
 for(const k of ["oil","gas"])phase.add(new Option(k==="oil"?"Oil":"Gas",k));
 let chart=null;
 const frame=make(view,"div");
 const rows=p=>NMHistoryChart.wellRows(records[p],null,p);
 if(!rows("oil").some(x=>x.volume>0)&&rows("gas").some(x=>x.volume>0))phase.value="gas";
 function render(){
  chart?.destroy();chart=null;frame.replaceChildren();
  const p=phase.value,series=rows(p);
  const note="Only qualified full calendar months support rates. Partial months are volume only. Gaps, zeros, cautions and unresolved annual overlaps are withheld.";
  if(!series.some(x=>x.volume>0)){frame.textContent="No eligible "+p+" observations for "+api+" · "+records.sourceRows+" archive rows. "+note;return;}
  chart=NMHistoryChart.mount(frame,{phase:p,rows:series,title:api+" · "+p,context:note,slot:"pool"});
 }
 const store=window.NMMapStates[host.closest("#mcp-panel")?.dataset.owner||"map2d"];
 const saved=store.read("linkedProducts")[api];
 if(["oil","gas"].includes(saved))phase.value=saved;
 render();phase.onchange=()=>{store.save("linkedProducts",{[api]:phase.value});render();};
 const ob=new MutationObserver(()=>{if(!card.isConnected){ob.disconnect();chart?.destroy();}});
 ob.observe(document.body,{childList:true,subtree:true});
}
window.NMFeatureHistory={attach,summary,load};
})();