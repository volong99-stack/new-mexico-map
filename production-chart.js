/* Shared history view. Charts receive observations and any fitted volumes by value.
   View actions never call an optimizer or a forecast.

   CC chart panel (2026-12-21). Everything below is view state: no volume, bin or fit is changed.
    - windowBar(): From / To year fields, slider with a hover readout, Full range, Fit window. One control for every DCA plot:
      this chart and the lease / agreement / section / township / county / well pane (autofit-eur-v2.js) both use it.
    - "Cumulative" switch: NMVolume.cumulative over exactly the months in the window, one running sum per monthly series shown.
    - Legacy bins (before 1993): a bin is not a month. Each is drawn flat across the span it covers and never sets the
      vertical scale while monthly data is in view. A bin taller than the scale is a shaded band carrying its value.
    - The panel floats when dragged by its header, above every other panel, and stays inside the window. */
(()=>{
"use strict";
const node=(p,t,cls,text)=>{
 const e=document.createElement(t);if(cls)e.className=cls;
 if(text!=null)e.textContent=text;p.append(e);return e;
};
const btn=(p,cls,t,fn)=>{const e=node(p,"button",cls,t);e.type="button";e.onclick=fn;return e;};
const num=x=>x.toLocaleString("en-US",{maximumFractionDigits:3});
const compact=v=>Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:2}).format(v);
const isPositive=v=>Number.isFinite(v)&&v>0;
const MONTHLY_FROM="1993-01"; // the archive has no verified monthly bins before this
const NAMES=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const monthName=m=>NAMES[Number(m.slice(5))-1]+" "+m.slice(0,4);
// Align by calendar month only. Keep independent source values and explicit
// nulls throughout, including months absent from every supplied series.
function areaAxis(fixed,history,legacy){
 const dates=new Map();
 for(const [key,source] of [["fixed",fixed],["history",history],["old",legacy]]){
   for(const r of source){
     if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month))continue;
     const t=Number(r.month.slice(0,4))*12+Number(r.month.slice(5))-1;
     let x=dates.get(t);
     if(!x){x={month:r.month};dates.set(t,x);}
     // A repeated source month has no unique value.
     x[key]=key in x?null:r;
   }
 }
 if(!dates.size)return [];
 const first=Math.min(...dates.keys()),last=Math.max(...dates.keys());
 return Array.from({length:last-first+1},(_,i)=>{
   const t=first+i,month=Math.floor(t/12)+"-"+String(t%12+1).padStart(2,"0");
   return dates.get(t)||{month};
 });
}

/* ---- window controls ----
   months: every month on the axis, in order. fit: {start,len} or null. info(start,len): readout lines about the window.
   onChange(start,len) runs for every change, whichever control made it; all controls are then set from that one window. */
