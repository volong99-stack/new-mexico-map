/* GO-TECH production summaries use the OCD half-township notation.
   The 2026-12-31 BLM CadNSDI keys below were verified against the contributing wells. */
const NMProductionGrid = (() => {
  const canonical = key => key?.replace(/^T20H (?=R2[123]E(?: |$))/, "T20.2S ");
  const normalized = new WeakMap();
  function join(rows) {
    if (!rows) return {};
    if (normalized.has(rows)) return normalized.get(rows);
    let out = rows;
    for (const key of Object.keys(rows)) {
      if (!key.startsWith("T20H ")) continue;
      const name = canonical(key);
      if (name === key) continue;
      if (out === rows) out = {...rows};
      if (Object.hasOwn(rows,name)) {
        console.warn("CHECK: multiple production keys for",name);
        delete out[name];
      } else out[name] = rows[key];
      delete out[key];
    }
    normalized.set(rows,out);
    return out;
  }

  // Use the reporting county for a shared cell and show the undivided cell total once.
  function inCounty(row,county) {
    if (!county) return true;
    return row?.county === county || row?.countyInventory?.[county] > 0 ||
      (row?.county?.includes(",") && row.county.split(/,\s*/).includes(county));
  }
  // Build the index once. At small scales use the full state, without projecting features.
  const localRows = new Map();
  function inventory(kind) {
    if (localRows.has(kind)) return localRows.get(kind);
    const cells=state.stats[kind], records=[];
    const features=kind==="townships"?NM_TOWNSHIPS.features:NM_SECTIONS.features;
    for (const f of features) {
      const key=f.properties.key, cell=cells[key];
      if (!cell) continue;
      let box=window.NMSectionGrid?.bounds(f);
      if (!box) {
        const bounds=L.geoJSON(f).getBounds();
        box=[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()];
      }
      records.push({key,cell,box,names:Object.keys(cell.formations||{})});
    }
    localRows.set(kind,records);
    return records;
  }
  function local(kind,county,view) {
    const names=new Set(),keys=new Set();
    if(!view){
      for(const key in state.stats[kind]){
        const row=state.stats[kind][key];
        if(!inCounty(row,county))continue;
        keys.add(key);
        for(const tag in row.formations)names.add(tag);
      }
      return {names:[...names].sort(),keys};
    }
    for (const {key,cell,box,names:tags} of inventory(kind)) {
      if (!inCounty(cell,county)) continue;
      if (view && (box[2]<view.getWest() || box[0]>view.getEast() ||
          box[3]<view.getSouth() || box[1]>view.getNorth())) continue;
      keys.add(key);
      for (const tag of tags) names.add(tag);
    }
    return {names:[...names].sort(),keys};
  }
  let last="",menu=[];
  function choices(opt) {
    if (!opt) return menu.slice();
    const {kind="sections",key,county}=opt;
    const names=key?Object.keys(state.stats[kind]?.[canonical(key)]?.formations||{}).sort():
      local(kind,county,null).names;
    return names.map(name=>[name,name]);
  }
  // A county filter fixes the geographic scope. Otherwise follow the visible survey blocks.
  function rebuild(kind,county) {
    const field=$("formation"), view=county||map.getZoom()<=7?null:map.getBounds();
    const scope=kind+"/"+county+"/"+(view?view.toBBoxString():"full");
    if(rebuild.scope===scope)return false;
    rebuild.scope=scope;
    const {names,keys}=local(kind,county,view);
    const intervals=window.NMIntervals?.localChoices(kind,keys,county)||[];
    const hash=JSON.stringify([kind,county,names,intervals.map(row=>row[0])]);
    if(last===hash)return false;
    last=hash;
    const old=field.value, multi=window._nmMultiFormations;
    menu=names.map(name=>[name,name]);
    field.replaceChildren(new Option("All","All"));
    function group(label,values){
      if(!values.length)return;
      const g=document.createElement("optgroup");g.label=label;
      for(const [v,title] of values)g.append(new Option(title,v));
      field.append(g);
    }
    const regional=new Set(["Bone Spring","Wolfcamp","Delaware","Grayburg-San Andres","Glorieta-Yeso","Other"]);
    group("GO-TECH formation groups · Lea and Eddy only",menu.filter(([name])=>regional.has(name)));
    group("GO-TECH reported pools · outside Lea and Eddy",menu.filter(([name])=>!regional.has(name)));
    group("Recovery · Lea and Eddy reporting intervals (oil)",intervals.map(([v,t])=>[v,"Recovery · "+t]));
    const valid=new Set(Array.from(field.options,o=>o.value));
    field.value=valid.has(old)?old:"All";
    if(multi?.length){
      const keep=multi.filter(v=>valid.has(v));
      window._nmMultiFormations=keep.length>1?keep:null;
      field.value=keep.length===1?keep[0]:"All";
    }
    field.dispatchEvent(new Event("nm-formation-options"));
    return old!==field.value || (multi?.length||0)!==(window._nmMultiFormations?.length||0);
  }

  const zero="#70c3ac",missing="#e8e2d4";
  function gasRamp(t) {
    const colors=[[255,245,217],[254,205,116],[244,143,51],[205,76,18],[122,34,11]];
    const f=Math.max(0,Math.min(1,t))*4, i=Math.floor(f);
    return "rgb("+colors[i].map((v,k)=>Math.round(v+(colors[Math.min(4,i+1)][k]-v)*(f-i))).join(",")+")";
  }
  function streams(){return state.commodity==="both"?["oil","gas"]:[state.commodity];}
  const current=()=>state.metric==="cur_oil";
  const metric=phase=>(current()?"cur_":"cum_")+phase;
  function unit(phase){return (phase==="gas"?"Mcf":"bbl")+(current()?"/month":"");}
  function number(row,phase) {
    const value=row?.[metric(phase)];
    return Number.isFinite(value)&&value>=0?value:null;
  }
  function name(phase){
    return (phase==="gas"?"Gas":"Oil")+(current()?" · current rate":" · cumulative")+" ("+unit(phase)+")";
  }
  function reading(row,phase){
    const value=number(row,phase), units=unit(phase);
    return {value,unit:units,metric:metric(phase),label:(phase==="gas"?"Gas":"Oil")+" · "+
      (value==null?"no reported value":gridNumber(value)+" "+units+(value===0?" (reported zero)":""))};
  }
  function ranges(stats,county) {
    return streams().map(phase=>{
      let min=Infinity,max=-Infinity,zeros=0,positive=0;
      for(const [key,cell] of Object.entries(stats)){
        if(county&&!inCounty(state.stats[state.grid][key]||cell,county))continue;
        const v=number(gridSourceRow(cell),phase);
        if(v===0)zeros++;
        else if(v>0){min=Math.min(min,v);max=Math.max(max,v);positive++;}
      }
      const color=phase==="gas"?gasRamp:ramp;
      const lo=Math.log1p(min),span=Math.max(1e-9,Math.log1p(max)-lo);
      const bands=NMMap2DBands.on()?Array.from({length:8},(_,i)=>color(NMMap2DBands.center(i))):null;
      function paint(v) {
        if(v==null)return missing;
        if(v===0)return zero;
        const t=(Math.log1p(v)-lo)/span;
        return bands?bands[NMMap2DBands.index(t)]:color(t);
      }
      return {phase,range:positive?[min,max]:null,zeros,positive,color,paint,title:name(phase)};
    });
  }
  function scales(list){
    const host=$("nmScales"),both=list.length===2;
    $("legLo").parentElement.hidden=true;
    $("legLo").parentElement.style.display="none";
    $("legMid").hidden=true;
    host.replaceChildren();
    for(const [i,s] of list.entries()){
      const title=document.createElement("div");title.className="muted";
      title.textContent=(both?(i?"Right · ":"Left · "):"")+s.title;
      host.append(title);
      const el=document.createElement("div");el.className="legend";
      if(s.range){
        const a=document.createElement("span"),bar=document.createElement("div"),z=document.createElement("span");
        a.textContent=gridNumber(s.range[0]);z.textContent=gridNumber(s.range[1]);bar.className="grad";
        bar.style.background=NMMap2DBands.on()?NMMap2DBands.gradient(s.color):
          "linear-gradient(90deg,"+[0,.25,.5,.75,1].map(t=>s.color(t)).join(",")+")";
        el.append(a,bar,z);
      }else el.textContent=s.zeros?"Only reported zeroes":"No supported values";
      host.append(el);
    }
    const key=document.createElement("div");
    key.className="muted";
    key.innerHTML='<span style="color:#208570">■</span> Reported zero · Clear = no reported value · Log scales';
    host.append(key);
    host.hidden=!$("lyProduction").checked;
    const [low,high]=list[0].range||[];
    $("legLo").textContent=low==null?"—":gridNumber(low);
    $("legHi").textContent=high==null?"—":gridNumber(high);
  }
  // Use a hard vertical color stop at the projected cell midpoint. The geometry is drawn once.
  function install(renderer) {
    const original=renderer._fillStroke;
    renderer._fillStroke=function(ctx,layer){
      const o=layer.options;
      if(!o.nmRight || !o.fillOpacity)return original.call(this,ctx,layer);
      const bounds=layer._rawPxBounds||layer._pxBounds;
      const mid=(bounds.min.x+bounds.max.x)/2,gradient=ctx.createLinearGradient(mid-1,0,mid+1,0);
      const left=o.fillColor;
      gradient.addColorStop(.5,left===missing?"rgba(232,226,212,0.08)":left);
      gradient.addColorStop(.5,o.nmRight===missing?"rgba(232,226,212,0.08)":o.nmRight);
      o.fillColor=gradient;
      try{return original.call(this,ctx,layer);}finally{o.fillColor=left;}
    };
  }
  return {join,canonical,choices,rebuild,inCounty,streams,current,metric,unit,number,reading,ranges,scales,install,zero,missing};
})();
window.NMLocalFormationChoices=NMProductionGrid.choices;