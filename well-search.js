/* Well search (#q -> #results): API, APD, well name, or operator (wells only).
   This wires the search box to searchWellRecords(), which is defined in index.html
   and builds the clickable result rows (including each row's "Add to My wells"
   button and the "Add all matching" / "Remove all matching" buttons).
   Extracted from the original build's search script, well-search section only:
   no formation-search code is included — the public edition has no formation search. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const wellInput=$("q"),wellClear=$("qClear"),wellResults=$("results");
if(!wellInput||!wellResults)return;

const tag=(parent,name,cls,text)=>{
  const el=document.createElement(name);
  if(cls)el.className=cls;
  if(text!=null)el.textContent=text;
  parent.append(el);return el;
};
const textKey=s=>String(s||"").trim().toLowerCase();

let wellRev=0;
function dismissWells(){
  wellRev++;
  wellResults.replaceChildren();
  wellResults.scrollTop=0;
}
function updateWellClear(){
  if(wellClear)wellClear.hidden=!wellInput.value.length;
}
if(wellClear){
  wellClear.addEventListener("click",()=>{
    wellInput.value="";
    updateWellClear();
    dismissWells();
    wellInput.focus({preventScroll:true});
  });
}
wellInput.addEventListener("focus",()=>{Promise.allSettled([ensureSummary(),ensureIdle(),ensureWellsPts()]);});
async function refreshResults(){
  updateWellClear();
  dismissWells();
  const seq=wellRev,term=wellInput.value.trim(),q=textKey(term).replace(/-/g,"");
  const live=()=>seq===wellRev&&wellInput.value.trim()===term;
  if(!term||q.length<3||!nmLayerOn("lyWells"))return;
  const records=tag(wellResults,"div","nm-search-wells");
  const pending=tag(wellResults,"div","muted","Searching local well records…");
  const [wellLoad]=await Promise.allSettled([Promise.all([ensureSummary(),ensureWellsPts()])]);
  if(!live())return;
  pending.remove();
  if(wellLoad.status==="rejected"){
    tag(records,"div","muted","Well search unavailable. Try again.");
    return;
  }
  searchWellRecords(q,records,(api,point)=>{
    if(!live()||!records.isConnected||!nmLayerOn("lyWells")||point&&!nmPassesWellDate(point))return;
    dismissWells();clearPick();showWell(api,false,null,point);
  });
  if(records.childElementCount){
    const title=tag(records,"div","nm-search-heading",records.querySelector("[data-api]")?"OCD wells · API, name or operator":"API search");
    records.prepend(title);
  }else{
    tag(wellResults,"div","muted","No matching wells.");
  }
}
wellInput.addEventListener("input",refreshResults);
wellInput.addEventListener("nm-results-refresh",refreshResults);
function navigateWells(e){
  if(e.key==="Escape"){dismissWells();wellInput.focus({preventScroll:true});return;}
  const buttons=[...wellResults.querySelectorAll("button")];
  if(!buttons.length)return;
  const i=buttons.indexOf(e.target);
  if(e.key==="Enter"&&e.target===wellInput||e.key==="ArrowDown"||e.key==="ArrowUp"){
    e.preventDefault();
    const target=i+(e.key==="ArrowUp"?-1:1);
    (target<0?wellInput:buttons[Math.min(target,buttons.length-1)]).focus();
  }
}
wellInput.addEventListener("keydown",navigateWells);
wellResults.addEventListener("keydown",navigateWells);
updateWellClear();
})();
