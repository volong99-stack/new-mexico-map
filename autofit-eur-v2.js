/* Auto-fit EUR v2 (AUTOFIT-TASK.md + Amendments 1-5). Additive: the gated Arps decline card (dca-ui.js) is unchanged.
   EXPONENTIAL (Recovery Explorer definitions, preselected, "Proven P90 (DCA) — minimum case"):
     well history = per calendar month, sum of raw integer oil/gas tokens over the API's annual archive rows (dca-data);
     rate = volume / calendar days; window = 36 months ending at the anchor; positive months only;
     OLS ln(rate) on mid-month time (years); q = fitted rate at the END of the anchor month; De = 1 - exp(slope);
     remaining(H) = q*365.25/d*(1-exp(-d*H)), d=-slope; EUR(H) = reported cumulative through the anchor + remaining(H).
     Screen: >=30 positive months of 36 (so also >=3), anchor month positive, declining, R2 >= 0.50, 5%/yr <= De <= 80%/yr.
   B-FACTOR option (as-fit): on the same screened segment, Arps hyperbolic fitted in ln-rate (coarse b 0.05..3.00 step .05,
     fine +-0.04 step .01, golden section on ln Di in [1e-3,100]/yr, 60 iterations, qi closed form). Eligible when ALL:
     n >= 12; Di converged (not at a bound) and > 0; 0 < b <= 1.5; R2_hyp - R2_exp >= 0.02. Modified-Arps tail at
     5 %/yr effective minimum decline. Otherwise the well uses exponential and the failed item is named.
   VOLUMETRIC cases REMOVED (Long's ruling, Dec 27, 2026 — "only anything that uses formation depth data needs to
     be removed"): the volumetric EUR and its SPE P50/P10 cases took their pay thickness h from formation depth
     data — per-well h = REFERENCE base − top (autofit-derived/autofit-ext.js) and percentile h = formation-wide
     base − top percentiles (autofit-derived/volumetric-thickness-pct.js). That depth data is Long's, not public,
     so the volumetric display is out of the public edition; this panel no longer loads volumetrics-params.js,
     the thickness-percentile file or the per-well volumetric file, and renders no volumetric figures. The
     formation filter now groups wells by their GO-TECH summary formation tags only (data/wells-summary.js).
     The DCA is computed from public production data and stays in full, Proven P90 minimum included. Where a
     summary line presents one estimated EUR figure, it is the as-fit (P50) figure; the P90 is shown alongside
     as the proven minimum.
   Unsupported wells are unknown: never zero, never estimated, excluded from totals, always counted. */
(function(root){
"use strict";
const WINDOW=36,NMIN=30,R2MIN=0.5,DEMIN=0.05,DEMAX=0.80,HORIZONS=[10,20,30];
const DMIN=-Math.log(1-0.05);
const BITS=[[1,"CHECK · No archive rows for this API in the packaged county archive."],[2,"No positive production reported through the anchor month."],
 [4,"No positive production in the 36-month screening window."],[8,"Too few positive-production months: fewer than three in the window."],
 [16,"Too few positive-production months: fewer than 30 of the 36 months in the screening window."],[32,"Anchor month has no positive production (shut in, or not yet reported)."],
 [64,"No declining segment: the fitted trend is flat or rising."],[128,"Fit quality below the screen: R² under 0.50."],
 [256,"Decline steeper than the 80%/yr screen limit."],[512,"Decline shallower than the 5%/yr screen limit."]];
const BF_FAIL={1:"fewer than 12 positive months in the screened segment",2:"hyperbolic fit did not converge (initial decline at the search bound)",3:"fitted b above 1.5",4:"R² gain over exponential below 0.02"};
const CAVEAT="Estimated EUR (estimated ultimate recovery) is a horizon-limited screening proxy: reported cumulative production plus the selected 10-, 20- or 30-year DCA forecast for the same supported streams. It is not a full-life or economic-limit EUR, and not verified reserves. Unsupported wells are not estimated: their recovery is unknown, not zero, and they are excluded from totals. The estimated EUR is the as-fit (P50) case; the exponential case is the proven minimum (P90).";
const CASES=[["min","Minimum · Proven P90 (DCA, exponential)"],["asfit","As-fit (b-factor where eligible)"]];
const NOGROUP="No GO-TECH formation group";
const INT=/^\s*\+?\d+\s*$/;
const integer=v=>typeof v==="string"&&INT.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
const mk=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5))-1:null;
const ym=k=>String(Math.floor(k/12)).padStart(4,"0")+"-"+String(k%12+1).padStart(2,"0");
const days=k=>new Date(Date.UTC(Math.floor(k/12),k%12+1,0)).getUTCDate();
const unit=p=>p==="gas"?"Mcf":"bbl";

