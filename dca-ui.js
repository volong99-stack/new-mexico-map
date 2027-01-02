
(()=>{
"use strict";
const el=(p,t,text,props={})=>{const n=document.createElement(t);Object.assign(n,props);if(text!=null)n.textContent=text;p.append(n);return n;};
const svgNS="http://www.w3.org/2000/svg";
const number=val=>typeof val==="number"&&Number.isFinite(val);
const strfmt=(v,max=3)=>number(v)?new Intl.NumberFormat("en-US",{maximumFractionDigits:max}).format(v):"-";
const monthnum=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5))-1:null;
const nodename=p=>p==="gas"?"Mcf":"bbl";
const empty=Object.freeze({});
const declineModels={arps:"Arps (conventional)",modified_arps:"Modified Arps (documented fractured-well basis)"};
const api10=/^30\d{3}\d{5}$/;
function formatModel(x){return declineModels[x]||x||"-";}
function svgplot(host,records,fit,forecast,phase){
 host.replaceChildren();
 const solid=records.filter(x=>x.usable&&number(x.volume)&&x.producingDays>0).map(x=>({date:x.month,rate:x.volume/x.producingDays}));
 const dayMS=86400000;
 const dateNum=v=>{
   const q=String(v);
   const z=Date.parse(q.length===7?q+"-01T00:00:00Z":q.length===10?q+"T00:00:00Z":q);
   return Number.isFinite(z)?z/dayMS:null;
 };
 const more=(con)=>Array.isArray(con)?con.map(x=>({
   date:x.dateTime??x.date??x.month,rate:x.fittedRate??x.predictedRate??x.rate??x.q,
   markerRole:x.markerRole,isExclusiveStopBoundary:x.isExclusiveStopBoundary===true
 })).filter(x=>number(x.rate)&&dateNum(x.date)!=null):[];
 const paths=[{label:"Admitted monthly average",ink:"#126769",dots:true,rows:solid},{label:"Fitted monthly average",ink:"#805193",dash:"4 3",rows:more(fit?.fitted)},{label:"Scenario instantaneous rate",ink:"#b25523",dash:"5 3",rows:more(forecast?.points)}];
 const finite=paths.flatMap(p=>p.rows).filter(x=>monthnum(String(x.date).slice(0,7))!=null);
 if(!finite.length){el(host,"p","No admitted monthly rates to plot; inspect the archive records below.");return;}

 const dates=finite.map(x=>dateNum(x.date)), min=Math.min(...dates), max=Math.max(min+1,...dates),cap=Math.max(1,...finite.map(x=>x.rate));
 const root=document.createElementNS(svgNS,"svg");root.setAttribute("viewBox","0 0 280 142");root.setAttribute("role","img");root.setAttribute("aria-label","Observed, modeled and scenario rates in "+nodename(phase)+" per calendar day");host.append(root);
 const x=d=>43+(dateNum(d)-min)*225/(max-min), y=q=>113-q*87/cap;
 let endpointMessage=null;
 function mark(tag,attrs,text){const a=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,String(v));if(text!=null)a.textContent=text;root.append(a);return a;}
 for(const f of [0,.5,1]){
  mark("line",{x1:43,y1:y(cap*f),x2:268,y2:y(cap*f),stroke:"#d7e2e5"});
  mark("text",{x:40,y:y(cap*f)+3,"text-anchor":"end",fill:"#3c5866","font-size":8},strfmt(cap*f,0));
 }
 mark("text",{x:43,y:13,fill:"#183c4a","font-size":9},nodename(phase)+"/calendar day");
 for(const v of [min,max]){
  const ym=new Date(Math.floor(v)*dayMS).toISOString().slice(0,7);
  mark("text",{x:v===min?43:268,y:127,"text-anchor":v===min?"start":"end",fill:"#3c5866","font-size":8},ym);
 }
 for(const p of paths){
  let prev=null;for(const q of p.rows){if(dateNum(q.date)==null)continue;
   if(prev&&(!p.dots||monthnum(String(q.date).slice(0,7))-monthnum(String(prev.date).slice(0,7))===1)){const attrs={x1:x(prev.date),y1:y(prev.rate),x2:x(q.date),y2:y(q.rate),stroke:p.ink,"stroke-width":1.5}; if(p.dash)attrs["stroke-dasharray"]=p.dash;mark("line",attrs);}
   if(p.dots){const a=mark("circle",{cx:x(q.date),cy:y(q.rate),r:1.8,fill:p.ink});const ti=document.createElementNS(svgNS,"title");ti.textContent=q.date+" - "+strfmt(q.rate)+" "+nodename(phase)+"/d";a.append(ti);}
   if(q.isExclusiveStopBoundary&&forecast?.hasForecastInterval===true){
    const kind=forecast.stopReason==="economic_rate_cutoff"?"Economic rate cutoff":forecast.stopReason==="both"?"Rate cutoff and user stop":"User stop";
    const boundary=forecast.exclusiveStopBoundaryUtc+
     [forecast.boundaryLabelResolution?.precisionNote,forecast.startRatePrecisionNote].filter(Boolean).map(s=>" ("+s+")").join("");
    const msg=kind+" - exclusive integration end: "+boundary+"; last included UTC date: "+forecast.lastIncludedUtcDate+
      (forecast.includesPartialFinalUtcDay?" (partial UTC day)":"")+
      "; instantaneous model rate "+strfmt(q.rate)+" "+nodename(phase)+"/day; no volume counted at or after this boundary.";
    const a=mark("circle",{cx:x(q.date),cy:y(q.rate),r:5,fill:"#fff",stroke:p.ink,"stroke-width":2,tabindex:0,role:"img","aria-label":msg,"data-dca-endpoint":""});
    const ti=document.createElementNS(svgNS,"title");ti.textContent=msg;a.append(ti);
    endpointMessage={a,msg};
   }
   prev=q;
  }
 }
 const k=el(host,"div",null,{className:"dca-legend"});
 for(const p of paths.filter(x=>x.rows.length)){const s=el(k,"span",p.label);s.style.color=p.ink;}
 if(forecast?.hasForecastInterval===true){
  const guidance="Open circle = exclusive end instant, not a production day. Focus or hover for the last included UTC date.";
  const hint=el(host,"small",guidance);hint.dataset.dcaEndpointReadout="";
  if(endpointMessage){
   const {a,msg}=endpointMessage;
   let hover=false,focused=false;const sync=()=>{hint.textContent=hover||focused?msg:guidance;};
   a.addEventListener("pointerenter",()=>{hover=true;sync()});
   a.addEventListener("pointerleave",()=>{hover=false;sync()});
   a.addEventListener("focus",()=>{focused=true;sync()});
   a.addEventListener("blur",()=>{focused=false;sync()});
  }
 }
 else if(forecast?.hasForecastInterval===false)el(host,"small","No forecast interval or endpoint is plotted.");
}
function attach(host){
 let seq=0, active=null;
 const clear=()=>{host.historyPlot?.destroy();host.historyPlot=null;seq++;active=null;host.replaceChildren();host.hidden=true;};
 function select({api,summary=null,ambiguous=false,initialPhase=null}={}){
  clear();if(!api10.test(api??""))return;
  const t=seq;active=api;host.hidden=false;
  const title=el(host,"h3","Decline analysis · "+api);
  const status=el(host,"p","Loading packaged archive rows…",{className:"dca-status"});status.setAttribute("role","status");
  if(ambiguous){status.textContent="Exact API has multiple OCD points. Review its source identity before attempting a forecast.";return;}
  const provider=window.LeaEddyDcaHistory;
  if(!provider?.load){status.textContent="Pinned archive input unavailable. No fit or forecast.";return;}
  Promise.resolve().then(()=>provider.load(api)).then(result=>{
   if(t!==seq||api!==active)return;
   if(!result||result.api!==api){status.textContent="Archive did not return the selected API. No fit or forecast.";return;}
   viewer(result,status,host,initialPhase,summary);
  }).catch(err=>{if(t===seq&&active===api){status.textContent="Packaged archive unavailable; no fit or forecast. "+String(err?.message??err);}});
 }
 function grid(){clear();host.hidden=false;el(host,"h3","Grid production history");el(host,"p","Historical map totals are legacy reported-bin sums; consistent reporting and a fixed member cohort are not established. Only the separately screened area panel supports an exploratory historical fit. Select an exact well to review qualified archive inputs.");}
 return Object.freeze({select,clear,grid});
}
function viewer(d,status,host,initialPhase,summary){
 const engine=window.NMDCAMath;
 const store=window.NMMapStates.map2d,wellKey="decline:"+d.api;
 const saved=store.read(wellKey);
 if(!initialPhase&&["oil","gas"].includes(saved.phase))initialPhase=saved.phase;
 const fmt=el(host,"div",null,{className:"dca-form"});
 const field=(p,label,tag,props)=>el(el(p,"label",label),tag,null,props);
 const opt=(p,value,title)=>el(p,"option",title,{value});
 const phase=field(fmt,"Phase","select");opt(phase,"oil","Oil");opt(phase,"gas","Gas");
 const model=field(fmt,"Decline model","select");opt(model,"arps",formatModel("arps"));const mod=opt(model,"modified_arps",formatModel("modified_arps"));
 const autoBtn=el(fmt,"button","Auto-fit this well · Arps",{id:"wellAutoFit",className:"dca-wide",type:"button"});
 autoBtn.title="Use the latest continuous 12 training months with a separate 3-month check. No automated forecast.";
 const resultBox=el(fmt,"div",null,{id:"wellAutoResult",className:"dca-wide",hidden:true});
 resultBox.setAttribute("role","status");
 const history=el(fmt,"div",null,{className:"dca-plot dca-wide"});
 phase.value=initialPhase==="gas"||(!initialPhase&&!d.admitted?.oil&&d.admitted?.gas)?"gas":"oil";
 const subtotal=el(fmt,"div",null,{id:"wellCumulative",className:"dca-wide"});
 let volumeEvidence=null;
 const filed=window.LeaEddyDcaTreatment?.[d.api]?.record;
 const filedEvidence=filed?.api===d.api&&filed?.source?.url&&filed?.treatmentStatus==="documented_hydraulic_fracture"?
  {documented:true,sourceRef:filed.source.url+"#page="+(filed.source.page??1),stageCount:filed.stageCount}:null;
 const frac=filedEvidence??d.fracEvidence, documented=frac?.documented===true&&typeof frac.sourceRef==="string"&&frac.sourceRef.trim()!=="";
 mod.disabled=!documented;
 const fracLine=el(fmt,"small","The treatment supplement covers one Lea County well and one Eddy County well. "+(documented?"Documented treatment"+(filed?.stageCount?": "+filed.stageCount+" stages.":"."):"Treatment unknown. Modified Arps withheld without reviewed treatment evidence; no assumption from horizontal status.")+" ",{className:"dca-wide"});
 if(documented){
  el(fracLine,"a","OCD filing / evidence",{href:frac.sourceRef,target:"_blank",rel:"noopener"});
  if(filed?.dateCaution||filed?.notes)el(fracLine,"span"," "+(filed.dateCaution??filed.notes));
 }
 el(fmt,"p","Auto-fit uses conventional Arps and the most recent continuous 12 + 3 months. Manual evaluation uses the fields below. Monthly observations cannot diagnose a physical flow regime.",{className:"dca-wide"});
 const start=field(fmt,"Fit start (month)","input",{type:"month"}), end=field(fmt,"Fit end (month)","input",{type:"month"});
 const support=el(fmt,"details",null,{className:"dca-wide"});
 el(support,"summary","Optional independently sourced boundary-dominated fit constraint");
 el(support,"p","Only enter an independently interpreted lower-bound date and evidence locator. No physical transition is inferred here.");
 const fitNotBefore=field(support,"Do not fit before (UTC date)","input",{type:"date"});
 const fitEvidence=field(support,"Source or evidence locator","input",{type:"text",placeholder:"e.g. pressure diagnostic report and page"});
 const holdout=field(fmt,"Holdout months","input",{type:"number",min:"3",step:"1",value:"3"});
 const terminal=field(fmt,"Terminal decline (%/yr nominal)","input",{type:"number",min:"0",step:"any",placeholder:"Modified only"});terminal.disabled=true;
 const fitBtn=el(fmt,"button","Evaluate historical fit",{type:"button",className:"dca-wide"});
 const out=el(host,"div",null,{className:"dca-result","hidden":true});
 const forecastForm=el(host,"div",null,{className:"dca-form","hidden":true});
 const cutoff=field(forecastForm,"Rate cutoff","input",{type:"number",min:"0",step:"any",value:"0"});
 const stop=field(forecastForm,"User stop date (inclusive UTC calendar day)","input",{type:"date"});
 el(forecastForm,"small","A user horizon is required. A zero rate cutoff means no rate cutoff; forecasts never stop only because the model changes branch.",{className:"dca-wide"});
 el(forecastForm,"small","Scenario assumes 100% uptime and continuing calendar-time decline, with no restarts or changes. The increment begins after the observed holdout. A finite scenario EUR estimate also requires reconciled history from first report.",{className:"dca-wide"});
 const forecastBtn=el(forecastForm,"button","Run forecast scenario",{type:"button",className:"dca-wide"});
 const projection=el(host,"div",null,{className:"dca-result","hidden":true});
 const chart=el(host,"div",null,{className:"scenario-plot"});
 function drawHistory(){
  const old=host.historyPlot,preferred=old?.unit;
  old?.destroy();host.historyPlot=null;history.replaceChildren();
  const rows=NMHistoryChart.wellRows(records,fit,phase.value);
  const byMonth=new Map(records.map(r=>[r.month,r]));
  volumeEvidence=NMVolume.evidence({api:d.api,phase:phase.value,summary,rows,cutoff:d.cutoff,
    pools:rows.filter(r=>r.volume>0).map(r=>byMonth.get(r.month)?.pool)});
  NMVolume.renderWell(subtotal,volumeEvidence);
  const extra=window.NMUnassigned?.rows.filter(r=>r.api===d.api)||[];
  if(extra.length)el(subtotal,"p","The unassigned GO-TECH records cover only four Eddy County wells in November and December 2011.");
  for(const r of extra)el(subtotal,"p","Separate unassigned GO-TECH amount · "+r.month+" · "+r[phase.value]+" "+nodename(phase.value)+" · "+r.days+" reported days · "+r.receipt+". Outside the curve and fit.");
  if(!rows.some(r=>r.volume>0)){
    el(history,"p","No positive, unambiguous monthly "+phase.value+" volumes to plot through "+d.cutoff+". Inspect the archive records below or switch phase.");
    return;
  }
  host.historyPlot=NMHistoryChart.mount(history,{title:d.api+" · "+(phase.value==="gas"?"Gas":"Oil"),phase:phase.value,rows,preferred,
    context:(fit?"Fit "+fit.fitStart+" – "+fit.fitEnd+" · Holdout through "+fit.holdoutEnd+". ":"")+
      "Archive observations by API. Lines break at missing months and stream changes. "+(fit?.status==="descriptive_only"?"Descriptive fit only. ":"")+"Monthly data cannot identify a flow regime."});
 }
 const refs=el(host,"details"),refTitle=el(refs,"summary","Inspect archive records");
 const nav=el(refs,"div",null,{className:"dca-nav"}),prev=el(nav,"button","Back",{type:"button"}),pageNote=el(nav,"span"),next=el(nav,"button","Next",{type:"button"});
 const rowsBox=el(refs,"ul",null,{className:"dca-rows"});
 const exportBtn=el(refs,"button","Export selected phase evidence (JSON)",{type:"button"});
 const methodology=el(host,"details");
 el(methodology,"summary","Scope and limits");
 el(methodology,"p","Only admitted, fully reported producing-calendar-month observations are eligible. Archive gaps and rejected inputs are not zero production. Historical point rates are month volumes divided by producing/calendar days; the model is fit to full-month integrated volumes. Forecast points show instantaneous model rates, and scenario volumes are integrated. A fit is a scenario based on the stated history, not reserves or proven future performance.");
 for(const note of (Array.isArray(d.notes)?d.notes:d.notes?[d.notes]:[]))el(methodology,"p",typeof note==="string"?note:JSON.stringify(note));
 let records=[],fit=null,projectionValue=null,page=0,spans=[],automatic=null;
 function hideAutomatic(){
  automatic=null;resultBox.hidden=true;resultBox.replaceChildren();
  delete resultBox.dataset.state;delete resultBox.dataset.api;delete resultBox.dataset.phase;
 }
 function showAutomatic(message,trial=null){
  const state=trial?.ok?trial.status:"withheld",unit=nodename(phase.value)+"/day";
  const candidate=[...spans].reverse().find(x=>x.length>=15);
  const applicable=records.filter(r=>r.month>="1993-01"&&r.month<=d.cutoff);
  const partial=applicable.filter(r=>!r.usable&&r.reason?.startsWith("Partial")).length;
  const missing=applicable.filter(r=>!r.raw?.length).length;
  const rejected=applicable.filter(r=>!r.usable).length;
  const n=Math.max(0,...spans.map(x=>x.length));
  automatic={api:d.api,phase:phase.value,status:state,method:"F7 conventional Arps. Latest 12 full months plus 3 held out. No search for better scores.",longestRun:n,
   coverage:{from:applicable[0]?.month,through:d.cutoff,bins:applicable.length,rejected,partial,missing},
   range:candidate?{start:start.value,end:end.value,holdoutStart:candidate.at(-3).month,holdoutEnd:candidate.at(-1).month}:null,
   reason:message,code:trial?.code||null};
  resultBox.hidden=false;resultBox.dataset.api=d.api;resultBox.dataset.phase=phase.value;resultBox.dataset.state=state;
  el(resultBox,"strong",d.api+" · "+phase.value+" · Arps · "+unit);
  if(candidate){
   el(resultBox,"p","Training "+start.value+" – "+end.value+" · Holdout "+candidate.at(-3).month+" – "+candidate.at(-1).month+".");
   if(candidate.at(-1).month<d.cutoff)el(resultBox,"p","Historical only. Later bins through "+d.cutoff+" did not provide a newer continuous window.");
  }
  if(trial?.ok){
   const t=trial.training,v=trial.validation;
   el(resultBox,"p",(state==="accepted"?"Passed historical screens":"Descriptive only")+" · Training R² "+strfmt(t.r2)+" · Holdout RMSE "+strfmt(v.rmse)+" "+unit+" · MAPE "+strfmt(100*v.mape,1)+"%.");
   if(state!=="accepted")el(resultBox,"p",message);
  }else el(resultBox,"p","Fit withheld. "+message);
  el(resultBox,"small","Latest continuous 12 + 3 months · Longest run "+n+" months. "+(applicable.length?
   applicable[0].month+" – "+applicable.at(-1).month+" · "+rejected+" gaps or excluded bins ("+partial+" partial, "+missing+" missing, "+(rejected-partial-missing)+" other). ":"No modern archive bins. ")+
   "Break at a rejected month, a pool or operator change, or a rate change above 2×. No gap filling.");
  const details=el(resultBox,"details");el(details,"summary","Method and gaps");
  el(details,"p","Positive monthly volumes in "+nodename(phase.value)+" divided by all calendar days. Fit integrated volumes with equal weight on monthly log-rate errors. Only the latest uninterrupted window is tested. The last three months are held out. No forecast is run.");
  const gaps=el(details,"div",null,{className:"auto-gaps"});
  for(const r of applicable)if(!r.usable)el(gaps,"div",r.month+" · "+(r.reason||"Not eligible"));
  if(!rejected)gaps.textContent="No rejected bins in this span.";
 }
 const fields={model,start,end,holdout,terminal,fitNotBefore,fitEvidence,cutoff,stop};
 function remember(){
  const values=Object.fromEntries(Object.entries(fields).map(([k,x])=>[k,x.value]));
  store.save(wellKey,{phase:phase.value,[phase.value]:{...values,page,support:support.open,refs:refs.open,methodology:methodology.open}});
 }
 const showPage=()=>{
  const n=16,count=Math.ceil(records.length/n);prev.disabled=page<=0;next.disabled=page+1>=count;
  pageNote.textContent=count?"Page "+(page+1)+" / "+count:"No records";
  rowsBox.replaceChildren();
  for(const r of records.slice(page*n,(page+1)*n)){
   const l=el(rowsBox,"li");el(l,"strong",r.month+" · "+(r.usable?"Admitted":"Not used"));
   el(l,"span",(r.volume==null?"No qualified volume":strfmt(r.volume)+" "+(r.volumeUnit||nodename(phase.value)))+(r.producingDays==null?"":" · "+r.producingDays+" producing days"));
   for(const v of [r.pool,r.sourceRef,r.reason])if(v)el(l,"small",v);
   const raw=Object.entries(r).filter(([k,v])=>k.startsWith("raw")&&v!=null);
   if(raw.length){const details=el(l,"details");el(details,"summary","Raw evidence");el(details,"pre",JSON.stringify(Object.fromEntries(raw),null,2));}
  }
 };
 prev.onclick=()=>{page=Math.max(0,page-1);showPage();remember()};next.onclick=()=>{page++;showPage();remember()};
 function clearProjection(){projectionValue=null;projection.hidden=true;projection.replaceChildren();chart.replaceChildren();}
 function clearFit(){hideAutomatic();fit=null;out.hidden=true;out.replaceChildren();forecastForm.hidden=true;clearProjection();drawHistory();}
 function syncPhase(){
  const product=phase.value;
  records=(Array.isArray(d[product])?d[product]:[]).slice().sort((a,b)=>String(a.month).localeCompare(String(b.month)));
  const n=records.filter(x=>x.usable).length;
  status.textContent=records.length?n+" admitted "+product+" months / "+records.length+" archive bins. Other bins are not assumed zero.":"No archive record for the selected phase. No fit or forecast.";
  if(!engine?.fit)status.textContent+=" Verified DCA engine not loaded.";
  const valid=records.filter(x=>x.usable&&monthnum(x.month)!=null);
  spans=[];let run=[];
  for(const r of valid){
   const prior=run.at(-1),rate=r.volume/r.producingDays,pRate=prior?prior.volume/prior.producingDays:null;
   if(prior&&(monthnum(r.month)!==monthnum(prior.month)+1||
      (r.identity??r.streamKey??r.pool)!==(prior.identity??prior.streamKey??prior.pool)||
      rate>2*pRate||pRate>2*rate)){spans.push(run);run=[];}
   run.push(r);
  }
  if(run.length)spans.push(run);
  const candidate=[...spans].reverse().find(x=>x.length>=15);
  start.value=candidate?.[candidate.length-15]?.month??"";end.value=candidate?.[candidate.length-4]?.month??"";
  autoBtn.textContent="Auto-fit this well · "+(product==="oil"?"Oil":"Gas")+" Arps";
  fitBtn.disabled=!candidate||!engine?.fit; if(!candidate&&records.length)status.textContent+=" No contiguous 12-month training plus 3-month holdout window.";
  cutoff.value="0";stop.value="";cutoff.parentElement.firstChild.textContent="Rate cutoff ("+nodename(product)+"/calendar day)";
  const prior=store.read(wellKey)[product]||{};
  for(const [k,x] of Object.entries(fields))if(typeof prior[k]==="string"&&k!=="model")x.value=prior[k];
  if(prior.model==="arps"||prior.model==="modified_arps"&&documented)model.value=prior.model;
  terminal.disabled=model.value==="arps";
  for(const [k,x] of Object.entries({support,refs,methodology}))if(typeof prior[k]==="boolean")x.open=prior[k];
  page=Number.isInteger(prior.page)&&prior.page>=0&&prior.page*16<records.length?prior.page:0;
  refTitle.textContent="Inspect "+records.length+" source bins and provenance";exportBtn.disabled=!records.length;showPage();clearFit();
 }
 phase.onchange=()=>{syncPhase();remember();};
 model.onchange=()=>{terminal.disabled=model.value==="arps";terminal.value="";clearFit()};
 for(const e of [start,end,holdout,terminal,fitNotBefore,fitEvidence])e.oninput=clearFit;
 for(const e of [cutoff,stop])e.oninput=clearProjection;
 exportBtn.onclick=()=>{
  const a=document.createElement("a"),u=URL.createObjectURL(new Blob([JSON.stringify({api:d.api,phase:phase.value,records,fit,automatic,reportedCumulative:volumeEvidence,scenario:projectionValue},null,2)+"\n"],{type:"application/json"}));a.href=u;a.download="new-mexico-dca-"+d.api+"-"+phase.value+".json";host.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);
 };
 function displayGroup(div,title,items){el(div,"h4",title);const table=el(div,"dl");for(const [k,v] of items){el(table,"dt",k);el(table,"dd",v??"-");}}
 autoBtn.onclick=()=>{
  if(!autoBtn.isConnected)return;
  const candidate=[...spans].reverse().find(x=>x.length>=15);
  if(!candidate||!engine?.fit){
   clearFit();
   showAutomatic(!engine?.fit?"Decline engine unavailable.":!records.length?"No archive rows for this exact API.":"Insufficient continuity. Require 12 consecutive training months and 3 more for a holdout on the same stream.");
   return;
  }
  model.value="arps";terminal.disabled=true;terminal.value="";holdout.value="3";
  start.value=candidate.at(-15).month;end.value=candidate.at(-4).month;
  stop.value="";cutoff.value="0";
  remember();evaluate(true);
 };
 fitBtn.onclick=()=>evaluate(false);
 function evaluate(auto){
  clearFit();out.hidden=false;
  const terminalDecline=terminal.disabled||terminal.value===""?null:Number(terminal.value)/100;
  try{
   const result=engine.fit({phase:phase.value,model:model.value,fracEvidence:documented?frac:undefined,terminalDecline,records:records.filter(x=>x.usable),fitStart:start.value,fitEnd:end.value,holdoutMonths:Number(holdout.value),fitNotBefore:fitNotBefore.value||fitEvidence.value?{date:fitNotBefore.value,sourceRef:fitEvidence.value}:undefined});
   if(auto)showAutomatic(result?.reason||"The selected window could not be evaluated.",result);
   if(result?.ok!==true){if(auto){out.hidden=true;return;}el(out,"p","Fit withheld: "+(result?.reason||result?.status||"support not established"));return;}
   fit={...result,api:d.api};
   const p=fit.params||empty, v=fit.validation||empty;
   const decline=p.di??p.Di??p.DiAnnual??p.diAnnual??p.nominalDecline??p.nominalAnnualDecline;
   displayGroup(out,"Historical fit and validation",[
    ["Model",formatModel(model.value)],["Training",fit.fitStart+" through "+fit.fitEnd],["Last included history date (UTC)",fit.historyLastIncludedUtcDate],["History end (exclusive UTC)",fit.historyEnd+"T00:00:00.000Z"],
    ["Initial fitted instantaneous rate",strfmt(p.qi??p.q0)+" "+nodename(phase.value)+"/calendar day"],["Initial nominal decline",number(decline)?strfmt(100*decline)+"%/yr":"-"],["b",strfmt(p.b)],
    ["Holdout RMSE",strfmt(v.rmse)+" "+nodename(phase.value)+"/calendar day"],
    ["Holdout R²",strfmt(v.r2)],
    ["Holdout MAPE",number(v.mape)?strfmt(100*v.mape)+"%":"-"],
    ["Holdout RMSE / persistence",strfmt(v.rmseRatioToPersistence)],
    ...(number(v.mae)?[["Holdout MAE",strfmt(v.mae)+" "+nodename(phase.value)+"/calendar day"]]:[]),
    ["Modeled terminal switch",fit.terminalTransitionDate??"Not applicable to ordinary Arps / no distinct switch"],
    ...(fit.transitionSensitivity?[["Conditional switch sensitivity",fit.transitionSensitivity.earliestDate+" to "+fit.transitionSensitivity.latestDate+" (not a confidence interval)"]]:[]),
    ["Physical transient to boundary-dominated timing","Not determined from monthly production."],
    ["Validation scope",fit.status==="descriptive_only"?"Descriptive only; forecast withheld.":"Historical holdout; not proof of future accuracy."]]);
   // Reaching the verified published horizon is different from qualifying a historical fit.
   // The frozen GO-TECH snapshot has broad coverage through October 2026 only.
   const verifiedEnd=d.cutoff??d.qualifiedThroughMonth??d.completeThrough??"2026-10";
   const stopCoverage=new Date(Date.UTC(Number(verifiedEnd.slice(0,4)),Number(verifiedEnd.slice(5,7)),1)).toISOString().slice(0,10);
   const historical=fit.historyEnd!==stopCoverage;
   if(historical)el(out,"p","Forecast withheld. The fit and holdout do not reach the last supported archive month ("+verifiedEnd+"). A historical fit is not a current forecast.");
   forecastForm.hidden=fit.status!=="accepted"||historical;drawHistory();
   if(forecastForm.hidden)el(out,"p","Scenario EUR withheld. A current accepted fit through "+verifiedEnd+" is required.");
   else if(!volumeEvidence.eligible)el(out,"p","Scenario EUR withheld. "+volumeEvidence.reason+" An independent forecast increment is still available.");
  }catch(err){
    if(auto){clearFit();showAutomatic(String(err?.message??err));return;}
    el(out,"p","Fit withheld: "+String(err?.message??err));
  }
 };
 forecastBtn.onclick=()=>{
  if(forecastForm.hidden)return;
  clearProjection();projection.hidden=false;if(!fit)return;
  if(!stop.value||cutoff.value===""){el(projection,"p","Supply a user stop date and a phase rate cutoff (zero means none).");return;}
  try{
   const r={...engine.forecast({fitResult:fit,economicRate:cutoff.value!==""?Number(cutoff.value):undefined,stopDate:stop.value||undefined}),api:fit.api};
   if(r?.ok!==true){el(projection,"p","Forecast withheld: "+(r?.reason||r?.status||"support not established"));return;}
   if(typeof r.exclusiveStopBoundaryUtc!=="string"||typeof r.hasForecastInterval!=="boolean"||(r.hasForecastInterval&&typeof r.lastIncludedUtcDate!=="string")){
    el(projection,"p","Forecast withheld: exact UTC integration boundaries were not returned by the engine.");return;
   }
   const estimate=NMVolume.wellProjection(volumeEvidence,fit,r);
   projectionValue={...r,uptime:1,estimate};
   const totalCard=el(projection,"div",null,{id:"wellEurResult",className:"nm-estimate"});
   el(totalCard,"strong","Forecast increment · "+strfmt(r.cumulativeVolume)+" "+r.unit);
   el(totalCard,"p",d.api+" · "+phase.value+" · "+r.forecastStartDate+" to "+r.exclusiveStopBoundaryUtc+" exclusive · 100% uptime.");
   if(estimate.eligible){
    el(totalCard,"p","GO-TECH cumulative "+estimate.from+" – "+estimate.asOf+" · "+strfmt(estimate.reported)+" "+r.unit);
    el(totalCard,"strong","Scenario EUR estimate · "+strfmt(estimate.scenarioEUR)+" "+r.unit);
    el(totalCard,"p","Reported cumulative plus the separate increment through the selected stop. Conditional estimate only. No reserves classification.");
   }else el(totalCard,"p","EUR withheld. "+estimate.reason);
   displayGroup(projection,"Forecast scenario - not reserves",[
    ["Modeled terminal-decline transition (not forecast stop)",r.terminalTransitionDate?(r.terminalTransitionDate+(r.terminalTransitionDate.slice(0,10)<fit.historyEnd?" (already in terminal at forecast start)":!r.terminalTransitionInForecast?" (not reached in the scenario)":" (occurs within scenario)")):"Not applicable to ordinary Arps / no distinct switch"],
    ["Rate cutoff (user)",Number(cutoff.value)>0?cutoff.value+" "+nodename(phase.value)+"/calendar day":"None (zero)"],
    ["User stop date (inclusive UTC)",stop.value||"Not specified"],
    ["User date converted to exclusive UTC",r.userStopExclusive],
    ["Scenario stop reason",r.stopReason??r.status],
    ["Integration start (UTC)",r.startBoundaryInclusiveUtc],
    ["Last included UTC calendar date",r.hasForecastInterval?r.lastIncludedUtcDate+(r.includesPartialFinalUtcDay?" (partial UTC day)":""):"None - zero projected interval"],
    ["Integration end (exclusive UTC)",r.exclusiveStopBoundaryUtc],
    ...(r.boundaryLabelResolution?.precisionNote?[["Boundary label precision",r.boundaryLabelResolution.precisionNote]]:[]),
    ...(r.startRatePrecisionNote?[["Start rate precision",r.startRatePrecisionNote]]:[]),
    ["Scenario volume after observed history",(r.cumulativeVolume>0&&r.cumulativeVolume<0.0005?r.cumulativeVolume.toExponential(6):strfmt(r.cumulativeVolume))+" "+nodename(phase.value)]]);
   if(r.hasForecastInterval)el(projection,"p","The last included date can be partial. The integration end is an exclusive instant; it contributes no production at or after that time.");
   else el(projection,"p","The rate cutoff was already met at the forecast start. No calendar day, time span or volume was projected.");
   svgplot(chart,records,fit,r,phase.value);
   const caption=el(chart,"strong","Separate scenario · Instantaneous "+nodename(phase.value)+"/day and historical daily averages");
   chart.prepend(caption);
  }catch(err){el(projection,"p","Forecast withheld: "+String(err?.message??err));}
 };
 for(const field of Object.values(fields)){
  field.addEventListener("input",remember);
  field.addEventListener("change",remember);
 }
 for(const d of [support,refs,methodology])d.addEventListener("toggle",remember);
 syncPhase();
}
window.LeaEddyDcaUX=Object.freeze({attach});
})();
