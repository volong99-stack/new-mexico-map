/* OCD spacing units and project areas, drawn from matched BLM CadNSDI lots and quarter-quarters.
 * Default OFF. Unmatched tracts are never replaced by another polygon.
 * Producing wells without a drawable unit are shown as surface-to-bottom-hole paths (display only).
 * The path is not a holding test. */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const DATA="data/spacing-units.js";
const LETTER={};
"DCBAEFGHLKJIMNOP".split("").forEach((c,i)=>LETTER[c]=["NWNW","NENW","NWNE","NENE","SWNW","SENW","SWNE","SENE","NWSW","NESW","NWSE","NESE","SWSW","SESW","SWSE","SESE"][i]);
const digits=v=>String(v??"").replace(/\D/g,"");
const kind=c=>{c=String(c??"").trim().toUpperCase();return /^[A-P]$/.test(c)?"aliquot":/^\d+$/.test(c)?"lot":"other";};

function onSeg(x,y,a,b){
 const cross=(x-a[0])*(b[1]-a[1])-(y-a[1])*(b[0]-a[0]);
 const scale=Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1])+1;
 return Math.abs(cross)<=1e-12*scale&&x>=Math.min(a[0],b[0])-1e-12&&x<=Math.max(a[0],b[0])+1e-12&&y>=Math.min(a[1],b[1])-1e-12&&y<=Math.max(a[1],b[1])+1e-12;
}
function ringState(x,y,r){
 let inside=false;
 for(let i=0,j=r.length-1;i<r.length;j=i++){
  const a=r[i],b=r[j];
  if(onSeg(x,y,b,a))return 2;
  if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }
 return inside?1:0;
}
function polyContains(poly,x,y){
 if(!poly||!poly.length)return false;
 const o=ringState(x,y,poly[0]);
 if(o!==1)return o===2;
 for(let h=1;h<poly.length;h++){const s=ringState(x,y,poly[h]);if(s===2)return true;if(s===1)return false;}
 return true;
}
function geometryContains(g,x,y){
 if(!g)return false;
 const ps=g.type==="Polygon"?[g.coordinates]:g.type==="MultiPolygon"?g.coordinates:[];
 return ps.some(p=>polyContains(p,x,y));
}
// Standing points-only rule. The displayed path itself is never tested.
function fallbackTest(w,g){
 const lateral=w.direction==="H"||w.direction==="D";
 let pts=[];
 if(lateral)pts=w.bottoms||[];
 else{
  pts=[w.surface];
  if(w.bottom)pts.push(w.bottom);
 }
 return {api:w.api,holds:pts.some(p=>!!p&&geometryContains(g,p[0],p[1])),points:pts.map(p=>p.slice()),segmentsUsed:false};
}

const ORIGIN=[-104,32.5];
function merc(x,y){
 const lat=Math.max(-85.05112878,Math.min(85.05112878,y));
 const s=Math.sin(lat*Math.PI/180);
 return [(x+180)/360,0.5-Math.log((1+s)/(1-s))/(4*Math.PI)];
}
const MO=merc(ORIGIN[0],ORIGIN[1]);
function proj(p){const m=merc(p[0],p[1]);return [m[0]-MO[0],m[1]-MO[1]];}