function windowBar(host,{months,fit=null,start=0,len=months.length,info=()=>[],onChange}){
 const n=months.length,sizes=[3,6,12,24,36,60,120];
 if(fit&&!sizes.includes(fit.len))sizes.push(fit.len);
 const root=node(host,"div","hc-tools");
 const years=node(root,"div","hc-years");
 const year=(cls,text)=>{
   const l=node(years,"label","",text),x=node(l,"input",cls);
   x.type="number";x.step=1;x.min=months[0].slice(0,4);x.max=months[n-1].slice(0,4);x.inputMode="numeric";
   x.setAttribute("aria-label",text);return x;
 };
 const from=year("hc-from","From year"),to=year("hc-to","To year");
 const sl=node(years,"label","","Show"),span=node(sl,"select","hc-span");span.setAttribute("aria-label","Visible months");
 const msg=node(root,"div","hc-msg");msg.setAttribute("role","alert");msg.hidden=true;
 const nav=node(root,"div","hc-nav");
 const prev=btn(nav,"hc-prev","‹",()=>set(start-1,len));prev.setAttribute("aria-label","Earlier month");
 const track=node(nav,"div","hc-track"); // a disabled slider sends no pointer events; its track still does
 const slider=node(track,"input","hc-scroll");slider.type="range";slider.min=0;slider.step=1;
 slider.setAttribute("aria-label","Scroll through months");
 const tip=node(track,"div","hc-tip");tip.setAttribute("role","tooltip");tip.hidden=true;
 const next=btn(nav,"hc-next","›",()=>set(start+1,len));next.setAttribute("aria-label","Later month");
 const ranges=node(root,"div","hc-ranges");
 const reset=btn(ranges,"hc-reset","Full range",()=>set(0,n));
 const fitButton=fit?btn(ranges,"hc-fit","Fit window",()=>set(fit.start,fit.len)):null;
 if(fitButton)fitButton.title=months[fit.start]+" – "+months[fit.start+fit.len-1];
 const problem=t=>{msg.hidden=!t;msg.textContent=t||"";for(const x of [from,to])x.setAttribute("aria-invalid",String(!!t));};
 function readout(){
   const lines=[monthName(months[start])+" – "+monthName(months[start+len-1])+" · "+num(len)+(len===1?" month":" months"),...info(start,len)];
   tip.replaceChildren();for(const [i,t] of lines.entries())node(tip,i?"div":"strong","",t);
   const w=track.clientWidth,half=tip.offsetWidth/2; // centred on the slider position, never past the slider's own ends
   tip.style.left=Math.max(Math.min(half,w/2),Math.min(Math.max(w-half,w/2),n===len?w/2:w*start/(n-len)))+"px";
 }
 function sync(typing){
   if(typing!==from)from.value=months[start].slice(0,4);
   if(typing!==to)to.value=months[start+len-1].slice(0,4);
   const listed=[...sizes].sort((a,b)=>a-b).filter(x=>x<n);
   span.replaceChildren(new Option("Full range",String(n)),...listed.map(x=>new Option(x+" months",String(x))));
   if(len!==n&&!listed.includes(len))span.add(new Option(num(len)+" months (typed)",String(len)));
   span.value=String(len);
   slider.max=String(n-len);slider.value=String(start);slider.setAttribute("aria-valuetext",months[start]+" – "+months[start+len-1]);
   slider.disabled=n===len;prev.disabled=start===0;next.disabled=start+len>=n;reset.disabled=n===len;
   if(fitButton)fitButton.disabled=start===fit.start&&len===fit.len;
   if(!tip.hidden)readout();
 }
 function set(s,l,typing){
   len=Math.max(1,Math.min(n,l));start=Math.max(0,Math.min(n-len,s));
   problem("");sync(typing);onChange(start,len);
 }
 // The two years are the window: January of From through December of To, cut to the months that exist.
 function typed(field,commit){
   if(!/^\d{4}$/.test(from.value)||!/^\d{4}$/.test(to.value)){if(commit){problem("");sync();}return;}
   const a=from.value,b=to.value,lo=months[0].slice(0,4),hi=months[n-1].slice(0,4);
   if(a>b)return problem("From year is after To year. The window has not changed.");
   if(b<lo||a>hi)return problem("Data covers "+lo+"–"+hi+". The window has not changed.");
   const s=months.findIndex(m=>m>=a+"-01"),e=months.findLastIndex(m=>m<=b+"-12");
   set(s,e-s+1,commit?null:field);
 }
 for(const x of [from,to]){
   x.oninput=()=>typed(x,false);x.onchange=()=>typed(x,true);
   x.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();typed(x,true);}};
 }
 span.onchange=()=>{const l=Number(span.value);set(n===len?n-l:start,l);};
 slider.oninput=()=>{set(Number(slider.value),len);show();};
 let over=false,held=false;
 const show=()=>{tip.hidden=false;readout();},hide=()=>{if(!over&&!held)tip.hidden=true;};
 track.onpointerenter=()=>{over=true;show();};
 track.onpointerleave=()=>{over=false;hide();};
 track.onpointerdown=()=>{held=true;show();const up=()=>{held=false;hide();};
   window.addEventListener("pointerup",up,{once:true});window.addEventListener("pointercancel",up,{once:true});};
 slider.onfocus=()=>{if(slider.matches(":focus-visible"))show();};slider.onblur=hide;
 start=Math.max(0,Math.min(n-1,start));len=Math.max(1,Math.min(n-start,len));sync();
 return {root,ranges,set,get start(){return start;},get len(){return len;},months};
}
function cumulativeSwitch(host,on,fn){
 const l=node(host,"label","hc-cum"),x=node(l,"input","hc-cumulative");x.type="checkbox";x.checked=on;
 x.setAttribute("role","switch");node(l,"span","","Cumulative");x.onchange=()=>fn(x.checked);return x;
}

/* ---- legacy bins across their span ----
   The chart's $bins = [{from,to,open,volume,month,reporters}] in visible positions; from<0 = runs off the left edge. */
