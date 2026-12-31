/* 2D map panel/layer controls (fresh code, UI only — no geology, no data changes).
 *  1. Faces toggle: hides only the filled faces of the modeled-top surface layer
 *     (the .nm-top-support-canvas raster drawn by NMView3D.topLayer); markers,
 *     paths and contour lines are separate layers and stay.
 *  2. Production toggle: removes / restores the gridded production cells layer
 *     (state.layers[state.grid]) and re-applies its shading on restore.
 *  3. Side panel drag handle (220–640 px, double-click resets, map reflows live).
 *  4. Draggable modeled-top ESTIMATE legend card (drag anywhere over the map).
 */
(()=>{"use strict";
const MIN_W=220,MAX_W=640;
function css(){
 if(document.getElementById("m2p-style"))return;
 const s=document.createElement("style");s.id="m2p-style";s.textContent=
  "body.nm-faces-off .nm-top-support-canvas{visibility:hidden!important}"+
  "#m2p-side-handle{flex:0 0 7px;cursor:col-resize;background:linear-gradient(90deg,#e6e0d3,#cfc7b6 45%,#e6e0d3);border-left:1px solid #d8d2c4;border-right:1px solid #bdb4a2;touch-action:none;z-index:500}"+
  "#m2p-side-handle:hover,#m2p-side-handle.dragging{background:#a99f8a}"+
  "@media(max-width:620px){#m2p-side-handle{display:none}}"+
  ".m2p-drag-head{display:flex;align-items:center;gap:6px;cursor:move;user-select:none;touch-action:none;background:#1f4a5e;color:#fff;font:600 11.5px system-ui;padding:3px 7px;border-radius:5px 5px 0 0;margin:-8px -10px 6px}"+
  ".m2p-drag-head .m2p-grip{letter-spacing:-2px;opacity:.85}.m2p-drag-head small{margin-left:auto;font-weight:400;opacity:.85}"+
  ".m2p-floating{position:fixed!important;z-index:1200!important;box-shadow:0 3px 14px #17364a55;margin:0!important}"+
  ".nm-top-legend.m2p-floating{width:260px;background:#f2f6fa;border:1px solid #9fb3c2}";
 document.head.append(s);
}
// Generic pointer drag for a floating element. head = handle, box = moved element.
function dragMove(head,box,{onStart,onEnd}={}){
 let st=null;
 head.addEventListener("pointerdown",e=>{
  if(e.button!==0||e.target.closest("button,select,input,a,summary"))return;
  e.preventDefault();onStart?.();
  const r=box.getBoundingClientRect();st={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top};
  head.setPointerCapture(e.pointerId);
 });
 head.addEventListener("pointermove",e=>{
  if(!st||st.id!==e.pointerId)return;
  const w=box.offsetWidth,h=box.offsetHeight;
  const x=Math.max(0,Math.min(window.innerWidth-Math.min(w,60),e.clientX-st.dx));
  const y=Math.max(0,Math.min(window.innerHeight-24,e.clientY-st.dy));
  box.style.left=x+"px";box.style.top=y+"px";box.style.right="auto";box.style.bottom="auto";
 });
 const end=e=>{if(st&&st.id===e.pointerId){st=null;onEnd?.();}};
 head.addEventListener("pointerup",end);head.addEventListener("pointercancel",end);
}
function head(title,hint){
 const h=document.createElement("div");h.className="m2p-drag-head";h.setAttribute("role","toolbar");h.title=hint;
 const g=document.createElement("span");g.className="m2p-grip";g.textContent="⋮⋮";g.setAttribute("aria-hidden","true");
 const t=document.createElement("span");t.textContent=title;
 const s=document.createElement("small");s.textContent=hint.split(";")[0];
 h.append(g,t,s);return h;
}
function mount({map,getState,styleGrid}){
 css();
 const $=id=>document.getElementById(id);
 const store=window.NMMapStates.map2d,saved=store.read("layout");
 // 1. Faces
 const faces=$("lyFaces");
 const syncFaces=()=>document.body.classList.toggle("nm-faces-off",!faces.checked);
 faces?.addEventListener("change",syncFaces);if(faces)syncFaces();
 // 2. Production (gridded cells)
 const prod=$("lyProduction");
 const gridLayer=()=>{const s=getState();return s?.layers?.[s.grid]||null;};
 const isGrid=l=>{const s=getState();return !!l&&(l===s?.layers?.sections||l===s?.layers?.townships);};
 function syncProduction(){
  const l=gridLayer();if(!l)return;
  if(prod.checked){if(!map.hasLayer(l))l.addTo(map);styleGrid?.();}
  else if(map.hasLayer(l))map.removeLayer(l);
 }
 prod?.addEventListener("change",syncProduction);
 // Grid scope changes re-add the grid layer; keep it off while Production is off.
 map.on("layeradd",e=>{if(prod&&!prod.checked&&isGrid(e.layer))setTimeout(()=>{if(!prod.checked&&map.hasLayer(e.layer))map.removeLayer(e.layer);},0);});
 // 3. Side panel handle
 const side=$("side");
 if(side&&!$("m2p-side-handle")){
  const h=document.createElement("div");h.id="m2p-side-handle";h.setAttribute("role","separator");h.setAttribute("aria-orientation","vertical");
  h.setAttribute("aria-label","Resize side panel (drag; double-click resets)");h.title="Drag to resize the side panel; double-click resets";h.tabIndex=0;
  side.after(h);
  let st=null,raf=0;
  const apply=w=>{w=Math.round(Math.max(MIN_W,Math.min(MAX_W,w)));side.style.width=side.style.minWidth=side.style.maxWidth=w+"px";h.setAttribute("aria-valuenow",String(w));
   cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>map.invalidateSize({pan:false}));};
  if(Number.isFinite(saved.sideWidth))apply(saved.sideWidth);
  const rememberWidth=()=>store.save("layout",{sideWidth:parseInt(side.style.width,10)||null});
  h.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();st={id:e.pointerId,x:e.clientX,w:side.getBoundingClientRect().width};h.setPointerCapture(e.pointerId);h.classList.add("dragging");});
  h.addEventListener("pointermove",e=>{if(st&&st.id===e.pointerId)apply(st.w+e.clientX-st.x);});
  const end=e=>{if(st&&st.id===e.pointerId){st=null;h.classList.remove("dragging");rememberWidth();map.invalidateSize({pan:false});}};
  h.addEventListener("pointerup",end);h.addEventListener("pointercancel",end);
  h.addEventListener("dblclick",()=>{side.style.width=side.style.minWidth=side.style.maxWidth="";h.removeAttribute("aria-valuenow");rememberWidth();requestAnimationFrame(()=>map.invalidateSize({pan:false}));});
  h.addEventListener("keydown",e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();apply(side.getBoundingClientRect().width+(e.key==="ArrowRight"?20:-20));rememberWidth();}});
 }
 // 4. Legend card (modeled-top ESTIMATE legend)
 function legend(){
  const card=document.querySelector(".nm-top-legend");if(!card||card.dataset.m2p)return !!card;
  card.dataset.m2p="1";
  const hd=head("Formation surface legend","Drag to move over the map; double-click docks");hd.style.margin="-8px -10px 6px";
  card.prepend(hd);
  const home=document.createComment("m2p legend home");card.before(home);
  function floatAt({left,top}){
   document.body.append(card);card.classList.add("m2p-floating");
   card.style.left=Math.max(0,Math.min(innerWidth-60,left))+"px";
   card.style.top=Math.max(0,Math.min(innerHeight-24,top))+"px";
  }
  if(Number.isFinite(saved.surfaceLegend?.left)&&Number.isFinite(saved.surfaceLegend?.top))floatAt(saved.surfaceLegend);
  dragMove(hd,card,{onStart:()=>{if(!card.classList.contains("m2p-floating"))floatAt(card.getBoundingClientRect());},
   onEnd:()=>store.save("layout",{surfaceLegend:{left:parseFloat(card.style.left),top:parseFloat(card.style.top)}})});
  hd.addEventListener("dblclick",()=>{card.classList.remove("m2p-floating");card.style.left=card.style.top=card.style.right=card.style.bottom="";home.after(card);store.save("layout",{surfaceLegend:null});});
  return true;
 }
 if(!legend()){
  const mo=new MutationObserver(()=>{if(legend())mo.disconnect();});
  mo.observe(document.body,{childList:true,subtree:true});
 }
 return {status:()=>({faces:faces?.checked,production:prod?.checked,gridOnMap:!!gridLayer()&&map.hasLayer(gridLayer()),sideWidth:side?.getBoundingClientRect().width,legend:!!document.querySelector(".nm-top-legend[data-m2p]")})};
}
window.NMMap2DPanels={mount};
})();
