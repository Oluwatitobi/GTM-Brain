'use strict';
/* Brain layers UI. Loaded after app.js and shares its globals (current, modal, toast, log, render, esc, uid, head, date, view). */
(function(){
const META={
  offerings:{label:'Offerings',single:'offering',icon:'◈',desc:'What you sell and how each offering is positioned.'},
  segments:{label:'Segments',single:'segment',icon:'◎',desc:'Industries and company types you serve.'},
  personas:{label:'Personas',single:'persona',icon:'◇',desc:'Buyers and users, with their roles, priorities and concerns.'},
  usecases:{label:'Use cases',single:'use case',icon:'▤',desc:'Scenarios where customers use what you sell.'},
  competitors:{label:'Competitors & alternatives',single:'competitor',icon:'⇄',desc:'Other options buyers consider, including doing nothing.'},
  proof:{label:'Proof & customers',single:'proof point',icon:'✓',desc:'Reference customers, measured results and quotes.'},
  triggers:{label:'Buying triggers',single:'trigger',icon:'⚡',desc:'Events that make a company ready to buy.'}
};
const CONFIDENCE=['','high','medium','low'];
let tab=LAYER_KEYS[0];

function safeUrl(u){try{const x=new URL(String(u).trim());return x.protocol==='https:'||x.protocol==='http:'?x.href:''}catch{return ''}}
function parseSources(text,previous=[]){
  const lines=String(text||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean),urls=[];let ignored=0;
  for(const line of lines){const u=safeUrl(line);if(!u)ignored++;else if(!urls.includes(u))urls.push(u)}
  return {sources:urls.map(url=>({url,title:previous.find(p=>p.url===url)?.title||url})),ignored};
}
function sourcesHTML(i){
  const list=(i.sources||[]).map(s=>({url:safeUrl(s.url),title:s.title})).filter(s=>s.url);
  return `<p class="source">${list.length?'Sources: '+list.map(s=>`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title||s.url)}</a>`).join(' · '):'No sources added'}</p>`;
}
function itemHTML(i){
  const on=i.active!==false,meta=[i.confidence?i.confidence+' confidence':'',i.origin==='research'?'Researched':'Added by you'].filter(Boolean).join(' · ');
  return `<article class="card layer-item${on?'':' off'}"><div class="prospect-header"><div><h3 style="margin:0 0 6px">${esc(i.name)}</h3><span class="muted small">${esc(meta)} · Updated ${date(i.updated)}</span></div><button data-action="layer-toggle" data-id="${esc(i.id)}" aria-pressed="${on}" title="Inactive items stay out of drafts and the AI context export">${on?'Active':'Inactive'}</button></div>${i.summary?`<p>${esc(i.summary)}</p>`:''}${i.details?`<p class="evidence small">${esc(i.details)}</p>`:''}${sourcesHTML(i)}<div class="actions"><button class="text-button danger" data-action="layer-delete" data-id="${esc(i.id)}">Delete</button><button data-action="layer-edit" data-id="${esc(i.id)}">Edit</button></div></article>`;
}
function layersView(){
  const c=current(),L=layersOf(c),m=META[tab],items=L[tab];
  $('#content').innerHTML=head('BRAIN LAYERS','The structure behind your story.','Approved definitions of what you sell, who you serve and how you win. Switch an item off to keep it out of drafts and the AI context export.',`${globalThis.researchPanel?'<button data-action="research-open">Research company</button> ':''}<button class="primary" data-action="layer-add">＋ Add ${esc(m.single)}</button>`)
    +(globalThis.researchPanel?globalThis.researchPanel():'')
    +`<div class="tabs" role="tablist">${LAYER_KEYS.map(k=>`<button role="tab" aria-selected="${k===tab}" class="${k===tab?'active':''}" data-action="layer-tab" data-id="${k}">${META[k].icon} ${esc(META[k].label)} <b>${L[k].length}</b></button>`).join('')}</div>`
    +`<p class="muted small">${esc(m.desc)}</p><div class="list">${items.length?items.map(itemHTML).join(''):`<div class="card empty"><span class="symbol">${m.icon}</span>No ${esc(m.label.toLowerCase())} yet.<br>Add one to start shaping this layer.</div>`}</div>`;
}
function form(item){
  const c=current(),L=layersOf(c),key=tab,m=META[key];
  modal((item?'Update ':'Add ')+m.single,
    `<label>Name<input name="name" required maxlength="160" value="${esc(item?.name||'')}"></label>`
    +`<label>Summary<textarea name="summary" maxlength="1000" style="min-height:90px" placeholder="One or two sentences.">${esc(item?.summary||'')}</textarea></label>`
    +`<label>Details<textarea name="details" maxlength="6000" style="min-height:140px" placeholder="Pains, capabilities, outcomes, evidence…">${esc(item?.details||'')}</textarea></label>`
    +`<label>Confidence<select name="confidence">${CONFIDENCE.map(v=>`<option value="${v}" ${(item?.confidence||'')===v?'selected':''}>${v||'Not set'}</option>`).join('')}</select></label>`
    +`<label>Sources (one http or https link per line)<textarea name="sources" style="min-height:80px" placeholder="https://…">${esc((item?.sources||[]).map(s=>s.url).join('\n'))}</textarea></label>`,
    v=>{
      const name=v.name.trim();if(!name)return toast('Enter a name.');
      const {sources,ignored}=parseSources(v.sources,item?.sources),confidence=CONFIDENCE.includes(v.confidence)?v.confidence:'';
      const data={name,summary:v.summary.trim(),details:v.details.trim(),confidence,sources,updated:new Date().toISOString()};
      if(item)Object.assign(item,data);else ensureLayer(c,key).unshift({...data,id:uid(),active:true,origin:'manual'});
      log((item?'Updated ':'Added ')+m.single+': '+name);render();
      if(ignored)toast(ignored+' source line(s) were not valid http or https links and were ignored.');
    });
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action^="layer-"]');if(!b)return;
  const a=b.dataset.action,id=b.dataset.id,L=layersOf(current()),find=()=>L[tab].find(x=>x.id===id);
  if(a==='layer-tab'){if(LAYER_KEYS.includes(id)){tab=id;layersView()}}
  else if(a==='layer-add')form();
  else if(a==='layer-edit'){const i=find();if(i)form(i)}
  else if(a==='layer-toggle'){const i=find();if(i){i.active=i.active===false;i.updated=new Date().toISOString();log((i.active?'Activated ':'Deactivated ')+META[tab].single+': '+i.name);render()}}
  else if(a==='layer-delete'){const i=find(),key=tab;if(i)modal('Delete '+META[key].single+'?',`<p>Remove ${esc(i.name)} from your brain layers?</p>`,()=>{const arr=ensureLayer(current(),key),at=arr.findIndex(x=>x.id===id);if(at>=0)arr.splice(at,1);log('Deleted '+META[key].single+': '+i.name);render()})}
});
globalThis.layersView=layersView;
})();
