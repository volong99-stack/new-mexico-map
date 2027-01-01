/* OCD as-drilled C-102 reference points. Keep documentary evidence separate
   from the regional footage placements, the FTP rows and all holding screens. */
(() => {
  'use strict';
  const records = [
    {
      api:'30-045-35843', number:'730H', ulstr:'C-27-23N-09W',
      source:'W Lybrook Unit on plat / Greater Lybrook Unit in OCD GIS',
      page:3, imageFolder:'2023-02-07',
      url:'https://ocdimage.emnrd.nm.gov/Imaging/FileStore/santafe/WF/20230207/30045358430000_02_07_2023_09_52_47.pdf#page=3',
      endCall:'Section 21, 163 FNL 2134 FEL',
      points:[[36.202012,-107.776799],[36.203964,-107.773395],[36.219000,-107.791979],[36.219228,-107.792277]]
    },
    {
      api:'30-045-35821', number:'794H', ulstr:'C-28-23N-09W',
      source:'Greater Lybrook Unit. Page API ends in 35821. The file name refers to 35825.',
      page:18, imageFolder:'2022-08-03',
      url:'https://ocdimage.emnrd.nm.gov/Imaging/FileStore/SantaFe/WF/20220803/30045358250000_08_03_2022_08_03_47.pdf#page=18',
      endCall:'Section 20, 246 FNL 1281 FEL',
      points:[[36.204663,-107.794937],[36.206480,-107.792351],[36.218560,-107.807290],[36.218802,-107.807609]]
    }
  ];
  const pointNames=['Plat surface','First take','Last take','End of lateral'];
  const csvKeys=['surface','first_take','last_take','end_of_lateral'];
  const numeric=r=>r.api.replaceAll('-','');
  const byApi=new Map(records.map(r=>[r.api,r]));
  const ll=x=>x.map(v=>v.toFixed(6)).join(', ');
  function accepted(p){
    if(!p||p.manual)return null;
    const r=byApi.get(p[2]);
    if(!r||duplicateOfficialAPIs?.has(numeric(r))||wellsByApi?.[numeric(r)]!==p)return null;
    if(p[7]!=='San Juan'||p[13]!=='H'||p[8]!==r.ulstr||!p[3]?.endsWith('#'+r.number))return null;
    // The plat and GIS surface are recorded at different precision. Keep both.
    if(!Number.isFinite(p[0])||!Number.isFinite(p[1])||L.latLng(r.points[0]).distanceTo([p[1],p[0]])>5)return null;
    return r;
  }
  const visible=p=>!!(p&&$('lyBottomHole').checked&&$('lyWells').checked&&wellsLayer&&map.hasLayer(wellsLayer)&&
    nmWellVisible(p)&&map.hasLayer(nmWellMarkers.get(p))&&accepted(p));
  const group=L.layerGroup(), active=new Map();
  const pane=map.createPane('nmC102Evidence');
  pane.style.pointerEvents='none';pane.style.zIndex='437';
  function paint(){
    group.clearLayers();active.clear();
    if(!wellsLayer||!map.hasLayer(wellsLayer)||!$('lyWells').checked||!$('lyBottomHole').checked){group.remove();return}
    const scale=window.NMPointSize?.getScale?.()||1;
    for(const r of records){
      const p=wellsByApi?.[numeric(r)];
      if(!visible(p))continue;
      const line=L.polyline(r.points,{pane:'nmC102Evidence',interactive:false,smoothFactor:0,
        color:'#05445b',opacity:0.96,dashArray:'5 3',weight:2,className:'nm-c102-line'});
      group.addLayer(line);
      const marks=[];
      for(let i=1;i<4;i++){
        const end=i===3,size=Math.max(5,Math.round((end?9:7)*scale));
        const shape=end?'transform:rotate(45deg)':'border-radius:50%';
        const fill=end?'#fff':i===1?'#28c6b7':'#ffbc57';
        const html='<span style="display:block;width:100%;height:100%;box-sizing:border-box;border:2px solid #05445b;background:'+fill+';'+shape+'"></span>';
        const icon=L.divIcon({className:'nm-c102-mark nm-c102-'+r.number+' nm-c102-'+csvKeys[i],iconSize:[size,size],html});
        const marker=L.marker(r.points[i],{pane:'nmC102Evidence',icon,interactive:false,keyboard:false,
          title:r.api+' · '+pointNames[i]+' · NAD83 · As-drilled C-102 · SCHEMATIC connections'});
        group.addLayer(marker);marks.push(marker);
      }
      active.set(r.api,{p,r,line,marks});
    }
    if(active.size)group.addTo(map);else group.remove();
  }
  // No independent search or location index. The existing layer, county,
  // date, status, visibility and saved-list gates decide what is visible.
  // bindWells runs after each marker rebuild, just before the first group
  // attachment. Filter notifications alone can precede the async rebuild.
  const originalBind=nmSymbols.bindWells;
  nmSymbols.bindWells=function(...args){
    const result=originalBind(...args);
    queueMicrotask(refresh);
    return result;
  };
  $('lyBottomHole').addEventListener('change',refresh);
  $('lyWells').addEventListener('change',refresh);
  window.addEventListener('nm-point-size-change',refresh);
  const originalHits=nmSymbols.wellHits,originalBounds=nmSymbols.wellBounds;
  nmSymbols.wellHits=pt=>{
    const hits=originalHits(pt);
    if(!map.hasLayer(group))return hits;
    for(const {p,r} of active.values()){
      if(!visible(p))continue;
      const pts=r.points.map(pair=>map.latLngToLayerPoint(pair));
      let px=Infinity;
      for(let j=1;j<4;j++)px=Math.min(px,L.LineUtil.pointToSegmentDistance(pt,pts[j-1],pts[j]));
      if(px<=3||pts.slice(1).some(x=>x.distanceTo(pt)<=Math.max(5,5*(window.NMPointSize?.getScale?.()||1))))hits.push({p,px});
    }
    return hits;
  };
  nmSymbols.wellBounds=p=>visible(p)?L.latLngBounds(accepted(p).points).extend([p[1],p[0]]):originalBounds(p);
  const baseRows=NMBottomHoleFacilities.wellRows;
  NMBottomHoleFacilities.wellRows=(p,api)=>{
    const rows=baseRows(p,api),r=accepted(p);
    if(!r)return rows;
    return rows.filter(([k,v])=>k!=='Bottom hole'||v!=='No placed bottom-hole location available').concat([
      ['As-drilled C-102',r.api+' · #'+r.number+' · NAD83 latitude, longitude'],
      ...r.points.map((xy,i)=>[pointNames[i],ll(xy)]),
      ['End call',r.endCall],
      ['Geometry','SCHEMATIC segments join the plat stations. The intervening survey path is unknown. The map retains the separate GIS surface.'],
      ['Source','OCD image folder '+r.imageFolder+' · page '+r.page+' · '+r.source],
      ['Page citation',r.url]
    ]);
  };
  // Link only the literal vetted citations in both native detail views.
  function cite(host){
    const observer=new MutationObserver(()=>{
      for(const e of host.querySelectorAll('td, div')){
        if(e.childElementCount||!e.textContent.includes('ocdimage.emnrd.nm.gov/'))continue;
        const r=records.find(x=>e.textContent.endsWith(x.url));if(!r)continue;
        const link=document.createElement('a');link.href=r.url;link.target='_blank';link.rel='noopener noreferrer';
        link.textContent='OCD as-drilled C-102 · '+r.api+' · page '+r.page;
        e.replaceChildren(e.textContent.slice(0,-r.url.length),link);
      }
    });
    observer.observe(host,{subtree:true,childList:true});
  }
  for(const host of [$('wellSpot'),$('mcp-panel')])if(host)cite(host);
  const priorShow=showWell;
  showWell=async function(...args){
    const result=await priorShow(...args);
    const p=selectedForCsv?.kind==='wells'&&selectedForCsv.point;
    if(p&&args[0]===selectedForCsv.api&&byApi.has(p[2])&&visible(p)){
      map.stop().fitBounds(nmSymbols.wellBounds(p),{animate:false,maxZoom:16,padding:[42,42]});
    }
    return result;
  };
  const priorCsv=rowFromSelection;
  rowFromSelection=function(a,...args){
    const row=priorCsv(a,...args);
    if(a.kind!=='wells'||!a.point||!byApi.has(a.point[2])||!visible(a.point))return row;
    const r=accepted(a.point);
    row.c102_api10=r.api;row.c102_datum='NAD83';
    row.c102_geometry='As-drilled points. SCHEMATIC connectors. No surveyed path.';
    row.c102_page_url=r.url;row.c102_image_folder=r.imageFolder;row.c102_end_call=r.endCall;
    row.c102_source_note=r.source;
    r.points.forEach(([lat,lon],i)=>{row['c102_'+csvKeys[i]+'_lat']=lat;row['c102_'+csvKeys[i]+'_lon']=lon});
    return row;
  };
  const note=document.createElement('small');note.className='muted';note.style.display='block';
  note.textContent='San Juan C-102 · 730H and 794H only. Teal marks first take, amber last take and a diamond the end of the lateral. Dashed lines are SCHEMATIC. See the well for the as-drilled plat.';
  $('lyBottomHole').closest('label').after(note);
  function refresh(){paint();note.style.display=active.size?'block':'none'}
  refresh();
})();
