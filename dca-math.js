/* Lea/Eddy DCA math only. No provider calls, no UI/storage, no inferred frac evidence. */
(function(global){
"use strict";
const YEAR_DAYS=365.2425,DAY_MS=86400000,YEAR_MS=YEAR_DAYS*DAY_MS;
const EPS=1e-9, ORDINARY="arps", MODIFIED="modified_arps";
const VERSION="1.1.4";
const RULES=Object.freeze({
 unitsByPhase:Object.freeze({oil:"bbl",gas:"Mcf"}),
 annualNominalTimeBasis:"365.2425 days per model year; one inverse model year",
 minTrainingMonths:12, maxTrainingMonths:360,minHoldoutMonths:3,maxHoldoutMonths:24,maxAdjacentRateFactor:2,
 ordinaryLimits:Object.freeze({minNominalDecline:1e-4,maxNominalDecline:8,minB:0,maxB:1}),
 modifiedLimits:Object.freeze({minTerminalDecline:0.005,maxTerminalDecline:1,maxNominalDecline:8,minB:0.025,maxB:2}),
 qualityLimits:Object.freeze({minimumTrainR2:0.50,maximumHoldoutMAPE:0.35,maximumHoldoutRMSEvsPersistence:1,minimumNetTrainMedianDecline:0.02}),
 maxForecastYears:50
});
function isNum(x){return typeof x==="number"&&Number.isFinite(x);}
function mIndex(s){const m=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(s??"");return m&&+m[1]>=1900&&+m[1]<=2200?+m[1]*12+(+m[2]-1):null;}
function monthText(n){return String(Math.floor(n/12))+"-"+String(n%12+1).padStart(2,"0");}
function monthMS(i){return Date.UTC(Math.floor(i/12),i%12,1);}
function monthDays(i){return (monthMS(i+1)-monthMS(i))/DAY_MS;}
function dateMS(s){const m=/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(s??"");if(!m||+m[1]<1900||+m[1]>2250)return null;const v=Date.UTC(+m[1],+m[2]-1,+m[3]);return new Date(v).getUTCDate()===+m[3]?v:null;}
function dateISO(ms){return new Date(ms).toISOString();}
function dateText(ms){return dateISO(ms).slice(0,10);}
function asFailure(code,message,extra={}){return {ok:false,status:"withheld",code,reason:message,...extra};}
function modelKnown(x){return x===ORDINARY||x===MODIFIED;}
function modelParams(p){
 if(!p||!modelKnown(p.model)||!isNum(p.qi)||p.qi<=0||!isNum(p.nominalDecline)||p.nominalDecline<=0||!isNum(p.b)||p.b<0)return false;
 if(p.model===ORDINARY)return p.b<=1+EPS&&(p.terminalDecline===null||p.terminalDecline===undefined);
 return p.b>0&&p.b<=2+EPS&&isNum(p.terminalDecline)&&p.terminalDecline>0&&p.nominalDecline>=p.terminalDecline;
}
function transitionYears(p){
 if(!modelParams(p))return NaN;
 if(p.model===ORDINARY)return Infinity;
 return Math.max(0,(1/p.terminalDecline-1/p.nominalDecline)/p.b);
}
function hyperRate(p,t){
 return p.b<1e-8?p.qi*Math.exp(-p.nominalDecline*t):p.qi*Math.exp(-Math.log1p(p.b*p.nominalDecline*t)/p.b);
}
// Integral in rate-model-years, multiplied by YEAR_DAYS by the public API.
// Antiderivative is analytic except numerically interchangeable b→0 and b→1 limits.
function hyperIntegral(p,t){
 if(t===0)return 0;
 const D=p.nominalDecline;
 if(p.b<1e-8)return -p.qi*Math.expm1(-D*t)/D;
 if(Math.abs(p.b-1)<1e-8)return p.qi*Math.log1p(D*t)/D;
 return p.qi*Math.expm1((1-1/p.b)*Math.log1p(p.b*D*t))/((p.b-1)*D);
}
function rawRate(p,t){
 if(p.model===ORDINARY)return hyperRate(p,t);
 const cross=(1/p.terminalDecline-1/p.nominalDecline)/p.b;
 return t<=cross?hyperRate(p,t):hyperRate(p,cross)*Math.exp(-p.terminalDecline*(t-cross));
}
function rawIntegral(p,t){
 if(p.model===ORDINARY)return hyperIntegral(p,t);
 const cross=(1/p.terminalDecline-1/p.nominalDecline)/p.b;
 return t<=cross?hyperIntegral(p,t):hyperIntegral(p,cross)-hyperRate(p,cross)*Math.expm1(-p.terminalDecline*(t-cross))/p.terminalDecline;
}
function rate(p,t){return modelParams(p)&&isNum(t)&&t>=0?rawRate(p,t):NaN;}
function cumulative(p,t){return modelParams(p)&&isNum(t)&&t>=0?rawIntegral(p,t)*YEAR_DAYS:NaN;}
function intervalVolume(p,a,b){
 if(!modelParams(p)||!isNum(a)||!isNum(b)||a<0||b<a)return NaN;
 if(a===b)return 0;
 // Shift initial conditions to a exact hyperbolic step; this avoids subtracting close large cumulative figures.
 if(p.model===ORDINARY)return YEAR_DAYS*hyperIntegral({qi:rawRate(p,a),nominalDecline:p.nominalDecline/(1+p.b*p.nominalDecline*a),b:p.b},b-a);
 const switchAt=transitionYears(p);
 if(a>=switchAt)return YEAR_DAYS*hyperIntegral({qi:rawRate(p,a),nominalDecline:p.terminalDecline,b:0},b-a);
 const mid=Math.min(b,switchAt);
 const pre=YEAR_DAYS*hyperIntegral({qi:rawRate(p,a),nominalDecline:p.nominalDecline/(1+p.b*p.nominalDecline*a),b:p.b},mid-a);
 return b===mid?pre:pre+YEAR_DAYS*hyperIntegral({qi:rawRate(p,mid),nominalDecline:p.terminalDecline,b:0},b-mid);
}
function nominalDeclineAt(p,t){
 if(!modelParams(p)||!isNum(t)||t<0)return NaN;
 if(p.model===MODIFIED&&t>=transitionYears(p))return p.terminalDecline;
 return p.nominalDecline/(1+p.b*p.nominalDecline*t);
}
function yearNominalFromEffective(x){return isNum(x)&&x>=0&&x<1?-Math.log1p(-x):NaN;}
function effectiveFromYearNominal(x){return isNum(x)&&x>=0?-Math.expm1(-x):NaN;}
const average=x=>x.reduce((s,v)=>s+v,0)/x.length;
const med3=x=>x.slice().sort((a,b)=>a-b)[1];
function diagnostics(observed,preds,baseline=null){
 const n=observed.length,mean=average(observed);let sse=0,sst=0,sa=0,sp=0,sb=0,sl=0,s0=0;
 for(let i=0;i<n;i++){
  const actual=observed[i],p=preds[i],e=p-actual;
  sse+=e*e;sst+=(actual-mean)**2;sa+=Math.abs(e);sp+=Math.abs(e)/actual;sb+=e;sl+=Math.log(p/actual)**2;
  if(baseline!==null)s0+=(baseline-actual)**2;
 }
 const rmse=Math.sqrt(sse/n), benchmark=baseline===null?null:Math.sqrt(s0/n);
 return {n,rmse,mae:sa/n,mape:sp/n,bias:sb/n,rmsle:Math.sqrt(sl/n),r2:sst>0?1-sse/sst:null,
  persistenceRate:baseline,persistenceRMSE:benchmark,rmseRatioToPersistence:benchmark>0?rmse/benchmark:null};
}
const poolCaution=p=>typeof p==="string"&&(!p.trim()||/^(?:none|unknown|n\/a|unassigned)$/i.test(p.trim())||/do\s+not\s+use|use\s+poolid/i.test(p));
const recordKey=p=>{
 const declared=p.identity??p.streamKey??p.sourceIdentity;
 if(typeof declared==="string"&&declared.trim())return declared;
 return typeof p.pool==="string"&&p.pool.trim()&&typeof p.operator==="string"&&p.operator.trim()?JSON.stringify([p.pool,p.operator]):null;
};
function readRecords(input,lo,hi,unit){
 const rows=input,dict=new Map();
 if(!Array.isArray(rows)||rows.length>1200)return asFailure("INVALID_RECORDS","Records must be an array with at most 1,200 monthly entries.");
 for(const r of rows){
  const k=mIndex(r?.month);if(k===null)return asFailure("INVALID_MONTH_LABEL","A supplied record has no exact YYYY-MM source month.");
  if(k<lo||k>hi)continue;
  if(dict.has(k))return asFailure("DUPLICATE_MONTH","More than one source record for selected month "+monthText(k)+". Do not sum or choose a duplicate automatically.",{month:monthText(k)});
  dict.set(k,r);
 }
 const origin=monthMS(lo), out=[]; let identity=undefined;
 for(let i=lo;i<=hi;i++){
  const month=monthText(i),r=dict.get(i),days=monthDays(i);
  if(!r)return asFailure("MISSING_MONTH","No source row for "+month+" inside the chosen continuous train/holdout. Do not fill gaps or splice regimes.",{month});
  if(r.usable===false||r.intervalVerified!==true||r.identityVerified!==true||typeof r.sourceRef!=="string"||!r.sourceRef.trim()||poolCaution(r.pool))
   return asFailure("UNVERIFIED_MONTH","Interval or stream not verified for "+month+". Preserve the raw row but select a supported interval.",{month});
  const id=recordKey(r);
  if(id===null)return asFailure("STREAM_IDENTITY_REQUIRED","A verified, exact pool/operator stream key is required for "+month+".",{month});
  if(identity===undefined)identity=id;
  if(identity!==id)return asFailure("STREAM_CHANGED","The selected window contains different source stream identities.",{month});
  if(r.volumeUnit!==unit)return asFailure("UNIT_MISMATCH","The selected phase requires "+unit+". Do not infer or convert source-native units.",{month});
  if(!Number.isSafeInteger(r.producingDays)||r.producingDays!==days)return asFailure("INCOMPLETE_PRODUCING_DAYS","Reported producing days in "+month+" do not cover its entire calendar month. No downtime placement or short-month rate substitution.",{month,expectedDays:days});
  if(!isNum(r.volume)||r.volume<=0||r.volume>1e12)return asFailure("INVALID_OR_NONPOSITIVE_VOLUME","The selected continuous phase window contains missing, zero or invalid volume in "+month+". No interpolation or fabricated zero.",{month});
  const startMS=monthMS(i),endMS=monthMS(i+1);
  const prev=out.at(-1),observedRate=r.volume/days;
  if(prev&&Math.max(prev.rate/observedRate,observedRate/prev.rate)>RULES.maxAdjacentRateFactor)
   return asFailure("ADJACENT_RATE_DISCONTINUITY","A greater-than-twofold adjacent-month phase rate jump/drop between "+prev.month+" and "+month+" needs investigation. Do not fit across a detected discontinuity or infer a physical flow regime.",{month,priorMonth:prev.month,observedRate,priorRate:prev.rate});
  out.push({month,date:dateText(startMS),startDate:dateText(startMS),endDateExclusive:dateText(endMS),volume:r.volume,producingDays:r.producingDays,volumeUnit:unit,
   rate:r.volume/days,sourceRef:r.sourceRef,streamKey:id,a:(startMS-origin)/YEAR_MS,z:(endMS-origin)/YEAR_MS,days});
 }
 return {ok:true,rows:out,identity};
}
function optimize(train,model,terminal){
 const limits=model===ORDINARY?RULES.ordinaryLimits:RULES.modifiedLimits, loD=model===ORDINARY?limits.minNominalDecline:terminal,hiD=limits.maxNominalDecline;
 const lo=Math.log(loD),hi=Math.log(hiD),loB=limits.minB,hiB=limits.maxB,evaluated=[],target=train.map(r=>Math.log(r.rate));let best=null;
 function trial(b,x){
  b=Math.max(loB,Math.min(hiB,b));x=Math.max(lo,Math.min(hi,x));const D=Math.max(loD,Math.exp(x)), p={model,qi:1,b,nominalDecline:D,terminalDecline:terminal};
  const basis=train.map(a=>intervalVolume(p,a.a,a.z)/a.days);
  if(basis.some(x=>!(x>0)||!isNum(x)))return {obj:Infinity};
  const rs=basis.map((q,j)=>target[j]-Math.log(q)),lnQi=average(rs),qi=Math.exp(lnQi);
  if(!isNum(qi)||!(qi>0)||qi>1e12)return {obj:Infinity};
  const obj=average(rs.map(r=>(r-lnQi)**2)), item={b,x,obj,params:{...p,qi}};
  evaluated.push(item);
  if(!best||obj<best.obj-1e-19||(Math.abs(obj-best.obj)<=1e-19&&b<best.b)){best=item;}
  return item;
 }
 function golden(left,right,fun,iters){
  const k=(Math.sqrt(5)-1)/2;
  let a=left,b=right,c=b-k*(b-a),d=a+k*(b-a),u=fun(c),v=fun(d),w=u.obj<v.obj?u:v;
  for(let n=0;n<iters;n++){
   if(u.obj<v.obj){b=d;d=c;v=u;c=b-k*(b-a);u=fun(c);}
   else{a=c;c=d;u=v;d=a+k*(b-a);v=fun(d);}
   if(u.obj<w.obj)w=u;if(v.obj<w.obj)w=v;
  }
  return w;
 }
 // Profile log decline at each b using a coarse global bracket followed by a bounded local refinement.
 function profile(B){
  const n=16,g=[];
  for(let i=0;i<=n;i++)g.push(trial(B,lo+(hi-lo)*i/n));
  let k=0;for(let i=1;i<=n;i++)if(g[i].obj<g[k].obj)k=i;
  const a=lo+(hi-lo)*Math.max(0,k-1)/n,z=lo+(hi-lo)*Math.min(n,k+1)/n;
  const q=golden(a,z,x=>trial(B,x),35);
  return q.obj<g[k].obj?q:g[k];
 }
 const n=20,g=[];
 for(let i=0;i<=n;i++)g.push(profile(loB+(hiB-loB)*i/n));
 let k=0;for(let i=1;i<=n;i++)if(g[i].obj<g[k].obj)k=i;
 golden(loB+(hiB-loB)*Math.max(0,k-1)/n,loB+(hiB-loB)*Math.min(n,k+1)/n,profile,32);
 if(!best)return null;
 const nearThreshold=Math.sqrt(best.obj)+Math.log1p(.01), near=evaluated.filter(a=>Math.sqrt(a.obj)<=nearThreshold);
 const transition=model===MODIFIED?near.map(a=>transitionYears(a.params)):null;
 return {params:best.params, objective:Math.sqrt(best.obj),candidates:evaluated.length,nearCount:near.length,
  bounds:{nominalDecline:[loD,hiD],b:[loB,hiB]},
  transitionSensitivityYears:transition&&[Math.min(...transition),Math.max(...transition)]};
}
function fit(options={}){
 const {phase,model=ORDINARY,records,fitStart,fitEnd,holdoutMonths=3,fracEvidence=null,terminalDecline=null,fitNotBefore=null}=options;
 const unit=phase==="oil"||phase==="gas"?RULES.unitsByPhase[phase]:null;
 if(!unit)return asFailure("UNSUPPORTED_PHASE","Select oil (bbl) or gas (Mcf).");
 if(!modelKnown(model))return asFailure("UNSUPPORTED_MODEL","Use ordinary Arps or documented-frac modified Arps.");
 if(model===MODIFIED&&(fracEvidence?.documented!==true||typeof fracEvidence?.sourceRef!=="string"||!fracEvidence.sourceRef.trim()))
  return asFailure("FRAC_EVIDENCE_REQUIRED","Modified Arps is unavailable without explicitly documented hydraulic-fracture treatment and a source locator. Orientation and well name are not evidence.");
 if(model===ORDINARY&&terminalDecline!==null&&terminalDecline!==undefined)return asFailure("TERMINAL_NOT_APPLICABLE","Ordinary Arps has no terminal-decline switch; remove the terminal threshold.");
 if(model===MODIFIED&&(!isNum(terminalDecline)||terminalDecline<RULES.modifiedLimits.minTerminalDecline||terminalDecline>RULES.modifiedLimits.maxTerminalDecline))
  return asFailure("INVALID_TERMINAL_NOMINAL_DECLINE","Enter an explicit annual nominal terminal decline from 0.005 to 1.00 (decimal per model year); no default is inferred.");
 const lo=mIndex(fitStart),last=mIndex(fitEnd);
 if(lo===null||last===null||last<lo)return asFailure("INVALID_FIT_WINDOW","Select explicit inclusive training start/end months.");
 if(fitNotBefore!==null){
  const evidenceDate=dateMS(fitNotBefore?.date);
  if(evidenceDate===null||typeof fitNotBefore?.sourceRef!=="string"||!fitNotBefore.sourceRef.trim())
   return asFailure("FIT_BOUND_EVIDENCE_REQUIRED","An optional independently supported fit bound needs a real date and an evidence locator. The model never auto-populates a physical transition.");
  if(monthMS(lo)<evidenceDate)return asFailure("FIT_PRECEDES_SUPPORTED_BOUND","The first whole training month begins before the specified independently supported fit bound.");
 }
 const count=last-lo+1;
 if(count<RULES.minTrainingMonths||count>RULES.maxTrainingMonths)return asFailure("TRAIN_WINDOW_LENGTH","Use 12 to 360 contiguous training months.");
 if(!Number.isSafeInteger(holdoutMonths)||holdoutMonths<RULES.minHoldoutMonths||holdoutMonths>RULES.maxHoldoutMonths)
  return asFailure("HOLDOUT_WINDOW_LENGTH","Use 3 to 24 contiguous months immediately after training as a holdout.");
 const end=last+holdoutMonths, data=readRecords(records,lo,end,unit);
 if(!data.ok)return data;
 const sample=data.rows, tr=sample.slice(0,count),ho=sample.slice(count), initial=med3(tr.slice(0,3).map(r=>r.rate)), endTrain=med3(tr.slice(-3).map(r=>r.rate));
 const fall=1-endTrain/initial;
 if(!(fall>=RULES.qualityLimits.minimumNetTrainMedianDecline))return asFailure("NO_DECLINING_SEGMENT","Median of the last three training rates is not at least 2% below the first three. This is not an admitted declining segment.",{observed:sample,diagnostics:{netTrainMedianDecline:fall}});
 const op=optimize(tr,model,model===ORDINARY?null:terminalDecline);
 if(!op)return asFailure("FIT_FAILED","No finite positive fit was found inside the declared physical bounds.",{observed:sample});
 const params=op.params;
 const points=sample.map((r,i)=>{const volume=intervalVolume(params,r.a,r.z);return {...r,fittedRate:volume/r.days,fittedVolume:volume,segment:i<count?"training":"holdout"};});
 const training=diagnostics(tr.map(r=>r.rate),points.slice(0,count).map(r=>r.fittedRate));
 const validation=diagnostics(ho.map(r=>r.rate),points.slice(count).map(r=>r.fittedRate),average(tr.slice(-3).map(r=>r.rate)));
 const quality=[];
 if(training.r2===null||training.r2<RULES.qualityLimits.minimumTrainR2)quality.push("Training R² below 0.50.");
 if(validation.mape>RULES.qualityLimits.maximumHoldoutMAPE)quality.push("Holdout MAPE above 35%.");
 if(validation.rmseRatioToPersistence===null?validation.rmse>EPS:validation.rmseRatioToPersistence>RULES.qualityLimits.maximumHoldoutRMSEvsPersistence)
  quality.push("Held-out RMSE worse than fixed training-last-three persistence.");
 const origin=monthMS(lo),histEnd=monthMS(end+1), ts=transitionYears(params);
 const tsDate=Number.isFinite(ts)?dateISO(origin+ts*YEAR_MS):null;
 const sensitivity=op.transitionSensitivityYears?.map(t=>dateISO(origin+t*YEAR_MS))??null;
 return {ok:true,status:quality.length?"descriptive_only":"accepted",code:quality.length?"FIT_QUALITY_NOT_ADMITTED":"FIT_ACCEPTED",
  reason:quality.length?quality.join(" "):"Training and the selected non-fitted holdout met the stated screening metrics. No reserve or physical validity is established.",
  qualityFailures:quality,phase,unit,rateUnit:unit+"/day",model,modelVersion:VERSION,
  fracEvidence:model===MODIFIED?{documented:true,sourceRef:fracEvidence.sourceRef.trim()}:null,params,
  fitStart,fitEnd,originDate:dateText(origin),historyEnd:dateText(histEnd),historyEndExclusive:true,historyLastIncludedUtcDate:dateText(histEnd-DAY_MS),holdoutStart:monthText(last+1),holdoutEnd:monthText(end),
  physicalFlowRegime:"Undetermined by monthly production volume; physical transient-to-boundary-dominated timing is not estimated.",
  independentlySupportedFitBound:fitNotBefore?{date:fitNotBefore.date,sourceRef:fitNotBefore.sourceRef.trim(),role:"user-declared independently sourced fit lower bound, not a model inference"}:null,
  observed:sample,fitted:points,training:{...training,netMedianDecline:fall},validation,
  optimization:{objective:"equal-month RMS log residual of calendar-average rates; full-month integrated model volumes",trainRMSLE:op.objective,evaluated:op.candidates,limits:op.bounds,nearFitCandidates:op.nearCount},
  terminalTransitionDate:tsDate,terminalTransitionYears:Number.isFinite(ts)?ts:null,terminalSwitchRate:tsDate?rate(params,ts):null,
  earlyTerminationDate:tsDate, earlyTerminationMeaning:"Continuous hyperbolic-to-terminal-exponential regime switch; not an economic cutoff or requested stop.",
  transitionSensitivity:sensitivity?{earliestDate:sensitivity[0],latestDate:sensitivity[1],method:"Bounded shape samples within log(1.01) added training RMSLE, fixed user terminal threshold; sensitivity diagnostic, not a confidence interval."}:null,
  uncertainty:"Heldout errors describe this historical split only. Parameter/transition sensitivity is conditional on selected data, fixed threshold and model. Neither is a probability range or a reserve estimate."
 };
}
function crossing(p,cut){
 if(cut<=0)return Infinity;
 if(cut>=p.qi)return 0;
 if(p.model===MODIFIED){const t=transitionYears(p), q=rawRate(p,t);if(cut<=q)return t+Math.log(q/cut)/p.terminalDecline;}
 return p.b<1e-8?Math.log(p.qi/cut)/p.nominalDecline:Math.expm1(p.b*Math.log(p.qi/cut))/(p.b*p.nominalDecline);
}
// Calendar labels are a view of the elapsed-time integration, not the integration limits.
// Near an exact UTC midnight, remove only representational noise in the header/labels.
function describeUtcStop(rawMs,tolMs){
 const midnight=Math.round(rawMs/DAY_MS)*DAY_MS;
 const snapped=Math.abs(rawMs-midnight)<=tolMs;
 const labelMs=snapped?midnight:rawMs;
 const endAtMidnight=snapped||labelMs%DAY_MS===0;
 const finalDay=endAtMidnight?(labelMs-DAY_MS):Math.floor(labelMs/DAY_MS)*DAY_MS;
 return {labelMs,snappedToMidnight:snapped&&labelMs!==rawMs,lastDate:dateText(finalDay),partial:!endAtMidnight};
}
function forecast(options={}){
 const {fitResult:f,economicRate,stopDate}=options;
 if(!f?.ok||f.status!=="accepted"||!modelParams(f.params))return asFailure("FORECAST_NOT_ADMITTED","Forecast withheld: this fitted decline did not pass the stated holdout/fit quality screen.");
 const origin=dateMS(f.originDate),start=dateMS(f.historyEnd),endInput=dateMS(stopDate);
 if(origin===null||start===null||start<=origin||endInput===null||endInput<start)
  return asFailure("INVALID_FORECAST_STOP","Enter a real inclusive UTC stop date on or after the first unobserved day.");
 if(!isNum(economicRate)||economicRate<0)return asFailure("INVALID_ECONOMIC_RATE","Enter the nonnegative phase-specific economic rate threshold explicitly. Zero means no finite cutoff.");
 const userEnd=endInput+DAY_MS,userT=(userEnd-origin)/YEAR_MS,startT=(start-origin)/YEAR_MS;
 if(userT-startT>RULES.maxForecastYears)return asFailure("FORECAST_HORIZON_LIMIT","The chosen end date is over the supported 50-model-year horizon. Choose a shorter explicit date.");
 const p=f.params,switchT=transitionYears(p),startRate=rate(p,startT);
 const already=economicRate>0&&economicRate>=startRate;
 // One elapsed-time axis for every future cutoff. Never subtract absolute
 // crossing years or choose an inverse based on the displayed precision.
 const horizon=(userEnd-start)/YEAR_MS;
 const D=nominalDeclineAt(p,startT),b=startT>=switchT||p.b<1e-8?0:p.b;
 const toSwitch=Math.max(0,switchT-startT);
 const logAtSwitch=b&&Number.isFinite(toSwitch)?Math.log1p(b*D*toSwitch)/b:Infinity;
 const qSwitch=startRate*Math.exp(-logAtSwitch);
 let cutoffSpan=Infinity;
 if(already)cutoffSpan=0;
 else if(economicRate>0){
  const logRatio=Math.log1p((startRate-economicRate)/economicRate);
  if(!b)cutoffSpan=logRatio/D;
  else if(logRatio>=logAtSwitch)cutoffSpan=toSwitch+(logRatio-logAtSwitch)/p.terminalDecline;
  else cutoffSpan=Math.min(toSwitch,Math.expm1(b*logRatio)/(b*D));
  if(!(cutoffSpan>0))return asFailure("CUTOFF_PRECISION_LIMIT","Cutoff below start cannot be resolved at model precision.");
 }
 const duration=Math.min(horizon,cutoffSpan),endT=startT+duration;
 const coincidentToleranceYears=8*Number.EPSILON*Math.max(1,Math.abs(userT),Math.abs(startT));
 const countAsBoth=!already&&Math.abs(cutoffSpan-horizon)<=coincidentToleranceYears;
 const reason=already?"already_below_economic_rate":countAsBoth?"both":cutoffSpan<horizon?"economic_rate_cutoff":"user_stop_date";
 const rawStopMs=duration===horizon?userEnd:start+duration*YEAR_MS;
 // The absolute inverse is only for the historical crossing label of an already-met cutoff.
 const crossingMs=already?origin+crossing(p,economicRate)*YEAR_MS:start+cutoffSpan*YEAR_MS;
 // Integrate each emitted segment directly, splitting only at the empirical
 // decline switch. Retain time since forecast start even when absolute dates coincide.
 function segment(a,z){
  if(z<=a)return 0;
  const mid=b?Math.min(z,toSwitch):z;
  let v=0;
  if(a<mid){
   const qi=hyperRate({qi:startRate,b,nominalDecline:D},a);
   v=hyperIntegral({qi,b,nominalDecline:D/(1+b*D*a)},mid-a);
  }
  if(z>mid){
   const t0=Math.max(a,toSwitch);
   const qi=qSwitch*Math.exp(-p.terminalDecline*(t0-toSwitch));
   v+=hyperIntegral({qi,b:0,nominalDecline:p.terminalDecline},z-t0);
  }
  return v*YEAR_DAYS;
 }
 const labelToleranceMs=coincidentToleranceYears*YEAR_MS+2*Number.EPSILON*Math.max(1,Math.abs(origin),Math.abs(rawStopMs));
 const boundary=describeUtcStop(rawStopMs,labelToleranceMs);
 const cumulativeVolume=segment(0,duration);
 const hasForecastInterval=duration>0&&cumulativeVolume>0;
 // Clock labels and exact floating integration limits are both supplied. The fractional-ms value and the
 // model-time limit are kept; UTC ISO strings have millisecond precision and calendar snaps stay label-only.
 const endpointIso=dateISO(boundary.labelMs);
 // A positive elapsed interval can disappear when converted to an epoch or ISO milliseconds.
 // Keep the integral and endpoint times intact. Its first day is still partially included.
 const belowClockResolution=hasForecastInterval&&duration*YEAR_MS<1;
 // Subtract the label's integer elapsed milliseconds before adding any large epoch.
 // For ordinary spans retain the existing epoch-based boundary convention.
 const elapsedMs=duration*YEAR_MS;
 const labelElapsedMs=Date.parse(endpointIso)-start;
 const relativeClock=elapsedMs<1000;
 const offsetMs=relativeClock?elapsedMs-labelElapsedMs:rawStopMs-Date.parse(endpointIso);
 const offsetText="Signed offset from ISO label "+(offsetMs>0?"+":"")+offsetMs+" ms.";
 const precisionNote=belowClockResolution?
  "Positive interval under 1 ms from start. Elapsed time "+(duration*YEAR_MS).toExponential(8)+" ms. "+offsetText:
  relativeClock&&offsetMs!==0?offsetText:
  boundary.snappedToMidnight?"UTC midnight label rounded within tolerance. Computed offset from label "+offsetMs+" ms.":
  offsetMs!==0?"ISO label truncated to milliseconds. Computed end is "+Math.abs(offsetMs)+" ms "+(offsetMs>0?"after":"before")+" the displayed UTC instant.":null;
 const rateLimit=economicRate>0&&Math.abs(startRate-economicRate)<=32*Number.EPSILON*startRate?
  "Comparison uses binary64 start and cutoff rates. Within rounding uncertainty, the true sign and duration are unresolved. Positive spans use the represented rate difference.":null;
 const lastIncluded=belowClockResolution?dateText(start):boundary.lastDate;
 const points=[];
 if(hasForecastInterval){
  const at=[{ms:start,dt:0,t:startT,role:"forecast_start",terminal:switchT===startT}];
  for(let v=new Date(start),y=v.getUTCFullYear(),m=v.getUTCMonth()+1,ms=Date.UTC(y,m,1);ms<rawStopMs;ms=Date.UTC(y,++m,1)){
   const t=(ms-origin)/YEAR_MS;
   const dt=(ms-start)/YEAR_MS;
   if(dt<duration&&ms<boundary.labelMs)at.push({ms,dt,t,role:"forecast_sample",terminal:false});
  }
  const switchMs=origin+switchT*YEAR_MS;
  const terminalAtStop=Number.isFinite(switchT)&&Math.abs(switchT-endT)<=coincidentToleranceYears;
  if(switchT>startT&&!terminalAtStop&&switchT<endT){
   const dup=at.find(q=>Math.abs(q.ms-switchMs)<=labelToleranceMs);
   if(dup)dup.terminal=true;else at.push({ms:switchMs,dt:toSwitch,t:switchT,role:"terminal_transition",terminal:true});
  }
  at.push({ms:boundary.labelMs,dt:duration,t:endT,role:"exclusive_stop_boundary",terminal:terminalAtStop});
  at.sort((a,b)=>a.dt-b.dt);
  let previousDt=0;
  for(const a of at){
   const {ms,t:x,role,terminal}=a;
   const excl=role==="exclusive_stop_boundary";
   const total=excl?cumulativeVolume:segment(0,a.dt);
   const increment=segment(previousDt,a.dt);
   previousDt=a.dt;
   points.push({date:dateText(ms),dateTime:dateISO(ms),rate:excl&&cutoffSpan<=horizon?economicRate:rate(p,x),volume_since_previous:increment,volume_since_history_end:total,
    ...(excl?{boundaryPrecisionNote:precisionNote,startRatePrecisionNote:rateLimit,offsetFromIsoMilliseconds:offsetMs,elapsedSinceStartDays:duration*YEAR_DAYS,elapsedSinceStartMilliseconds:elapsedMs}:{}),
    branch:p.model===MODIFIED&&x>=switchT-1e-12?"terminal_exponential":p.b<1e-8?"exponential":"hyperbolic",elapsedModelYears:x,
    markerRole:role,isExclusiveStopBoundary:excl,isProductionDate:!excl,isObservedProduction:false,isTerminalTransition:terminal,
    intervalRecordMeaning:excl?"Exclusive mathematical stop: cumulative value summarizes volume before this boundary, not a produced day.":"Model scenario sample within included time, not observed production."});
  }
 }
 const thermal=Number.isFinite(switchT)&&hasForecastInterval&&switchT>=startT&&switchT<endT&&Math.abs(switchT-endT)>coincidentToleranceYears;
 return {ok:true,status:"scenario_only",dateBoundarySchema:1,phase:f.phase,unit:f.unit,rateUnit:f.rateUnit,historyEnd:f.historyEnd,forecastStartDate:f.historyEnd,model:p.model,
   stopReason:reason,hasForecastInterval,
   firstIncludedUtcDate:hasForecastInterval?dateText(start):null,lastIncludedUtcDate:hasForecastInterval?lastIncluded:null,
   includesPartialFinalUtcDay:hasForecastInterval?(belowClockResolution||boundary.partial):null,
   exclusiveStopBoundaryUtc:endpointIso,exclusiveStopExactEpochMilliseconds:rawStopMs,startBoundaryInclusiveUtc:dateISO(start),
   intervalDurationDays:duration*YEAR_DAYS,intervalDurationMilliseconds:elapsedMs,startRatePrecisionNote:rateLimit,
   boundaryLabelResolution:{precisionNote,isoElapsedMilliseconds:labelElapsedMs,offsetBasis:relativeClock?"elapsed minus ISO elapsed":"epoch minus ISO epoch",offsetFromIsoMilliseconds:offsetMs,elapsedTimeBasis:"start-relative binary64",positiveSpanBelowClockResolution:belowClockResolution,isoPrecision:"millisecond",midnightLabelSnapped:boundary.snappedToMidnight,midnightLabelToleranceMs:labelToleranceMs,simultaneousReasonToleranceMs:coincidentToleranceYears*YEAR_MS,integrationUnaffected:true},
   zeroVolumeReason:hasForecastInterval?null:already?"Economic rate is at or above the modeled start rate; no modeled day included.":"No positive interval volume at representable precision; no modeled day shown.",
   stopDate:dateText(boundary.labelMs),stopDateTime:endpointIso,
   legacyStopFieldsMeaning:"stopDate/stopDateTime are technical aliases of the exclusive stop boundary, not included production dates.",
   userRequestedStopDate:stopDate,userStopExclusive:dateISO(userEnd),userStopConvention:"Inclusive calendar input; projection integrates through midnight UTC at end of that date unless economically truncated.",
   economicRate,economicRateCrossingDate:economicRate>0&&economicRate<=p.qi&&Math.abs(crossingMs)<=8.64e15?dateISO(describeUtcStop(crossingMs,labelToleranceMs).labelMs):null,startRate,
   terminalTransitionDate:f.terminalTransitionDate,earlyTerminationDate:f.terminalTransitionDate,terminalTransitionInForecast:thermal,
   terminalTransitionAtExclusiveStop:Number.isFinite(switchT)&&hasForecastInterval&&Math.abs(switchT-endT)<=coincidentToleranceYears,
   transitionSensitivity:f.transitionSensitivity,cumulativeVolume,points,
   physicalFlowRegime:f.physicalFlowRegime??"Undetermined by monthly production volume.",
   interpretation:"Model-only conditional volume on a half-open UTC interval from first unobserved day to earliest cutoff/date; stop-boundary point is not included production. Excludes history. Not reserves, EUR, prices or an economic finding."};
}
const API=Object.freeze({version:VERSION,rules:RULES,fit,forecast,rate,cumulative,intervalVolume,nominalDeclineAt,transitionYears,yearNominalFromEffective,effectiveFromYearNominal});
if(typeof module==="object"&&module.exports)module.exports=API;
global.NMDCAMath=API;
})(typeof window==="object"?window:globalThis);
