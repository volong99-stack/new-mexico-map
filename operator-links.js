/* operator-links.js — Operator-name consolidation for the Lea/Eddy map.
   GENERATED from lea-eddy-operator-linkage-20261222.csv (131 rows, 107 unique normalized
   variants -> 23 consolidated families) plus explicit Cabot Oil & Gas aliases and bare
   COTERRA ENERGY / CIMAREX ENERGY / WPX ENERGY -> DEVON ENERGY (Devon+Coterra merger
   completed May 7, 2026). Plus 15 verified facility-only near-miss names added 2026-12-22 (see
   REPORT-OPERATOR-LINKS-NEARMISS-ADDENDUM.md): Chesapeake Energy Corp -> Expand Energy;
   Chevron Environmental Management Co, Chevron Texaco Exploration & Production Co.,
   Chevron USA Production Company, Texaco Exploration & Prod Inc -> Chevron;
   Conoco Inc. & Conoco Gas Holdings LLC, Conoco Phillips, ConocoPhillips Co.,
   ConocoPhillips Pipeline Company -> ConocoPhillips; ExxonMobil Pipeline Company ->
   ExxonMobil; Hess Corporation - Oil -> Chevron; Matador Resources Company ->
   Matador Resources; Oxy Cities Service NGL Inc, Oxy USA Inc - Oil -> Occidental
   Petroleum; Shell Pipeline Corporation -> Shell. Do NOT hand-edit the table; regenerate from the CSV.
   "CABOT CORP" is deliberately NOT linked (unrelated chemical company).
   Unresolved names (CTOC Energy, BXP Operating, Breitburn, Samson, SOUTHWESTERN INC,
   SEP Permian, BAM Permian, ZPZ Delaware I, Opal) stay exactly as recorded.
   Loaded early (right after shared-map-state.js, before all data scripts). Installs
   window interceptors so every dataset is decorated AT ASSIGNMENT — this survives the
   hub refresh, which only replaces data/wells-points.js (its fresh assignment is
   decorated again on next load). Generated data files are never edited. */
