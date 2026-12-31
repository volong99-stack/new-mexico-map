/* State leases layer (LEASES-TASK.md). Fresh UI code; no source data is modified.
 *  NM State Land Office active oil & gas leases, New Mexico (public ArcGIS service).
 *  - "State leases (NM SLO)" checkbox in the 2D Layers block, default OFF.
 *  - Lazy-loads state-leases/slo-oil-gas-leases-lea-eddy.js the first time it is switched on.
 *  - Polygons drawn as outlines with a light fill, in blue (distinct from the brown BLM lease layer).
 *  - Registers with the single click-point panel (map-click-panel.js) so a point inside a state
 *    lease lists it under "Leases / agreements"; the row opens the full record in the sidebar Detail.
 *  - The SLO termination date is a 9999-12-31 held-by-production sentinel on every record. It is
 *    not in the data file and is never shown as an expiration date.
 */
(()=>{"use strict";
const DATA_FILE="state-leases/slo-oil-gas-leases-lea-eddy.js";
const COLOR="#1d4ed8";
const fmtA=x=>x==null?"—":Number(x).toLocaleString("en-US",{maximumFractionDigits:2});
// Consolidated lessee name, plus the recorded name when it differs (operator-links.js).
function opNote(cons,rec){return (rec&&rec!==cons)?cons+" (recorded as "+rec+")":cons;}
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function inRing(x,y,r){let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
// GeoJSON polygon semantics: inside an outer ring and not inside any of its holes.
function contains(g,x,y){
 const polys=g.type==="Polygon"?[g.coordinates]:g.type==="MultiPolygon"?g.coordinates:[];
 return polys.some(p=>p.length&&inRing(x,y,p[0])&&!p.slice(1).some(h=>inRing(x,y,h)));
}
// A record without geometry keeps the empty (infinite) box, so no point ever falls inside it.
function bbox(g){let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;
 const polys=!g?[]:g.type==="Polygon"?[g.coordinates]:g.coordinates;
 for(const p of polys)for(const r of p)for(const q of r){if(q[0]<a)a=q[0];if(q[1]<b)b=q[1];if(q[0]>c)c=q[0];if(q[1]>d)d=q[1];}
 return [a,b,c,d];}

function mount(api){
 const {map,L,loadScript,detail}=api;
 const $=id=>document.getElementById(id);
 const box=$("lyStateLeases"),note=$("stateLeasesNote");
 const renderer=L.canvas({padding:0.5});
 let data=null,layer=null,loading=null,items=null,seq=0;
 async function ensure(){
  if(data)return data;
  loading??=(async()=>{
   if(!window.NM_STATE_LEASES)await loadScript(DATA_FILE);
   const d=window.NM_STATE_LEASES;if(!d?.features)throw Error("State lease data missing in "+DATA_FILE);
   items=d.features.map(f=>({f,b:bbox(f.geometry)}));
   layer=L.geoJSON(d,{renderer,interactive:false,
    style:{color:COLOR,weight:1.1,opacity:0.9,fillColor:COLOR,fillOpacity:0.12}});
   data=d;
   if(note){const p=d.provenance;note.textContent=d.features.length.toLocaleString("en-US")+" active leases · "+p.source+" · "+p.obtained.replace(/ \(.*\)$/,"")+". Click a lease to list it in the point panel.";}
   return d;
  })().catch(e=>{loading=null;throw e;});
  return loading;
 }
 async function sync(){
  const t=++seq;
  if(note)note.hidden=!box.checked;
  if(!box.checked){if(layer&&map.hasLayer(layer))map.removeLayer(layer);return;}
  try{await ensure();if(t===seq&&box.checked&&!map.hasLayer(layer))layer.addTo(map);}
  catch(e){if(t!==seq)return;const st=$("status");if(st)st.textContent="State leases could not load: "+(e.message||e)+". Toggle to retry.";box.checked=false;if(note)note.hidden=true;}
 }
 box?.addEventListener("change",sync);
 function leasesAt(lon,lat){
  if(!items)return [];
  return items.filter(({f,b})=>lon>=b[0]&&lon<=b[2]&&lat>=b[1]&&lat<=b[3]&&contains(f.geometry,lon,lat)).map(x=>x.f);
 }
 function showDetail(f){
  const p=f.properties,prov=data.provenance;
  const rows=[["Lease number (UNIQUEKEY)",p.id],["Lessee (OGRID name)",opNote(p.lessee,p.lesseeRecorded)],["OGRID",p.ogrid],["Acreage (LSE_ACRG)",p.acres==null?null:fmtA(p.acres)+" acres"],
   ["Status",p.status],["Effective date",p.eff]].filter(r=>r[1]!=null&&r[1]!=="")
   .map(r=>"<tr><td>"+esc(r[0])+"</td><td>"+esc(r[1])+"</td></tr>").join("");
  detail.show("<b>State lease (NM SLO)</b><table>"+rows+"</table><div class='muted'>"+esc(prov.source)+" · "+esc(prov.obtained)+". "+
   "No expiration date is shown: the SLO termination-date field holds a held-by-production placeholder on every record, not a real date.</div>");
 }
 // Click-panel provider: only while the layer is switched on and drawn.
 api.panel?.register(latlng=>{
  if(!box.checked||!layer||!map.hasLayer(layer))return [];
  return leasesAt(latlng.lng,latlng.lat).map(f=>{const p=f.properties;return {kind:"stateLease",
   label:"State lease "+(p.id||"(no lease number)"),
   preview:["Lessee: "+(opNote(p.lessee,p.lesseeRecorded)||"—"),fmtA(p.acres)+" acres · "+(p.status||"—")+" · effective "+(p.eff||"—")],
   open:()=>showDetail(f)};});
 });
 return {ensure,leasesAt,status:()=>({checked:!!box?.checked,loaded:!!data,on:!!(layer&&map.hasLayer(layer)),features:data?.features.length||0})};
}
window.NMStateLeases={mount};
})();