/* ---------------- exponential (unchanged Recovery method) ---------------- */
function seriesFromHistory(d){
 const out=new Map();
 for(const r of d?.oil||[]){
  const k=mk(r.month);if(k===null||!Array.isArray(r.raw)||!r.raw.length)continue;
  const sum=key=>{let s=0;for(const x of r.raw){const v=integer(x[key]);if(v===null)return null;s+=v;}return s;};
  out.set(k,{oil:sum("rawOil"),gas:sum("rawGas")});
 }
 return out;
}
function fitPhase(series,phase,anchorKey){
 let cum=0,anyPositive=false;
 for(const [k,v] of series){const x=v[phase];if(k<=anchorKey&&x!==null){cum+=x;if(x>0)anyPositive=true;}}
 const pts=[];
 for(let k=anchorKey-WINDOW+1;k<=anchorKey;k++){const v=series.get(k);const x=v?v[phase]:null;if(x!==null&&x>0)pts.push([k,x]);}
 const n=pts.length;
 const res={phase,unit:unit(phase),cum,n,mask:0,q:null,b:null,r2:null,rmse:null,windowStart:ym(anchorKey-WINDOW+1),windowEnd:ym(anchorKey),
  firstPositive:n?ym(pts[0][0]):null,lastPositive:n?ym(pts[n-1][0]):null,anchor:ym(anchorKey),forecastStart:ym(anchorKey+1)+"-01",pts};
 if(!series.size){res.mask=1|2|4|8|16|32;return finish(res);}
 let mask=0;
 if(!anyPositive)mask|=2;if(n===0)mask|=4;if(n<3)mask|=8;if(n<NMIN)mask|=16;
 const av=series.get(anchorKey);if(!(av&&av[phase]!==null&&av[phase]>0))mask|=32;
 if(n>=3){
  const xs=pts.map(([k])=>(k+0.5-(anchorKey+1))/12),ys=pts.map(([k,v])=>Math.log(v/days(k)));
  let mx=0,my=0;for(let i=0;i<n;i++){mx+=xs[i];my+=ys[i];}mx/=n;my/=n;
  let sxx=0,sxy=0;for(let i=0;i<n;i++){sxx+=(xs[i]-mx)**2;sxy+=(xs[i]-mx)*(ys[i]-my);}
  const b=sxy/sxx,a=my-b*mx;
  let ssr=0,sst=0;for(let i=0;i<n;i++){ssr+=(ys[i]-a-b*xs[i])**2;sst+=(ys[i]-my)**2;}
  const r2=sst>0?1-ssr/sst:null;
  Object.assign(res,{q:Math.exp(a),b,r2,rmse:Math.sqrt(ssr/n)});
  const de=-Math.expm1(b);
  if(!(b<0))mask|=64;if(r2===null||r2<R2MIN)mask|=128;if(b<0&&de>DEMAX)mask|=256;if(b<0&&de<DEMIN)mask|=512;
 }
 res.mask=mask;return finish(res);
}
function remaining(q,b,h){const d=-b;return q*365.25/d*(-Math.expm1(-d*h));}
function finish(res){
 res.supported=res.mask===0;
 res.reasons=BITS.filter(([bit])=>res.mask&bit).map(([,t])=>t);
 if(res.b!==null){res.annualEffectiveDecline=-Math.expm1(res.b);res.monthlyNominalDecline=-res.b/12;res.monthlyEffectiveDecline=-Math.expm1(res.b/12);}
 res.horizons={};
 for(const h of HORIZONS){
  if(res.supported){const rem=remaining(res.q,res.b,h);res.horizons[h]={remaining:rem,eur:res.cum+rem};}
  else res.horizons[h]={remaining:null,eur:null};
 }
 return res;
}
/* ---------------- b-factor (same algorithm as CC-Build-QA/autofit_ext_build.py) ---------------- */
function hypEval(ts,ys,b,di){
 const n=ts.length,g=new Array(n);let s=0;
 for(let i=0;i<n;i++){g[i]=Math.log1p(b*di*ts[i])/b;s+=ys[i]+g[i];}
 const lq=s/n;let ssr=0;for(let i=0;i<n;i++){const r=ys[i]-(lq-g[i]);ssr+=r*r;}
 return [ssr,lq];
}
function scan(ts,ys,grid,lo0,hi0,best){
 const gr=(Math.sqrt(5)-1)/2;
 for(const b of grid){
  let a=lo0,c=hi0,x1=c-gr*(c-a),x2=a+gr*(c-a),f1=hypEval(ts,ys,b,Math.exp(x1))[0],f2=hypEval(ts,ys,b,Math.exp(x2))[0];
  for(let it=0;it<60;it++){
   if(f1<f2){c=x2;x2=x1;f2=f1;x1=c-gr*(c-a);f1=hypEval(ts,ys,b,Math.exp(x1))[0];}
   else{a=x1;x1=x2;f1=f2;x2=a+gr*(c-a);f2=hypEval(ts,ys,b,Math.exp(x2))[0];}
  }
  const u=(a+c)/2,di=Math.exp(u),[ssr,lq]=hypEval(ts,ys,b,di);
  if(!best||ssr<best[0]*(1-1e-12)-1e-15)best=[ssr,b,di,lq,u];
 }
 return best;
}
const r2round=x=>Math.round(x*100)/100;
function hypFit(ts,ys){
 const lo0=Math.log(1e-3),hi0=Math.log(100);
 let best=scan(ts,ys,Array.from({length:60},(_,i)=>r2round(0.05*(i+1))),lo0,hi0,null);
 const fine=[];for(let j=-4;j<=4;j++){const v=best[1]+0.01*j;if(v>0.005&&v<3.0001)fine.push(r2round(v));}
 best=scan(ts,ys,fine,lo0,hi0,best);
 const [ssr,b,di,lq,u]=best;let my=0;for(const y of ys)my+=y;my/=ys.length;let sst=0;for(const y of ys)sst+=(y-my)**2;
 return {b,di,qi:Math.exp(lq),r2:sst>0?1-ssr/sst:null,atBound:(u-lo0)<1e-4||(hi0-u)<1e-4};
}
function hypCum(qi,b,di,t){
 const ts=di>DMIN?(di/DMIN-1)/(b*di):0;
 const G=x=>Math.abs(b-1)<1e-12?qi/di*Math.log1p(di*x):qi/(di*(1-b))*(1-Math.pow(1+b*di*x,1-1/b));
 if(t<=ts)return G(t);
 const qs=qi/Math.pow(1+b*di*ts,1/b);return G(ts)+qs/DMIN*(-Math.expm1(-DMIN*(t-ts)));
}
function hypRate(qi,b,di,t){
 const ts=di>DMIN?(di/DMIN-1)/(b*di):0;
 if(t<=ts)return qi/Math.pow(1+b*di*t,1/b);
 return qi/Math.pow(1+b*di*ts,1/b)*Math.exp(-DMIN*(t-ts));
}
const hypRemaining=(qi,b,di,ta,h)=>365.25*(hypCum(qi,b,di,ta+h)-hypCum(qi,b,di,ta));
/* exp fit result f (from fitPhase, supported) -> [eligible, code, b, qi, di, r2exp, r2hyp, ta] — same layout as the ext file */
function bfactorTest(f,anchorKey){
 const pts=f.pts,n=pts.length,k0=pts[0][0];
 const ts=pts.map(([k])=>(k+0.5-k0)/12),ys=pts.map(([k,v])=>Math.log(v/days(k))),ta=(anchorKey+1-k0)/12;
 if(n<12)return [0,1,null,null,null,f.r2,null,ta];
 const h=hypFit(ts,ys);let code=0;
 if(h.atBound||!(h.di>0))code=2;else if(!(h.b>0&&h.b<=1.5))code=3;else if(h.r2===null||h.r2-f.r2<0.02)code=4;
 return [code===0?1:0,code,h.b,h.qi,h.di,f.r2,h.r2,ta];
}
function fitWell(d){
 const anchorKey=mk(d?.cutoff);if(anchorKey===null)throw Error("Anchor month unavailable.");
 const s=d.sourceRows?seriesFromHistory(d):new Map();
 const out={api:d.api,anchor:ym(anchorKey),anchorKey,series:s,oil:fitPhase(s,"oil",anchorKey),gas:fitPhase(s,"gas",anchorKey)};
 for(const ph of ["oil","gas"]){const f=out[ph];f.bf=f.supported?bfactorTest(f,anchorKey):null;
  if(f.bf&&f.bf[0]){f.asfit={};for(const h of HORIZONS){const rem=hypRemaining(f.bf[3],f.bf[2],f.bf[4],f.bf[7],h);f.asfit[h]={remaining:rem,eur:f.cum+rem};}}}
 return out;
}
/* ---------------- volumetric ---------------- */
function volumetric(v,params){
 if(!Array.isArray(v))return {ok:false,code:v};
 const [group,acres,h]=v,P=params?.formations?.[group];
 if(!P)return {ok:false,code:"params",text:"no parameter entry for "+group+" in volumetrics-params.js"};
 const val=k=>Number(P[k]?.value);
 const ntg=Number.isFinite(val("netToGross"))?val("netToGross"):1;
 const base=acres*h*ntg*val("porosity")*(1-val("waterSaturation"));
 const oil=7758*base/val("formationVolumeFactorOil")*val("recoveryFactorOil");
 const gas=43560*base/val("formationVolumeFactorGas")*val("recoveryFactorGas")/1000;
 return {ok:Number.isFinite(oil)&&Number.isFinite(gas),group,acres,h,ntg,oil,gas};
}
/* P50/P10 (SPE): every archive well of the pull (same wells as the DCA rows). Per-well record from volumetric-pct-wells.js:
   [group index (-1 none), drainage acres, wells of the group in the section] (same drainage rule as the volumetric case).
   h = sum over the group's mapped reference formations of the formation-wide percentile thickness (P50 median, P10 90th pct).
   A formation without thickness data -> the well is excluded and that formation named (never estimated, never zero-filled). */