const binPlugin={id:"hcLegacyBins",beforeDatasetsDraw(chart){
 const bins=chart.$bins||[],{ctx,chartArea:a,scales:{x,y}}=chart;chart.$binBoxes=[];
 if(!bins.length||!a)return;
 const count=chart.data.labels.length,half=count>1?(x.getPixelForValue(1)-x.getPixelForValue(0))/2:a.width/2;
 const clampX=v=>Math.max(a.left,Math.min(a.right,v));
 ctx.save();ctx.beginPath();ctx.rect(a.left,a.top,a.width,a.height);ctx.clip();
 const strong=bins.length<=40;
 for(const b of bins){
   const x0=b.from<=0?a.left:clampX(x.getPixelForValue(b.from)-half),x1=b.to>=count-1?a.right:clampX(x.getPixelForValue(b.to)+half);
   const clipped=b.volume>y.max,top=clipped?a.top:y.getPixelForValue(b.volume);
   chart.$binBoxes.push({...b,x0,x1,top,clipped});
   if(clipped){
     ctx.fillStyle="rgba(130,113,86,.10)";ctx.fillRect(x0,a.top,x1-x0,a.height);
     ctx.strokeStyle="rgba(130,113,86,.28)";ctx.lineWidth=1;ctx.beginPath();
     for(let d=x0-a.height;d<x1;d+=9){const s=Math.max(d,x0),e=Math.min(d+a.height,x1);if(e>s){ctx.moveTo(s,a.bottom-(s-d));ctx.lineTo(e,a.bottom-(e-d));}}
     ctx.stroke();
   }else{
     ctx.strokeStyle="rgba(110,92,64,"+(strong?.8:.32)+")";ctx.lineWidth=strong?1.4:1;
     ctx.beginPath();ctx.moveTo(x0,top);ctx.lineTo(x1,top);ctx.stroke();
   }
   ctx.strokeStyle="rgba(110,92,64,"+(strong||clipped?.8:.22)+")";ctx.beginPath();ctx.moveTo(x1,top);ctx.lineTo(x1,a.bottom);ctx.stroke();
 }
 // Name the off-scale bins, largest first, where the text fits.
 ctx.font="600 10px system-ui";ctx.textBaseline="top";let row=0;
 for(const b of [...chart.$binBoxes].filter(b=>b.clipped).sort((p,q)=>q.volume-p.volume).slice(0,2)){
   const lines=[compact(b.volume)+" "+chart.$binUnit+" in one bin",(b.open?"start not recorded":b.fromMonth)+" – "+b.month+" · off scale"];
   const w=Math.max(...lines.map(t=>ctx.measureText(t).width))+8,left=Math.max(a.left+2,Math.min(b.x0+4,a.right-w-2));
   for(const t of lines){ctx.fillStyle="rgba(255,255,255,.86)";ctx.fillRect(left,a.top+3+row*13,w,13);ctx.fillStyle="#5d4a2c";ctx.fillText(t,left+4,a.top+4+row*13);row++;}
 }
 ctx.restore();
}};

