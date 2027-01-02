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
  const numeric=r=>r.api.replaceAll('-','');
  const byApi=new Map(records.map(r=>[r.api,r]));
  function accepted(p){
    if(!p||p.manual)return null;
    const r=byApi.get(p[2]);
    if(!r||duplicateOfficialAPIs?.has(numeric(r))||wellsByApi?.[numeric(r)]!==p)return null;
    if(p[7]!=='San Juan'||p[13]!=='H'||p[8]!==r.ulstr||!p[3]?.endsWith('#'+r.number))return null;
    // The plat and GIS surface are recorded at different precision. Keep both.
    if(!Number.isFinite(p[0])||!Number.isFinite(p[1])||L.latLng(r.points[0]).distanceTo([p[1],p[0]])>5)return null;
    return r;
  }
  // Keep the two documentary citations. A transcribed plat is not a
  // database bottom, a drawable path, or a source of export coordinates.
  const baseRows=NMBottomHoleFacilities.wellRows;
  NMBottomHoleFacilities.wellRows=(p,api)=>{
    const rows=baseRows(p,api),r=accepted(p);
    if(!r)return rows;
    return rows.concat([
      ['As-drilled C-102',r.api+' · #'+r.number+' · separate plat reference'],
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
  const priorCsv=rowFromSelection;
  rowFromSelection=function(a,...args){
    const row=priorCsv(a,...args);
    if(a.kind!=='wells'||!a.point||!byApi.has(a.point[2]))return row;
    const r=accepted(a.point);
    if(!r||!$('lyBottomHole').checked||!$('lyWells').checked||!wellsLayer||!map.hasLayer(wellsLayer)||
       !nmWellVisible(a.point)||!map.hasLayer(nmWellMarkers.get(a.point)))return row;
    row.c102_api10=r.api;row.c102_page_url=r.url;row.c102_image_folder=r.imageFolder;
    row.c102_source_note=r.source;
    return row;
  };
})();