const pctTable=tp=>tp===undefined?root.NM_VOL_THICKNESS_PCT:tp;
const pctWells=pw=>pw===undefined?root.NM_VOL_PCT_WELLS:pw;
const groupOf=(api,pw)=>{pw=pctWells(pw);const r=pw?.wells?.[api];if(!r)return null;return r[0]<0?NOGROUP:pw.groups[r[0]];};
function volumetricPct(api,params,which,tp,pw,hExisting){
 tp=pctTable(tp);pw=pctWells(pw);
 if(!tp?.formations||!tp?.groups)return {ok:false,code:"nopct",text:"thickness percentile file not loaded"};
 if(!pw?.wells)return {ok:false,code:"nopw",text:"per-well formation/drainage file not loaded"};
 const r=pw.wells[api];if(!r)return {ok:false,code:"noarchive",text:"not in the packaged archive"};
 if(r[0]<0)return {ok:false,code:"nothick",group:NOGROUP,missing:[NOGROUP],text:"no thickness data: "+NOGROUP.toLowerCase()};
 const group=pw.groups[r[0]],G=tp.groups[group];
 if(!G)return {ok:false,code:"nothick",group,missing:[group+" (GO-TECH group with no mapped reference formation)"],text:"no thickness data: GO-TECH group "+group+" has no mapped reference formation"};
 const missing=[],used=[];let h=0;
 for(const k of G.refs){const f=tp.formations[k];const t=f&&f.n>0?f[which]:null;
  if(!Number.isFinite(t)){missing.push(f?.name||k);continue;}h+=t;used.push([k,t]);}
 if(!used.length||missing.length)return {ok:false,code:"nothick",group,missing,text:"no thickness data for "+missing.join(", ")};
 if(!Number.isFinite(r[1]))return {ok:false,code:"noarea",group,text:"no section geometry for the summary location (drainage area unknown)"};
 const out=volumetric([group,r[1],h],params);return Object.assign(out,{which,parts:used,hExisting:Number.isFinite(hExisting)?hExisting:null,nSec:r[2]});
}
const pctGroupLabel=(group,tp)=>{tp=pctTable(tp);const G=tp?.groups?.[group];return G?group+" ("+G.refs.map(k=>tp.formations[k]?.name||k).join(" + ")+")":group;};
/* ---------------- roll-up ---------------- */
/* base rows: [cumO,cumG,maskO,maskG,qO,bO,qG,bG]; ext rec: {bo,bg,wo,wg,op,sec,l,a,v} */
function rollup(apis,wells){ // kept for operator-rank.js compatibility (exponential only)
 const out={};
 for(const [ph,ci,mi,qi,bi] of [["oil",0,2,4,5],["gas",1,3,6,7]]){
  const r={phase:ph,unit:unit(ph),wells:apis.length,inArchive:0,supported:0,cumSupported:0,remaining:{},eur:{}};
  for(const h of HORIZONS){r.remaining[h]=0;r.eur[h]=0;}
  for(const api of apis){const w=wells[api];if(!w)continue;r.inArchive++;if(w[mi]!==0)continue;
   r.supported++;r.cumSupported+=w[ci];for(const h of HORIZONS){const rem=remaining(w[qi],w[bi],h);r.remaining[h]+=rem;r.eur[h]+=w[ci]+rem;}}
  out[ph]=r;
 }
 return out;
}
function wellCases(api,base,ext,params,tp,pw){
 const w=base[api],e=ext?.[api];if(!w)return null;
 const out={api};
 const vol=e?volumetric(e.v,params):{ok:false,code:"noext"};
 const hx=Array.isArray(e?.v)?e.v[2]:null;
 const p50=volumetricPct(api,params,"p50",tp,pw,hx),p10=volumetricPct(api,params,"p10",tp,pw,hx);
 for(const [ph,ci,mi,qi,bi,bk] of [["oil",0,2,4,5,"bo"],["gas",1,3,6,7,"bg"]]){
  const r={cum:w[ci],mask:w[mi],supported:w[mi]===0,min:{},asfit:{},bf:e?.[bk]||null,method:null,vol:vol.ok?vol[ph]:null,p50:p50.ok?p50[ph]:null,p10:p10.ok?p10[ph]:null};
  if(r.supported){
   const elig=r.bf&&r.bf[0]===1;r.method=elig?"b":"exp";
   for(const h of HORIZONS){r.min[h]=w[ci]+remaining(w[qi],w[bi],h);r.asfit[h]=elig?w[ci]+hypRemaining(r.bf[3],r.bf[2],r.bf[4],r.bf[7],h):r.min[h];}
  }
  out[ph]=r;
 }
 out.volInfo=vol;out.p50Info=p50;out.p10Info=p10;return out;
}
function rollupFull(apis,base,ext,params,tp,pw){
 const out={wells:apis.length,dataWells:0,volOk:0,volFail:{},pct:{p50Ok:0,p10Ok:0,formations:{},groups:{},noThick:{},other:{},available:!!pctTable(tp)?.formations&&!!pctWells(pw)?.wells}};
 for(const ph of ["oil","gas"])out[ph]={phase:ph,unit:unit(ph),wells:apis.length,inArchive:0,supported:0,nB:0,nE:0,cumSupported:0,min:{},asfit:{},vol:0,volN:0,p50:0,p50N:0,p10:0,p10N:0,failBits:{}};
 for(const ph of ["oil","gas"])for(const h of HORIZONS){out[ph].min[h]=0;out[ph].asfit[h]=0;}
 for(const api of apis){
  const c=wellCases(api,base,ext,params,tp,pw);if(!c)continue;out.dataWells++;
  if(c.volInfo.ok)out.volOk++;else{const k=String(c.volInfo.code);out.volFail[k]=(out.volFail[k]||0)+1;}
  const P=out.pct;
  if(c.p50Info.ok)P.p50Ok++;if(c.p10Info.ok)P.p10Ok++;
  if(c.p50Info.ok){const g=c.p50Info.group,n=pctGroupLabel(g,tp);P.formations[n]=(P.formations[n]||0)+1;
   const G=P.groups[g]||(P.groups[g]={wells:0,h50:c.p50Info.h,h10:c.p10Info.ok?c.p10Info.h:null,oil50:0,oil10:0,gas50:0,gas10:0});
   G.wells++;G.oil50+=c.p50Info.oil;G.gas50+=c.p50Info.gas;if(c.p10Info.ok){G.oil10+=c.p10Info.oil;G.gas10+=c.p10Info.gas;}}
  else{const i=c.p50Info,code=String(i.code);
   if(code==="nothick")for(const n of i.missing)P.noThick[n]=(P.noThick[n]||0)+1;
   else P.other[code]=(P.other[code]||0)+1;}
  for(const ph of ["oil","gas"]){
   const r=out[ph],x=c[ph];r.inArchive++;
   if(x.vol!=null){r.vol+=x.vol;r.volN++;}
   if(x.p50!=null){r.p50+=x.p50;r.p50N++;}
   if(x.p10!=null){r.p10+=x.p10;r.p10N++;}
   if(!x.supported){for(const [bit] of BITS)if(x.mask&bit)r.failBits[bit]=(r.failBits[bit]||0)+1;continue;}
   r.supported++;r.cumSupported+=x.cum;if(x.method==="b")r.nB++;else r.nE++;
   for(const h of HORIZONS){r.min[h]+=x.min[h];r.asfit[h]+=x.asfit[h];}
  }
 }
 return out;
}
/* Monthly plot series for a group: observed = summed 36-month window of supported wells; curves monthly to horizon. */
function groupPlot(apis,base,ext,phase,horizon,anchorKey){
 const ci=phase==="oil"?0:1,mi=ci+2,qi=phase==="oil"?4:6,bi=qi+1,bk=phase==="oil"?"bo":"bg",wk=phase==="oil"?"wo":"wg";
 const nF=horizon*12,K0=anchorKey-WINDOW+1,len=WINDOW+nF;
 const obs=new Array(WINDOW).fill(null),exp=new Array(len).fill(0),asf=new Array(len).fill(0);let n=0,nb=0;
 for(const api of apis){
  const w=base[api];if(!w||w[mi]!==0)continue;const e=ext?.[api];n++;
  const win=e?.[wk];if(win)win.forEach((v,i)=>{if(v>=0)obs[i]=(obs[i]||0)+v;});
  const bf=e?.[bk],elig=bf&&bf[0]===1;if(elig)nb++;
  for(let i=0;i<len;i++){const k=K0+i,xm=(k+0.5-(anchorKey+1))/12,d=days(k);
   const qe=w[qi]*Math.exp(w[bi]*xm)*d;exp[i]+=qe;
   asf[i]+=elig?hypRate(bf[3],bf[2],bf[4],xm+bf[7])*d:qe;}
 }
 return {n,nb,K0,anchorIndex:WINDOW-1,months:Array.from({length:len},(_,i)=>ym(K0+i)),obs,exp,asf};
}

/* ---------------- floating, draggable pane helper (Part 11) ---------------- */
const floating=new WeakMap();
function makeFloating(el,handle,{dock=true,view="map2d",key=el.id}={}){
 // drag from the header only; interactive controls inside never start a drag; stays inside the viewport; position kept on refresh.
 const prior=floating.get(el);
 if(prior?.handle===handle)return prior;
 prior?.detach();el.dataset.floatReady="1";
 let st=null,store=root.NMMapStates?.[view];
 const save=position=>{if(key)store?.save("floating",{[key]:position});};
 handle.style.cursor="move";handle.style.touchAction="none";handle.style.userSelect="none";
 handle.addEventListener("pointerdown",e=>{
  if(e.button!==0||e.target.closest("button,input,select,textarea,a,label,[data-no-drag]"))return;
  st={id:e.pointerId,x0:e.clientX,y0:e.clientY,armed:false};handle.setPointerCapture?.(e.pointerId);
 });
 // a plain click (e.g. on a <summary>) never floats the pane; floating starts once the pointer has moved 4 px
 function float(r){
  if(getComputedStyle(el).position!=="fixed"){
   el.dataset.docked="0";el.style.width=r.width+"px";el.style.position="fixed";el.style.zIndex="1180";el.style.margin="0";
   el.style.left=r.left+"px";el.style.top=r.top+"px";el.style.maxHeight="80vh";el.style.overflow="auto";el.classList.add("nm-floating");
  }
  if(dock&&!handle.querySelector(".nm-dock-btn")){const b=document.createElement("button");b.type="button";b.className="nm-dock-btn";b.textContent="Dock";b.title="Return this pane to the side panel";
    b.onclick=()=>{for(const k of ["position","left","top","width","zIndex","maxHeight","overflow","margin"])el.style[k]="";el.classList.remove("nm-floating");el.dataset.docked="1";b.remove();save(null);};handle.append(b);}
 }
 const arm=()=>{
  const r=el.getBoundingClientRect();float(r);
  st.dx=st.x0-r.left;st.dy=st.y0-r.top;st.armed=true;
 };
 handle.addEventListener("pointermove",e=>{if(!st||st.id!==e.pointerId)return;
  if(!st.armed){if(Math.hypot(e.clientX-st.x0,e.clientY-st.y0)<4)return;arm(e);}
  e.preventDefault();const r=el.getBoundingClientRect();
  put(e.clientX-st.dx,e.clientY-st.dy,r);});
 // The whole pane stays on screen, also after the window is resized or the content grows.
 const put=(x,y,r)=>{el.style.left=Math.max(0,Math.min(innerWidth-Math.min(r.width,innerWidth),x))+"px";el.style.top=Math.max(0,Math.min(innerHeight-Math.min(r.height,innerHeight),y))+"px";};
 const keep=()=>{if(st||!el.style.left||getComputedStyle(el).position!=="fixed")return;const r=el.getBoundingClientRect();if(r.width)put(r.left,r.top,r);};
 const watch=new ResizeObserver(keep);watch.observe(el);addEventListener("resize",keep);
 const end=e=>{
  if(!st||st.id!==e.pointerId)return;
  if(st.armed)save({left:parseFloat(el.style.left),top:parseFloat(el.style.top),width:parseFloat(el.style.width)||el.getBoundingClientRect().width});
  st=null;
 };
 handle.addEventListener("pointerup",end);handle.addEventListener("pointercancel",end);
 function restore(owner){
  store=root.NMMapStates?.[owner];
  const pos=key&&store?.read("floating")[key];
  if(pos&&[pos.left,pos.top,pos.width].every(Number.isFinite)){
   float(pos);el.style.left=pos.left+"px";el.style.top=pos.top+"px";keep();
  }else if(!dock){el.style.left=el.style.top="";}
 }
 const binding={handle,restore,detach(){watch.disconnect();removeEventListener("resize",keep);}};
 floating.set(el,binding);restore(view);return binding;
}

