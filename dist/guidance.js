'use strict';
/* Guidance tab on the Brain layers page: standing instructions for how the AI should treat each kind of library item, in three
   situations: when it generates a new one, when it refines an existing one, and when it matches one to a prospect or a cell.
   The brain-agents function reads these from the saved brain and passes them to the model with the usual rules. They are created
   only when first used, because the database requires a brand-new workspace to carry no extra keys.
   Shares app globals (current, log, toast, esc, ENTITY_SPECS, LAYER_KEYS, view, layersView). */
(function(){
const SPECS=globalThis.ENTITY_SPECS;
const MAX=1500,MODES=[['generate','When generating','How new items of this kind should be written, for example “always name the buyer’s job to be done”.'],['refine','When refining','What to keep, add or avoid when improving an existing item.'],['match','When matching','How to decide which items of this kind fit a prospect or a messaging cell.']];
const clip=(s,n)=>{s=String(s==null?'':s).replace(/\u0000/g,'').trim();return s.length>n?s.slice(0,n):s};

function get(c,layer,mode){const g=c.guidance&&c.guidance[layer];return g&&typeof g[mode]==='string'?g[mode]:''}
function filled(c,layer){return MODES.filter(([m])=>get(c,layer,m)).length}
function total(c){return LAYER_KEYS.reduce((n,k)=>n+filled(c,k),0)}
/** Saves one guidance text; empty ones are removed, and so is the whole key when nothing is left. */
function set(c,layer,mode,text){
  if(!LAYER_KEYS.includes(layer)||!MODES.some(([m])=>m===mode))throw Error('Unknown guidance.');
  const t=clip(text,MAX);
  if(!c.guidance||typeof c.guidance!=='object'||Array.isArray(c.guidance))c.guidance={};
  if(!c.guidance[layer])c.guidance[layer]={};
  if(t)c.guidance[layer][mode]=t;else delete c.guidance[layer][mode];
  if(!Object.keys(c.guidance[layer]).length)delete c.guidance[layer];
  if(!Object.keys(c.guidance).length)delete c.guidance;
  return t;
}
function html(c){
  const groups=LAYER_KEYS.map(k=>{
    const n=filled(c,k);
    return `<details class="card guidance-group"${n?' open':''}><summary><strong>${esc(SPECS[k].label)}</strong>${n?` <span class="pill">${n} set</span>`:''}</summary>${MODES.map(([m,label,hint])=>`<label for="g-${k}-${m}">${esc(label)}</label><textarea id="g-${k}-${m}" data-guidance="${k}:${m}" maxlength="${MAX}" style="min-height:70px" placeholder="${esc(hint)}">${esc(get(c,k,m))}</textarea>`).join('')}</details>`;
  }).join('');
  return `<p class="muted small">Standing instructions for the AI. They apply on top of its fixed rules (use only your brain, cite real items, no invented figures), which they cannot override. Leave a box empty to use the defaults. ${total(c)?`${total(c)} set.`:''}</p><div class="list">${groups}</div>`;
}
globalThis.LayersExtra=globalThis.LayersExtra||[];
globalThis.LayersExtra.push({id:'guidance',label:'Guidance',badge:()=>0,html,action:()=>''});

document.addEventListener('change',e=>{
  const t=e.target,key=t&&t.dataset&&t.dataset.guidance;if(!key)return;
  const [layer,mode]=key.split(':');
  try{set(current(),layer,mode,t.value);log('Updated AI guidance for '+SPECS[layer].label.toLowerCase()+' ('+mode+')');toast('Guidance saved.')}
  catch(err){toast(err.message)}
});
globalThis.Guidance={get,set,filled,total,html,MODES,MAX};
})();
