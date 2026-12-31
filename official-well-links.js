(()=>{"use strict";
const state="https://wwwapps.emnrd.nm.gov/OCD/OCDPermitting/Data/Wells.aspx", imaging="https://ocdimage.emnrd.nm.gov/imaging/", go="https://octane.nmt.edu/gotech/Petroleum_Data/";
const base=/^30\d{3}\d{5}$/;
function routes(sel){
 if(!sel?.confirmed||typeof sel.id!=="string")return null;
 const id=sel.id.trim(), compact=id.replaceAll("-","");
 if(!/^30\d{3}\d{5}(?:\d{2}(?:\d{2})?)?$/.test(compact)|| !/^(?:\d+|30-\d{3}-\d{5}(?:-\d{2}(?:-\d{2})?)?)$/.test(id))return null;
 const exact=base.test(compact), direct=exact&&!sel.ambiguous, dashed=exact?compact.replace(/^(\d{2})(\d{3})(\d{5})$/,"$1-$2-$3"):null;
 return {id,compact,dashed,exact,direct,links:[
 ...(direct&&sel.ocd?[["Open NMOCD well file (Imaging)",imaging+"WellFileView.aspx?RefID="+compact+"0000&RefType=WF"]]:[]),
 ...(direct&&sel.production?[["Open GoTech production (well level)",go+"single_1.aspx?API="+compact]]:[]),
 ["NMOCD Imaging search (not prefilled)",imaging+"WellFileCriteria.aspx"],["NMOCD Permitting well search (verification may be required)",state],["GoTech public search (not prefilled)",go+"general.aspx"]
 ]};
}
function render(container,sel){
 if(!container)return false;
 container.replaceChildren();
 const R=routes(sel), doc=container.ownerDocument;
 container.hidden=!R; if(!R)return false;
 function node(tag,text){const n=doc.createElement(tag);if(text)n.textContent=text;return n;}
 const title=node("strong","Official well records");
 const p=node("p","Selected identifier: ");p.style.margin="5px 0";
 const input=node("input");input.readOnly=true;input.value=R.dashed||R.id;input.setAttribute("aria-label","Selected official-link identifier");input.size=18;input.onfocus=()=>input.select();
 const btn=node("button","Copy ID");btn.type="button";
 const status=node("span");status.setAttribute("role","status");
 btn.onclick=async()=>{try{await navigator.clipboard.writeText(input.value);status.textContent=" ID copied.";}catch{input.focus();input.select();status.textContent=" ID selected. Press Ctrl+C to copy.";}};p.append(input," ",btn,status);
 const notice=node("p",!R.exact?"This full identifier is retained. No exact bore/completion link was verified; no API-10 substitution.":sel.ambiguous?"Multiple local OCD records share this API. No direct record was selected.":!sel.production?"No production row in the local archive. GoTech is provided as a search, not evidence of production.":!sel.ocd?"No unique local OCD record. Well-file search is provided rather than a direct file.":"Direct links are for this exact 10-digit well API, not a pool, bore or completion.");
 notice.style.margin="5px 0";
 const list=node("ul");list.style.margin="4px 0";list.style.paddingLeft="18px";
 for(const [name,url] of R.links){const li=node("li"),a=node("a",name);a.href=url;a.target="_blank";a.rel="noopener noreferrer";li.append(a);list.append(li);}
 const note=node("small", "Live sites require internet and open only on click. If a site is unavailable, the identifier above stays copyable. Imaging search uses the two county digits and five well digits after 30-0"+(R.dashed?" ("+R.compact.slice(3,5)+" and "+R.compact.slice(5)+")":"")+". No record includes invented pre-ONGARD months.");
 container.append(title,p,notice,list,note);return true;
}
window.LeaEddyOfficialWellLinks={render,routes};
})();

