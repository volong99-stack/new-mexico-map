
(() => {
"use strict";
const inv=window.NMSublayerInventory, missing="— not recorded —";
const kindColors={"Unit agreements":"#2166ac","Communitization agreements":"#d95f02","Other agreements":"#636363"};
const statusColors={"Active":"#1a9850","New":"#2b7bbb","Temporary Abandonment":"#e08214","Temporary Abandonment (expired)":"#b35806","Plugged (site released)":"#8c8c8c","Plugged (not released)":"#542788","Zone Plugged (permanent)":"#4d4d4d","Zone Plugged (temporary)":"#4d4d4d","Cancelled":"#c9c9c9","Never Drilled":"#e5e5e5","Dry Hole":"#000","Reclamation Fund Approved":"#a65628","Reclamation Fund Pending":"#a65628"};
const norm=v=>v===null||v===undefined||v===""?missing:String(v);
// Keep source spellings in the records. Display one switch for each public category.
const aliases={type:{C02:"CO2"},agreements:{AUTHORIZED:"Authorized",CLOSED:"Closed"}};
const category=(k,v)=>aliases[k]?.[v]??norm(v);
const views=[];
// Share the inventory and colors. Each view owns its choices and listeners.
function create(view="map2d",section="sublayers"){
const store=window.NMMapStates?.[view],saved=store?.read(section)||{};
const states=new Map(), listeners=new Set(), syncs=[];
// Save exclusions, so categories introduced by a later inventory start on.
for(const k of Object.keys(inv)){
 const off=new Set(Array.isArray(saved[k])?saved[k].map(v=>category(k,v)):[]);
 states.set(k,new Set(Object.keys(inv[k]).filter(v=>!off.has(v))));
}
const selected=(key,v)=>states.get(key).has(category(key,v));
const choice=(key,v)=>selected(key,v)||(v==null&&states.get(key).size===Object.keys(inv[key]).length);
const allows=(status,type,dir)=>choice("status",status)&&choice("type",type)&&choice("direction",dir);
const make=(parent,tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;parent.append(e);return e;};
function watch(f){listeners.add(f);}
function emit(key){
 store?.save(section,{[key]:Object.keys(inv[key]).filter(v=>!states.get(key).has(v))});
 for(const f of listeners)f(key);
}
function input(label,text){const c=make(label,"input");c.type="checkbox";c.setAttribute("aria-label",text);return c;}
const titles={status:"OCD well status",type:"OCD well type",direction:"OCD directional status",leases:"Lease disposition",agreements:"Agreement disposition",agkind:"Agreement kind"};
function panel(host,keys,{context,enabled=()=>true}={}){
 const root=make(host,"div");root.className="nm-sublayer-panel";root.dataset.sublayerContext=context;
 const list=[];
 for(const key of keys){
  const d=make(root,"details"),summary=make(d,"summary");d.dataset.sublayer=key;
  d.open=saved["open:"+key]===true;
  d.addEventListener("toggle",()=>store?.save(section,{["open:"+key]:d.open}));
  const box=make(d,"div");box.className="nm-sub-grid";
  const items=new Map(),tallies=new Map(),bar=make(d,"div");bar.className="nm-sub-bar";
  for(const [label,on] of [["Show all",true],["Hide all",false]]){
   const b=make(bar,"button",label);b.type="button";b.onclick=()=>{states.set(key,new Set(on?Object.keys(inv[key]):[]));emit(key);};
  }
  const addItem=v=>{
   const count=inv[key][v];
   const row=make(box,"label"),caption=key==="direction"?({V:"Vertical (V)",H:"Horizontal (H)",D:"Directional (D)"}[v]||v):v;
   const c=input(row,caption);c.dataset.value=v;items.set(v,c);
   if(key==="status"){const pin=make(row,"i");pin.style.backgroundColor=statusColors[v]||"#b3541e";}
   if(key==="agkind"){const pin=make(row,"i");pin.style.backgroundColor=kindColors[v]||"#5b2d8e";}
   make(row,"span",caption);tallies.set(v,make(row,"small",count.toLocaleString("en-US")));
   c.onchange=()=>{const s=states.get(key);if(c.checked)s.add(v);else s.delete(v);emit(key);};
  };
  Object.keys(inv[key]).forEach(addItem);
  list.push(()=>{for(const v of Object.keys(inv[key])){if(!items.has(v))addItem(v);tallies.get(v).textContent=inv[key][v].toLocaleString("en-US");}
   const active=enabled(),n=states.get(key).size;summary.textContent=titles[key]+" · "+n+"/"+items.size+(active?"":" (layer off)");
   for(const [v,c] of items){c.checked=selected(key,v);c.disabled=!active}
   for(const b of bar.children)b.disabled=!active;
  });
 }
 const sync=()=>list.forEach(f=>f());watch(sync);syncs.push(sync);sync(); return sync;
}
function group(host,title,rows,notify){
 const root=make(host,"fieldset");root.className="nm-sub-group";make(root,"legend",title);
 const label=make(root,"label");label.className="nm-sub-parent";const c=input(label,title+" parent");c.checked=saved["parent:"+title]!==false;
 make(label,"span","Show "+title.toLowerCase());const box=make(root,"div");
 for(const row of rows)box.append(row);
 const sync=()=>{box.inert=!c.checked;root.dataset.enabled=c.checked?"yes":"no";};
 c.onchange=()=>{store?.save(section,{["parent:"+title]:c.checked});sync();notify()};sync();
 return {root,on:()=>c.checked,sync};
}
// A category first seen in the loaded wells starts on, unless this view had it switched off.
views.push(added=>{
 for(const [k,v] of added)if(!new Set(store?.read(section)?.[k]||[]).has(v))states.get(k).add(v);
 for(const f of syncs)f();
});
return {panel,group,watch,allows,choice,statusColors,inventory:inv};
}
// The bundled inventory is a snapshot. The counts and categories follow the wells the map has loaded.
// Nothing is saved and no switch changes. A category with no wells left stays, at 0.
// held: statuses linked manual wells carry. One that no loaded well has any more is listed at 0, so its marker stays.
function recount(rows,held=[]){
 const added=[];
 for(const [key,at] of [["status",5],["type",4],["direction",13]]){
  const n={};for(const p of rows){const v=category(key,p[at]);n[v]=(n[v]||0)+1;}
  for(const v of Object.keys(inv[key]))inv[key][v]=n[v]||0;
  for(const v of Object.keys(n))if(!Object.hasOwn(inv[key],v)){inv[key][v]=n[v];added.push([key,v]);}
 }
 for(const v of new Set(held.map(norm)))if(!Object.hasOwn(inv.status,v)){inv.status[v]=0;added.push(["status",v]);}
 for(const f of views)f(added);
}
window.NMSublayers={...create(),create,recount};
})();