/* ---- floating panel ---- */
// Positions belong to a chart slot. Time windows also identify the displayed series.
const TOP=10080; // above the point panel, the auto-fit pane, the contour view and the 3D workbench
function mountFloat(card,head,slot,{resize,blocked,store}){
 const saved=store.read("historyPanels")[slot];
 const place=saved?.floating&&[saved.x,saved.y,saved.w].every(Number.isFinite)?saved:{floating:false,x:null,y:null,w:null};
 const remember=()=>store.save("historyPanels",{[slot]:place});
 let mark=null,st=null;
 const D=()=>window.NMPaneDrag;
 function clamp(){
   if(!mark||blocked())return;
   const r=card.getBoundingClientRect();if(!r.width)return;
   const p=D().clampToViewport({x:place.x,y:place.y,w:r.width,h:r.height},{x:0,y:0,w:document.documentElement.clientWidth,h:window.innerHeight});
   place.x=p.x;place.y=p.y;card.style.left=p.x+"px";card.style.top=p.y+"px";
 }
 function style(on){
   card.classList.toggle("hc-floating",on);dock.hidden=!on;
   for(const k of ["left","top","width","zIndex"])card.style[k]="";
   if(on){card.style.width=place.w+"px";card.style.zIndex=String(TOP);clamp();}
 }
 function float(){
   if(mark)return;
   const r=card.getBoundingClientRect();
   place.w??=Math.min(Math.max(r.width,430),window.innerWidth-16);place.x??=r.left;place.y??=r.top;place.floating=true;
   mark=document.createElement("div");mark.className="hc-dock-slot";node(mark,"span","","Chart is floating. ");btn(mark,"","Dock it here",unfloat);
   const home=card.closest("dialog")||document.body; // inside a modal dialog only that dialog takes input
   card.replaceWith(mark);home.append(card);style(true);resize();
 }
 function unfloat(){
   if(!mark)return;place.floating=false;place.x=place.y=null;style(false);mark.replaceWith(card);mark=null;resize();remember();
 }
 const dock=btn(head,"hc-dock","Dock",unfloat);dock.title="Return this chart to the side panel";dock.hidden=true;
 head.title="Drag to move this panel";
 head.addEventListener("pointerdown",e=>{
   if(e.button!==0||blocked()||!D()?.eventStartsDrag(e.target,head))return;
   st={id:e.pointerId,x:e.clientX,y:e.clientY,on:false};head.setPointerCapture(e.pointerId);
 });
 head.addEventListener("pointermove",e=>{
   if(!st||st.id!==e.pointerId)return;
   if(!st.on){
     if(Math.hypot(e.clientX-st.x,e.clientY-st.y)<4)return;
     const r=card.getBoundingClientRect();st.dx=Math.min(st.x-r.left,380);st.dy=st.y-r.top;st.on=true;float();
     // Moving the card in the document releases the pointer; take it back.
     try{head.setPointerCapture(e.pointerId);}catch{}
   }
   e.preventDefault();place.x=e.clientX-st.dx;place.y=e.clientY-st.dy;clamp();
 });
 const end=e=>{if(st?.id===e.pointerId){if(st.on)remember();st=null;}};head.addEventListener("pointerup",end);head.addEventListener("pointercancel",end);
 window.addEventListener("resize",clamp);
 const watch=new ResizeObserver(()=>{
   if(mark&&!blocked()&&card.style.width&&card.offsetWidth){place.w=card.offsetWidth;clamp();if(!st)remember();}
 });watch.observe(card);
 return {start(){if(place.floating)float();},style:on=>style(on&&!!mark),get home(){return mark?(mark.closest("dialog")||document.body):null;},
   destroy(){window.removeEventListener("resize",clamp);watch.disconnect();mark?.remove();mark=null;}};
}

