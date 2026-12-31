(function(global){"use strict";
function normal(v){const s=String(v??"").trim();return /^(?:\d{10}|\d{2}-\d{3}-\d{5})$/.test(s)?s.replace(/-/g,""):null;}
function valid(p){return Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=-180&&p[0]<=180&&p[1]>=-90&&p[1]<=90&&!(p[0]===0&&p[1]===0);}
function build(rows){
 const by=new Map();for(const p of rows||[]){const id=normal(p[2]);if(!id||!valid(p))continue;const prior=by.get(id);if(prior===null)continue;
 const signature=JSON.stringify([p[0],p[1],p[7],p[8]]);
 if(prior&&prior.signature!==signature){by.set(id,null);continue;}
 if(!prior)by.set(id,{signature,point:p});}
 return by;
}
function boxDistanceKm(geometry,lon,lat){
 if(!geometry?.coordinates)return null;let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
 function walk(a){if(!Array.isArray(a))return;if(Number.isFinite(a[0])&&Number.isFinite(a[1])){x0=Math.min(x0,a[0]);x1=Math.max(x1,a[0]);y0=Math.min(y0,a[1]);y1=Math.max(y1,a[1]);}else for(const c of a)walk(c);}
 walk(geometry.coordinates);if(!Number.isFinite(x0))return null;
 const dx=Math.max(x0-lon,lon-x1,0)*111.32*Math.cos(lat*Math.PI/180),dy=Math.max(y0-lat,lat-y1,0)*111.32;
 return Math.hypot(dx,dy);
}
function classify(id,summary,by,sections){
 const key=normal(id);if(!key)return {type:"none",reason:"Not a complete API identifier."};
 const candidate=by?.get(key),p=candidate?.point;
 const conflict=by?.has(key)&&!candidate;
 const countyConflict=p&&summary?.county&&String(p[7]||"").toLowerCase()!==String(summary.county).toLowerCase();
 const feature=sections?.get(summary?.sec_key);
 const d=p&&feature?boxDistanceKm(feature.geometry,p[0],p[1]):null;
 if(p&&(countyConflict||d>1))return {type:"disputed",point:p,section:summary?.sec_key||null,distanceKm:d,reason:countyConflict?"OCD point and GO-TECH county disagree.":"OCD point is "+d.toFixed(1)+" km outside the reported section bounds. No automatic location."};
 if(p&&!countyConflict)return {type:"point",point:p,section:summary?.sec_key||null,source:"Bundled NM OCD surface point with rounded display coordinates."};
 const reason=conflict?"Conflicting bundled OCD locations for the same API.":countyConflict?"OCD point and production-summary county disagree.":"No unambiguous exact-API OCD point in the offline package.";
 if(feature?.geometry && ["Polygon","MultiPolygon"].includes(feature.geometry.type))return {type:"section",feature,section:summary.sec_key,reason};
 return {type:"none",reason:reason+" No matched section geometry."};
}
function indexSections(source){const rows=source?.features??source??[],m=new Map();if(!Array.isArray(rows))return m;
 for(const f of rows){const k=f.properties?.key;if(typeof k==="string")m.set(k,m.has(k)?null:f);}
 return m;
}
function mount({map,L,loadScript,getSections,getSummary,detail,reveal,visible,pointVisible,wellBounds}){
 let mark=null,seq=0,pointsPromise=null;
 function clear(trip=true){if(trip)++seq;if(mark){map.removeLayer(mark);mark=null;}}
 function getRows(){
  if(Array.isArray(global.NM_WELLS_POINTS))return Promise.resolve(global.NM_WELLS_POINTS);
  if(!pointsPromise)pointsPromise=Promise.resolve().then(()=>loadScript("data/wells-points.js")).then(()=>global.NM_WELLS_POINTS||[]).catch(()=>{pointsPromise=null;return [];});
  return pointsPromise;
 }
 let source,last,sectionSource,sections;
 return {clear,pointAt:pt=>mark?.wellPoint&&map.hasLayer(mark)&&mark._containsPoint(pt)?mark.wellPoint:null,async show(native,args,{version}){
  clear();
  const click=seq,begin=version(),[api,status,type,point]=args;
  if(!normal(api))return native(...args);
  const rows=await getRows();
  if(click!==seq||begin!==version())return;
  if(rows!==source){source=rows;last=build(rows);}
  const grid=getSections();if(grid!==sectionSource){sectionSource=grid;sections=indexSections(grid);}
  const loc=classify(api,getSummary(api),last,sections);
  const nativeArgs=loc.type==="point"?[api,status||loc.point[5],type||loc.point[4],loc.point,...args.slice(4)]:[api,status,type,null,...args.slice(4)];
  const result=native(...nativeArgs);
  const after=version(),live=seq;
  await result;
  if(live!==seq||after!==version())return result;
  if(loc.type==="point"){
   const [lon,lat]=loc.point;
   const bounds=wellBounds?.(loc.point);
   map.stop();
   if(bounds)map.fitBounds(bounds,{animate:false,maxZoom:Math.max(map.getZoom(),14),padding:[35,35]});
   else map.setView([lat,lon],Math.max(map.getZoom(),12),{animate:false});
   if(visible()&&(!pointVisible||pointVisible(loc.point))){
    mark=L.circleMarker([lat,lon],{pane:"nmWellSelection",radius:10,weight:3,color:"#fde047",fillColor:"#17324d",fillOpacity:.85,interactive:false}).addTo(map);
    mark.wellPoint=loc.point;
   }
  }else if(loc.type==="section"){
   map.stop();
   mark=L.geoJSON(loc.feature,{pane:"nmWellSelection",interactive:false,style:{color:"#facc15",weight:4,fillColor:"#facc15",fillOpacity:.10,dashArray:"7 5"}}).addTo(map);
   map.fitBounds(mark.getBounds(),{animate:false,maxZoom:13,padding:[35,35]});
  }else{map.stop();}
  const box=document.createElement("div");box.className="nm-location-evidence";
  const heading=document.createElement("strong");
  heading.textContent=loc.type==="point"?"Selected well location | NM OCD point":loc.type==="section"?"Section proxy only | not a well coordinate":loc.type==="disputed"?"Location conflict | no automatic location":"No verified map position";
  const note=document.createElement("div");
  note.textContent=loc.type==="point"?loc.point[1].toFixed(5)+", "+loc.point[0].toFixed(5)+" (lat, lon) | "+loc.source+(visible()?"":" Wells layer is off.")+(loc.section?" GO-TECH section: "+loc.section+".":""):loc.type==="section"?loc.section+". "+loc.reason:loc.type==="disputed"?loc.reason+" Bundled OCD: "+loc.point[1].toFixed(5)+", "+loc.point[0].toFixed(5)+(loc.section?" | GO-TECH section: "+loc.section+".":""):loc.reason;
  box.append(heading,note);detail().prepend(box);reveal();
  return result;
 }};
}
global.NMLocationEvidence={normal,valid,build,classify,indexSections,boxDistanceKm,mount};
})(window);