/* ---------------- UI ---------------- */
const nf=(v,max=0)=>Number.isFinite(v)?new Intl.NumberFormat("en-US",{maximumFractionDigits:max}).format(v):"—";
const sig=v=>Number.isFinite(v)?(Math.abs(v)>=100?nf(v,1):Math.abs(v)>=1?nf(v,3):Number(v.toPrecision(4)).toString()):"—";
const pct=v=>Number.isFinite(v)?nf(100*v,2)+"%":"—";
function el(p,t,text,props={}){const n=document.createElement(t);Object.assign(n,props);if(text!=null)n.textContent=text;if(p)p.append(n);return n;}
function css(){
 if(document.getElementById("af2-style"))return;
 const s=el(document.head,"style");s.id="af2-style";s.textContent=
 "#autofit-pane{position:fixed;z-index:1210;right:16px;top:70px;width:min(640px,calc(100vw - 40px));max-height:84vh;display:flex;flex-direction:column;background:#fff;border:1px solid #8fa9b6;border-radius:8px;box-shadow:0 6px 22px #16384a55;font:12.5px/1.4 system-ui,sans-serif;color:#1c2733}"+
 "#autofit-pane[hidden]{display:none}#autofit-pane .af-head{display:flex;gap:6px;align-items:center;padding:6px 9px;background:#16465a;color:#fff;border-radius:7px 7px 0 0;cursor:move;user-select:none;touch-action:none}"+
 "#autofit-pane .af-head strong{font-size:13px;flex:1}#autofit-pane .af-head button{background:transparent;color:#fff;border:1px solid #ffffff90;border-radius:4px;cursor:pointer}"+
 "#autofit-pane .af-body{overflow:auto;padding:7px 10px 10px}.af-plots{display:grid;grid-template-columns:1fr;gap:6px}.af-plot{position:relative;height:210px;border:1px solid #d7e2e7;border-radius:5px}"+
 ".af-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}.af-filter{background:#fff4d6;border:1px solid #e2c56b;border-radius:5px;padding:3px 7px;margin:4px 0}"+
 ".autofit-cases{border-collapse:collapse;width:100%;font-size:11.5px;margin:5px 0}.autofit-cases th,.autofit-cases td{border:1px solid #d5dee3;padding:2px 4px;text-align:right;vertical-align:top}.autofit-cases th:first-child,.autofit-cases td:first-child{text-align:left}"+
 ".autofit-cases th{background:#eef4f7}.autofit-cases td.sel{background:#fff7dd}.af-reasons{margin:3px 0 3px 16px;padding:0}.af-none{background:#fbeeee;border-left:3px solid #b54848;padding:4px 7px;margin:5px 0}"+
 ".af-oprank{max-height:330px;overflow:auto}.af-oprank table{border-collapse:collapse;width:100%;font-size:11px}.af-oprank td,.af-oprank th{border-bottom:1px solid #e3e8ea;padding:2px 3px;text-align:right}.af-oprank td:first-child,.af-oprank th:first-child{text-align:left}"+
 ".af-oprank tr.on{background:#fff1c2;font-weight:600}.af-oprank tr[data-op]{cursor:pointer}.af-oprank tr[data-op]:hover{background:#eef6ee}"+
 ".nm-dock-btn{margin-left:auto;font-size:11px}.nm-floating{box-shadow:0 6px 20px #16384a55;background:#fff}.af-drag-head{cursor:move;user-select:none}"+
 "#autofit-box .af-drag-head,#autofitCountyDetails>summary,#autofitOperatorDetails>summary{cursor:move}";
}
function mount({after,loadScript,wellsIn,summary,operatorOf}){
 css();
 const box=el(null,"section",null,{id:"autofit-box",hidden:true});box.setAttribute("aria-label","Auto-fit EUR (Recovery Explorer method)");
 const countyHost=el(null,"section",null,{id:"autofit-county"});countyHost.setAttribute("aria-label","County auto-fit EUR roll-up");
 after.after(box);box.after(countyHost);
 const store=root.NMMapStates.map2d,saved=store.read("autofit");
 let horizon=HORIZONS.includes(saved.horizon)?saved.horizon:20,rankCase=CASES.some(([k])=>k===saved.rankCase)?saved.rankCase:"asfit";
 let seq=0,opFilter=typeof saved.operator==="string"?saved.operator:null,data=null,ext=null,params=null,loading=null,current=null;
 if(opFilter)document.body.dataset.autofitOperator=opFilter;
 const loadData=()=>loading??=(async()=>{
  if(!window.NM_AUTOFIT_WELLS)await loadScript("autofit-data/autofit-wells.js");
  if(!window.NM_AUTOFIT_EXT)await loadScript("autofit-derived/autofit-ext.js");
  /* Volumetric cases removed (Dec 27, 2026): this panel no longer loads volumetrics-params.js,
     autofit-derived/volumetric-thickness-pct.js or autofit-derived/volumetric-pct-wells.js. The formation
     filter groups wells by their GO-TECH summary formation tags (data/wells-summary.js, via summaryGroup) —
     the same first-tag rule the removed per-well file used, from public GO-TECH data only. */
  data=window.NM_AUTOFIT_WELLS;ext=window.NM_AUTOFIT_EXT;params=null;
  if(!data?.wells)throw Error("Auto-fit data file did not define NM_AUTOFIT_WELLS");
  if(!ext?.wells)throw Error("Derived auto-fit file did not define NM_AUTOFIT_EXT");
  const rows=await summary();
  if(!Array.isArray(rows)||!rows.length)throw Error("GO-TECH summary labels unavailable");
  indexFormations(rows);
  return window.NM_AUTOFIT_WELLS;
 })().catch(e=>{loading=null;throw e;});
 const anchorKey=()=>mk(data.meta.anchor);
 const opName=api=>{const e=ext?.wells?.[api];return e?ext.operators[e.op]:(operatorOf?.(api)||"Operator not recorded");};
 // Broad GO-TECH groups retain the first-tag convention. Where GO-TECH
 // supplies raw pool names, any matching tag includes the whole well once.
 let fmFilter=null,ivFilter=null,sumFm=null,availableFm=null;
 function indexFormations(rows){
  sumFm=new Map();
  for(const w of rows){
   const names=w.formations?.filter(Boolean)||[];
   if(names.length)sumFm.set(w.api,w.reportedBins?names:names.slice(0,1));
  }
  availableFm=new Set();
  for(const api of Object.keys(data.wells))for(const label of groupsOf(api))availableFm.add(label);
  if(fmFilter){
   fmFilter=new Set([...fmFilter].filter(validFormation));
   if(!fmFilter.size)fmFilter=null;
  }
 }
 const noLabel=[NOGROUP];
 const groupsOf=api=>sumFm?.get(api)||noLabel;
 const fmOf=api=>groupsOf(api)[0];
 const validFormation=g=>typeof g==="string"&&!!g&&g!=="All"&&!g.startsWith("interval:")&&(!availableFm||availableFm.has(g));
 // A plot launched from the point panel belongs to that panel's view.
 function preferences(owner="map2d"){
  if(owner==="map2d")return {owner,horizon,opFilter,fmFilter,ivFilter};
  const saved=root.NMMapStates[owner].read("autofit");
  const selected=(Array.isArray(saved.formations)?saved.formations:[]).filter(validFormation);
  return {owner,horizon:HORIZONS.includes(saved.horizon)?saved.horizon:20,opFilter:null,fmFilter:selected.length?new Set(selected):null,ivFilter:null};
 }
 function updateGroup(owner,patch){
  root.NMMapStates[owner].save("autofit",patch);
  if(group?.owner===owner)renderGroup();
 }
 const applyFm=(apis,{fmFilter,ivFilter}=preferences())=>{if(!fmFilter&&!ivFilter)return apis;return apis.filter(a=>(fmFilter&&groupsOf(a).some(g=>fmFilter.has(g)))||(ivFilter&&[...ivFilter].some(iv=>root.NMIntervals?.has(iv,a))));};
 const applyFilter=(apis,prefs=preferences())=>applyFm(prefs.opFilter?apis.filter(a=>opName(a)===prefs.opFilter):apis,prefs);
 const ivLabel=v=>{const c=root.NMIntervals?.choices?.find(([k])=>k===v);return c?"Recovery · "+c[1]:v;};
 const fmLabel=({fmFilter,ivFilter}=preferences())=>{const parts=[...(fmFilter||[]),...[...(ivFilter||[])].map(ivLabel)];return parts.length?parts.join(" + "):"All formations";};
 const listeners=new Set();const changed=()=>{
  store.save("autofit",{horizon,rankCase,operator:opFilter,formations:[...(fmFilter||[]),...(ivFilter||[])]});
  for(const f of listeners)try{f();}catch{}
 };
 function horizonSelect(p,id,owner="map2d"){
  const lab=el(p,"label","Horizon ");const s=el(lab,"select",null,{id});
  for(const h of HORIZONS)s.add(new Option(h+" years",String(h)));s.value=String(preferences(owner).horizon);
  if(owner!=="map2d"){s.onchange=()=>updateGroup(owner,{horizon:Number(s.value)});return s;}
  s.onchange=()=>{horizon=Number(s.value);changed();};listeners.add(()=>{s.value=String(horizon);});return s;
 }
 function caseSelect(p,id){
  const lab=el(p,"label","Case ");const s=el(lab,"select",null,{id});
  for(const [k,t] of CASES)s.add(new Option(t,k));s.value=rankCase;
  s.onchange=()=>{rankCase=s.value;changed();};listeners.add(()=>{s.value=rankCase;});return s;
 }
 const caveat=p=>el(p,"p",CAVEAT,{className:"autofit-caveat"});
 function filterNote(p,prefs=preferences()){
  const {opFilter,fmFilter,ivFilter,owner}=prefs;
  if(opFilter){const d=el(p,"div",null,{className:"af-filter"});d.dataset.filter=opFilter;
   el(d,"span","Operator filter: "+opFilter+" ");const b=el(d,"button","Remove filter (all operators)",{type:"button"});b.onclick=()=>setFilter(null);}
  if(fmFilter||ivFilter){const d=el(p,"div",null,{className:"af-filter"});d.dataset.fmFilter=fmLabel(prefs);
   el(d,"span","Formation filter: "+fmLabel(prefs)+" — DCA rows use only these formations' wells ");
   const b=el(d,"button","Remove formation filter (all formations)",{type:"button"});b.dataset.fmClear="1";b.onclick=()=>owner==="map2d"?setFm(null):updateGroup(owner,{formations:[]});}
 }
 function formationControl(p,prefs=preferences(),apis=Object.keys(data.wells)){
  const names=new Set();
  for(const api of apis)for(const label of groupsOf(api))names.add(label);
  if(!names.size)return;
  const {fmFilter,owner}=prefs;
  const wasOpen=!!p._afGroupOpen;
  const box=el(p,"div",null,{className:"af-fm"});box.dataset.fm=fmFilter?[...fmFilter].join("|"):"";
  const pick=el(box,"details",null);pick.open=wasOpen;pick.ontoggle=()=>{if(pick.isConnected)p._afGroupOpen=pick.open;};
  el(pick,"summary","GO-TECH formation or pool ("+names.size+")");
  const choices=el(pick,"div",null);
  choices.style.cssText="max-height:180px;overflow:auto";
  el(pick,"p","The six broad groups cover only Lea and Eddy and use the first GO-TECH tag. Other counties use reported pools and match any listed tag. Each matching API contributes its whole history once. Volumes are not allocated to individual pools.",{className:"autofit-note"});
  for(const g of [...names].sort((a,b)=>a.localeCompare(b))){const lab=el(choices,"label");lab.style.marginRight="6px";lab.style.whiteSpace="nowrap";
   const cb=el(lab,"input",null,{type:"checkbox",value:g,checked:!!fmFilter?.has(g)});cb.dataset.fmChoice=g;lab.append(" "+g);
   cb.onchange=()=>{const s=new Set(fmFilter||[]);if(cb.checked)s.add(g);else s.delete(g);if(owner==="map2d")setFm(s.size?[...s]:null);else updateGroup(owner,{formations:[...s]});};}
  el(pick,"span","No selection includes all formations.",{className:"autofit-note"});
  return box;
 }
 /* ---- cases table ---- */
 function casesTable(p,res,prefs=preferences()){
  const {horizon,opFilter,fmFilter}=prefs;
  const tb=el(p,"table",null,{className:"autofit-cases"});tb.dataset.values=JSON.stringify({oil:res.oil,gas:res.gas,dataWells:res.dataWells,wells:res.wells,fmFilter:fmFilter?[...fmFilter]:null,opFilter});
  tb.dataset.fmFilter=fmFilter?[...fmFilter].join("|"):"";
  const hr=el(el(tb,"thead"),"tr");for(const h of ["Stream · case","Supported / wells","Cumulative (supported)","EUR-10","EUR-20","EUR-30"])el(hr,"th",h);
  const body=el(tb,"tbody");
  for(const ph of ["oil","gas"]){
   const r=res[ph];
   const rows=[["min","Minimum · Proven P90 (DCA, exponential)",r.min,"supported "+nf(r.supported)+" of "+nf(r.wells)+" wells"],
    ["asfit","As-fit · b-factor where eligible",r.asfit,"supported "+nf(r.supported)+" of "+nf(r.wells)+" (b-factor "+nf(r.nB)+" · exponential "+nf(r.nE)+")"]];
   for(const [k,t,v,cnt] of rows){
    const tr=el(body,"tr");tr.dataset.phase=ph;tr.dataset.case=k;
    const a=el(tr,"td");el(a,"strong",(ph==="oil"?"Oil":"Gas")+" · ");a.append(t);
    el(tr,"td",cnt);
    el(tr,"td",nf(r.cumSupported)+" "+r.unit);
    for(const h of HORIZONS){const td=el(tr,"td",r.supported?nf(v[h])+" "+r.unit:"unknown");if(h===horizon)td.className="sel";}
   }
  }
  el(p,"p","Unknown = no supported wells: never zero. The estimated EUR is the as-fit (P50) case; the exponential case is the proven minimum (P90).",{className:"autofit-note"});
  return tb;
 }
 function noneBlock(p,res){
  for(const ph of ["oil","gas"]){const r=res[ph];if(r.supported)continue;
   const d=el(p,"div",null,{className:"af-none"});d.dataset.phase=ph;
   el(d,"strong","no DCA ("+ph+") — "+nf(r.wells)+" wells, 0 supported");
   const top=Object.entries(r.failBits).sort((a,b)=>b[1]-a[1]).slice(0,3);
   if(top.length){el(d,"div","Dominant screen-failure reasons:");const ul=el(d,"ul",null,{className:"af-reasons"});
    for(const [bit,n] of top)el(ul,"li",(BITS.find(x=>x[0]===Number(bit))||[0,"bit "+bit])[1]+" — "+nf(n)+" wells");}
   else el(d,"div","No well of this group has a packaged monthly archive row.");
  }
 }
 /* ---- plots ---- */
 const charts=new WeakMap();
 /* Window and Cumulative: the shared controls of production-chart.js. View state only, kept while this group's plot is redrawn. */

 function plotTools(wrap,pl,phase,title,ch,normal){
  const H=root.NMHistoryChart;if(!H?.windowBar)return;
  const box=el(null,"div",null,{className:"af-plot-tools"});box.dataset.phase=phase;wrap.after(box);
  const key=title+"|"+pl.months.length;
  const owner=root.NMMapStates[wrap.closest("#autofit-pane")?.dataset.owner||"map2d"];
  const savedWindow=owner.read("autofitWindows")[key];
  const view={start:0,len:pl.months.length,cum:savedWindow?.cum===true};
  if(Number.isInteger(savedWindow?.start)&&savedWindow.start>=0&&Number.isInteger(savedWindow.len)&&savedWindow.len>0&&savedWindow.start+savedWindow.len<=pl.months.length){
   view.start=savedWindow.start;view.len=savedWindow.len;
  }
  const remember=()=>owner.save("autofitWindows",{[key]:view});
  const unit=phase==="oil"?"bbl":"Mcf",obs=pl.months.map((month,i)=>({month,volume:pl.obs[i]>0?pl.obs[i]:null}));
  const sum=(s,l)=>root.NMVolume.cumulative(obs.slice(s,s+l));
  const note=el(null,"p",null,{className:"autofit-note"});
  function show(){
   const {start:s,len:l}=view,x=ch.options.scales.x,y=ch.options.scales.y,end=s+l-1;
   x.min=s;x.max=Math.max(end,s+.5);
   if(view.cum){
    const run=sum(s,l),pts=run.rows.map((r,i)=>r.cumulative===null?null:{x:s+i,y:r.cumulative}).filter(Boolean);
    ch.data.datasets=[{label:"Cumulative observed "+phase+" (supported wells, summed)",data:pts,showLine:true,pointRadius:2.2,borderColor:"#1f2937",backgroundColor:"#1f2937",borderWidth:1.8,
     segment:{borderColor:c=>c.p1.parsed.x-c.p0.parsed.x>1?"transparent":"#1f2937"}}];
    y.type="linear";y.min=0;y.max=undefined;y.title.text="Cumulative "+unit;
    note.textContent=run.total===null?"No observed month in this window. Forecast volumes are not summed.":"Running sum of the observed months in this window: "+nf(run.total)+" "+unit+" over "+run.included+" months. Forecast volumes are not summed; see the EUR table.";
   }else{
    const inside=normal.slice(0,-1).flatMap(d=>d.data).filter(p=>p.x>=s&&p.x<=end).map(p=>p.y);
    const lo=inside.length?Math.max(1e-3,Math.min(...inside)*.7):1,hi=inside.length?Math.max(...inside)*1.4:10;
    const anchor=normal.at(-1);ch.data.datasets=[...normal.slice(0,-1),{...anchor,data:anchor.data.map((p,i)=>({x:p.x,y:i?hi:lo}))}];
    y.type="logarithmic";y.min=lo;y.max=hi;y.title.text=unit+" per month";note.textContent="";
   }
   note.hidden=!note.textContent;
   wrap.dataset.window=JSON.stringify({from:pl.months[s],to:pl.months[end],months:l,cumulative:view.cum});ch.update("none");
  }
  const top=el(box,"div",null,{className:"hc-menu"});
  H.cumulativeSwitch(top,view.cum,on=>{view.cum=on;remember();show();});
  H.windowBar(box,{months:pl.months,fit:{start:0,len:pl.anchorIndex+1},start:view.start,len:view.len,
   info:(s,l)=>{const t=sum(s,l).total;return [t===null?"No observed volume in this window (forecast only)":"Observed: "+nf(t)+" "+unit];},
   onChange:(s,l)=>{view.start=s;view.len=l;remember();show();}});
  box.append(note);show();
 }
 function plot(host,pl,phase,title,{showAsfit=true}={}){
  const wrap=el(host,"div",null,{className:"af-plot"});wrap.dataset.phase=phase;wrap.dataset.title=title;
  const cv=el(wrap,"canvas");
  if(!pl.n){wrap.replaceChildren(el(null,"p","No supported "+phase+" stream: no DCA curve is drawn (never a flat or invented curve).",{className:"autofit-note"}));wrap.style.height="auto";return;}
  if(!root.Chart){el(wrap,"p","Chart library unavailable.");return;}
  const pts=a=>a.map((v,i)=>v>0?{x:i,y:v}:null).filter(Boolean);
  const ds=[{label:"Observed monthly "+phase+" (supported wells, summed)",data:pts(pl.obs),showLine:false,pointRadius:2.4,borderColor:"#1f2937",backgroundColor:"#1f2937"},
   {label:"Exponential fit + forecast (minimum, P90)",data:pts(pl.exp),showLine:true,pointRadius:0,borderColor:"#1565c0",borderWidth:2}];
  if(showAsfit&&pl.nb)ds.push({label:"As-fit (b-factor where eligible: "+pl.nb+" of "+pl.n+")",data:pts(pl.asf),showLine:true,pointRadius:0,borderColor:"#c2410c",borderWidth:2,borderDash:[6,3]});
  const ys=ds.flatMap(d=>d.data.map(p=>p.y)),lo=Math.max(1e-3,Math.min(...ys)*0.7),hi=Math.max(...ys)*1.4;
  ds.push({label:"Anchor "+pl.months[pl.anchorIndex]+" (forecast starts after)",data:[{x:pl.anchorIndex+0.5,y:lo},{x:pl.anchorIndex+0.5,y:hi}],showLine:true,pointRadius:0,borderColor:"#9333ea",borderWidth:1.5,borderDash:[3,3]});
  const ch=new root.Chart(cv,{type:"scatter",data:{datasets:ds},options:{animation:false,responsive:true,maintainAspectRatio:false,
   plugins:{legend:{labels:{boxWidth:10,font:{size:10}}},title:{display:true,text:title,font:{size:11}}},
   scales:{x:{type:"linear",min:0,max:pl.months.length-1,ticks:{callback:v=>pl.months[Math.round(v)]||"",maxTicksLimit:8,font:{size:9}},title:{display:true,text:"Month (horizon "+(pl.months.length-36)/12+" yr)",font:{size:10}}},
    y:{type:"logarithmic",min:lo,max:hi,title:{display:true,text:(phase==="oil"?"bbl":"Mcf")+" per month",font:{size:10}},ticks:{font:{size:9}}}}}});
  charts.set(wrap,ch);plotTools(wrap,pl,phase,title,ch,ds);wrap.dataset.ready="1";wrap.dataset.series=JSON.stringify({n:pl.n,nb:pl.nb,anchor:pl.months[pl.anchorIndex],len:pl.months.length,obsSum:pl.obs.reduce((a,b)=>a+(b||0),0)});
 }
 /* ---- floating group pane (graph first, numbers with it) ---- */
 const pane=el(document.body,"section",null,{id:"autofit-pane",hidden:true});pane.setAttribute("aria-label","Auto-fit DCA and EUR");
 const phead=el(pane,"div",null,{className:"af-head"});const ptitle=el(phead,"strong","Auto-fit DCA");
 const pclose=el(phead,"button","×",{type:"button",title:"Close"});pclose.setAttribute("aria-label","Close auto-fit pane");pclose.onclick=()=>{pane.hidden=true;group=null;};
 const pbody=el(pane,"div",null,{className:"af-body"});
 const panePosition=makeFloating(pane,phead,{dock:false});
 let group=null;
 async function openGroup(kind,id,label,apisFn,owner="map2d"){
  pane.dataset.owner=owner;panePosition.restore(owner);
  const t=++seq;group={kind,id,label,apisFn,owner};pane.hidden=false;pane.dataset.kind=kind;pane.dataset.id=id;delete pane.dataset.state;
  ptitle.textContent="Auto-fit DCA · "+label;pbody.replaceChildren(el(null,"p","Loading auto-fit results…"));
  try{await loadData();const all=await apisFn();if(t!==seq||group?.id!==id)return;group.all=all;renderGroup();}
  catch(e){if(t===seq){pbody.replaceChildren(el(null,"p","Auto-fit unavailable: "+String(e?.message??e)));pane.dataset.state="error";}}
 }
 function renderGroup(){
  if(!group?.all||pane.hidden)return;
  const prefs=preferences(group.owner),{horizon,opFilter,fmFilter}=prefs;
  const apis=applyFilter(group.all,prefs),res=rollupFull(apis,data.wells,ext.wells,params);
  pbody.replaceChildren();filterNote(pbody,prefs);
  const ctl=el(pbody,"div",null,{className:"af-controls"});horizonSelect(ctl,"afPaneHorizon",group.owner);
  el(ctl,"span","Anchor: end of "+data.meta.anchor+" · window "+data.meta.window.join(" – "),{className:"autofit-note"});
  formationControl(pbody,prefs,group.all);
  const plots=el(pbody,"div",null,{className:"af-plots"});
  for(const ph of ["oil","gas"])plot(plots,groupPlot(apis,data.wells,ext.wells,ph,horizon,anchorKey()),ph,group.label+" · "+(ph==="oil"?"Oil":"Gas")+" · summed supported wells");
  noneBlock(pbody,res);
  casesTable(pbody,res,prefs);
  el(pbody,"p",group.label+": "+nf(res.wells)+" wells in this group"+(opFilter?" for operator "+opFilter:"")+(fmFilter?" in formation "+fmLabel(prefs)+" (of "+nf(group.all.length)+" before the formation/operator filter)":"")+" · "+nf(res.dataWells)+" with a packaged archive history. "+
   (group.kind==="lease"||group.kind==="agreement"?"Wells are assigned by their OCD surface point (point-in-polygon), counted once (Authorized/ACTIVE polygon first, then the smallest). ":"")+
   (group.kind==="sections"||group.kind==="townships"?"Wells listed in the GO-TECH summary at this location. ":""),{className:"autofit-note"});
  caveat(pbody);pane.dataset.state="done";pane.dataset.values=JSON.stringify({wells:res.wells,oil:res.oil,gas:res.gas});
 }
 listeners.add(renderGroup);
 /* ---- per-well card (sidebar; header drags it out as a floating pane) ---- */
 function clear(){seq++;current=null;box.result=null;box.replaceChildren();box.hidden=true;delete box.dataset.state;delete box.dataset.api;delete box.dataset.cell;}
 function selectWell(api,ambiguous){
  clear();if(!/^30\d{3}\d{5}$/.test(api??""))return;
  current={kind:"well",api};box.hidden=false;box.dataset.api=api;box.dataset.state="ready";
  const head=el(box,"h3","Auto-fit EUR · Recovery Explorer method · "+api,{className:"af-drag-head"});makeFloating(box,head);
  el(box,"p","Exponential decline fitted automatically to this well's monthly history (Recovery Explorer method, preselected — the minimum, Proven P90 case). Where the well meets the b-factor eligibility rule, the Arps hyperbolic as-fit result is shown beside it. Oil and gas separately; no BOE.",{className:"autofit-lead"});
  if(ambiguous)el(box,"p","Note: more than one OCD point uses this API. The packaged archive is keyed by API.",{className:"autofit-note"});
  const ctl=el(box,"div",null,{className:"autofit-controls"});
  horizonSelect(ctl,"autofitHorizon");
  const meth=el(el(ctl,"label","Method "),"select",null,{id:"autofitMethod"});meth.add(new Option("Exponential (default, minimum)","exp"));meth.add(new Option("B-factor where eligible (as-fit)","b"));
  const run=el(ctl,"button","Run auto-fit",{id:"autofitRun",type:"button"});
  const out=el(box,"div",null,{id:"autofitResult"});out.setAttribute("role","status");
  caveat(box);
  const t=seq;
  run.onclick=()=>{
   out.replaceChildren(el(null,"p","Loading this well's packaged monthly history…"));box.dataset.state="running";
   Promise.all([Promise.resolve().then(()=>root.LeaEddyDcaHistory.load(api)),loadData().catch(()=>null)]).then(([d])=>{
    if(t!==seq)return;if(!d||d.api!==api)throw Error("Archive did not return the selected API.");
    box.result=fitWell(d);render();
   }).catch(e=>{if(t!==seq)return;box.dataset.state="error";out.replaceChildren(el(null,"p","Auto-fit unavailable: "+String(e?.message??e)));});
  };
  const render=()=>{
   const r=box.result;if(!r||current?.api!==api)return;out.replaceChildren();box.dataset.state="done";
   if(opFilter&&opName(api)!==opFilter)el(out,"div","This well's operator ("+opName(api)+") is outside the active operator filter ("+opFilter+"); it is excluded from filtered roll-ups.",{className:"af-filter"});
   if(fmFilter&&sumFm&&!groupsOf(api).some(g=>fmFilter.has(g)))el(out,"div","This well's formation or pool ("+groupsOf(api).join(", ")+") is outside the active formation filter ("+fmLabel()+"); it is excluded from filtered roll-ups.",{className:"af-filter"});
   const sum=el(out,"p",null,{className:"autofit-summary",id:"autofitSummary"});
   const est=f=>f.supported?nf(f.asfit?f.asfit[horizon].eur:f.horizons[horizon].eur)+" "+f.unit:"unknown (not analyzable)";
   sum.textContent="EUR-"+horizon+" (P50 · as-fit) · oil: "+est(r.oil)+" · gas: "+est(r.gas)+" · anchor "+r.anchor+". The proven minimum (P90, exponential) is in the table below.";
   for(const f of [r.oil,r.gas])phaseCard(out,f,r,meth.value);
  };
  if(store.read("autofit").method==="b")meth.value="b";
  listeners.add(render);meth.onchange=()=>{store.save("autofit",{method:meth.value});render();};
 }
 function phaseCard(p,f,r,method){
  const c=el(p,"div",null,{className:"autofit-card "+(f.supported?"ok":"no")});
  c.dataset.phase=f.phase;c.dataset.state=f.supported?"supported":"not-analyzable";
  c.dataset.values=JSON.stringify({cum:f.cum,q:f.q,b:f.b,r2:f.r2,rmse:f.rmse,n:f.n,mask:f.mask,eur10:f.horizons[10].eur,eur20:f.horizons[20].eur,eur30:f.horizons[30].eur,
   rem10:f.horizons[10].remaining,rem20:f.horizons[20].remaining,rem30:f.horizons[30].remaining,bf:f.bf,asfit:f.asfit||null});
  el(c,"h4",(f.phase==="oil"?"Oil":"Gas")+" · "+(f.supported?"Supported — exponential fit accepted":"Not analyzable"));
  if(!f.supported){
   const ul=el(c,"ul",null,{className:"autofit-reasons"});for(const t of f.reasons)el(ul,"li",t);
   el(c,"p","Reported cumulative through "+f.anchor+": "+nf(f.cum)+" "+f.unit+". Remaining and EUR are unknown — not zero — and this well is excluded from roll-up totals. No DCA plot is drawn for an unsupported stream.");
  }
  const dl=el(c,"dl");const row=(k,v)=>{el(dl,"dt",k);el(dl,"dd",v);};
  row("Anchor month","End of "+f.anchor+" (map's latest complete month); forecast starts "+f.forecastStart);
  row("Screened window",f.windowStart+" – "+f.windowEnd+" · "+f.n+" of 36 months with positive production"+(f.n?" ("+f.firstPositive+" – "+f.lastPositive+")":""));
  if(f.b!==null){
   const tag=f.supported?"":" (diagnostic only, not used)";
   row("qi — fitted rate at anchor"+tag,sig(f.q)+" "+f.unit+"/calendar day");
   row("Decline"+tag,pct(f.monthlyNominalDecline)+"/month nominal · "+pct(f.monthlyEffectiveDecline)+"/month effective · "+pct(f.annualEffectiveDecline)+"/yr effective");
   row("Fit quality"+tag,"R² "+(f.r2===null?"—":f.r2.toFixed(3))+" · RMSE "+f.rmse.toFixed(3)+" (ln rate)");
  }
  if(f.supported){
   const bf=f.bf;
   if(bf&&bf[0])row("B-factor (as-fit)","ELIGIBLE · b = "+bf[2].toFixed(2)+" · qi "+sig(bf[3])+" "+f.unit+"/day at segment start · initial decline "+nf(100*bf[4],1)+"%/yr nominal · R² "+bf[6].toFixed(3)+" vs exponential "+bf[5].toFixed(3)+" · modified-Arps exponential tail at 5%/yr minimum decline");
   else if(bf)row("B-factor (as-fit)","not eligible — "+BF_FAIL[bf[1]]+(bf[2]!=null?" (b = "+bf[2].toFixed(2)+", R² "+(bf[6]??NaN).toFixed(3)+" vs "+bf[5].toFixed(3)+")":"")+"; this well uses exponential in the as-fit case.");
  }
  const tb=el(c,"table",null,{className:"autofit-table"});
  const hr=el(el(tb,"thead"),"tr");for(const h of ["Horizon","Cumulative","Remaining at horizon","Minimum EUR · Proven P90 (DCA)","As-fit EUR"])el(hr,"th",h);
  const body=el(tb,"tbody");
  for(const h of HORIZONS){
   const tr=el(body,"tr");if(h===horizon)tr.className="sel";tr.dataset.h=String(h);
   el(tr,"td",h+" years"+(h===horizon?" (selected)":""));el(tr,"td",nf(f.cum)+" "+f.unit);
   el(tr,"td",f.supported?nf(f.horizons[h].remaining)+" "+f.unit:"unknown");el(tr,"td",f.supported?nf(f.horizons[h].eur)+" "+f.unit:"unknown");
   el(tr,"td",f.supported?(f.asfit?nf(f.asfit[h].eur)+" "+f.unit+" (b)":nf(f.horizons[h].eur)+" "+f.unit+" (exp)"):"unknown");
  }
  if(f.supported){ // per-well DCA plot: observed, exponential, and b-factor when eligible
   const ak=r.anchorKey,K0=ak-WINDOW+1,len=WINDOW+horizon*12,obs=[],exp=[],asf=[];
   for(let i=0;i<len;i++){const k=K0+i,xm=(k+0.5-(ak+1))/12,d=days(k);
    if(i<WINDOW){const v=r.series.get(k)?.[f.phase];obs.push(v>0?v:null);}
    exp.push(f.q*Math.exp(f.b*xm)*d);asf.push(f.bf&&f.bf[0]?hypRate(f.bf[3],f.bf[2],f.bf[4],xm+f.bf[7])*d:null);}
   const pl={n:1,nb:f.bf&&f.bf[0]?1:0,K0,anchorIndex:WINDOW-1,months:Array.from({length:len},(_,i)=>ym(K0+i)),obs,exp,asf:asf.map(v=>v??0)};
   const btn=el(c,"button","Show DCA plot ("+f.phase+")",{type:"button",className:"af-plot-btn"});btn.dataset.phase=f.phase;
   const host=el(c,"div");btn.onclick=()=>{host.replaceChildren();plot(host,pl,f.phase,r.api+" · "+(f.phase==="oil"?"Oil":"Gas")+" · observed + fitted decline",{showAsfit:true});};
   if(method==="b"&&f.bf&&f.bf[0])btn.click();
  }
 }
 /* ---- section / township / lease / agreement roll-ups: graph first ---- */
 function selectCell(grid,key,owner){
  if(grid!=="sections"&&grid!=="townships")return;
  return openGroup(grid,key,(grid==="sections"?"Section ":"Township ")+key,()=>wellsIn(grid,key),owner);
 }
 const extApis=(pred)=>Object.keys(ext.wells).filter(a=>pred(ext.wells[a]));
 function selectLease(id,owner){return openGroup("lease",id,leaseLabel(id),async()=>{await loadData();return extApis(e=>e.l===id);},owner);}
 function selectAgreement(nr,owner){return openGroup("agreement",nr,"Agreement "+nr+(ext?.agreements?.[nr]?.name?" — "+ext.agreements[nr].name:""),async()=>{await loadData();return extApis(e=>e.a===nr);},owner);}
 // One well in the same pane as the group plots (click panel "Open well DCA plot"), so it is visible in every view.
 function openWellPlot(api,owner){return openGroup("well",api,"Well API "+api,async()=>[api],owner);}
 const countyGroup=which=>which==="both"?NMCountyNames:which==="lea-eddy"?["Lea","Eddy"]:[which];
 function selectCounty(which){const counties=countyGroup(which);
  const pre=Object.keys(NMApiCounties).filter(k=>counties.includes(NMApiCounties[k]));
  return openGroup("county",which,(which==="both"?"New Mexico":which==="lea-eddy"?"Lea + Eddy":which+" County"),async()=>{await loadData();return Object.keys(data.wells).filter(a=>pre.includes(a.slice(0,5)));});}
 function selectOperator(name){return openGroup("operator",name,"Operator "+name,async()=>{await loadData();return Object.keys(data.wells).filter(a=>opName(a)===name);});}
 function leaseLabel(id){const L=ext?.leases?.[id];if(!L)return "Lease "+id;return (L.kind==="state"?"State lease (SLO) ":"BLM lease ")+L.nr+(L.lessee?" — "+L.lessee+(L.lesseeRecorded&&L.lesseeRecorded!==L.lessee?" (recorded as "+L.lesseeRecorded+")":""):"");}
 /* synchronous summary for the click panel (after loadData) */
 async function summaryFor(kind,id,owner){
  await loadData();
  let apis;
  if(kind==="sections"||kind==="townships")apis=await wellsIn(kind,id);
  else if(kind==="lease")apis=extApis(e=>e.l===id);else if(kind==="agreement")apis=extApis(e=>e.a===id);else return null;
  const prefs=preferences(owner),{horizon,opFilter,fmFilter}=prefs;
  apis=applyFilter(apis,prefs);const res=rollupFull(apis,data.wells,ext.wells,params);
  return {res,horizon,filter:opFilter,fmFilter:fmFilter?fmLabel(prefs):null,label:kind==="lease"?leaseLabel(id):kind==="agreement"?"Agreement "+id:(kind==="sections"?"Section ":"Township ")+id};
 }
 /* ---- county panel: statewide, Lea + Eddy or one county ---- */
 const det=el(countyHost,"details",null,{id:"autofitCountyDetails"});
 const dsum=el(det,"summary","County auto-fit EUR roll-up · New Mexico GO-TECH data");makeFloating(det,dsum);
 const cctl=el(det,"div",null,{className:"autofit-controls af-controls"});
 const ctog=el(el(cctl,"label","County "),"select",null,{id:"autofitCountyToggle"});
 for(const [v,t] of [["both","All counties"],["lea-eddy","Lea + Eddy (both)"],...NMCountyNames.map(n=>[n,n])])ctog.add(new Option(t,v));
 horizonSelect(cctl,"autofitCountyHorizon");
 const crun=el(cctl,"button","Compute county totals",{id:"autofitCountyRun",type:"button"});
 const cplot=el(cctl,"button","Open county DCA plot",{id:"autofitCountyPlot",type:"button"});
 const cout=el(det,"div",null,{id:"autofitCountyResult"});cout.setAttribute("role","status");
 if(saved.county==="lea-eddy"||NMCountyNames.includes(saved.county))ctog.value=saved.county;
 caveat(det);let countyOn=false;
 function renderCounty(){
  if(!countyOn||!data)return;cout.replaceChildren();filterNote(cout);
  const which=ctog.value,list=countyGroup(which);
  const byCounty=new Map(list.map(c=>[c,[]]));
  for(const api of Object.keys(data.wells))byCounty.get(NMApiCounties[api.slice(0,5)])?.push(api);
  formationControl(cout,preferences(),[...byCounty.values()].flat());
  for(const c of list){
   const apis=applyFilter(byCounty.get(c));
   if(!apis.length){el(cout,"p",c+" County · CHECK · No matching archive APIs. Production unverified.");continue;}
   const res=rollupFull(apis,data.wells,ext.wells,params);
   const h=el(cout,"h4",c+" County");h.dataset.county=c;
   const tb=casesTable(cout,res);tb.dataset.county=c;
  }
  countyHost.dataset.state="done";countyHost.dataset.county=which;
  el(cout,"p","The Recovery Explorer method uses the GO-TECH archive for 16 counties. The separate Recovery crosswalk covers Lea and Eddy only. Anchor at the end of "+data.meta.anchor+"; screening window "+data.meta.window.join(" – ")+". Wells = every API in the packaged GO-TECH county archive. Totals include supported wells only.",{className:"autofit-note"});
 }
 crun.onclick=()=>{cout.replaceChildren(el(null,"p","Loading per-well auto-fit results for every packaged well…"));loadData().then(()=>{countyOn=true;renderCounty();}).catch(e=>cout.replaceChildren(el(null,"p","Roll-up unavailable: "+String(e?.message??e))));};
 ctog.onchange=()=>{store.save("autofit",{county:ctog.value});renderCounty();if(group?.kind==="county")selectCounty(ctog.value);};
 cplot.onclick=()=>selectCounty(ctog.value);
 listeners.add(renderCounty);
 /* ---- operator ranking + filter (Amendment 5) ---- */
 const odet=el(countyHost,"details",null,{id:"autofitOperatorDetails"});
 const osum=el(odet,"summary","Operator EUR ranking & filter — highest to lowest");makeFloating(odet,osum);
 const octl=el(odet,"div",null,{className:"af-controls"});
 caseSelect(octl,"autofitRankCase");horizonSelect(octl,"autofitRankHorizon");
 const ostream=el(el(octl,"label","Rank by "),"select",null,{id:"autofitRankStream"});ostream.add(new Option("Oil","oil"));ostream.add(new Option("Gas","gas"));
 const orun=el(octl,"button","Rank operators",{id:"autofitRankRun",type:"button"});
 const ostat=el(odet,"div");const olist=el(odet,"div",null,{className:"af-oprank",id:"autofitOperatorList"});
 let opRows=null,rankOn=false,opRowsFm=null;
 function computeOps(){
  const groups=new Map();opRowsFm=fmLabel();
  for(const api of applyFm(Object.keys(data.wells))){const n=opName(api);if(!groups.has(n))groups.set(n,[]);groups.get(n).push(api);}
  opRows=[...groups].map(([name,apis])=>({name,apis,res:rollupFull(apis,data.wells,ext.wells,params)}));
 }
 const caseVal=(res,ph)=>{const r=res[ph];return r.supported?r[rankCase][horizon]:-1;};
 function renderOps(){
  if(!rankOn||!opRows)return;
  if(opRowsFm!==fmLabel())computeOps();
  const ph=ostream.value;
  const rows=[...opRows].sort((a,b)=>(caseVal(b.res,ph)-caseVal(a.res,ph))||a.name.localeCompare(b.name));
  olist.replaceChildren();ostat.replaceChildren();filterNote(ostat);formationControl(ostat);
  el(ostat,"p","Ranked by "+CASES.find(c=>c[0]===rankCase)[1]+" · "+(ph==="oil"?"oil":"gas")+" · "+"EUR-"+horizon+(fmFilter?" · formation filter "+fmLabel():"")+". Click an operator to filter every auto-fit view to its wells; click again or Remove filter to clear. "+nf(rows.length)+" operator groups (incl. “Operator not recorded” when present).",{className:"autofit-note"});
  const tb=el(olist,"table");const hr=el(el(tb,"thead"),"tr");
  for(const h of ["#","Operator","Supported / wells ("+ph+")","Minimum P90","As-fit"])el(hr,"th",h);
  const body=el(tb,"tbody");
  rows.forEach((o,i)=>{const r=o.res[ph],tr=el(body,"tr");tr.dataset.op=o.name;tr.dataset.rank=String(i+1);if(o.name===opFilter)tr.className="on";
   tr.dataset.values=JSON.stringify({min:r.supported?r.min[horizon]:null,asfit:r.supported?r.asfit[horizon]:null,supported:r.supported,wells:r.wells,nB:r.nB});
   el(tr,"td",String(i+1));el(tr,"td",o.name);el(tr,"td",nf(r.supported)+" / "+nf(r.wells));
   el(tr,"td",r.supported?nf(r.min[horizon]):"unknown");el(tr,"td",r.supported?nf(r.asfit[horizon]):"unknown");
   tr.onclick=()=>setFilter(o.name===opFilter?null:o.name);});
  odet.dataset.state="done";
 }
 orun.onclick=()=>{ostat.replaceChildren(el(null,"p","Ranking every packaged well by operator…"));
  loadData().then(()=>{if(!opRows)computeOps();rankOn=true;renderOps();}).catch(e=>ostat.replaceChildren(el(null,"p","Ranking unavailable: "+String(e?.message??e))));};
 if(saved.stream==="gas")ostream.value="gas";
 ostream.onchange=()=>{store.save("autofit",{stream:ostream.value});renderOps();};listeners.add(renderOps);
 function setFilter(name){opFilter=name||null;document.body.dataset.autofitOperator=opFilter||"";changed();}
 function setFm(list){const arr=list||[];const s=arr.filter(validFormation);const ivs=arr.filter(g=>root.NMIntervals?.choices?.some(([key])=>key===g));fmFilter=s.length?new Set(s):null;ivFilter=ivs.length?new Set(ivs):null;const all=[...(fmFilter||[]),...(ivFilter||[])];document.body.dataset.autofitFormation=all.join("|");changed();}
 // follow the map's Formation selection (single or multi-select GO-TECH groups and/or Recovery intervals).
 const mapFm=document.getElementById("formation");
 const fromMap=()=>{const sel=root.NMFormationSelection?.get?.();if(Array.isArray(sel)){setFm(sel.length?sel:null);return;}const v=mapFm?.value;if(v==="All")setFm(null);else if(validFormation(v)||String(v).startsWith("interval:"))setFm([v]);};
 if(mapFm){mapFm.addEventListener("change",fromMap);mapFm.addEventListener("gridformation",fromMap);}
 if(Array.isArray(saved.formations))setFm(saved.formations);
 else if(mapFm)fromMap();
 return Object.freeze({selectWell,openWellPlot,selectCell,selectLease,selectAgreement,selectCounty,selectOperator,clear,loadData,summaryFor,setFilter,setFormationFilter:setFm,
  filter:()=>opFilter,formationFilter:()=>fmFilter?[...fmFilter]:null,horizon:owner=>preferences(owner).horizon,setHorizon:h=>{horizon=h;changed();},leaseLabel,
  state:()=>({pane:!pane.hidden,group:group&&{kind:group.kind,id:group.id,label:group.label},filter:opFilter,formationFilter:fmFilter?[...fmFilter]:null,horizon,rankCase}),
  _internals:{rollupFull,wellCases,groupPlot,opName,fmOf,volumetric,volumetricPct,data:()=>data,ext:()=>ext,params:()=>params,opRows:()=>opRows}});
}
root.NMAutofitEUR=Object.freeze({seriesFromHistory,fitPhase,fitWell,remaining,rollup,rollupFull,wellCases,groupPlot,hypFit,hypCum,hypRemaining,hypRate,bfactorTest,volumetric,volumetricPct,groupOf,makeFloating,mount,
 constants:Object.freeze({WINDOW,NMIN,R2MIN,DEMIN,DEMAX,HORIZONS,DMIN}),CAVEAT,BF_FAIL});
})(globalThis);