function mount(host,{title,phase,rows,area=false,historyRows=null,legacyRows=[],context="",legacy=false,canvas=null,preferred="day",slot=legacy?"legacy":area?"area":"well"}){
 const base=phase==="gas"?"Mcf":"bbl",color=phase==="gas"?"#1768a0":"#08786c";
 const card=node(host,"div","history-chart");
 const full=area&&Array.isArray(historyRows);
 if(full){rows=areaAxis(rows,historyRows,legacyRows||[]);card.classList.add("hc-area-history");}
 // The old-layout grid chart carries bins and later monthly sums in one list. Same rule: before 1993 it is a bin.
 const binOf=r=>full?(isPositive(r.old?.volume)?r.old:null):legacy&&r.month<MONTHLY_FROM&&isPositive(r.volume)?{volume:r.volume}:null;
 const n=rows.length,months=rows.map(r=>r.month),at=new Map(months.map((m,i)=>[m,i]));
 const bins=rows.flatMap((r,i)=>{
   const b=binOf(r);if(!b)return [];
   const open=!(b.openStarts===0&&b.spanFrom);
   return [{i,month:r.month,volume:b.volume,reporters:b.reporters,openStarts:b.openStarts,open,fromMonth:open?null:b.spanFrom,first:open?-1:at.get(b.spanFrom)??-1}];
 });
 const binAt=new Map(bins.map(b=>[b.i,b]));
 const hasOld=bins.length>0;
 const hasPartial=full&&rows.some(r=>isPositive(r.history?.partialVolume));
 const firstFit=full?rows.findIndex(r=>r.fixed):-1;
 const lastFit=full?rows.findLastIndex(r=>r.fixed):-1;
 const fitLength=firstFit<0?0:lastFit-firstFit+1;
 // The monthly series this chart plots, as volumes. Cumulative and the readout sum exactly these; fitted volumes never enter.
 const monthly=full?[
   {key:"history",label:"Monthly reporters",ink:"#527591",width:1.35,rows:v=>v.map(r=>({month:r.month,volume:r.history?.volume??null}))},
   {key:"partial",label:"Partial days",ink:"#9c6409",width:1.35,rows:v=>v.map(r=>({month:r.month,volume:r.history?.partialVolume??null}))},
   {key:"fixed",label:"Fixed cohort",ink:color,width:2.25,rows:v=>v.map(r=>({month:r.month,volume:r.fixed?.volume??null}))}
 ]:[{key:"observed",label:legacy?"Reported sums":area?"Fixed cohort":"Reported",ink:color,width:1.7,rows:v=>v.map(r=>legacy&&r.month<MONTHLY_FROM?{month:r.month,volume:null}:r)}];
 const sums=v=>window.NMVolume?monthly.map(s=>({...s,run:window.NMVolume.cumulative(s.rows(v))})):[];
 const available=sums(rows).some(s=>isPositive(s.run.total));
 const owner=host.closest("#mcp-panel")?.dataset.owner||"map2d";
 const store=window.NMMapStates[owner]||window.NMMapStates.map2d;
 const key=JSON.stringify([slot,title,months[0],months[n-1]]);
 const keep=store.read("historyWindows")[key];
 const remember=()=>store.save("historyWindows",{[key]:{start:bar.start,len:bar.len,cumulative:cum.checked,unit:unit.value,expanded:!!dlg}});

 const head=node(card,"div","hc-head");
 node(head,"strong","",title);
 const volumeOnly=legacy||!rows.some(r=>full?
   [r.history,r.fixed].some(x=>isPositive(x?.volume)&&isPositive(x.days)):isPositive(r.volume)&&!r.partial);
 const menu=node(card,"div","hc-menu");
 const unit=node(menu,"select","hc-unit");unit.setAttribute("aria-label","Production units");
 if(!legacy)unit.add(new Option("Rate · "+base+"/day","day"));
 unit.add(new Option(legacy?"Reported sums · "+base:"Volume · "+base+"/month","month"));
 unit.value=volumeOnly?"month":(["month","day"].includes(keep?.unit)?keep.unit:preferred==="cumulative"?"month":preferred);
 const cum=cumulativeSwitch(menu,available&&(keep?.cumulative??(preferred==="cumulative")),()=>{remember();draw();});
 cum.disabled=!available;cum.closest("label").title=available?"Running sum of the monthly volumes in this window. Switch off to return.":"No eligible monthly volume to sum.";
 const period=node(card,"div","hc-period");
 const summary=node(card,"div","hc-subtotal");summary.hidden=true;
 const coverage=full?node(card,"div","hc-coverage"):null;
 const frame=node(card,"div","hc-frame");
 const cv=canvas||document.createElement("canvas");frame.append(cv);cv.style.display="block";
 cv.setAttribute("role","img");
 let chart=null,dlg=null;
 const bar=windowBar(card,{months,fit:fitLength?{start:firstFit,len:fitLength}:null,start:Number.isInteger(keep?.start)?keep.start:0,len:Number.isInteger(keep?.len)?keep.len:n,onChange:()=>{remember();draw();},
   info(s,l){
     const v=rows.slice(s,s+l),out=[];
     for(const x of sums(v))if(isPositive(x.run.total))out.push(x.label+": "+num(x.run.total)+" "+base);
     const b=bins.filter(q=>q.i>=s&&q.i<s+l);
     if(b.length)out.push("Legacy bins, not monthly: "+num(b.reduce((t,q)=>t+q.volume,0))+" "+base+" in "+num(b.length));
     return out.length?out:["No reported volume in this window"];
   }});
 const note=node(card,"div","hc-note");
 if(context)node(card,"div","hc-context",context);

 function draw(){
   const {start,len}=bar,cumulative=available&&cum.checked;
   unit.disabled=legacy||cumulative;
   const visible=rows.slice(start,start+len);
   const daily=!cumulative&&unit.value==="day",u=cumulative?base:legacy?base:base+(daily?"/day":"/month");
   const convert=(v,r)=>isPositive(v)?(daily?v/r.days:v):null;
   const datasets=[];
   function series(label,ink,get,style={},includeEmpty=false,units=u){
     const data=visible.map(r=>get(r));
     if(!includeEmpty&&!data.some(isPositive))return;
     datasets.push({label:label+" · "+units,data,spanGaps:false,tension:0,
       borderColor:ink,backgroundColor:ink,borderWidth:1.7,pointRadius:len>100?1:2,
       pointHoverRadius:4,pointHitRadius:6,...style});
   }
   const obs=r=>full?r?.fixed:r;
   const live=cumulative?sums(visible):[],runs=new Map(live.map(s=>[s.label,new Map(s.run.rows.map(r=>[r.month,r]))]));
   let shownBins=[];
   summary.hidden=!cumulative;
   if(cumulative){
     summary.replaceChildren();
     for(const s of live){
       if(!isPositive(s.run.total))continue;
       const partial=c=>!full&&Boolean(visible[c.dataIndex]?.partial),run=runs.get(s.label);
       series("Cumulative · "+s.label.toLowerCase(),s.ink,r=>run.get(r.month)?.cumulative??null,{borderWidth:s.width,
         pointStyle:c=>partial(c)?"triangle":"circle",pointRadius:c=>partial(c)?3.5:len>100?1:2,
         pointBackgroundColor:c=>partial(c)?"#9c6409":s.ink,pointBorderColor:c=>partial(c)?"#9c6409":s.ink,
         segment:{borderColor:c=>{const a=visible[c.p0DataIndex],b=visible[c.p1DataIndex];
           return run.get(b.month)?.gapBefore||s.key!=="history"&&s.key!=="partial"&&obs(a)?.identity!==obs(b)?.identity?"transparent":s.ink;}}});
       node(summary,"strong","",s.label+" · "+num(s.run.total)+" "+base);
       node(summary,"span","",monthName(s.run.from)+" – "+monthName(s.run.to)+" · "+num(s.run.included)+" months summed"+(s.run.partials?" · "+num(s.run.partials)+" partial":""));
     }
     if(!live.some(s=>isPositive(s.run.total)))node(summary,"span","","No monthly volume to sum in this window.");
   }else if(full){
     const value=(x,v)=>isPositive(v)&&(!daily||isPositive(x?.days))?convert(v,x):null;
     series("Monthly reporters","#527591",r=>value(r.history,r.history?.volume),
       {borderWidth:1.35,order:3,pointRadius:len>120?1:2},true);
     if(!daily)series("Partial days","#9c6409",r=>value(r.history,r.history?.partialVolume),
         {showLine:false,pointStyle:"triangle",pointRadius:len>120?2.2:3,order:2});
     series("Fixed cohort",color,r=>value(r.fixed,r.fixed?.volume),
       {borderWidth:2.25,pointRadius:len>100?1.6:2.8,order:1});
     series("Arps fit","#93488a",r=>value(r.fixed,r.fixed?.fittedVolume),
       {borderDash:[5,3],pointRadius:1.1,borderWidth:2,order:0});
   }else{
     series(legacy?(phase==="gas"?"Gas":"Oil")+" reported sums":"Observed",color,r=>r.partial||binOf(r)?null:convert(r.volume,r),
       {segment:{borderColor:c=>visible[c.p0DataIndex].identity===visible[c.p1DataIndex].identity?color:"transparent"}},true);
     if(!daily)series("Partial days","#9c6409",r=>r.partial?r.volume:null,{showLine:false,pointStyle:"triangle",pointRadius:3});
     series("Arps fit","#93488a",r=>r.holdout?null:convert(r.fittedVolume,r),{borderDash:[5,3],pointRadius:1.1,borderWidth:2});
     series("Holdout model","#c55c21",r=>r.holdout?convert(r.fittedVolume,r):null,{borderDash:[2,2],pointRadius:2});
   }
   if(coverage){
     const counts=visible.filter(r=>isPositive(r.history?.volume)).map(r=>r.history.reporters).filter(isPositive);
     const lo=Math.min(...counts),hi=Math.max(...counts);
     coverage.textContent=counts.length?
       (lo===hi?num(lo):num(lo)+"–"+num(hi))+" full-month reporters · "+counts.length+" of "+len+" months in view":
       "No full-month reporters in view";
   }
   const hasMonthly=datasets.some(d=>d.data.some(isPositive));
   let cap;
   if(!cumulative&&!daily){
     shownBins=bins.filter(b=>b.i>=start&&b.first<start+len);
     if(shownBins.length){
       // On its own hidden scale: the hover readout works, the visible scale stays with the monthly series.
       series("Legacy bins, over their span","#827156",r=>binOf(r)?.volume??null,
         {yAxisID:"bins",showLine:false,pointRadius:0,pointHoverRadius:0,borderDash:[2,3],order:4},true,base+"/bin");
       if(!hasMonthly){ // only bins in view: scale to them, leaving out any that dwarfs the rest tenfold
         const v=shownBins.map(b=>b.volume).sort((p,q)=>q-p);while(v.length>1&&v[0]>10*v[1])v.shift();cap=v[0]*1.05;
       }
     }
   }
   const dates=visible.map(r=>r.month),dateText=dates[0]+" – "+dates.at(-1);
   const axisUnit=cumulative?"Cumulative · "+base:shownBins.length&&!hasMonthly?base+"/bin":u;
   const missing=!hasMonthly&&!shownBins.length;
   period.textContent=dateText+" · "+len+" months"+(missing?" · No qualified points in view":"");
   cv.setAttribute("aria-label",title+" · "+axisUnit+" · "+dateText);
   const oldText=" Before 1993 the source holds bins, not months: each is drawn flat across the time it covers, at its total. An off-scale bin is a shaded band with its value. Most have no recorded start and carry in all earlier production.";
   const inWindow=bins.filter(b=>b.i>=start&&b.i<start+len);
   note.textContent=cumulative?
     "Running sum of the monthly volumes in this window, starting at its first month. "+
     (full?"Reporting wells can change each month. Lines overlap and must not be added. ":(rows.some(r=>r.partial)?"Triangles include reported partial-day amounts. ":"")+"Pool or operator changes break the line. ")+
     (inWindow.length?"Legacy bins ("+num(inWindow.reduce((t,b)=>t+b.volume,0))+" "+base+") are not monthly volumes and are not added. ":"")+
     "Gaps are unknown and add nothing. No fitted volumes or gap estimates.":
     full?
     "Reporting wells can change each month. The fixed cohort and any Arps curve cover only the selected fit window. Series overlap and must not be added. "+
     (daily?"Full-month volume ÷ calendar days."+(hasPartial||hasOld?" Switch to volume for "+[hasPartial?"partial days":"",hasOld?"legacy bins":""].filter(Boolean).join(" and ")+".":""):
       "Monthly volumes. Fitted amounts integrate over each month."+(hasPartial?" Triangles show partial-day totals only.":"")+(hasOld?oldText:""))+" Gaps are unknown.":
     legacy?"Reported sums. Reporting days are unknown."+(hasOld?oldText:"")+" See screened history above for rates.":
     (daily?"Rate = "+(area?"fixed-group volume":"monthly volume")+" ÷ calendar days in that month. Full reporting days required"+(area?" for every well.":"."):
       "Reported monthly volume. Fitted values, when shown, integrate the model over each calendar month.")+
     (rows.some(r=>r.partial)?(daily?" Switch to volume for partial-day reports.":" Triangles show partial producing days, excluded from fitting."):"")+
     " Gaps are unknown.";
   const boxes=shownBins.map(b=>({from:b.first-start,to:Math.min(len-1,b.i-start),open:b.open,fromMonth:b.fromMonth,month:b.month,volume:b.volume,reporters:b.reporters}));
   if(!chart){
     chart=new Chart(cv,{type:"line",data:{labels:dates,datasets},plugins:[binPlugin],options:{
       responsive:true,maintainAspectRatio:false,animation:false,normalized:true,
       interaction:{mode:"index",intersect:false},
       scales:{y:{beginAtZero:true,suggestedMax:cap,title:{display:true,text:axisUnit,color:"#274c55",font:{size:11}},
         ticks:{maxTicksLimit:5,font:{size:10},callback:compact}},
         bins:{type:"linear",axis:"y",display:false,beginAtZero:true},
         x:{ticks:{autoSkip:true,maxTicksLimit:4,maxRotation:0,font:{size:10}},grid:{display:false}}},
       plugins:{legend:{position:"bottom",onClick:()=>{},labels:{boxWidth:11,boxHeight:3,font:{size:10},padding:8}},
         tooltip:{callbacks:{
           label:c=>c.dataset.label+"  "+num(c.parsed.y),
           afterBody:items=>{
             const i=bar.start+items[0].dataIndex,r=rows[i],b=binAt.get(i);
             if(cum.checked&&available){
               const lines=[];
               for(const s of monthly){
                 const x=chart.$runs.get(s.label)?.get(r.month),v=s.rows([r])[0].volume;
                 if(!x||!isPositive(x.cumulative))continue;
                 lines.push(s.label+", month added: "+num(v)+" "+base+" · "+num(x.included)+" months");
                 if(x.gapBefore&&x.included>1)lines.push("Resumed after a reporting gap");
               }
               if(r.partial)lines.push(num(r.partial)+" reported producing days");
               return lines;
             }
             const lines=[];
             if(b&&unit.value==="month")lines.push("Legacy bin: "+(b.open?"start not recorded"+(b.openStarts&&b.reporters?" for "+num(b.openStarts)+" of "+num(b.reporters)+" wells":""):"from "+b.fromMonth)+" – "+b.month+". Not a month.",
               ...(isPositive(b.reporters)?[num(b.reporters)+" wells"]:[]));
             if(full){
               const h=r.history,f=r.fixed;
               if(isPositive(h?.volume)&&isPositive(h.reporters))lines.push("Full-month reporters: "+num(h.reporters)+" · "+h.days+" days");
               if(unit.value==="month"&&isPositive(h?.partialVolume)&&isPositive(h.partialReporters))lines.push("Partial-day reporters: "+num(h.partialReporters));
               if(isPositive(f?.volume)&&isPositive(f.members))lines.push("Fixed cohort: "+num(f.members)+" wells");
               return lines;
             }
             return b?lines:legacy?"Unverified reporting coverage":r.partial?r.partial+" reported producing days":
               r.days+" calendar days"+(area?" · "+r.members+" wells":"");
           }
         }}}
     }});
     chart.$bins=boxes;chart.$binUnit=base;chart.$runs=runs;if(boxes.length)chart.update("none");
   }else{
     chart.$bins=boxes;chart.$runs=runs;
     chart.data.labels=dates;chart.data.datasets=datasets;
     chart.options.scales.y.title.text=axisUnit;chart.options.scales.y.suggestedMax=cap;
     chart.setActiveElements([]);chart.tooltip?.setActiveElements([],{x:0,y:0});chart.update("none");
   }
 }
 unit.onchange=()=>{remember();draw();};
 function resize(){if(chart){const wide=card.clientWidth>700;
   chart.options.scales.x.ticks.maxTicksLimit=wide?10:card.clientWidth>420?6:4;
   chart.options.scales.x.ticks.font.size=chart.options.scales.y.ticks.font.size=wide?12:10;
   chart.options.plugins.legend.labels.font.size=wide?13:10;
   chart.resize();chart.update("none");}}
 const pane=mountFloat(card,head,slot,{resize,blocked:()=>!!dlg,store});
 let spot=null;
 function close(restore=true){
   if(!dlg)return;
   const old=dlg;dlg=null;
   if(pane.home)pane.home.append(card);else spot.replaceWith(card);
   spot.remove();pane.style(true);expand.textContent="Expand";old.close();old.remove();
   if(restore){remember();resize();expand.focus({preventScroll:true});}
 }
 const expand=btn(head,"hc-expand","Expand",()=>{
   if(dlg){close();return;}
   spot=document.createComment("chart");card.before(spot);
   dlg=node(document.body,"dialog","history-modal");
   dlg.setAttribute("aria-label",title+" expanded production chart");
   pane.style(false);dlg.append(card);expand.textContent="Close chart";
   dlg.oncancel=e=>{e.preventDefault();close();};
   dlg.showModal();remember();resize();expand.focus();
 });
 draw();pane.start();if(keep?.expanded&&card.isConnected)expand.click();
 return {get chart(){return chart;},get unit(){return available&&cum.checked?"cumulative":unit.value;},
   get window(){return {start:bar.start,months:bar.len,from:months[bar.start],to:months[bar.start+bar.len-1]};},setWindow:(s,l)=>bar.set(s,l),destroy(){
   close(false);pane.destroy();chart?.destroy();chart=null;if(canvas)host.append(canvas);card.remove();
 }};
}
function wellRows(records,fit,phase){
 const model=new Map((fit?.fitted||[]).map(x=>[x.month,x]));
 return records.filter(r=>r.month>="1993-01"&&r.month<="2026-10").map(r=>{
   const point=model.get(r.month),days=new Date(Date.UTC(+r.month.slice(0,4),+r.month.slice(5),0)).getUTCDate();
   const raw=r.raw?.length===1?r.raw[0]:null;
   // Additional context in the monthly view only. Never offer a rate on a partial month.
   const token=phase==="oil"?raw?.rawOil:raw?.rawGas;
   const partial=!r.usable&&r.identityVerified&&raw?.storedFlag==="M"&&!raw.malformed&&
     r.producingDays>0&&r.producingDays<days&&/^\s*\+?\d+\s*$/.test(token)&&
     Number.isSafeInteger(+token)&&+token>0?r.producingDays:null;
   return {month:r.month,days,identity:r.identity,partial,volume:r.usable?r.volume:partial?+token:null,
     fittedVolume:point?.fittedVolume??null,holdout:point?.segment==="holdout"};
 });
}
window.NMHistoryChart={mount,wellRows,windowBar,cumulativeSwitch,monthName};
})();