(function(){
"use strict";
var MAP = {
 "AMERADA HESS": "CHEVRON",
 "ANADARKO E AND P ONSHORE LLC": "OCCIDENTAL PETROLEUM",
 "ANADARKO PETROLEUM CORP": "OCCIDENTAL PETROLEUM",
 "BURLINGTON RESOURCES OIL AND GAS CO": "CONOCOPHILLIPS",
 "BURLINGTON RESOURCES OIL AND GAS CO LP": "CONOCOPHILLIPS",
 "BURLINGTON RESOURCES OIL AND GAS COMPANY LP": "CONOCOPHILLIPS",
 "CABOT OIL AND GAS": "DEVON ENERGY",
 "CABOT OIL AND GAS COMPANY": "DEVON ENERGY",
 "CABOT OIL AND GAS CORP": "DEVON ENERGY",
 "CABOT OIL AND GAS CORPORATION": "DEVON ENERGY",
 "CABOT OIL AND GAS INC": "DEVON ENERGY",
 "CABOT OIL AND GAS LLC": "DEVON ENERGY",
 "CHASE OIL": "CHASE OIL",
 "CHASE OIL CORP": "CHASE OIL",
 "CHASE OIL CORPORATION": "CHASE OIL",
 "CHESAPEAKE ENERGY CORP": "EXPAND ENERGY",
 "CHESAPEAKE OPERATING INC": "EXPAND ENERGY",
 "CHEVRON": "CHEVRON",
 "CHEVRON ENVIRONMENTAL MANAGEMENT CO": "CHEVRON",
 "CHEVRON MIDCONTINENT LP": "CHEVRON",
 "CHEVRON TEXACO EXPLORATION AND PRODUCTION CO": "CHEVRON",
 "CHEVRON U S A INC": "CHEVRON",
 "CHEVRON USA INC": "CHEVRON",
 "CHEVRON USA PRODUCTION COMPANY": "CHEVRON",
 "CHORD ENERGY": "CHORD ENERGY",
 "CIMAREX ENERGY": "DEVON ENERGY",
 "CIMAREX ENERGY CO OF COLORADO": "DEVON ENERGY",
 "CLAYTON WILLIAMS ENERGY INC": "CHEVRON",
 "COG ACREAGE LP": "CONOCOPHILLIPS",
 "COG OPERATING LLC": "CONOCOPHILLIPS",
 "COG PRODUCTION LLC": "CONOCOPHILLIPS",
 "COLGATE OPERATING LLC": "PERMIAN RESOURCES",
 "CONCHO EXPLORATION": "CONOCOPHILLIPS",
 "CONCHO OIL AND GAS LLC COG OPERATING LLC": "CONOCOPHILLIPS",
 "CONCHO RESOURCES INC": "CONOCOPHILLIPS",
 "CONOCO INC": "CONOCOPHILLIPS",
 "CONOCO INC AND CONOCO GAS HOLDINGS LLC": "CONOCOPHILLIPS",
 "CONOCO PHILLIPS": "CONOCOPHILLIPS",
 "CONOCOPHILLIPS": "CONOCOPHILLIPS",
 "CONOCOPHILLIPS CO": "CONOCOPHILLIPS",
 "CONOCOPHILLIPS COMPANY": "CONOCOPHILLIPS",
 "CONOCOPHILLIPS PIPELINE COMPANY": "CONOCOPHILLIPS",
 "COTERRA ENERGY": "DEVON ENERGY",
 "COTERRA ENERGY OPERATING CO": "DEVON ENERGY",
 "COTERRA ENERGY OPERATING E LLC": "DEVON ENERGY",
 "COTERRA ENERGY OPERATING F LLC": "DEVON ENERGY",
 "CROSS TIMBERS ENERGY LLC": "XTO ENERGY (EXXONMOBIL)",
 "DEVON ENERGY": "DEVON ENERGY",
 "DEVON ENERGY OPERATING COMPANY LP": "DEVON ENERGY",
 "DEVON ENERGY OPERATING CORP": "DEVON ENERGY",
 "DEVON ENERGY PRODUCTION CO": "DEVON ENERGY",
 "DEVON ENERGY PRODUCTION CO LP": "DEVON ENERGY",
 "DEVON ENERGY PRODUCTION COMPANY LP": "DEVON ENERGY",
 "DEVON LOUISIANA CORPORATION": "DEVON ENERGY",
 "DEVON SFS OPERATING INC": "DEVON ENERGY",
 "DIAMONDBACK ENERGY": "DIAMONDBACK ENERGY",
 "DIAMONDBACK RESOURCES LLC": "DIAMONDBACK ENERGY",
 "EARTHSTONE OPERATING LLC": "PERMIAN RESOURCES",
 "EARTHSTONE PERMIAN LLC": "PERMIAN RESOURCES",
 "ENERGEN RESOURCES CORP": "DIAMONDBACK ENERGY",
 "ENERGEN RESOURCES CORPORATION": "DIAMONDBACK ENERGY",
 "EOG A RESOURCES INC": "EOG RESOURCES",
 "EOG M RESOURCES INC": "EOG RESOURCES",
 "EOG RESOURCES": "EOG RESOURCES",
 "EOG RESOURCES INC": "EOG RESOURCES",
 "EOG Y RESOURCES INC": "EOG RESOURCES",
 "EXPAND ENERGY": "EXPAND ENERGY",
 "EXXON MOBIL CORPORATION": "EXXONMOBIL",
 "EXXONMOBIL": "EXXONMOBIL",
 "EXXONMOBIL PIPELINE COMPANY": "EXXONMOBIL",
 "FOREST OIL CORPORATION": "SABINE OIL & GAS",
 "FOREST OIL PERMIAN CORPORATION": "SABINE OIL & GAS",
 "HESS CORPORATION": "CHEVRON",
 "HESS CORPORATION - OIL": "CHEVRON",
 "HILCORP": "HILCORP",
 "HILCORP ENERGY COMPANY": "HILCORP",
 "HILCORP PERMIAN LLC": "HILCORP",
 "JONAH ENERGY": "JONAH ENERGY",
 "JONAH ENERGY LLC": "JONAH ENERGY",
 "JONAH ENERGY PERMIAN LLC": "JONAH ENERGY",
 "KERR-MCGEE O G ONSHORE LP": "OCCIDENTAL PETROLEUM",
 "KERR-MCGEE OIL AND GAS ONSHORE LP": "OCCIDENTAL PETROLEUM",
 "LEACO": "LEACO",
 "LEACO NEW MEXICO EXPL AND PROD LLC": "LEACO",
 "LEACO OPERATING LLC": "LEACO",
 "MARATHON OIL CO": "CONOCOPHILLIPS",
 "MARATHON OIL COMPANY LLC": "CONOCOPHILLIPS",
 "MARATHON OIL PERMIAN LLC": "CONOCOPHILLIPS",
 "MARBOB ENERGY CORP": "CONOCOPHILLIPS",
 "MATADOR OPERATING CO": "MATADOR RESOURCES",
 "MATADOR PRODUCTION COMPANY": "MATADOR RESOURCES",
 "MATADOR RESOURCES": "MATADOR RESOURCES",
 "MATADOR RESOURCES COMPANY": "MATADOR RESOURCES",
 "MEWBOURNE OIL": "MEWBOURNE OIL",
 "MEWBOURNE OIL CO": "MEWBOURNE OIL",
 "MEWBOURNE OIL COMPANY": "MEWBOURNE OIL",
 "MOBIL OIL CORP": "EXXONMOBIL",
 "MOBIL PRODUCING TEXAS AND NEW MEXICO": "EXXONMOBIL",
 "MOBIL PRODUCING TEXAS AND NM INC": "EXXONMOBIL",
 "MORNINGSTAR OPERATING": "MORNINGSTAR OPERATING",
 "MORNINGSTAR OPERATING LLC": "MORNINGSTAR OPERATING",
 "MRC DELAWARE RESOURCE LLC": "MATADOR RESOURCES",
 "MRC DELAWARE RESOURCES LLC": "MATADOR RESOURCES",
 "MRC HAT MESA LLC": "MATADOR RESOURCES",
 "MRC PERMIAN CO AND MRC DELAWARE RESOURCES LLC": "MATADOR RESOURCES",
 "MRC PERMIAN COMPANY": "MATADOR RESOURCES",
 "MRC TORO LLC": "MATADOR RESOURCES",
 "NADEL AND GUSSMAN": "NADEL AND GUSSMAN",
 "NADEL AND GUSSMAN HEYCO LLC": "NADEL AND GUSSMAN",
 "NADEL AND GUSSMAN PERMIAN LLC": "NADEL AND GUSSMAN",
 "NOBLE ENERGY INC": "CHEVRON",
 "OCCIDENTAL PERMIAN LIMITED PARTNERSHIP": "OCCIDENTAL PETROLEUM",
 "OCCIDENTAL PERMIAN LTD": "OCCIDENTAL PETROLEUM",
 "OCCIDENTAL PETROLEUM": "OCCIDENTAL PETROLEUM",
 "OCEAN ENERGY INC": "DEVON ENERGY",
 "ORYX ENERGY CO": "OCCIDENTAL PETROLEUM",
 "OXY CITIES SERVICE NGL INC": "OCCIDENTAL PETROLEUM",
 "OXY USA INC": "OCCIDENTAL PETROLEUM",
 "OXY USA INC - OIL": "OCCIDENTAL PETROLEUM",
 "OXY USA WTP LIMITED PARTNERSHIP": "OCCIDENTAL PETROLEUM",
 "OXY Y-1 COMPANY": "OCCIDENTAL PETROLEUM",
 "PENNZENERGY EXPLORATION AND PRODUCTION LLC": "DEVON ENERGY",
 "PERMIAN RESOURCES": "PERMIAN RESOURCES",
 "PERMIAN RESOURCES INC": "PERMIAN RESOURCES",
 "PERMIAN RESOURCES OPERATING LLC": "PERMIAN RESOURCES",
 "PHILLIPS PETROLEUM CO": "CONOCOPHILLIPS",
 "PHILLIPS PETROLEUM CO NW": "CONOCOPHILLIPS",
 "RESOLUTE NATURAL RESOURCES CO LLC": "DEVON ENERGY",
 "RILEY EXPLORATION-PERMIAN LLC": "RILEY PERMIAN",
 "RILEY PERMIAN": "RILEY PERMIAN",
 "RILEY PERMIAN OPERATING COMPANY LLC": "RILEY PERMIAN",
 "SABINE OIL AND GAS": "SABINE OIL & GAS",
 "SANTA FE ENERGY OPERATING PARTNERS L P": "DEVON ENERGY",
 "SHELL": "SHELL",
 "SHELL OIL CO": "SHELL",
 "SHELL PIPELINE CORPORATION": "SHELL",
 "SHELL WESTERN E AND P": "SHELL",
 "SHELL WESTERN E AND P INC": "SHELL",
 "SOUTHWEST ROYALTIES": "SOUTHWEST ROYALTIES",
 "SOUTHWEST ROYALTIES INC": "SOUTHWEST ROYALTIES",
 "SOUTHWEST ROYALTIES INCORPORATED": "SOUTHWEST ROYALTIES",
 "SOUTHWESTERN ENERGY PRODUCTION COMPANY": "EXPAND ENERGY",
 "TEXACO EXPLORATION AND PROD INC": "CHEVRON",
 "TEXACO EXPLORATION AND PRODUCTION INC": "CHEVRON",
 "WHITING OIL AND GAS CORPORATION": "CHORD ENERGY",
 "WPX ENERGY": "DEVON ENERGY",
 "WPX ENERGY PERMIAN LLC": "DEVON ENERGY",
 "XTO DELAWARE BASIN LLC": "XTO ENERGY (EXXONMOBIL)",
 "XTO ENERGY (EXXONMOBIL)": "XTO ENERGY (EXXONMOBIL)",
 "XTO ENERGY INC": "XTO ENERGY (EXXONMOBIL)",
 "XTO HOLDINGS LLC": "XTO ENERGY (EXXONMOBIL)",
 "XTO PERMIAN CT TXNM LLC": "XTO ENERGY (EXXONMOBIL)",
 "XTO PERMIAN OP LLC AND XTO DE BASIN LLC": "XTO ENERGY (EXXONMOBIL)",
 "XTO PERMIAN OPERATING LLC": "XTO ENERGY (EXXONMOBIL)"
};
function normalize(s){
  if(s==null) return "";
  return String(s).toUpperCase().replace(/&/g," AND ").replace(/\//g," ").replace(/[.']/g,"").replace(/,/g,"").replace(/\s+/g," ").trim();
}
function consolidate(name){
  if(name==null||name==="") return name;
  var k=normalize(name);
  return Object.prototype.hasOwnProperty.call(MAP,k)?MAP[k]:name;
}
function isLinked(name){
  if(name==null||name==="") return false;
  var k=normalize(name);
  return Object.prototype.hasOwnProperty.call(MAP,k)&&MAP[k]!==name;
}
var recordedPoints=new WeakMap();
function recordedFor(tuple){
  if(!tuple||(typeof tuple!=="object")) return undefined;
  return recordedPoints.get(tuple);
}
var stats={};
function bump(key,total,changed){ if(!stats[key]) stats[key]={total:0,changed:0}; stats[key].total+=total; stats[key].changed+=changed; }
function note(obj){ /* returns [consolidated, recorded, changed] for a name value */ }
function decPoints(v){
  if(!Array.isArray(v)) return v;
  var changed=0;
  for(var i=0;i<v.length;i++){ var p=v[i];
    try{
      if(Array.isArray(p)&&typeof p[6]==="string"&&p[6]){
        if(recordedPoints.has(p)) continue;
        var rec=p[6], cons=consolidate(rec);
        recordedPoints.set(p,rec);
        if(cons!==rec){ p[6]=cons; changed++; }
      }
    }catch(e){}
  }
  bump("NM_WELLS_POINTS",v.length,changed);
  return v;
}
function decSummary(v){
  if(!Array.isArray(v)) return v;
  var changed=0;
  for(var i=0;i<v.length;i++){ var w=v[i];
    try{
      if(w&&typeof w==="object"&&typeof w.operator==="string"&&w.operator){
        if(w.operatorRecorded===undefined){ w.operatorRecorded=w.operator; }
        var cons=consolidate(w.operatorRecorded);
        w.operatorConsolidated=cons;
        if(cons!==w.operatorRecorded) changed++;
        w.operator=cons;
      }
    }catch(e){}
  }
  bump("NM_WELLS_SUMMARY",v.length,changed);
  return v;
}
function decLeases(v){
  var feats=(v&&Array.isArray(v.features))?v.features:(Array.isArray(v)?v:null);
  if(!feats) return v;
  var changed=0;
  for(var i=0;i<feats.length;i++){ var pr=feats[i]&&feats[i].properties;
    try{
      if(pr&&typeof pr.lessee==="string"&&pr.lessee){
        if(pr.lesseeRecorded===undefined) pr.lesseeRecorded=pr.lessee;
        var cons=consolidate(pr.lesseeRecorded);
        pr.lesseeConsolidated=cons;
        if(cons!==pr.lesseeRecorded) changed++;
        pr.lessee=cons;
      }
    }catch(e){}
  }
  bump("NM_STATE_LEASES",feats.length,changed);
  return v;
}
function decFacilities(v){
  var feats=(v&&Array.isArray(v.features))?v.features:(Array.isArray(v)?v:null);
  if(!feats) return v;
  var changed=0;
  for(var i=0;i<feats.length;i++){ var pr=feats[i]&&feats[i].properties;
    try{
      if(pr&&typeof pr.ogrid_name==="string"&&pr.ogrid_name){
        if(pr.ogrid_name_recorded===undefined) pr.ogrid_name_recorded=pr.ogrid_name;
        var cons=consolidate(pr.ogrid_name_recorded);
        pr.ogrid_name_consolidated=cons;
        if(cons!==pr.ogrid_name_recorded) changed++;
        pr.ogrid_name=cons;
      }
    }catch(e){}
  }
  bump("NM_FACILITIES",feats.length,changed);
  return v;
}
function decAutofit(v){
  if(!v||typeof v!=="object") return v;
  try{
    if(Array.isArray(v.operators)){
      if(!Array.isArray(v.operatorsRecorded)) v.operatorsRecorded=v.operators.slice();
      var changed=0;
      for(var i=0;i<v.operators.length;i++){
        var rec=v.operatorsRecorded[i];
        if(typeof rec==="string"&&rec){ var cons=consolidate(rec); if(cons!==rec) changed++; v.operators[i]=cons; }
      }
      bump("NM_AUTOFIT_EXT.operators",v.operators.length,changed);
    }
    if(v.leases&&typeof v.leases==="object"){
      var keys=Object.keys(v.leases), ch2=0;
      for(var j=0;j<keys.length;j++){ var L=v.leases[keys[j]];
        try{
          if(L&&typeof L==="object"&&typeof L.lessee==="string"&&L.lessee){
            if(L.lesseeRecorded===undefined) L.lesseeRecorded=L.lessee;
            var c2=consolidate(L.lesseeRecorded);
            if(c2!==L.lesseeRecorded) ch2++;
            L.lessee=c2;
          }
        }catch(e){}
      }
      bump("NM_AUTOFIT_EXT.leases",keys.length,ch2);
    }
  }catch(e){}
  return v;
}
function decRows(rows,key){
  if(!Array.isArray(rows)) return;
  var changed=0;
  for(var i=0;i<rows.length;i++){ var r=rows[i];
    try{
      if(r&&typeof r==="object"&&typeof r.operator==="string"&&r.operator){
        if(r.operatorRecorded===undefined) r.operatorRecorded=r.operator;
        var cons=consolidate(r.operatorRecorded);
        if(cons!==r.operatorRecorded) changed++;
        r.operator=cons;
      }
    }catch(e){}
  }
  bump(key,rows.length,changed);
}
function decRanking(v){
  if(!v||typeof v!=="object") return v;
  try{
    if(v.rows&&typeof v.rows==="object"){
      decRows(v.rows.oil,"NMStartupRanking.rows.oil");
      decRows(v.rows.gas,"NMStartupRanking.rows.gas");
    }
    if(Array.isArray(v.oil)) decRows(v.oil,"NMStartupRanking.oil");
    if(Array.isArray(v.gas)) decRows(v.gas,"NMStartupRanking.gas");
  }catch(e){}
  return v;
}
function decUnassigned(v){
  if(!v||typeof v!=="object") return v;
  try{
    if(Array.isArray(v)) decRows(v,"NMUnassigned");
    if(Array.isArray(v.rows)) decRows(v.rows,"NMUnassigned.rows");
    if(Array.isArray(v.wells)) decRows(v.wells,"NMUnassigned.wells");
  }catch(e){}
  return v;
}
var DECORATORS={
  NM_WELLS_POINTS:decPoints,
  NM_WELLS_SUMMARY:decSummary,
  NM_STATE_LEASES:decLeases,
  NM_FACILITIES:decFacilities,
  NM_AUTOFIT_EXT:decAutofit,
  NMStartupRanking:decRanking,
  NMUnassigned:decUnassigned
};
Object.keys(DECORATORS).forEach(function(name){
  var stored, has=false, dec=DECORATORS[name];
  try{
    Object.defineProperty(window,name,{
      configurable:true, enumerable:true,
      get:function(){ return stored; },
      set:function(v){ has=true; try{ stored=dec(v); }catch(e){ stored=v; } }
    });
  }catch(e){}
  // If a value was already assigned before this script ran, decorate it now.
  try{ if(has&&stored!==undefined){ var cur=stored; stored=undefined; window[name]=cur; } }catch(e){}
});
window.NMOperatorLinks={normalize:normalize,consolidate:consolidate,recordedFor:recordedFor,isLinked:isLinked,map:MAP,stats:stats,version:"20261222"};
})();
