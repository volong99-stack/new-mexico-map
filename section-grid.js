/* Compact view of data/sections.js. The original file is retained for fallback.
 * Decode the source-order index once. Geometry arrays for GeoJSON consumers
 * materialize only on first access, separately for each feature. */
(function (root) {
  "use strict";
  const byFeature = new WeakMap();
  let xy;

  function geometry() {
    const row = byFeature.get(this);
    let start = row.start;
    const polygons = row.ends.map(ends => ends.map(end => {
      const ring = [];
      for (; start < end; start += 2) ring.push([xy[start], xy[start + 1]]);
      return ring;
    }));
    const value = row.multi ? {type:"MultiPolygon", coordinates:polygons}
                            : {type:"Polygon", coordinates:polygons[0]};
    Object.defineProperty(this, "geometry", {value, writable:true, enumerable:true, configurable:true});
    return value;
  }

  function unpack(pack) {
    if (pack.version !== 1) throw Error("Unknown section index format");
    const buf = Uint8Array.fromBase64 ? Uint8Array.fromBase64(pack.data) :
      Uint8Array.from(atob(pack.data), c => c.charCodeAt(0));
    let offset = 0, pos = 0, fix = 0, x = 0, y = 0;
    const coords = new Float64Array(pack.values);
    const features = [];
    // Unsigned variable-length integers, with zigzag deltas in 1/100000
    // degree units. Exact exceptions are stored as source doubles.
    function read() {
      let n = 0, shift = 0, byte;
      do {
        if (shift > 28 || offset >= buf.length) throw Error("Invalid section index");
        byte = buf[offset++];
        n |= (byte & 127) << shift;
        shift += 7;
      } while (byte & 128);
      return n;
    }
    function delta() {
      const n = read();
      return (n >>> 1) ^ -(n & 1);
    }
    function coordinate(n) {
      const exact = pack.precise[fix];
      return exact && exact[0] === pos ? pack.precise[fix++][1] : n / 100000;
    }
    for (let i=0; i<pack.count; ++i) {
      const label = pack.labels[read()], sec = read(), count = read(), start = pos;
      const properties = {key:label[0]+" S"+sec, twp:label[0], sec, plssid:label[1]};
      if (label.length === 4) properties.division = label[3];
      properties.county = label[2];
      let west=Infinity, south=Infinity, east=-Infinity, north=-Infinity, sx=0, sy=0;
      const ends = [];
      for (let p=0; p<(count || 1); ++p) {
        const rings = [];
        for (let r=read(); r>0; --r) {
          for (let n=read(); n>0; --n) {
            const lon = coordinate(x += delta()); coords[pos++] = lon;
            const lat = coordinate(y += delta()); coords[pos++] = lat;
            west=Math.min(west,lon); south=Math.min(south,lat);
            east=Math.max(east,lon); north=Math.max(north,lat);
            sx+=lon; sy+=lat;
          }
          rings.push(pos);
        }
        ends.push(rings);
      }
      const feature = {type:"Feature", properties};
      const n = (pos-start)/2;
      byFeature.set(feature, {start, ends, multi:!!count, box:[west,south,east,north], center:[sy/n,sx/n]});
      Object.defineProperty(feature,"geometry",{get:geometry,enumerable:true,configurable:true});
      features.push(feature);
    }
    if (offset!==buf.length || pos!==coords.length || fix!==pack.precise.length)
      throw Error("Incomplete section index");
    xy = coords;
    root.NM_SECTIONS = {type:"FeatureCollection", features};
  }

  // Leaflet 1.9.4 Canvas. Use one path in the renderer so a statewide drag
  // doesn't dispatch events to 110,064 individual layers. Keep a polygon
  // per source row for the list, CSV, bounds, filters, styles and hit tests.
  function build(geo, renderer, centers) {
    if (!xy || !(renderer instanceof L.Canvas) || !byFeature.has(geo.features[0])) return null;
    const projected = new Float64Array(xy.length);
    const ll = L.latLng(0,0);
    let overview=null;
    // Canvas only. Skip intermediate survey vertices along nearly straight
    // edges. Test every omitted vertex against the finite replacement segment
    // at the largest overview zoom (9). Hit tests, bounds, labels, geometry
    // exports and detail zooms keep using the complete source buffer.
    const steps = new Uint8Array(xy.length / 2);
    const epsilon2 = (0.04 / 512) ** 2;
    function overviewStep(i, end) {
      const x=projected[i], y=projected[i+1];
      const limit=Math.min(end-2,i+32);
      let j=i+4;
      extend: for(;j<=limit;j+=2){
        const dx=projected[j]-x, dy=projected[j+1]-y, len=dx*dx+dy*dy;
        if(!len)break;
        for(let k=i+2;k<j;k+=2){
          const u=projected[k]-x, v=projected[k+1]-y;
          const along=u*dx+v*dy, cross=u*dy-v*dx;
          if(along<0 || along>len || cross*cross>epsilon2*len)break extend;
        }
      }
      return steps[i/2]=(j-i)/2-1;
    }
    function prepareOverview(c,map,scale,origin) {
      const row=c.row,tol=c._clickTolerance();
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      const final=row.ends[row.ends.length-1],last=final[final.length-1];
      const mercator=map.options.crs===L.CRS.EPSG3857;
      for(let i=row.start;i<last;i+=2){
        if(!projected[i]){
          if(mercator){
            // Native Web Mercator in zoom-zero pixels for these NM vertices.
            // Avoid allocating and immediately discarding a Point per vertex.
            const sin=Math.sin(xy[i+1]*Math.PI/180);
            projected[i]=128+xy[i]*(128/180);
            projected[i+1]=128-(64/Math.PI)*Math.log((1+sin)/(1-sin));
          }else{
            ll.lng=xy[i];ll.lat=xy[i+1];
            const p=map.project(ll,0);
            projected[i]=p.x;projected[i+1]=p.y;
          }
        }
        const x=projected[i]*scale-origin.x,y=projected[i+1]*scale-origin.y;
        minX=Math.min(x,minX);minY=Math.min(y,minY);
        maxX=Math.max(x,maxX);maxY=Math.max(y,maxY);
      }
      if(c._parts.length)c._parts=[];
      c.whole=true;
      c._rawPxBounds=null;
      c._pxBounds=new L.Bounds(new L.Point(minX-tol,minY-tol),new L.Point(maxX+tol,maxY+tol));
    }
    function trace(c,ctx){
      const {scale,origin}=overview;
      let i=c.row.start;
      for(const polygon of c.row.ends)for(const end of polygon){
        const firstX=projected[i]*scale-origin.x,firstY=projected[i+1]*scale-origin.y;
        ctx.moveTo(firstX,firstY);
        // Retain tiny rings and at least three distinct vertex positions.
        const next=k=>k+2*(steps[k/2]||overviewStep(k,end));
        const second=next(i);
        const tiny=second>=end-4 || next(second)>=end-2;
        while(i<end-4){
          i=tiny?i+2:next(i);
          if(i<end-2)ctx.lineTo(projected[i]*scale-origin.x,projected[i+1]*scale-origin.y);
        }
        ctx.lineTo(firstX,firstY);
        i=end;
      }
    }
    function paintOverview(renderer,visible){
      const ctx=renderer._ctx;
      let first=null,n=0;
      function flush(){
        if(first)renderer._fillStroke(ctx,first);
        first=null;n=0;
      }
      for(const c of visible){
        if(renderer._redrawBounds&&!c._pxBounds.intersects(renderer._redrawBounds))continue;
        const o=c.options;
        // Only consecutive empty cells share a canvas path. Never batch
        // a split fill, a reported zero or a production measurement.
        const empty=o.fillColor==="#e8e2d4"&&!o.nmRight;
        if(first&&(!empty||n===80||o.fillOpacity!==first.options.fillOpacity))flush();
        if(!first){ctx.beginPath();first=c;}
        trace(c,ctx);n++;
        if(!empty)flush();
      }
      flush();
    }
    const Cell = L.Polygon.extend({
      options:{weight:0.5,color:"#8a8272",fillOpacity:0.1,lineJoin:"bevel",lineCap:"butt"},
      initialize(feature) {
        this.feature = feature;
        this.row = byFeature.get(feature);
        this._renderer = renderer;
        this._parts = [];
        this.options=Object.create(Cell.prototype.options);
        centers[feature.properties.key] = this.row.center;
      },
      getBounds() {
        const b = this.row.box;
        return this._bounds ||= L.latLngBounds([b[1],b[0]],[b[3],b[2]]);
      },
      getLatLngs() {
        return this._latlngs ||= L.GeoJSON.geometryToLayer(this.feature).getLatLngs();
      },
      setStyle(style) {
        const change = this.options.weight !== style.weight;
        Object.assign(this.options, style);
        if (change && this._rawPxBounds) this._updateBounds();
        return this;
      },
      _containsPoint(pt) {
        if(!this._pxBounds?.contains(pt))return false;
        if(overview&&!this._parts.length){
          // Materialize only potential hits. Leaflet applies the same
          // winding and edge tests as on the detailed map.
          const {scale,origin}=overview;
          let i=this.row.start;
          for(const polygon of this.row.ends)for(const end of polygon){
            const ring=[];
            for(;i<end-2;i+=2)
              ring.push(new L.Point(projected[i]*scale-origin.x,projected[i+1]*scale-origin.y));
            this._parts.push(ring);i=end;
          }
        }
        return L.Polygon.prototype._containsPoint.call(this,pt);
      },
      projectCell(map, scale, origin, bounds, inner) {
        const row = this.row;
        let i = row.start, minX=Infinity, minY=Infinity, maxX=-Infinity, maxY=-Infinity;
        const rings = [];
        // For rings entirely inside the renderer, the first pass of Leaflet's
        // simplifier rejects consecutive near-duplicates. Avoid allocating
        // those Points at state scale. Leave edge clipping to Leaflet.
        const tol=this._clickTolerance(), smooth=this.options.smoothFactor=0.5;
        const box=row.box;
        const reduce=smooth && tol<7 && box[0]>inner.innerWest && box[2]<inner.innerEast &&
          box[1]>inner.innerSouth && box[3]<inner.innerNorth;
        for (const polygon of row.ends) for (const end of polygon) {
          // Polygon._convertLatLngs omits the closing duplicate for display.
          const ring = [];
          let prevX,prevY;
          for (; i<end-2; i+=2) {
            if (!projected[i]) {
              ll.lng=xy[i];ll.lat=xy[i+1];
              const point = map.project(ll,0);
              projected[i]=point.x; projected[i+1]=point.y;
            }
            const x=projected[i]*scale-origin.x, y=projected[i+1]*scale-origin.y;
            minX=Math.min(minX,x); minY=Math.min(minY,y);
            maxX=Math.max(maxX,x); maxY=Math.max(maxY,y);
            if(reduce && ring.length && i<end-4 && (x-prevX)**2+(y-prevY)**2<=smooth*smooth)continue;
            ring.push(new L.Point(x,y));
            prevX=x;prevY=y;
          }
          rings.push(ring);
          i=end;
        }
        this._rawPxBounds=new L.Bounds(new L.Point(minX,minY),new L.Point(maxX,maxY));
        this._pxBounds=new L.Bounds(new L.Point(minX-tol,minY-tol),new L.Point(maxX+tol,maxY+tol));
        this.whole=bounds.contains(this._pxBounds);
        if (this.whole) this._parts=rings;
        else {
          this._rings=rings;
          this._clipPoints();
          this._rings=null;
        }
        this._simplifyPoints();
      }
    });
    const cells = geo.features.map(feature => new Cell(feature));
    const Grid = L.Path.extend({
      initialize(options) { L.setOptions(this,options); },
      eachLayer(fn, ctx) { for (const c of cells) fn.call(ctx,c); return this; },
      getLayers() { return cells.slice(); },
      page(start, size) { return {count:cells.length, rows:cells.slice(start,start+size)}; },
      hasLayer(c) { return c instanceof Cell; },
      getBounds() {
        const bounds = L.latLngBounds([]);
        for (const c of cells) bounds.extend(c.getBounds());
        return bounds;
      },
      _project() {}, // Wait for the final padded Canvas bounds at moveend.
      _update() {
        const map = this._map, r = this._renderer;
        if (!map || r._postponeUpdatePaths) return;
        const b=r._bounds, origin=map.getPixelOrigin(), zoom=map.getZoom();
        const pan=this.origin?.equals(origin) && this.zoom===zoom;
        const nw=map.layerPointToLatLng(b.min.subtract([8,8]));
        const se=map.layerPointToLatLng(b.max.add([8,8]));
        const scale=map.getZoomScale(zoom,0);
        const innerNW=map.layerPointToLatLng(b.min.add([8,8]));
        const innerSE=map.layerPointToLatLng(b.max.subtract([8,8]));
        const inner={innerWest:innerNW.lng,innerNorth:innerNW.lat,innerEast:innerSE.lng,innerSouth:innerSE.lat};
        this._pxBounds=b;
        overview=zoom<10?{scale,origin}:null;
        this.origin=origin.clone();
        this.zoom=zoom;
        this.visible=[];
        for (const c of cells) {
          const box=c.row.box;
          if (box[0]>se.lng || box[2]<nw.lng || box[1]>nw.lat || box[3]<se.lat) {
            if (c._pxBounds) {
              c._parts=[];
              c._pxBounds=c._rawPxBounds=null;
            }
            continue;
          }
          if(overview){
            if(!pan||!c._pxBounds)prepareOverview(c,map,scale,origin);
            this.visible.push(c);
            continue;
          }
          if (!(pan && c._pxBounds && c.whole && b.contains(c._pxBounds)))
            c.projectCell(map,scale,origin,b,inner);
          if (c._parts.length) this.visible.push(c);
        }
      },
      _updatePath() {
        const r=this._renderer;
        if (!r._drawing) return;
        if (overview) return paintOverview(r,this.visible);
        for (const c of this.visible) {
          if (!r._redrawBounds || c._pxBounds.intersects(r._redrawBounds))
            r._updatePoly(c,true);
        }
      },
      _containsPoint(pt) { return this.visible.some(c=>c._containsPoint(pt)); },
      restyle() { if (this._map) this._renderer._requestRedraw(this); }
    });
    return new Grid({renderer});
  }
  root.NMSectionGrid = {unpack, build, bounds:f=>byFeature.get(f)?.box};
})(window);
