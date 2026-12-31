(()=>{
'use strict';
const BASE='https://mercator.env.nm.gov/server/rest/services/emnrd/ocd_wells/MapServer';
const KEY='nm-statewide-online-ocd-last-good-v1-combined-qa-pools';
const FIELDS=['API','wellname','well_type','ulstr','ogrid_name','status','dir_status'];
const kinds=['Oil Wells','Gas Wells','CO2 Wells','Injection Wells','Water Wells'];
function apiOf(value){
 const v=String(value??'').trim();
 if(!/^(?:30\d{3}\d{5}|30-\d{3}-\d{5})$/.test(v))return null;
 const s=v.replace(/-/g,'');return s.slice(0,2)+'-'+s.slice(2,5)+'-'+s.slice(5);
}
function validXY(x,y){return typeof x==='number'&&typeof y==='number'&&Number.isFinite(x)&&Number.isFinite(y)&&x>=-105.5&&x<=-102.9&&y>=31.9&&y<=34;}
function parse(j,i,api){
 if(j?.error||!Array.isArray(j?.features)||j.exceededTransferLimit)throw new Error('OCD returned an incomplete or invalid response.');
 if(j.features.length&&Number(j.spatialReference?.latestWkid??j.spatialReference?.wkid)!==4326)throw new Error('OCD did not identify the requested EPSG:4326 geometry.');
 return j.features.map(f=>{
  const a=f?.attributes, g=f?.geometry;
  if(apiOf(a?.API)!==api||!validXY(g?.x,g?.y))throw new Error('An OCD match had an unexpected API or invalid location.');
  return {layer:kinds[i],layerId:i,attributes:Object.fromEntries(FIELDS.map(key=>[key,typeof a[key]==='string'?a[key]:null])),geometry:{longitude:g.x,latitude:g.y,epsg:4326}};
 });
}
window.NMOnlineOCD={mount({panel}){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 const card=el('fieldset'),form=el('form'),input=el('input'),button=el('button','Check OCD online'),cached=el('button','Show saved result'),exportB=el('button','Download displayed record (JSON)');
 input.type='search';input.placeholder='30-025-40594';input.setAttribute('aria-label','Exact New Mexico 10-digit API');button.type='submit';cached.type='button';exportB.type='button';exportB.disabled=true;
 const status=el('p','Not checked. The bundled snapshot is unchanged.'),details=el('dl');status.setAttribute('aria-live','polite');
 const source=el('a','Official OCD wells service');source.href=BASE;source.target='_blank';source.rel='noopener';
 const disclaimer=el('p','Explicit single-well lookup only. The saved response is a browser-local observation, not a source edit date or a substitute for the bundled snapshot. Service geometry is an OCD map point, not verified bottomhole or surveyed coordinates.');
 form.append(input,button,cached,exportB);card.append(el('legend','Online OCD exact API check'),source,disclaimer,form,status,details);panel.append(card);
 const store=window.NMMapStates.map2d,saved=store.read("onlineOCD");
 if(typeof saved.api==="string")input.value=saved.api;
 input.addEventListener("input",()=>store.save("onlineOCD",{api:input.value}));
 let shown=null,requestId=0,ctrl=null;const memory=new Map();
 function read(api){
  if(memory.has(api))return memory.get(api);
  try{const r=JSON.parse(localStorage.getItem(KEY+':'+api)||'null');if(r?.api===api&&r.source===BASE&&r.geometry?.epsg===4326&&validXY(r.geometry.longitude,r.geometry.latitude)&&apiOf(r.attributes?.API)===api&&Number.isFinite(Date.parse(r.retrievedAt)))return r;}
  catch{}return null;
 }
 function write(api,r){memory.set(api,r);try{localStorage.setItem(KEY+':'+api,JSON.stringify(r));return true;}catch{return false;}}
 function render(r,message,state){
  status.textContent=message;shown=r?{record:r,displayState:state}:null;exportB.disabled=!shown;details.replaceChildren();
  if(!r)return;
  const list=[['API',r.api],['Record source layer',r.layer],['Retrieved (UTC), not source edited',r.retrievedAt],['Mapped point (EPSG:4326)',r.geometry.latitude+', '+r.geometry.longitude],
  ['Well name',r.attributes.wellname],['Well type',r.attributes.well_type],['PLSS (ULSTR)',r.attributes.ulstr],['Operator',r.attributes.ogrid_name],['Status (source value)',r.attributes.status],['Direction (source value)',r.attributes.dir_status]];
  for(const [name,value] of list)details.append(el('dt',name),el('dd',value||'Not supplied'));
 }
 function want(){return apiOf(input.value);}
 function stop(){requestId++;if(ctrl){ctrl.abort();ctrl=null;}button.disabled=false;}
 input.addEventListener('input',()=>{stop();render(null,'Enter an exact New Mexico API, then choose online or saved lookup.','idle');});
 cached.addEventListener('click',()=>{stop();const api=want(),previous=api&&read(api);render(previous,previous?'Saved result from a previous successful lookup; current status not verified.':api?'No saved result for this API in this browser.':'Enter a valid New Mexico 10-digit API.','saved');});
 form.addEventListener('submit',async e=>{
  e.preventDefault();const api=want();if(!api){stop();render(null,'Enter a valid New Mexico 10-digit API.','invalid');return;}
  stop();const id=requestId, controller=new AbortController();ctrl=controller;button.disabled=true;
  render(null,'Checking the official OCD service…','checking');let timed=false;
  const timeout=setTimeout(()=>{timed=true;controller.abort();},9000);
  try{
   const q=new URLSearchParams({where:"API IN ('"+api+"','"+api.replace(/-/g,'')+"')",outFields:FIELDS.join(','),returnGeometry:'true',outSR:'4326',resultRecordCount:'2',f:'json'});
   const groups=await Promise.all(kinds.map(async(_,i)=>{
    const r=await fetch(BASE+'/'+i+'/query?'+q,{credentials:'omit',mode:'cors',signal:controller.signal,cache:'no-store'});
    if(!r.ok)throw new Error('OCD HTTP '+r.status+'.');return parse(await r.json(),i,api);
   }));
   if(id!==requestId||controller.signal.aborted)return;
   const matches=groups.flat();
   if(matches.length!==1){const old=read(api),reason=matches.length===0?'No match from the queried OCD layers.':'Multiple OCD matches; no unique location was accepted.';render(old,reason+(old?' Showing saved result, not refreshed.':' No saved result for this API.'),'unconfirmed');return;}
   const rec={...matches[0],api,source:BASE,retrievedAt:new Date().toISOString()};
   const persistent=write(api,rec);render(rec,'OCD responded with one exact match. '+(persistent?'Saved in this browser.':'Browser storage unavailable; saved only for this page session.'),'online');
  }catch(err){
   if(id!==requestId)return;
   const old=read(api),reason=timed?'OCD request timed out.':err instanceof TypeError?'OCD request could not be read (offline, network, or browser cross-origin policy).':err.message;
   render(old,reason+(old?' Showing saved result; it was not replaced.':' No saved result available.'),'failed');
  } finally {clearTimeout(timeout);if(id===requestId){controller.abort();ctrl=null;button.disabled=false;}}
 });
 exportB.addEventListener('click',()=>{
  if(!shown)return;const url=URL.createObjectURL(new Blob([JSON.stringify(shown,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='ocd-'+shown.record.api+'-'+shown.displayState+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
}};
})();
