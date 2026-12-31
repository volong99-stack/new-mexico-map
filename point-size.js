/* Clickable Point-Size Scale Controller (default 1.0x, range 0.6x-3.5x, persists).
   Scales BOTH drawn marker radius AND the Leaflet _containsPoint / click hit target.
   This is the controller the point-size slider and +/- buttons in index.html wire to
   (window.NMPointSize). In the original build it lived inside the formation
   reference-faces module, which the public edition does not ship; the controller
   itself is formation-free and is restored here on its own. State persists through
   the shared map state (NMMapStates.map2d) when present, else localStorage. */
(function(global){
"use strict";
if(global.NMPointSize)return;
const SS=()=>global.NMSharedState||(global.NMMapStates&&global.NMMapStates.map2d)||null;
const PT_STORE_KEY="nm_point_size_scale_v1";
const PT_MIN=0.6,PT_MAX=3.5,PT_STEP=0.1;
let ptScale=1.0;
try{
  const saved=parseFloat(global.localStorage&&global.localStorage.getItem(PT_STORE_KEY));
  if(Number.isFinite(saved)&&saved>=PT_MIN&&saved<=PT_MAX)ptScale=Math.round(saved*10)/10;
}catch(_){}
if(SS())ptScale=SS().get().pointSize;
const announceSize=()=>{if(typeof global.dispatchEvent==="function"&&typeof CustomEvent==="function")global.dispatchEvent(new CustomEvent("nm-point-size-change",{detail:{scale:ptScale}}));};
const NMPointSize={
  MIN:PT_MIN,MAX:PT_MAX,STEP:PT_STEP,DEFAULT:1.0,
  getScale(){return ptScale;},
  setScale(v){
    const num=Number(v);
    if(!Number.isFinite(num))return ptScale;
    const clamped=Math.round(Math.max(PT_MIN,Math.min(PT_MAX,num))*10)/10;
    if(clamped===ptScale)return ptScale;
    ptScale=clamped;
    if(SS())SS().set({pointSize:ptScale},"map2d");
    else try{global.localStorage&&global.localStorage.setItem(PT_STORE_KEY,String(ptScale));}catch(_){}
    announceSize();
    return ptScale;
  },
  step(delta){return NMPointSize.setScale(ptScale+delta);},
  reset(){return NMPointSize.setScale(1.0);}
};
global.NMPointSize=NMPointSize;
if(SS())SS().subscribe(({state:s,changed})=>{
  if(changed&&changed.includes("pointSize")&&s.pointSize!==ptScale){ptScale=s.pointSize;announceSize();}
});
})(window);
