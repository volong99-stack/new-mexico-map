/* OCD Interface v1.1 · read-only source browser. Uses the existing map's actual
   marker objects and visibility tests. Never writes to well, lease or DCA data. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const ftp = window.NMFTP;
  const num = n => Number(n).toLocaleString("en-US");
  const ids = ["wellhistory","wchistory","punevent","wcproduction","wcinjection","podwc"];
  const statuses = {matched:"Linked",unmatched:"Unmatched",ambiguous:"Ambiguous",nonspatial:"Nonspatial"};
  const grouping = [
    ["Wells & completions", ids],
    ["Facilities & directories", ["facility","ogrid","ogridroles","pool","property","spacingunit","acreage"]],
    ["Points of disposition", ["pod","podvolume","podstorage","othervolume"]],
    ["Natural gas waste", Object.keys(ftp.tables).filter(t=>t.includes("gaswaste"))]
  ];
  const keySize = 30, rowSize = 15;
  const build = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const button = (label, fn, cls) => {
    const el = build("button", label, cls);
    el.type = "button";
    el.addEventListener("click", fn);
    return el;
  };
  const display = (t,k) => {
    if (k == null || k === "") return "Missing key";
    return ids.includes(t) ? k.replace(/^(\d{2})(\d{3})(\d{5})$/, "$1-$2-$3") : k;
  };
  const canonical = (t,k) => ids.includes(t) && /^30-\d{3}-\d{5}$/.test(k) ? k.replaceAll("-","") : k;
  const same = (t,a,b) => canonical(t,a) === canonical(t,b);
  const missing = v => v == null || String(v).trim() === "";
  const label = t => ftp.tables[t].label || t;
  const sourceDate = meta => (meta.reference ? "Workbook modified " : "ZIP member dated ") + meta.stamp;
  const panel = build("dialog");
  panel.id = "nmftp-panel";
  panel.setAttribute("aria-labelledby","nmftp-title");
  // Only static markup is parsed. All source values below use textContent.
  panel.innerHTML = `
    <div class="nf-head">
      <div><div class="nf-kicker">NEW MEXICO &nbsp; / &nbsp; OCD INTERFACE v1.1</div>
        <h2 id="nmftp-title">FTP records</h2></div>
      <div class="nf-actions">
        <button id="nmftp-coverage" type="button">Coverage</button>
        <button id="nmftp-close" type="button" aria-label="Close FTP records" title="Close (Esc)">×</button>
      </div>
    </div>
    <div class="nf-body">
      <div class="nf-left">
        <div class="nf-controls">
          <div class="nf-source-choice"><label for="nmftp-table">Source table</label>
            <button type="button" id="nmftp-info" class="nf-text">Table notes &amp; codes</button></div>
          <select id="nmftp-table"></select>
          <div class="nf-query">
            <label for="nmftp-search" id="nmftp-key-name">Identifier</label>
            <label for="nmftp-filter">Map link</label>
            <input id="nmftp-search" type="search" autocomplete="off" spellcheck="false" autofocus>
            <select id="nmftp-filter">
              <option value="all">All keys</option><option value="matched">Linked</option>
              <option value="exceptions">All exceptions</option><option value="nonspatial">Nonspatial</option>
              <option value="unmatched">Unmatched</option><option value="ambiguous">Ambiguous</option>
            </select>
          </div>
          <div id="nmftp-key-hint" class="nf-muted"></div>
        </div>
        <div id="nmftp-count" class="nf-strip" role="status"></div>
        <div id="nmftp-results" aria-label="Matching source identifiers"></div>
        <div id="nmftp-keys-pages" class="nf-pager"></div>
      </div>
      <div class="nf-right">
        <div class="nf-nav">
          <button type="button" id="nmftp-browse">‹ Browse keys</button>
          <button type="button" id="nmftp-back">‹ Back</button>
          <span id="nmftp-source"></span>
        </div>
        <div id="nmftp-detail" tabindex="-1" aria-label="Source details"></div>
      </div>
    </div>`;
  document.body.append(panel);
  const opener = button("FTP records", () => open());
  opener.id = "nmftp-open";
  opener.setAttribute("aria-haspopup","dialog");
  opener.setAttribute("aria-controls",panel.id);
  document.querySelector("#side .qa-tag").append(" · ",opener);
  const table = $("nmftp-table"), search = $("nmftp-search"), filter = $("nmftp-filter");
  const results = $("nmftp-results"), detail = $("nmftp-detail"), back = $("nmftp-back");
  const used = new Set();
  for(const [name,tables] of [...grouping,["Other source tables",Object.keys(ftp.tables)]]){
    const group = build("optgroup");
    group.label = name;
    for(const t of tables) if(Object.hasOwn(ftp.tables,t) && !used.has(t)){
      used.add(t);
      group.append(new Option(label(t),t));
    }
    if(group.children.length) table.append(group);
  }
  let listJob = 0, rowJob = 0, timer, start = 0, key = null, pos = 0, history = [], view = "overview";
  let selectedReference=null;
  const remember = () => {
    const refs=$("nmftp-references");
    const refOffset=refs?.open?Number(refs.dataset.offset||0):null;
    history.push({t:table.value, q:search.value, f:filter.value, start, key, pos, view, refOffset,
      anchor:view==="record"?selectedReference:null, y:detail.scrollTop, x:results.scrollTop});
    if(history.length > 60) history.shift();
    back.hidden = false;
  };
  function mode(single){
    panel.classList.toggle("nf-reading",single);
    back.hidden = !history.length;
    detail.scrollTop = 0;
  }
  function keyHint(t) {
    const meta = ftp.tables[t], api = ids.includes(t), structure = t.includes("gaswaste");
    $("nmftp-source").textContent = t + " · " + sourceDate(meta);
    $("nmftp-key-name").textContent = api ? "API10" : structure ? "Structure" : meta.by.join(" | ");
    search.placeholder = api ? "30-045-08708" : structure ? "W|30-045-08708" : meta.reference ? "wellhistory" : t==="facility" ? "fAPP…" : "ID or prefix";
    $("nmftp-key-hint").textContent = api ? "Enter all or part of an API10, with or without dashes." :
      structure ? "Use W|API for a well or F|ID for a facility. Search by prefix." :
      meta.reference ? "Search by source table name or prefix. Clear the search to browse all tables." :
      "Search by ID or prefix. Clear the search to browse all keys.";
    search.setAttribute("aria-describedby","nmftp-key-hint");
  }
  function pager(host,offset,size,total,action,unit){
    host.replaceChildren();
    if (!total) { host.hidden=true; return; }
    host.hidden=false;
    const prev=button("Previous",()=>action(Math.max(0,offset-size)));
    const next=button("Next",()=>action(offset+size));
    prev.disabled=offset===0;next.disabled=offset+size>=total;
    prev.setAttribute("aria-label","Previous "+unit);
    next.setAttribute("aria-label","Next "+unit);
    const range=build("span",num(offset+1)+"–"+num(Math.min(offset+size,total))+" of "+num(total));
    range.setAttribute("aria-live","polite");
    host.append(prev,range,next);
    if(total<=size)return;
    const current=Math.floor(offset/size)+1, pages=Math.ceil(total/size);
    const jump=build("form",null,"nf-jump"), field=build("input"), go=build("button","Go");
    field.id="nmftp-"+unit+"-page";
    field.type="number";field.inputMode="numeric";field.step="1";
    field.min="1";field.max=String(pages);field.required=true;field.value=String(current);
    field.setAttribute("aria-label","Page of "+unit);
    const out=build("span","of "+num(pages));out.id=field.id+"-total";
    field.setAttribute("aria-describedby",out.id);
    go.type="submit";go.setAttribute("aria-label","Go to "+unit+" page");
    jump.append("Page",field,out,go);
    jump.addEventListener("submit",event=>{
      event.preventDefault();
      const v=field.valueAsNumber;
      if(Number.isInteger(v)&&v>=1&&v<=pages&&v!==current)action((v-1)*size);
    });
    host.insertBefore(jump,next);
  }
  function badge(status) {
    const tag = build("span",statuses[status] || "CHECK","nf-badge");
    tag.dataset.status = status;
    return tag;
  }
  function highlight(){
    for(const b of results.querySelectorAll("[data-ftp-key]"))
      b.setAttribute("aria-pressed", String(key!==null && same(table.value,b.dataset.ftpKey,key)));
  }
  async function list(offset=0){
    clearTimeout(timer);
    const job=++listJob, t=table.value, q=search.value.trim(), f=filter.value;
    start=offset;
    keyHint(t);
    results.replaceChildren();
    const pages=$("nmftp-keys-pages"), count=$("nmftp-count");
    pages.hidden=true;
    count.textContent="Reading key index…";
    try {
      const data=await ftp.search(t,q,f,offset,keySize);
      if(job!==listJob)return;
      count.textContent=num(data.total)+(data.total===1?" key":" keys")+"  ·  "+num(ftp.tables[t].rows)+" rows in table";
      for(const item of data.items){
        const b=button("",()=>{remember();read(item.key);},"nf-key");
        b.dataset.ftpKey=item.key;
        const cell=build("span");
        cell.append(build("strong",display(t,item.key)),build("small",num(item.count)+(item.count===1?" row":" rows")));
        b.append(cell,badge(item.status));
        results.append(b);
      }
      if(!data.items.length) results.append(build("p","No matching keys. Check the table, prefix and map link filter.","nf-message"));
      results.scrollTop=0;highlight();
      pager(pages,offset,keySize,data.total,i=>list(i),"keys");
    } catch {
      if(job!==listJob)return;
      count.textContent="CHECK · Key index unavailable";
      results.append(build("p","The source index could not be loaded. Coverage totals remain available.","nf-message"),button("Retry",()=>list(offset)));
    }
  }
  function notices(parent){
    const section=build("details",null,"nf-notes");
    section.append(build("summary","Source dates & limitations"));
    for(const text of ftp.notices || [])section.append(build("p",text));
    parent.append(section);
  }
  function codebook(t){
    const fields=Object.entries(ftp.tables[t].codes||{}).filter(([,values])=>Array.isArray(values)&&values.length);
    if(!fields.length)return null;
    const section=build("details",null,"nf-notes nf-codes");
    section.append(build("summary","Code definitions · "+fields.length+(fields.length===1?" field":" fields")));
    section.addEventListener("toggle",()=>{
      if(!section.open||section.children.length>1)return;
      for(const [name,pairs] of fields){
        const group=build("details",null,"nf-code-group");
        group.append(build("summary",name+" · "+num(pairs.length)+(pairs.length===1?" code":" codes")));
        group.addEventListener("toggle",()=>{
          if(!group.open||group.children.length>1)return;
          const list=build("dl",null,"nf-fields");
          for(const [value,definition] of pairs)
            list.append(build("dt",missing(value)?"Blank code":value),build("dd",definition||"CHECK · Definition unavailable"));
          group.append(list);
        });
        section.append(group);
      }
    });
    return section;
  }
  function stats(t){
    const meta=ftp.tables[t], grid=build("div",null,"nf-stats");
    for (const [name,caption] of Object.entries(statuses)){
      const b=button("",()=>{
        remember();
        filter.value=name;search.value="";overview();list();search.focus();
      });
      b.append(build("span",caption),build("strong",num(meta[name])));
      grid.append(b);
    }
    return grid;
  }
  function overview(focus=false){
    view=focus?"notes":"overview";
    ++rowJob;key=null;pos=0;highlight();mode(focus);keyHint(table.value);
    const t=table.value,meta=ftp.tables[t];
    detail.replaceChildren(build("div","OCD PUBLIC FTP  /  SNAPSHOT 2026-12-19","nf-kicker"),build("h2",label(t)),
      build("p",num(meta.rows)+" source rows  ·  "+num(meta.keys)+" distinct keys  ·  "+sourceDate(meta),"nf-muted"),
      stats(t),build("p",meta.reason,"nf-check"));
    const codes=codebook(t);
    if(codes)detail.append(codes);
    detail.append(build("h3","Reading these records"),
      build("p","Select a key to see its source rows and follow exact identifiers to other tables. Counts describe this table only. Each XML and ZIP pair counts once."),
      build("p","Map links use the existing API10 or facility ID. Source rows remain searchable when a map layer is hidden. Map selection respects all layer and filter settings."),
      build("p","API10 identifies the well. Bore branches and legal relationships require separate evidence. Disposition volumes stay with the POD. Injection and production remain separate."),
      build("p","Source dates vary. A zero is a reported value. Missing values stay missing. Derived labels and links do not change the original measurements or estimates."));
    notices(detail);
    if(focus)detail.focus({preventScroll:true});
  }
  function coverage(save=true){
    if(save&&view!=="coverage")remember();
    view="coverage";++rowJob;mode(true);
    $("nmftp-source").textContent="Saved 2026-12-19";
    detail.replaceChildren(build("h2","Statewide coverage"),build("p","Counts are source rows. Select a table to inspect its records. Linked rows use identifiers on this map. Other rows remain available for review."));
    const wrap=build("div",null,"nf-scroll"),grid=build("table",null,"nf-coverage");
    const head=grid.createTHead().insertRow();
    for(const col of ["Table","Source",...Object.values(statuses)])head.append(build("th",col));
    const body=grid.createTBody();
    for(const t of used) {
      const row=body.insertRow();
      row.insertCell().append(button(label(t),()=>{remember();browse(t);},"nf-text"));
      for(const name of ["rows",...Object.keys(statuses)])row.insertCell().textContent=num(ftp.tables[t][name]);
    }
    wrap.append(grid);detail.append(wrap);notices(detail);
    detail.focus({preventScroll:true});
  }
  // Navigation uses only loaded, visible marker objects, never raw FTP coordinates.
  function visible(target) {
    if (!target || !$("map")?.clientWidth || $("map").hidden) return null;
    if(target.kind==="well" && $("lyWells").checked) {
      const id = target.id.replaceAll("-","");
      const p = wellsByApi?.[id];
      return p && !p.manual && !duplicateOfficialAPIs.has(id) && nmWellVisible(p) && map.hasLayer(wellsLayer) ? p : null;
    }
    if(target.kind==="facility" && $("lyFacilities").checked && map.hasLayer(nmSymbols.facilities)){
      const found=nmSymbols.facilities.getLayers().filter(m=>m.feature?.properties?.id===target.id);
      if(found.length===1 && map.hasLayer(found[0]))return found[0];
    }
    return null;
  }
  function mapLink(target,container){
    if(!target)return;
    const el=button("Show on map",()=>{
      const marker=visible(target);
      if(!marker){el.disabled=true;note.hidden=false;return;}
      panel.close();
      if(target.kind==="well")nmOpenPickedWell(marker);
      else openListFeature("facilities",marker);
    },"nf-primary");
    el.id="nmftp-map";
    const name=target.kind==="well"?"Wells":"Facilities";
    const note=build("small","Open the 2D map and check "+name+" and its filters to show this point.","nf-muted");
    el.disabled=!visible(target);note.hidden=!el.disabled;
    container.append(el,note);
  }
  function follow(t,k){
    if(!Object.hasOwn(ftp.tables,t))return;
    remember();browse(t,k);
  }
  function links(items, title, t, k, showKey=false){
    const wrap=build("div",null,"nf-links"), seen=new Set();
    for(const {table:dest,key:id} of items || []){
      if(!Object.hasOwn(ftp.tables,dest)||id==null||id===""||(t===dest&&same(t,id,k)))continue;
      const unique=dest+"\0"+id;
      if(seen.has(unique))continue;
      seen.add(unique);
      const link=button(label(dest)+(showKey?" · "+display(dest,id):""),()=>follow(dest,id));
      link.dataset.ftpTable=dest;link.dataset.ftpLink=id;wrap.append(link);
    }
    if(wrap.children.length)wrap.prepend(build("strong",title));
    return wrap;
  }
  function shortcuts(t,k) {
    const targets=[];
    let api=ids.includes(t)?display(t,k):"",facility=t==="facility"?k:"";
    if(t.includes("gaswaste")){
      if(k.startsWith("W|"))api=display("wellhistory",k.slice(2));
      else if(k.startsWith("F|"))facility=k.slice(2);
    }
    if(/^30-\d{3}-\d{5}$/.test(api))for(const dest of ids)targets.push({table:dest,key:api});
    if(facility)targets.push({table:"facility",key:facility});
    if(facility||/^30-\d{3}-\d{5}$/.test(api))for(const dest of used)if(dest.includes("gaswaste")&&(facility||dest.startsWith("upstream")))
      targets.push({table:dest,key:facility?"F|"+facility:"W|"+api});
    return links(targets,"Look up this ID in",t,k);
  }
  // These are navigation pointers. The target row must still carry this exact ID
  // and the original XML ordinal before the browser highlights the reference.
  const refFields={pod:"pod_idn",pool:"pool_idn",property:"prod_prop_idn",spacingunit:"spc_unit_idn",ogrid:"ogrid_cde"};
  function references(t,k,job,restoreOffset){
    if(location.protocol!=="file:"||!Object.hasOwn(refFields,t)||!/^\d+$/.test(k)||!/[1-9]/.test(k))return;
    const dest=t==="pod"?"podwc":"wchistory", field=refFields[t], size=10;
    const group=build("details",null,"nf-notes"), summary=build("summary","Find source references");
    group.id="nmftp-references";
    const info=build("p","Look back through "+label(dest)+" for the literal "+field+" value "+k+" across all dates. A matching ID alone does not prove a current or legal relationship. Volumes remain with the original reporting record. No volume is allocated to a well.");
    const progress=build("div",null,"nf-muted"), items=build("div"), controls=build("div",null,"nf-pager");
    progress.id="nmftp-reference-count";progress.setAttribute("role","status");
    items.id="nmftp-reference-results";controls.id="nmftp-references-pages";controls.hidden=true;
    group.append(summary,info,progress,controls,items);
    detail.append(group);
    let request=0;
    async function loadPage(offset){
      const ticket=++request;
      group.dataset.offset=String(offset);
      items.replaceChildren();controls.hidden=true;
      progress.textContent="Reading source references…";
      try{
        const page=await ftp.references(t,k,offset,size);
        if(job!==rowJob||ticket!==request||!group.isConnected)return;
        if(page.items.length!==Math.min(size,Math.max(0,page.total-offset)))throw Error("Incomplete references");
        const batch=document.createDocumentFragment();
        for(const hit of page.items){
          if(hit.table!==dest||typeof hit.key!=="string"||!Number.isSafeInteger(hit.index)||hit.index<0||
            !Number.isSafeInteger(hit.ordinal)||hit.ordinal<1)throw Error("Invalid source pointer");
          const link=button("",()=>{
            if(job!==rowJob||ticket!==request)return;
            remember();
            browse(dest,hit.key,{ordinal:hit.ordinal,index:hit.index,field,value:k});
          },"nf-key");
          link.dataset.ftpReference=String(hit.ordinal);
          link.dataset.ftpApi=hit.key;
          link.dataset.ftpIndex=String(hit.index);
          link.append(build("strong",hit.key?"API "+display(dest,hit.key):"CHECK · Missing API10"),
            build("span",dest+" · Row "+num(hit.ordinal)));
          batch.append(link);
        }
        progress.textContent=page.total?num(page.total)+(page.total===1?" source row":" source rows"):"No source references to this ID in "+label(dest)+".";
        pager(controls,offset,size,page.total,loadPage,"references");
        items.append(batch);
      }catch{
        if(job!==rowJob||ticket!==request)return;
        progress.textContent="CHECK · Source references could not be loaded. This does not establish their absence.";
        items.append(button("Retry",()=>loadPage(offset)));
      }
    }
    group.addEventListener("toggle",()=>{if(group.open&&!request)loadPage(0);});
    if(restoreOffset!=null){
      group.open=true;
      return loadPage(restoreOffset);
    }
  }
  function record(t,k,item,first){
    const {row,ordinal,period,basis,units}=item,meta=ftp.tables[t];
    const box=build("details",null,"nf-record");
    box.dataset.ftpOrdinal=String(ordinal);
    box.open=first;
    const head=build("summary");
    const tag=build("span",(meta.reference?"Sheet row ":"Row ")+num(ordinal),"nf-ordinal");
    const amount = ["prod_amt","inj_amt","dispn_amt","volume"].find(f=>Object.hasOwn(row,f));
    const valueWithUnit = field => missing(row[field])?"Missing":row[field]+" "+(units||"· CHECK units");
    const title = [period,row.well_name,row.name,row.ogrid_nam,row.pool_nam,row.prod_prop_nam,
      meta.reference?row.column:null,meta.reference?row.code:null,meta.reference?row.decode:null,
      row.prd_knd_cde || row.inj_knd_cde,row.status || row.wc_stat_cde,
      amount ? valueWithUnit(amount) : null,
      t==="podstorage"?"Opening "+valueWithUnit("bom_amt")+" · Closing "+valueWithUnit("eom_amt"):null,
      row.amend_ind ? "Amendment "+row.amend_ind : null].filter(v=>!missing(v));
    head.append(tag,build("span",title.join(" · ")||"View fields"));
    box.append(head,build("div",[basis||"Source record · measurement basis unverified",units].filter(Boolean).join("  ·  "),"nf-basis"));
    box.append(links(item.links,"Look up source identifiers",t,k,true));
    const fields=build("dl",null,"nf-fields");
    for(const field of meta.fields){
      const value=row[field],term=build("dt",field),def=meta.definitions?.[field];
      if(def)term.append(build("small",def));
      const data=build("dd",missing(value)?"Missing":value,missing(value)?"nf-missing":"");
      // Decode only one exact table/field code. Codes qualified by a product
      // stay in the full reference list unless an exact raw match exists.
      const decoded=missing(value)?[]:(meta.codes?.[field]||[]).filter(([code])=>String(code).trim()===String(value).trim());
      if(decoded.length===1&&!missing(decoded[0][1]))data.append(build("small",decoded[0][1]));
      if(meta.units?.[field])data.append(build("small",meta.units[field]));
      fields.append(term,data);
    }
    box.append(fields);
    return box;
  }
  function csv(t,k,page){
    const meta=ftp.tables[t];
    const rows=[["source_table",meta.reference?"workbook_modified_date":"member_date",meta.reference?"worksheet_row":"source_row","lookup_key","map_link","reporting_period","basis","units","missing_fields",...meta.fields]];
    for(const item of page.items)rows.push([t,meta.stamp,item.ordinal,k,page.status,item.period,item.basis,item.units,
      meta.fields.filter(f=>missing(item.row[f])).join("|"),...meta.fields.map(f=>item.row[f])]);
    const quote = v => {
      const raw=String(v??"");
      const safe=/^\s*[=+@-]/.test(raw)&&!/^[-+]?\d+(\.\d+)?([Ee][+-]?\d+)?$/.test(raw)?"'"+raw:raw;
      return '"'+safe.replaceAll('"','""')+'"';
    };
    const text=rows.map(row=>row.map(quote).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob(["\uFEFF"+text+"\r\n"],{type:"text/csv;charset=utf-8"}));
    const a=build("a");a.href=url;
    a.download="nm-ocd-"+t+"-"+(k||"missing").replace(/[^\w-]+/g,"-")+"-row-"+page.items[0].ordinal+".csv";
    a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  async function read(k,offset=0,anchor=null,refOffset=null){
    view="record";selectedReference=anchor;
    const t=table.value, job=++rowJob, meta=ftp.tables[t];
    key=canonical(t,k);pos=offset;highlight();mode(true);keyHint(t);
    const heading=build("h2",display(t,key));
    detail.replaceChildren(build("div",label(t),"nf-kicker"),heading);
    const top=build("div",null,"nf-actions");detail.append(top);
    detail.append(shortcuts(t,key));
    const loading=build("p","Reading indexed rows…","nf-muted");
    loading.setAttribute("role","status");detail.append(loading);detail.focus({preventScroll:true});
    try{
      const page=await ftp.read(t,key,offset,rowSize);
      if(job!==rowJob)return;
      loading.remove();
      if(!page.total){
        detail.append(build("p","CHECK · No record with this exact ID in "+label(t)+". An absent row does not establish a zero amount or an inactive well.","nf-check"));
        return;
      }
      if(anchor){
        const item=page.items[anchor.index-offset];
        if(!item||item.ordinal!==anchor.ordinal||String(item.row[anchor.field]??"").trim()!==anchor.value){
          detail.append(build("p","CHECK · The source row, position or identifier differs from the reference. No record was selected.","nf-check"));
          return;
        }
      }
      top.append(badge(page.status),build("strong",num(page.total)+(page.total===1?" source row":" source rows")));
      if(page.status==="matched")mapLink(page.target,top);
      else detail.append(build("p","CHECK · "+(key===""?"Missing or invalid identifier. ": "")+meta.reason,"nf-check"));
      const restoring=references(t,key,job,refOffset);
      if(!page.items.length){
        detail.append(build("p","Row details are available in the installed New Mexico Map. This view includes the source index and coverage counts.","nf-check"));
        return;
      }
      const save=button("Export page CSV",()=>csv(t,key,page));save.id="nmftp-export";top.append(save);
      const pagination=build("div",null,"nf-pager");pagination.id="nmftp-rows-pages";
      pager(pagination,offset,rowSize,page.total,i=>read(k,i),"rows");
      const order=meta.reference?"OCD worksheet order · row numbers refer to the original sheet.":"OCD source order · dates and links are contextual.";
      detail.append(pagination,build("p",order+" Zero is a value. Missing fields are shown explicitly.","nf-muted"));
      page.items.forEach((item,i)=>{
        const chosen=anchor&&i+offset===anchor.index;
        const box=record(t,key,item,anchor?chosen:i===0);
        if(chosen){
          box.id="nmftp-linked-row";
          box.querySelector("summary").append(build("small"," · "+anchor.field+" "+anchor.value));
        }
        detail.append(box);
      });
      const codes=codebook(t);
      if(codes)detail.append(codes);
      notices(detail);
      if(anchor){
        const ref=$("nmftp-linked-row");
        ref?.querySelector("summary")?.focus({preventScroll:true});
        ref?.scrollIntoView({block:"nearest"});
      }
      if(restoring)await restoring;
    } catch (err){
      if(job!==rowJob)return;
      loading.remove();
      detail.append(build("p","CHECK · The source rows could not be read. Open the installed New Mexico Map with its local data files. Missing access gives no evidence about the record.","nf-check"),button("Retry",()=>read(k,offset,anchor,refOffset)));
    }
  }
  async function browse(t,k=null,anchor=null){
    clearTimeout(timer);
    table.value=t;filter.value="all";search.value=k===null?"":canonical(t,k);
    const job=list();
    if(k!==null)await read(k,anchor?Math.floor(anchor.index/rowSize)*rowSize:0,anchor);else overview();
    await job;
  }
  async function open(t="wellhistory",k=null){
    if(!Object.hasOwn(ftp.tables,t))throw new RangeError("Unknown OCD table");
    history=[];
    if(!panel.open)panel.showModal();
    await browse(t,k==null?null:String(k));
    if(k===null&&panel.open&&key===null)search.focus();
  }
  back.onclick=async()=>{
    const prev=history.pop();if(!prev)return;
    table.value=prev.t;filter.value=prev.f;search.value=prev.q;
    const job=list(prev.start);
    if(prev.view==="coverage")coverage(false);
    else if(prev.key===null)overview(prev.view==="notes");
    else await read(prev.key,prev.pos,prev.anchor,prev.refOffset);
    await job;
    if(table.value===prev.t){results.scrollTop=prev.x;detail.scrollTop=prev.y;}
  };
  $("nmftp-browse").onclick=()=>{mode(false);search.focus();};
  $("nmftp-close").onclick=()=>panel.close();
  $("nmftp-coverage").onclick=()=>coverage();
  $("nmftp-info").onclick=()=>{if(view!=="notes")remember();overview(true);};
  panel.addEventListener("close",()=>{if(!panel.open){++rowJob;++listJob;clearTimeout(timer);}});
  for(const type of ["change","input","keydown","keyup","click","wheel","mousedown"])
    panel.addEventListener(type,e=>e.stopPropagation());
  table.onchange=()=>browse(table.value);
  filter.onchange=()=>{overview();list();};
  search.oninput=()=>{
    ++listJob;clearTimeout(timer);overview();results.replaceChildren();$("nmftp-keys-pages").hidden=true;
    $("nmftp-count").textContent="Searching…";timer=setTimeout(()=>list(),160);
  };
  search.onkeydown=async e=>{
    if(e.key!=="Enter")return;
    e.preventDefault();
    const value=search.value.trim(),t=table.value;
    await list();
    if(search.value.trim()!==value||t!==table.value)return;
    const hit=[...results.querySelectorAll("[data-ftp-key]")].find(b=>same(t,b.dataset.ftpKey,value));
    if(value&&hit)hit.click();else results.querySelector("button")?.focus();
  };
  // Add a source lookup only to the rendered official record, without touching
  // the feature selection, the original layer toggles or the map's hit testing.
  function contextual(host){
    for(const actions of host.querySelectorAll(".nm-well-actions")){
      if(actions.querySelector("[data-ftp-context]"))continue;
      const api=actions.querySelector("[data-well-hide]")?.dataset.wellHide;
      if(!api || !/^30-\d{3}-\d{5}$/.test(api))continue;
      const p=wellsByApi?.[api.replaceAll("-","")];
      if(!p||p.manual||!nmWellVisible(p))continue;
      const link=button("FTP records",()=>{if(nmWellVisible(p))open("wellhistory",api);},"nm-pick");
      link.dataset.ftpContext=api;actions.append(link);
    }
    for(const box of host.querySelectorAll('[data-section="facilities"] .mcp-detail')){
      if(box.querySelector("[data-ftp-context]"))continue;
      const tr=box.querySelector("tr");
      if(tr?.cells[0]?.textContent!=="Facility ID")continue;
      const id=tr.cells[1]?.textContent;
      if(!id)continue;
      const link=button("FTP records",()=>{if(visible({kind:"facility",id}))open("facility",id);},"nm-pick");
      link.dataset.ftpContext=id;box.prepend(link);
    }
  }
  for(const host of [$("wellSpot"),$("mcp-panel")].filter(Boolean)){
    new MutationObserver(()=>contextual(host)).observe(host,{subtree:true,childList:true});
    contextual(host);
  }
  window.NMFTPUI=Object.freeze({open});
})();
