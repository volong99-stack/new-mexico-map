(()=>{'use strict';
window.NMOSEIntegrated={mount({map,panel,L,report,onOverlay,registerPicker,loadScript,onInvalidate=()=>{}}){
const title='OSE diversions', pane='nmose-integrated-pane',group=L.layerGroup();
const elem=(t,s)=>{const n=document.createElement(t);if(s)n.textContent=s;return n};
const row=elem('fieldset'),legend=elem('legend','OSE water points of diversion');row.append(legend);
const ctl=(label,initial)=>{const n=elem('label'),i=elem('input');i.type='checkbox';i.checked=initial;n.append(i,document.createTextNode(' '+label+' '));row.append(n);return i};
const enabled=ctl('Show OSE diversions',false),lea=ctl('Lea',true),eddy=ctl('Eddy',true),other=ctl('Other counties',true);
const note=elem('p','Historical OSE snapshot: December 1, 2026. NAD83 UTM Zone 13, displayed as approximate geographic NAD83. Not OCD oil/gas wells. No interpolation; unmapped does not mean absent.');
const link=elem('a','OSE GIS');link.href='https://ose.nm.gov/GIS/index.php';link.target='_blank';link.rel='noopener';
const coverage=elem('a','Coverage and exclusions');coverage.href='OSE-Overlay-QA/coverage.json';coverage.target='_blank';coverage.rel='noopener';
const info=elem('p','Layer off.'), exportButton=elem('button','Export filtered OSE CSV (0)');exportButton.type='button';exportButton.disabled=true;
const form=elem('form'), findInput=elem('input'), searchButton=elem('button','Find and locate POD'), clearButton=elem('button','Clear search');
findInput.type='search';findInput.placeholder='Exact POD file or record ID';findInput.setAttribute('aria-label','Exact POD file or record ID');
searchButton.type='submit';clearButton.type='button';const found=elem('div');found.setAttribute('aria-live','polite');
form.append(findInput,searchButton,clearButton);row.append(note,link,document.createTextNode(' | '),coverage,form,found,info,exportButton);panel.append(row);
const pn=map.getPane(pane)||map.createPane(pane);pn.style.zIndex='425';pn.style.pointerEvents='none';
const renderer=L.canvas({pane,padding:.2});
let load,records=[],buckets=new Map(),generation=0,shown=[],query='',located=null;
const store=window.NMMapStates.map2d,saved=store.read("ose");
enabled.checked=saved.enabled===true;lea.checked=saved.lea!==false;eddy.checked=saved.eddy!==false;other.checked=saved.other!==false;
if(typeof saved.text==="string")findInput.value=saved.text;
if(typeof saved.query==="string")query=saved.query;
const remember=()=>store.save("ose",{enabled:enabled.checked,lea:lea.checked,eddy:eddy.checked,other:other.checked,text:findInput.value,query});
findInput.addEventListener("input",remember);
const norm=s=>String(s??'').trim().toUpperCase();
const matches=r=>!query||[r.pod_rec_nb,r.pod_file].some(v=>norm(v)===query);
const eligible=r=>(r.county_geometry==='LEA'?lea.checked:r.county_geometry==='EDDY'?eddy.checked:other.checked)&&matches(r);
const owner=r=>'ose:'+r.pod_rec_nb;
function select(r,locate){located=r;if(locate)map.setView([r.latitude_nad83,r.longitude_nad83],Math.max(map.getZoom(),13));report(detail(r),owner(r),{layer:"OSE water diversion",source:"OSE POD · December 1, 2026",...r,history_block:"Water diversion record. No oil or gas well identity is implied by this location."});}
function invalidateIf(test){if(located&&!test(located)){onInvalidate(owner(located));located=null;}}
const scale=100, key=(x,y)=>x+':'+y;
function detail(r){const box=elem('div');box.append(elem('strong','OSE water point of diversion'));for(const line of [
'POD: '+(r.pod_file||'Not provided')+' | Record: '+r.pod_rec_nb,
'County: '+r.county_geometry,'Status: '+(r.pod_status||'Not provided'),'Use: '+(r.use_of_wel||'Not provided'),
'Location: '+r.latitude_nad83+', '+r.longitude_nad83+' (NAD83; source accuracy unverified)','Dump date: December 1, 2026'])box.append(elem('p',line));return box}
// CC overhaul: drawn dot and click target follow the shared point-size control (3 px dot, 3.5 px target at 1.0x).
const ptScale=()=>window.NMPointSize?.getScale?.()||1;
window.addEventListener('nm-point-size-change',()=>group.eachLayer(m=>m.setRadius?.(3*ptScale())));
registerPicker(function(pt){
 if(!enabled.checked||!map.hasLayer(group))return [];
 const reach=3*ptScale()+.5,box=Math.max(9,reach+1);
 const a=map.layerPointToLatLng(L.point(pt.x-box,pt.y-box)),b=map.layerPointToLatLng(L.point(pt.x+box,pt.y+box));
 const hits=[];
 for(let x=Math.floor(a.lng*scale);x<=Math.floor(b.lng*scale);x++)for(let y=Math.floor(b.lat*scale);y<=Math.floor(a.lat*scale);y++)
 for(const r of buckets.get(key(x,y))||[]){
 if(!eligible(r))continue;
 const p=map.latLngToLayerPoint([r.latitude_nad83,r.longitude_nad83]),d=Math.hypot(p.x-pt.x,p.y-pt.y);
 if(d<=reach)hits.push({r,d});
 }
 const revision=generation;
 hits.sort((a,b)=>a.d-b.d||String(a.r.pod_rec_nb).localeCompare(String(b.r.pod_rec_nb)));
 return hits.map(({r})=>({kind:'ose',record:()=>r,source:'NM OSE water diversion · December 1, 2026 · approximate NAD83 location',available:()=>enabled.checked&&eligible(r)&&map.hasLayer(group),label:'OSE POD '+(r.pod_file||r.pod_rec_nb)+' · '+r.pod_rec_nb,preview:[r.county_geometry+' County',r.use_of_wel||'Use not supplied','December 1, 2026 snapshot'],open:()=>{if(revision===generation&&enabled.checked&&eligible(r)&&map.hasLayer(group))select(r,false)}}));
});
function updateExport(rows=[]){
 shown=rows;exportButton.disabled=!shown.length;exportButton.textContent='Export filtered OSE CSV ('+shown.length.toLocaleString()+')';
}
exportButton.addEventListener('click',()=>{
 if(!enabled.checked||!map.hasLayer(group)||!shown.length)return;
 const fields=['pod_file','pod_rec_nb','county_geometry','pod_status','use_of_wel','latitude_nad83','longitude_nad83','datum','utm_zone','easting','northing','xy_source','xy_accuracy','utm_accuracy','dump_date'];
 const quote=v=>{let s=String(v??'');if(typeof v!=='number'&&/^[\s\u0000-\u001f]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
 const csv='\ufeff'+[fields.join(','),...shown.map(r=>fields.map(k=>quote(r[k])).join(','))].join('\r\n')+'\r\n';
 const href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=elem('a');
 const calendar=v=>{
  if(v==null)return '';
  const s=String(v).trim();
  if(!s)return '';
  let y,mo,d,m;
  if((m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/))){y=+m[1];mo=+m[2];d=+m[3];}
  else if((m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s)/))){mo=+m[1];d=+m[2];y=+m[3];}
  else return '';
  const dt=new Date(Date.UTC(y,mo-1,d));
  if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)return '';
  return String(y).padStart(4,'0')+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0');
 };
 let stamp='';
 if(shown.length){const first=calendar(shown[0].dump_date);if(first&&shown.every(r=>calendar(r.dump_date)===first))stamp=first+'-';}

 a.href=href;a.download='nm-ose-pod-'+stamp+'filtered-'+shown.length+'.csv';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
});
async function refresh(){
 remember();
 const g=++generation;updateExport();
 invalidateIf(r=>enabled.checked&&eligible(r));
 if(!enabled.checked){group.removeFrom(map);group.clearLayers();onOverlay(title,false,group);info.textContent='Layer off.';found.replaceChildren();return}
 info.textContent='Loading historical OSE snapshot…';
 try{
  if(!load)load=Promise.resolve(loadScript('OSE-Overlay-QA/ose-layer.js')).then(()=>{
   if(!Array.isArray(window.OSE_LOCAL))throw new Error('Data missing');
   records=window.OSE_LOCAL;
   for(const r of records){const k=key(Math.floor(r.longitude_nad83*scale),Math.floor(r.latitude_nad83*scale));if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(r)}
  }).catch(e=>{load=undefined;throw e});
  await load;
  if(g!==generation||!enabled.checked)return;
  group.clearLayers();const visible=records.filter(eligible);
  const dots=L.Layer.extend({
   onAdd(m){this.canvas=L.DomUtil.create("canvas","leaflet-zoom-hide",pn);this.canvas.style.pointerEvents="none";this.paint();window.addEventListener("nm-point-size-change",this.redraw=()=>this.paint());},
   onRemove(){window.removeEventListener("nm-point-size-change",this.redraw);this.canvas.remove();},
   getEvents(){return {moveend:this.paint,resize:this.paint,viewreset:this.paint}},
   paint(){const cv=this.canvas,o=map.containerPointToLayerPoint([0,0]),sz=map.getSize(),ratio=window.devicePixelRatio||1;
    L.DomUtil.setPosition(cv,o);cv.width=sz.x*ratio;cv.height=sz.y*ratio;cv.style.width=sz.x+"px";cv.style.height=sz.y+"px";
    const g=cv.getContext("2d"),bb=map.getBounds().pad(.02),rad=3*ptScale(),min=bb.getWest(),max=bb.getEast(),lo=bb.getSouth(),hi=bb.getNorth();
    g.scale(ratio,ratio);g.globalAlpha=.68;
    for(const r of visible){const x=r.longitude_nad83,y=r.latitude_nad83;if(x<min||x>max||y<lo||y>hi)continue;
     const p=map.latLngToContainerPoint([y,x]);g.fillStyle=r.county_geometry==='LEA'?'#2448ad':r.county_geometry==='EDDY'?'#a3264d':'#226d8c';
     g.beginPath();g.arc(p.x,p.y,rad+.5,0,2*Math.PI);g.fill();}
   }
  });group.addLayer(new dots());
  if(!map.hasLayer(group))group.addTo(map);
  onOverlay(title,true,group);updateExport(visible);info.textContent=visible.length.toLocaleString()+' dated POD records match the active filters. CSV covers all matches, not just this map view.';
  found.replaceChildren();
  if(query){
   if(!visible.length)found.append(elem('p','No exact match in the enabled counties. Check the ID or county filters.'));
   else for(const r of visible){const b=elem('button','Locate '+(r.pod_file||'POD')+' / '+r.pod_rec_nb+' ('+r.county_geometry+')');b.type='button';b.addEventListener('click',()=>{if(g===generation&&enabled.checked&&eligible(r))select(r,true)});found.append(b);}
  }
  return visible;
 }catch(e){if(g===generation){invalidateIf(()=>false);enabled.checked=false;group.removeFrom(map);group.clearLayers();onOverlay(title,false,group);info.textContent='OSE layer unavailable: local data could not be loaded.'}}
}
form.addEventListener('submit',async e=>{e.preventDefault();const q=norm(findInput.value);if(!enabled.checked){found.replaceChildren(elem('p','Enable OSE diversions to search.'));return;}if(!q){found.replaceChildren(elem('p','Enter an exact POD file or record ID.'));return;}query=q;enabled.checked=true;const result=await refresh();if(result?.length===1&&query===q&&enabled.checked)select(result[0],true);});
clearButton.addEventListener('click',()=>{findInput.value='';query='';refresh();});
for(const n of [enabled,lea,eddy,other])n.addEventListener('change',refresh);
if(enabled.checked)refresh();
return {group,refresh};
}};
})();
