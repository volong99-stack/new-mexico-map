/* Classic scripts work directly from the map's file: entry without a service or file permissions. */
(() => {
  'use strict';
  const {tables,notices,block} = window.NMFTPManifest;
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  const cache=new Map(), pending=new Map(), incoming=new Map();
  const sourceTables=['wellhistory','wchistory','podwc','punevent','wcproduction','wcinjection'];
  const asAPI=v=>String(v).replace(/^(\d\d)-(\d{3})-(\d{5})$/,'$1$2$3');
  const dashed=v=>v.replace(/^(\d\d)(\d{3})(\d{5})$/,'$1-$2-$3');
  const normalize=(t,v)=>sourceTables.includes(t)?asAPI(v):String(v);
  function accept(token,data){
    if(pending.has(token)&&typeof data==='string')incoming.set(token,data);
  }
  async function unpack(data){
    const bytes=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  function load(t,page){
    const reverse=/^ref-(pod|pool|ogrid|property|spacingunit)$/.test(t);
    const geo=/^geo-(wellhistory|facility)$/.test(t);
    if(!own(tables,t)&&!reverse&&!geo)throw Error('Unknown table');
    const token=t+'/'+page;
    if(cache.has(token)){
      const obj=cache.get(token);cache.delete(token);cache.set(token,obj);return Promise.resolve(obj);
    }
    if(pending.has(token))return pending.get(token);
    const file=page==='keys'?'ftp/keys/'+t+'.js':(tables[t]?.reference?'ftp/':'ftp-local/')+token+'.js';
    const promise=new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.async=true;
      s.onerror=()=>{s.remove();reject(Error('Unavailable '+token));};
      s.onload=async()=>{
        s.remove();
        try{
          if(!incoming.has(token))throw Error('Missing payload');
          const text=await unpack(incoming.get(token));
          const value=geo?text:page==='keys'||reverse?JSON.parse(text):text.slice(0,-1).split('\n');
          if(geo&&value.length!==tables[t.slice(4)].rows)throw Error('Incomplete geometry screen');
          if(!geo&&!reverse&&value.length!==(page==='keys'?tables[t].keys:Math.min(block,tables[t].rows-page*block)))throw Error('Incomplete chunk');
          cache.set(token,value);
          while(cache.size>6)cache.delete(cache.keys().next().value);
          resolve(value);
        }catch(e){reject(e);}
      };
      s.src=file;document.head.append(s);
    }).finally(()=>{pending.delete(token);incoming.delete(token);});
    pending.set(token,promise);return promise;
  }
  function target(t,key,status){
    if(status!=='matched')return null;
    if(t==='facility'||key.startsWith('F|'))return {kind:'facility',id:t==='facility'?key:key.slice(2)};
    const api=key.startsWith('W|')?key.slice(2):key;
    return {kind:'well',id:dashed(asAPI(api))};
  }
  function at(a,k){
    let l=0,r=a.length;
    while(l<r){const m=Math.floor((l+r)/2);if(a[m][0]<k)l=m+1;else r=m;}
    return l;
  }
  function range(offset,limit){
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw RangeError('Invalid page');
  }
  async function search(t,query='',filter='all',offset=0,limit=30){
    range(offset,limit);
    const a=await load(t,'keys'),items=[];
    let total=0,q=String(query).trim();
    if(sourceTables.includes(t))q=q.replaceAll('-','');
    if(/^W\|30\d{8}$/.test(q))q='W|'+dashed(q.slice(2));
    const prefix=q.toUpperCase();
    for(const [key,status,,count] of a){
      if(prefix&&!key.toUpperCase().startsWith(prefix))continue;
      if(filter!=='all'&&(filter==='exceptions'?status==='matched':status!==filter))continue;
      if(total++>=offset&&items.length<limit)items.push({key,count,status,target:target(t,key,status)});
    }
    return {items,total};
  }
  const unescape=v=>v==='\\N'?null:v.replace(/\\([\\rnt])/g,(_,c)=>({'\\':'\\',r:'\r',n:'\n',t:'\t'})[c]);
  function related(t,row){
    const a=[];
    function link(id,...dest){
      if(id==null)return;
      const key=String(id).trim();
      if(!key||key==='0'||key==='-1')return;
      for(const table of dest)if(table!==t&&own(tables,table))a.push({table,key});
    }
    link(row.spc_unit_idn,'spacingunit','acreage');
    link(row.pool_idn,'pool');
    link(row.prod_prop_idn,'property');
    link(row.pod_idn,'pod','podstorage','podvolume','othervolume');
    for(const id of [row.ogrid_cde,row.ogrid,row.from_ogrid_cde,row.to_ogrid_cde])link(id,'ogrid','ogridroles');
    if(row.table)link(row.table.toLowerCase(),'codes','dictionary');
    return a;
  }
  const date=s=>s?.slice(0,10);
  function iso(s){
    const a=date(s);
    if(!/^\d{4}-\d\d-\d\d$/.test(a)||a.startsWith('1900-'))return null;
    const d=new Date(a+'T00:00:00Z');
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===a?a:null;
  }
  function when(t,row) {
    const y=row.prodn_yr??row.sale_yr_num??row.reporting_period_year;
    const m=row.prodn_mth??row.sale_mth_num??row.reporting_period_month;
    if(['prodn_yr','sale_yr_num','reporting_period_year'].some(f=>own(row,f))){
      if(!/^\d{4}$/.test(y)||+y<=1900||!/^\d{1,2}$/.test(m)||+m<1||+m>12)return 'CHECK reporting period';
      const period=y+'-'+m.padStart(2,'0');
      return period+(period>tables[t].stamp.slice(0,7)?' · CHECK later than source':' · Historical report');
    }
    if(own(row,'rec_termn_dte')){
      const start=iso(row.eff_dte),end=iso(row.rec_termn_dte),asof=tables[t].stamp;
      const label=(date(row.eff_dte)||'Missing')+' – '+(date(row.rec_termn_dte)||'Missing');
      const state=!start||!end||end<=start?'CHECK interval':end<=asof?'Historical':start>asof?'Future at source':'Current at '+asof;
      return label+' · '+state;
    }
    const d=iso(row.event_effective_date||row.eff_dte||row.effective_date||row.stat_eff_dte);
    if(tables[t].reference)return 'Reference';
    return d?'Effective '+d+(d>tables[t].stamp?' · CHECK later than source':' · End unverified'):'Snapshot · CHECK effective period';
  }
  function units(t,row) {
    const p=row.prd_knd_cde?.trim(),inj=row.inj_knd_cde?.trim();
    if(t==='wcproduction')return ({O:'bbl',G:'MCF',W:'bbl'})[p]||'CHECK product unit';
    if(t==='wcinjection')return ({W:'bbl',G:'MCF',C:'MCF'})[inj]||'CHECK injection unit';
    if(t==='podstorage')return 'bbl';
    if(own(row,'volume'))return tables[t].units.volume||'CHECK volume unit';
    if(own(row,'dispn_amt'))return 'CHECK disposition unit';
    return '';
  }
  function basis(t,row){
    if(tables[t].reference)return 'OCD Interface v1.1 data dictionary';
    const method=row.determination_method?.trim();
    const label=method?'Source determination method '+method+' · CHECK code meaning':
      own(row,'volume')||own(row,'prod_amt')||own(row,'inj_amt')||own(row,'dispn_amt')||own(row,'eom_amt')?
      'Reported amount · Measurement method unverified':'Source attributes';
    return label+' · Period classification and links derived · No allocation';
  }
  async function read(t,k,offset=0,limit=15){
    range(offset,limit);
    const key=normalize(t,k),a=await load(t,'keys'),value=a[at(a,key)];
    if(!value||value[0]!==key)return {items:[],total:0,target:null,status:'unmatched'};
    const [,status,start,total]=value,items=[],out={items,total,status,target:target(t,key,status)};
    if(location.protocol!=='file:'&&!tables[t].reference)return out;
    const screen=(t==='wellhistory'||t==='facility')?await load('geo-'+t,0):null;
    let prev=-1,rows;
    const fields=tables[t].fields;
    for(let i=offset;i<Math.min(total,offset+limit);i++){
      const n=start+i,page=Math.floor(n/block);
      if(prev!==page){rows=await load(t,page);prev=page;}
      const values=rows[n%block].split('\t');
      if(values.length!==fields.length+1)throw Error('Column mismatch');
      const ordinal=Number(values[0]),row=Object.fromEntries(fields.map((f,j)=>[f,unescape(values[j+1])]));
      let note='';
      if(screen){
        const code=screen[ordinal-1];
        const comparison={A:'CHECK · No unique map ID. The source location remains unplaced.',B:'CHECK · Coordinates missing or outside broad NM bounds.',C:'Coordinates agree within five-decimal rounding.',D:'CHECK · Coordinates differ beyond rounding, within about 5 m.',E:'CHECK · Approximate separation over 5 m and up to 100 m.',F:'CHECK · Approximate separation over 100 m and up to 1 km.',G:'CHECK · Approximate separation exceeds 1 km.'};
        note=' · '+comparison[code.toUpperCase()]+(code!==code.toUpperCase()?' CHECK · County labels differ or are missing.':'')+' Map geometry stays unchanged.';
      }
      items.push({ordinal,row,links:related(t,row),basis:basis(t,row)+note,period:when(t,row),units:units(t,row)});
    }
    return out;
  }
  async function references(t,key,offset=0,limit=10){
    range(offset,limit);
    if(location.protocol!=='file:'||!['pod','pool','property','spacingunit','ogrid'].includes(t)||!/^[0-9]+$/.test(key)||+key<1)return {items:[],total:0};
    const page=Number(BigInt(key)%64n);
    const part=await load('ref-'+t,page),matches=part[key]||[],table=t==='pod'?'podwc':'wchistory';
    return {items:matches.slice(offset,offset+limit).map(([key,ordinal,index])=>({table,key,ordinal,index})),total:matches.length};
  }
  window.NMFTP=Object.freeze({tables,notices,search,read,accept,references});
})();