function mount(api0){
 const box=$("lySpacingUnits"),controls=$("spacingUnitsControls");
 if(!box||!controls)return;
 const map=api0&&api0.map;
 if(!map||!window.L)throw new Error("Spacing units: map is unavailable");
 const L=window.L;
 let data=null,loading=null,seq=0,units=null,byId=null,geomUnits=null,grid=null,boxes=null;
 let selected=null,searchIndex=null;
 let renderer=null,last={units:0,polygons:0,wellPaths:0,bottomHoles:0,surfacePoints:0,ms:0};
 const search=$("spacingUnitsSearch"),results=$("spacingUnitsResults"),note=$("spacingUnitsNote");
 const CELL=.02, key=(x,y)=>x+","+y;

 async function decode(b64){
  if(!window.DecompressionStream)throw new Error("This browser does not support DecompressionStream");
  const bin=atob(b64),bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).json();
 }
 function prepare(d){
  units=d.units.map(u=>{
   const drawn=u[4].filter(t=>t[2].length).length;
   return {id:String(u[0]),type:d.types[u[1]]||"Spacing record",acres:u[2],pool:u[3],tracts:u[4],drawn,
    status:!drawn?"none":drawn===u[4].length?"full":"partial"};
  });
  byId=new Map(units.map(u=>[u.id,u]));
  geomUnits=d.geometries.map(()=>[]);
  units.forEach((u,ui)=>{
   const seen=new Set();
   for(const t of u.tracts)for(const g of t[2])if(!seen.has(g)){seen.add(g);geomUnits[g].push(ui);}
  });
  grid=new Map();
  boxes=d.geometries.map((g,i)=>{
   let a=Infinity,b=Infinity,c=-Infinity,e=-Infinity;
   for(const p of g[1])for(const r of p)for(const q of r){if(q[0]<a)a=q[0];if(q[0]>c)c=q[0];if(q[1]<b)b=q[1];if(q[1]>e)e=q[1];}
   for(let x=Math.floor(a/CELL);x<=Math.floor(c/CELL);x++)for(let y=Math.floor(b/CELL);y<=Math.floor(e/CELL);y++){
    const k=key(x,y);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);
   }
   return [a,b,c,e];
  });
  data=d;
 }
 function ensure(){
  if(data)return Promise.resolve(data);
  if(loading)return loading;
  loading=new Promise((resolve,reject)=>{
   const s=document.createElement("script");s.src=DATA;
   s.onload=async()=>{
    try{const packed=window.NM_SPACING_UNITS_PACKED;if(!packed)throw new Error("Spacing-unit data missing");
     delete window.NM_SPACING_UNITS_PACKED;prepare(await decode(packed));s.remove();resolve(data);
    }catch(e){s.remove();reject(e);}
   };
   s.onerror=()=>{s.remove();reject(new Error("Could not load "+DATA));};
   document.body.appendChild(s);
  }).catch(e=>{loading=null;throw e;});
  return loading;
 }
 const active=()=>!!(box.checked&&data&&layer&&map.hasLayer(layer));

 function unitGeomIds(u){return [...new Set(u.tracts.flatMap(t=>t[2]))];}
 function wellLines(w){
  const pts=(w.bottoms&&w.bottoms.length)?w.bottoms:[];
  return pts.filter(p=>p[0]!==w.surface[0]||p[1]!==w.surface[1]).map(p=>[w.surface,p]);
 }

 // Build projected geometry groups for WebGL.
 function buildGL(gl,geomIds,wells){
  let nv=0,ni=0;
  for(const i of geomIds){
   for(const p of data.geometries[i][1])for(const r of p)nv+=r.length-1;
   ni+=data.triangles[i].length;
  }
  const fill=new Float32Array(nv*2),idx=new Uint32Array(ni),lines=[];
  let vo=0,io=0;
  for(const i of geomIds){
   const base=vo;
   for(const p of data.geometries[i][1])for(const r of p){
    for(let j=0;j<r.length-1;j++){const q=proj(r[j]);fill[vo*2]=q[0];fill[vo*2+1]=q[1];vo++;
     const a=proj(r[j]),b=proj(r[j+1]);lines.push(a[0],a[1],b[0],b[1]);}
   }
   for(const t of data.triangles[i])idx[io++]=base+t;
  }
  const paths=[],bottoms=[];
  for(const w of wells){
   for(const [a,b] of wellLines(w)){const x=proj(a),y=proj(b);paths.push(x[0],x[1],y[0],y[1]);}
   for(const b of w.bottoms||[]){const x=proj(b);bottoms.push(x[0],x[1],x[0],x[1]);}
  }
  return {fill,idx,lines:new Float32Array(lines),paths:new Float32Array(paths),bottoms:new Float32Array(bottoms)};
 }

 function createWebGL(canvas){
  let gl=null;
  try{gl=canvas.getContext("webgl2",{alpha:true,antialias:true,premultipliedAlpha:true,preserveDrawingBuffer:true,powerPreference:"high-performance"});}catch{}
  if(!gl)return null;
  function program(vs,fs){
   const sh=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;};
   const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,vs));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);
   if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
   return p;
  }
  const fp=program(
   "attribute vec2 a_pos;uniform vec4 u_t;void main(){gl_Position=vec4(a_pos*u_t.xy+u_t.zw,0.0,1.0);}",
   "precision mediump float;uniform vec4 u_color;void main(){gl_FragColor=vec4(u_color.rgb*u_color.a,u_color.a);}");
  const lp=program(
   "attribute vec2 a_corner;attribute vec4 a_seg;uniform vec4 u_t;uniform vec2 u_size;uniform float u_width;uniform float u_point;"+
   "void main(){vec2 a=vec2(a_seg.x, a_seg.y);vec2 b=vec2(a_seg.z,a_seg.w);"+
   "vec2 ca=a*u_t.xy+u_t.zw;vec2 cb=b*u_t.xy+u_t.zw;"+
   "vec2 p;if(u_point>.5){p=ca;vec2 o=vec2(a_corner.x*2.0-1.0,a_corner.y);p+=o*u_width/u_size;}"+
   "else{vec2 d=(cb-ca)*u_size*.5;float len=length(d);vec2 n=len>0.000001?vec2(-d.y,d.x)/len:vec2(0.0,1.0);"+
   "p=mix(ca,cb,a_corner.x)+n*a_corner.y*u_width/u_size;}gl_Position=vec4(p,0.0,1.0);}",
   "precision mediump float;uniform vec4 u_color;void main(){gl_FragColor=vec4(u_color.rgb*u_color.a,u_color.a);}");
  const corner=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,corner);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,-1,0,1,1,-1, 1,-1,0,1,1,1]),gl.STATIC_DRAW);

  function upload(geomIds,wells){
   const g=buildGL(gl,geomIds,wells),out={vaos:[],buffers:[]};
   const buf=(target,arr)=>{const b=gl.createBuffer();gl.bindBuffer(target,b);gl.bufferData(target,arr,gl.STATIC_DRAW);out.buffers.push(b);return b;};
   out.fill=gl.createVertexArray();out.vaos.push(out.fill);gl.bindVertexArray(out.fill);
   buf(gl.ARRAY_BUFFER,g.fill);
   let loc=gl.getAttribLocation(fp,"a_pos");gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
   buf(gl.ELEMENT_ARRAY_BUFFER,g.idx);out.fillCount=g.idx.length;
   for(const name of ["lines","paths","bottoms"]){
    const v=gl.createVertexArray();out.vaos.push(v);gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER,corner);
    const c=gl.getAttribLocation(lp,"a_corner");gl.enableVertexAttribArray(c);gl.vertexAttribPointer(c,2,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(c,0);
    buf(gl.ARRAY_BUFFER,g[name]);
    const s=gl.getAttribLocation(lp,"a_seg");gl.enableVertexAttribArray(s);gl.vertexAttribPointer(s,4,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(s,1);
    out[name]=v;out[name+"Count"]=g[name].length/4;
   }
   gl.bindVertexArray(null);
   return out;
  }
  function free(o){if(!o)return;for(const b of o.buffers)gl.deleteBuffer(b);for(const v of o.vaos)gl.deleteVertexArray(v);}
  let base=null,sel=null,lost=false;
  const all=()=>data.geometries.map((_,i)=>i);
  base=upload(all(),data.fallbackWells);
  const dbg=gl.getExtension("WEBGL_debug_renderer_info");
  const gpu=String(dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER));

  function drawSet(o,t,w,h,highlight){
   if(!o)return;
   gl.useProgram(fp);gl.uniform4fv(gl.getUniformLocation(fp,"u_t"),t);
   gl.uniform4fv(gl.getUniformLocation(fp,"u_color"),highlight?[.98,.65,.02,.42]:[.49,.13,.81,.10]);
   gl.bindVertexArray(o.fill);if(o.fillCount)gl.drawElements(gl.TRIANGLES,o.fillCount,gl.UNSIGNED_INT,0);
   gl.useProgram(lp);gl.uniform4fv(gl.getUniformLocation(lp,"u_t"),t);gl.uniform2f(gl.getUniformLocation(lp,"u_size"),w,h);
   const line=(name,color,width,point)=>{
    if(!o[name+"Count"])return;
    gl.uniform4fv(gl.getUniformLocation(lp,"u_color"),color);
    gl.uniform1f(gl.getUniformLocation(lp,"u_width"),width);
    gl.uniform1f(gl.getUniformLocation(lp,"u_point"),point?1:0);
    gl.bindVertexArray(o[name]);gl.drawArraysInstanced(gl.TRIANGLES,0,6,o[name+"Count"]);
   };
   line("lines",highlight?[.85,.25,.01,1]:[.49,.13,.81,.75],highlight?3:1.1,false);
   line("paths",[0,.47,.40,.95],2.4,false);
   line("bottoms",[.85,.08,.20,1],6,true);
  }
  canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();lost=true;});
  canvas.addEventListener("webglcontextrestored",()=>{
   const st=$("status");if(st)st.textContent="Spacing-unit graphics were reset. Turn the layer off and on to redraw.";
  });
  return {
   name:"webgl2",gpu,
   select(){if(lost)return;free(sel);sel=null;if(selected)sel=selected.kind==="unit"?upload(unitGeomIds(selected.unit),[]):upload([],[selected.well]);},
   draw(t,w,h){if(lost)return;gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    drawSet(base,t,w,h,false);drawSet(sel,t,w,h,true);gl.bindVertexArray(null);},
   pixels(){if(lost)return 0;const a=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,a);
    let n=0;for(let i=3;i<a.length;i+=64)if(a[i])n++;return n;},
   destroy(){if(!lost){free(base);free(sel);gl.deleteProgram(fp);gl.deleteProgram(lp);gl.deleteBuffer(corner);}
    base=sel=null;const ext=gl.getExtension("WEBGL_lose_context");if(ext)ext.loseContext();}
  };
 }

 function createCanvas(canvas){
  const ctx=canvas.getContext("2d");
  return {name:"canvas2d",gpu:null,select(){},
   draw(t,w,h){
    const dpr=canvas.width/w;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
    const b=map.getBounds().pad(.1);
    const pt=p=>{const m=proj(p),x=m[0]*t[0]+t[2],y=m[1]*t[1]+t[3];return [(x+1)*w/2*dpr,(1-y)*h/2*dpr];};
    const draw=(ids,wells,hi)=>{
     ctx.beginPath();
     for(const i of ids){const bb=boxes[i];if(bb[2]<b.getWest()||bb[0]>b.getEast()||bb[3]<b.getSouth()||bb[1]>b.getNorth())continue;
      for(const p of data.geometries[i][1])for(const r of p)r.forEach((q,j)=>{const a=pt(q);if(j)ctx.lineTo(a[0],a[1]);else ctx.moveTo(a[0],a[1]);});}
     ctx.fillStyle=hi?"rgba(250,166,5,.42)":"rgba(125,33,207,.10)";ctx.fill("evenodd");
     ctx.strokeStyle=hi?"rgb(217,64,3)":"rgba(125,33,207,.75)";ctx.lineWidth=(hi?3:1.1)*dpr;ctx.stroke();
     for(const wl of wells){
      ctx.strokeStyle="rgb(0,120,102)";ctx.lineWidth=2.4*dpr;ctx.beginPath();
      for(const [a,c] of wellLines(wl)){const x=pt(a),y=pt(c);ctx.moveTo(x[0],x[1]);ctx.lineTo(y[0],y[1]);}ctx.stroke();
      for(const c of (wl.bottoms||[])){const x=pt(c);ctx.fillStyle="rgb(217,20,51)";ctx.fillRect(x[0]-3*dpr,x[1]-3*dpr,6*dpr,6*dpr);}
     }
    };
    const visible=[];
    for(let i=0;i<boxes.length;i++){const bb=boxes[i];if(bb[2]>=b.getWest()&&bb[0]<=b.getEast()&&bb[3]>=b.getSouth()&&bb[1]<=b.getNorth())visible.push(i);}
    draw(visible,data.fallbackWells,false);
    if(selected)selected.kind==="unit"?draw(unitGeomIds(selected.unit),[],true):draw([],[selected.well],true);
   },
   pixels(){const a=ctx.getImageData(0,0,canvas.width,canvas.height).data;let n=0;for(let i=3;i<a.length;i+=64)if(a[i])n++;return n;},
   destroy(){ctx.clearRect(0,0,canvas.width,canvas.height);}
  };
 }

 let canvas=null,frame=0;
 function draw(){
  if(frame){cancelAnimationFrame(frame);frame=0;}
  if(!canvas||!renderer||!data||!box.checked)return;
  const start=performance.now(),size=map.getSize(),w=Math.max(1,size.x),h=Math.max(1,size.y);
  const dpr=Math.min(window.devicePixelRatio||1,2);
  const cw=Math.round(w*dpr),ch=Math.round(h*dpr);
  if(canvas.width!==cw)canvas.width=cw;if(canvas.height!==ch)canvas.height=ch;
  canvas.style.width=w+"px";canvas.style.height=h+"px";
  L.DomUtil.setPosition(canvas,map.containerPointToLayerPoint([0,0]));
  const a=map.latLngToContainerPoint([ORIGIN[1],ORIGIN[0]]);
  const ref=[-103,33],m=proj(ref),b=map.latLngToContainerPoint([ref[1],ref[0]]);
  const sx=(b.x-a.x)/m[0],sy=(b.y-a.y)/m[1];
  const t=new Float32Array([2*sx/w,-2*sy/h,2*a.x/w-1,1-2*a.y/h]);
  renderer.draw(t,w,h);
  last={units:units.reduce((n,u)=>n+(u.drawn?1:0),0),polygons:data.geometries.length,
   wellPaths:data.fallbackWells.reduce((n,wl)=>n+wellLines(wl).length,0),
   bottomHoles:data.fallbackWells.reduce((n,wl)=>n+(wl.bottoms||[]).length,0),
   surfaceFallbackPoints:0,
   ms:Math.round((performance.now()-start)*10)/10};
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
 const Layer=L.Layer?L.Layer:L.Class;
 const layer=new (Layer.extend({
  onAdd(m){
   this._map=m;
   if(!m.getPane("nmSpacingUnits")){m.createPane("nmSpacingUnits");m.getPane("nmSpacingUnits").style.zIndex="425";m.getPane("nmSpacingUnits").style.pointerEvents="none";}
   const make=()=>{const c=document.createElement("canvas");c.id="spacing-units-canvas";c.className="leaflet-layer leaflet-zoom-hide";c.style.pointerEvents="none";return c;};
   canvas=make();
   try{renderer=createWebGL(canvas);}catch(e){console.warn("Spacing units WebGL unavailable; using canvas.",e);renderer=null;}
   if(!renderer){canvas=make();renderer=createCanvas(canvas);}
   m.getPane("nmSpacingUnits").appendChild(canvas);
   m.on("move zoom viewreset resize moveend zoomend",draw,this);
   renderer.select();draw();
  },
  onRemove(m){
   m.off("move zoom viewreset resize moveend zoomend",draw,this);
   if(frame){cancelAnimationFrame(frame);frame=0;}
   if(renderer)renderer.destroy();
   renderer=null;if(canvas)canvas.remove();canvas=null;
   last={units:0,polygons:0,wellPaths:0,bottomHoles:0,surfacePoints:0,ms:0};
   this._map=null;
  }
 }))();

 function tractText(t){
  const s=data.sections[t[0]],c=String(t[1]).trim().toUpperCase(),k=kind(c);
  return "T"+s[0]+" R"+s[1]+" S"+s[2]+" "+(k==="aliquot"?"Qtr "+c+" ("+LETTER[c]+")":k==="lot"?"Lot "+c:"Code "+c);
 }
 function unitRecord(u){
  const missing=u.tracts.filter(t=>!t[2].length);
  return {
   spacing_unit:u.id,record_type:u.type,dedicated_acres:u.acres,pool:u.pool,
   drawing:u.status==="full"?"Fully drawn":u.status==="partial"?"Partially drawn":"Not drawn",
   drawn_tracts:u.drawn+" of "+u.tracts.length,
   tracts:u.tracts.filter(t=>t[2].length).map(tractText).join("; "),
   undrawn_tracts:missing.map(tractText).join("; ")
  };
 }
 function bottomField(w){
  if(!(w.bottoms||[]).length)return "unavailable";
  // Spacing can load independently of Wells. Only the full table has the calls.
  if(!window.NM_BOTTOM_HOLES)return "footage-stated";
  const b=window.NMBottomHoleFacilities.bottomFields(w.api);
  return b.bottom_records||[b.bottom_hole,b.bottom_section,b.bottom_footage].filter(Boolean).join(" · ");
 }
 function wellRecord(w){
  return {well:w.name,API:w.api,type:w.type,spacing_units:w.units.length?w.units.join(", "):"None (spc_unit_idn 0)",
   representation:(w.bottoms||[]).length?"Surface hole to footage-stated bottom; display only":"Bottom unavailable",
   direction:w.direction||"Not recorded",
   bottom_hole:bottomField(w),
   holding_test:"Points only; the displayed path is not a holding test"};
 }
 function unitsAt(lon,lat){
  if(!active())return [];
  const found=new Set();
  for(const i of grid.get(key(Math.floor(lon/CELL),Math.floor(lat/CELL)))||[]){
   const b=boxes[i];if(lon<b[0]||lon>b[2]||lat<b[1]||lat>b[3])continue;
   if(data.geometries[i][1].some(p=>polyContains(p,lon,lat)))for(const u of geomUnits[i])found.add(u);
  }
  return [...found].map(i=>units[i]);
 }
 function wellsAt(latlng){
  if(!active())return [];
  const p=map.latLngToContainerPoint(latlng),out=[];
  for(const w of data.fallbackWells){
   if(!w.bottoms?.length)continue;
   let best=Infinity;
   const points=[w.surface,...w.bottoms];
   for(const q of points){const c=map.latLngToContainerPoint([q[1],q[0]]);best=Math.min(best,c.distanceTo(p));}
   for(const [a,b] of wellLines(w)){
    const x=map.latLngToContainerPoint([a[1],a[0]]),y=map.latLngToContainerPoint([b[1],b[0]]);
    best=Math.min(best,L.LineUtil.pointToSegmentDistance(p,x,y));
   }
   if(best<=6)out.push(w);
  }
  return out;
 }
 function redrawSelection(){if(renderer){renderer.select();draw();}}
 function selectUnit(id,zoom=true){
  if(!active())return false;
  const u=byId.get(String(id));if(!u||!u.drawn)return false;
  selected={kind:"unit",unit:u};
  if(zoom){
   let a=Infinity,b=Infinity,c=-Infinity,e=-Infinity;
   for(const i of unitGeomIds(u)){const x=boxes[i];a=Math.min(a,x[0]);b=Math.min(b,x[1]);c=Math.max(c,x[2]);e=Math.max(e,x[3]);}
   map.fitBounds([[b,a],[e,c]],{maxZoom:15,animate:false,padding:[30,30]});
  }
  redrawSelection();showSelection();return true;
 }
 function selectWell(api,zoom=true){
  if(!active())return false;
  const w=data.fallbackWells.find(x=>digits(x.api)===digits(api));if(!w)return false;
  selected={kind:"well",well:w};
  if(zoom&&w.bottoms?.length){const pts=[w.surface,...w.bottoms].map(p=>[p[1],p[0]]);map.fitBounds(pts,{maxZoom:15,animate:false,padding:[30,30]});}
  redrawSelection();showSelection();return true;
 }
 const selection=$("spacingUnitsSelection");
 function showSelection(){
  selection.replaceChildren();
  if(!active()||!selected)return;
  const rec=selected.kind==="unit"?unitRecord(selected.unit):wellRecord(selected.well);
  for(const [k,v] of Object.entries(rec)){if(v==null||v==="")continue;const d=document.createElement("div");const b=document.createElement("b");b.textContent=k.replace(/_/g," ")+": ";d.append(b,document.createTextNode(String(v)));selection.append(d);}
  const clear=document.createElement("button");clear.type="button";clear.textContent="Clear selection";
  clear.addEventListener("click",()=>{if(!active())return;selected=null;redrawSelection();showSelection();});selection.append(clear);
 }
 function normalize(s){return String(s??"").toLowerCase().replace(/[^a-z0-9.]+/g," ").trim();}
 function buildSearch(){
  searchIndex=[];
  const secText=data.sections.map(s=>{
   const n=String(Number(s[2]));
   return normalize("t"+s[0]+" "+s[0]+" r"+s[1]+" "+s[1]+" s"+s[2]+" "+n+" "+n.padStart(2,"0")+" " + ("t"+s[0]+"r"+s[1])+" "+("t"+s[0]+"r"+s[1]+"s"+n.padStart(2,"0")));
  });
  const wellsByUnit=new Map();
  for(const [api,ids] of Object.entries(data.wellUnits||{}))for(const id of ids){if(!wellsByUnit.has(id))wellsByUnit.set(id,[]);wellsByUnit.get(id).push(api);}
  for(const u of units){
   const secs=[...new Set(u.tracts.map(t=>t[0]))].map(i=>secText[i]).join(" ");
   searchIndex.push({unit:u,id:u.id,tokens:new Set((u.id+" "+u.pool+" "+secs+" "+(wellsByUnit.get(u.id)||[]).join(" ")).split(/\s+/)),text:""});
  }
  for(const w of data.fallbackWells)searchIndex.push({well:w,id:digits(w.api),tokens:new Set(normalize(w.api+" "+digits(w.api)+" "+w.name).split(/\s+/)),text:normalize(w.name)});
 }
 function doSearch(q,limit=20){
  if(!active())return [];
  q=normalize(q);if(!q)return [];
  if(!searchIndex)buildSearch();
  const terms=q.split(/\s+/).filter(Boolean);
  const compact=q.replace(/\s/g,"");
  const out=[];
  const exact=byId.get(compact);if(exact)out.push({kind:"unit",id:exact.id,status:exact.status,label:(exact.type||"Spacing unit")+" "+exact.id});
  for(const e of searchIndex){
   if(out.length>=limit)break;
   if(e.unit&&e.unit===exact)continue;
   const ok=terms.every(t=>e.tokens.has(t)||(compact===e.id&&terms.length===1));
   const apiOk=/^\d{2}\s\d{3}\s\d{5}$/.test(q)&&e.tokens.has(compact);
   if(!ok&&!apiOk)continue;
   if(e.unit)out.push({kind:"unit",id:e.unit.id,status:e.unit.status,label:e.unit.type+" "+e.unit.id});
   else out.push({kind:"well",id:e.well.api,status:"well",label:e.well.name+" ("+e.well.api+")"});
  }
  return out.slice(0,limit);
 }
 function renderSearch(){
  results.replaceChildren();
  if(!active()||!search.value.trim())return;
  const found=doSearch(search.value);
  if(!found.length){const d=document.createElement("div");d.textContent="CHECK · No matching spacing units or fallback wells in the regional file.";results.append(d);return;}
  for(const f of found){
   const b=document.createElement("button");b.type="button";b.style.cssText="display:block;width:100%;text-align:left;margin:2px 0;font-size:11px";
   b.textContent=f.label+(f.status==="partial"?" · partially drawn":f.status==="none"?" · not drawn (exception)":"");
   b.disabled=f.status==="none";
   b.addEventListener("click",()=>{if(f.kind==="unit")selectUnit(f.id,true);else selectWell(f.id,true);});
   results.append(b);
  }
 }
 let searchTimer=0;
 search.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(renderSearch,150);});

 function clickRecords(latlng){
  if(!active()||!latlng)return [];
  const out=[];
  for(const w of wellsAt(latlng).slice(0,8))out.push({kind:"spacingWellPath",label:"Well path · footage-stated bottom · "+w.name,
   preview:["API "+w.api+" · no drawable spacing unit"],source:"OCD wells and bottom holes; display only",
   available:active,open:()=>selectWell(w.api,false),record:()=>wellRecord(w)});
  const us=unitsAt(latlng.lng,latlng.lat);
  for(const u of us.slice(0,20))out.push({kind:"spacingUnit",label:u.type+" "+u.id,
   preview:[u.acres?u.acres+" dedicated acres · pool "+u.pool:"Pool "+u.pool,u.drawn+" of "+u.tracts.length+" tracts drawn"],
   source:"OCD Interface v1.1 acreage and spacingunit; BLM CadNSDI PLSS Intersected",
   available:active,open:()=>selectUnit(u.id,false),record:()=>unitRecord(u)});
  if(us.length>20)out.push({kind:"spacingUnitMore",label:(us.length-20)+" more spacing units at this point",preview:[],source:"OCD",available:active,record:()=>({more:us.slice(20).map(u=>u.id).join(", ")})});
  return out;
 }
 window.NMClickPanelUI?.register(clickRecords);

 async function sync(){
  const token=++seq;
  controls.hidden=!box.checked;
  if(!box.checked){
   if(map.hasLayer(layer))map.removeLayer(layer);
   selected=null;clearTimeout(searchTimer);search.value="";results.replaceChildren();selection.replaceChildren();
   try{window.NMClickPanelUI?.refresh();}catch{}
   return;
  }
  note.textContent="Loading spacing units…";
  try{
   await ensure();
   if(token!==seq||!box.checked)return;
   if(!map.hasLayer(layer))layer.addTo(map);
   note.textContent="CHECK · Well links and fallback wells cover only Lea and Eddy. In the December 29, 2026 file, 21 units list tracts in other counties and 13 have no OCD acreage rows. County coverage elsewhere is incomplete. "+data.counts.full.toLocaleString()+" fully drawn · "+data.counts.partial.toLocaleString()+" partially drawn · "+data.counts.none.toLocaleString()+
    " not drawn. "+data.fallbackWells.filter(w=>w.bottoms?.length).length.toLocaleString()+" producing wells without a drawable unit have teal paths to red, footage-stated bottoms. Wells with unavailable bottoms have no path or bottom marker. Paths are display only.";
   for(const [file,label] of [["units","Unit checks"],["tracts","Tract checks"]]){
    const link=document.createElement("a");
    link.href="coverage/spacing-"+file+".csv";link.download="spacing-"+file+".csv";
    link.textContent=label+" (CSV)";note.append(" ",link);
   }
   renderSearch();
  }catch(e){
   if(token!==seq)return;
   console.error("Spacing units could not load",e);
   box.checked=false;box.dispatchEvent(new Event("change"));
   const st=$("status");if(st)st.textContent="Spacing units could not load: "+(e.message||e)+". Toggle to retry.";
  }
 }
 box.autocomplete="off";
 box.addEventListener("change",sync);
 const api={
  status:()=>({checked:!!box.checked,loaded:!!data,on:active(),renderer:active()&&renderer?renderer.name:null,gpu:active()&&renderer?renderer.gpu:null,
   drawn:active()?{...last}:{units:0,polygons:0,wellPaths:0,bottomHoles:0},selected:active()&&selected?(selected.kind==="unit"?selected.unit.id:selected.well.api):null}),
  search:doSearch,selectUnit,selectWell,unitsAt:unitsAt,
  clicksAt:latlng=>clickRecords(latlng),
  pixels:()=>active()&&renderer?renderer.pixels():0,
  getUnit:id=>active()&&byId.has(String(id))?unitRecord(byId.get(String(id))):null,
  fallbackWells:()=>active()?data.fallbackWells.map(w=>JSON.parse(JSON.stringify(w))):[],
  testFallback: (api,g)=>{if(!active())return null;const w=data.fallbackWells.find(x=>digits(x.api)===digits(api));return w?fallbackTest(w,g):null;},
  geometry:id=>{if(!active())return null;const u=byId.get(String(id));if(!u)return null;return unitGeomIds(u).map(i=>({objectid:data.geometries[i][0],polygons:data.geometries[i][1]}));}
 };
 if(box.checked)sync();
 return api;
}
window.NMSpacingUnits={mount};
})();
