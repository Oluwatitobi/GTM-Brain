'use strict';
/* Brain layers UI. Loaded after app.js and entities.js; shares their globals (current, modal, toast, render, esc, head, date, view,
   LAYER_KEYS, layersOf, ENTITY_SPECS, Entities). Other modules add tabs by pushing {id,label,badge(c),html(c),action(c)} onto
   globalThis.LayersExtra. Every change goes through Entities so it is recorded in the history. */
(function(){
const SPECS=globalThis.ENTITY_SPECS,E=globalThis.Entities;
const CONFIDENCE=['','high','medium','low'];
globalThis.LayersExtra=globalThis.LayersExtra||[];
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
function linksHTML(c,key,i){
  const links=E.linksOf(c,key,i.id);
  return links.length?`<p class="source link-chips">Linked: ${links.map(l=>`<span class="pill">${esc(SPECS[l.layer].single)}: ${esc(l.name)}</span>`).join(' ')}</p>`:'';
}
function fieldsHTML(key,i){
  const f=i.fields||{};
  return SPECS[key].fields.filter(([k])=>f[k]).map(([k,label])=>`<p class="small layer-field"><b>${esc(label)}</b><br><span class="evidence">${esc(f[k])}</span></p>`).join('');
}
/* ---------- Qualifying questions ---------- */
const WEIGHT_LABEL={low:'Low weight',medium:'Medium weight',high:'High weight',instant:'Instant'};
let qSeq=0;
function qRow(q={}){
  const n=qSeq++;
  return `<div class="q-row" data-q><input type="hidden" name="q:${n}:id" value="${esc(q.id||'')}"><input name="q:${n}:text" maxlength="300" placeholder="Question, for example: Do they run more than 10 depots?" aria-label="Question" value="${esc(q.text||'')}"><input name="q:${n}:why" maxlength="300" placeholder="How to check it (optional)" aria-label="How to check it" value="${esc(q.why||'')}"><select name="q:${n}:fit" aria-label="Type"><option value="good"${q.fit!=='bad'?' selected':''}>Good fit</option><option value="bad"${q.fit==='bad'?' selected':''}>Disqualifier</option></select><select name="q:${n}:weight" aria-label="Weight">${E.QUESTION_WEIGHT.map(w=>`<option value="${w}"${(q.weight||'medium')===w?' selected':''}>${WEIGHT_LABEL[w]}</option>`).join('')}</select><button type="button" class="text-button danger" data-action="q-remove">Remove</button></div>`;
}
function questionsEditor(item){
  return `<fieldset class="q-editor"><legend>Qualifying questions</legend><p class="small muted">Questions that tell you whether a prospect fits. A Good fit question counts for them when the answer is yes; a Disqualifier counts against them. Instant settles it either way. Check fit scores prospects against these.</p><div id="qRows">${((item&&item.questions)||[]).map(qRow).join('')}</div><button type="button" class="text-button" data-action="q-add">＋ Add a question</button></fieldset>`;
}
function readQuestions(v){
  const rows={};
  for(const [k,val] of Object.entries(v)){const m=/^q:(\d+):(id|text|why|fit|weight)$/.exec(k);if(m)(rows[m[1]]=rows[m[1]]||{})[m[2]]=val}
  return Object.keys(rows).sort((a,b)=>a-b).map(k=>rows[k]).filter(r=>String(r.text||'').trim()).map(r=>({id:r.id||undefined,text:r.text,why:r.why,fit:r.fit,weight:r.weight}));
}
function questionsHTML(i){
  const qs=Array.isArray(i.questions)?i.questions:[];
  return qs.length?`<p class="small layer-field"><b>Qualifying questions</b></p><ul class="agent-list">${qs.map(q=>`<li>${esc(q.text)} <span class="pill">${q.fit==='bad'?'Disqualifier':'Good fit'}</span> <span class="pill muted-pill">${esc(WEIGHT_LABEL[q.weight]||q.weight)}</span>${q.why?`<br><span class="small muted">${esc(q.why)}</span>`:''}</li>`).join('')}</ul>`:'';
}
function itemHTML(c,key,i){
  const on=i.active!==false,meta=[i.confidence?i.confidence+' confidence':'',i.origin&&i.origin!=='manual'?'Added by '+({research:'research',transcript:'a call transcript',agent:'an agent',restore:'a restore'}[i.origin]||i.origin):'Added by you'].filter(Boolean).join(' · ');
  return `<article class="card layer-item${on?'':' off'}"><div class="prospect-header"><div><h3 style="margin:0 0 6px">${esc(i.name)}</h3><span class="muted small">${esc(meta)} · Updated ${date(i.updated)}</span></div><button data-action="layer-toggle" data-id="${esc(i.id)}" aria-pressed="${on}" title="Inactive items stay out of drafts, agents and the AI context export">${on?'Active':'Inactive'}</button></div>${i.summary?`<p>${esc(i.summary)}</p>`:''}${i.details?`<p class="evidence small">${esc(i.details)}</p>`:''}${fieldsHTML(key,i)}${E.QUESTION_LAYERS.includes(key)?questionsHTML(i):''}${linksHTML(c,key,i)}${sourcesHTML(i)}<div class="actions"><button class="text-button danger" data-action="layer-delete" data-id="${esc(i.id)}">Delete</button><button data-action="layer-edit" data-id="${esc(i.id)}">Edit</button></div></article>`;
}
const extras=()=>globalThis.LayersExtra||[];
function layersView(){
  const c=current(),L=layersOf(c),extra=extras().find(x=>x.id===tab),spec=SPECS[tab];
  const action=extra?(extra.action?extra.action(c):''):`<button class="primary" data-action="layer-add">＋ Add ${esc(spec.single)}</button>`;
  const tabs=LAYER_KEYS.map(k=>`<button role="tab" aria-selected="${k===tab}" class="${k===tab?'active':''}" data-action="layer-tab" data-id="${k}">${SPECS[k].icon} ${esc(SPECS[k].label)} <b>${L[k].length}</b></button>`).join('')
    +'<span class="tab-gap" aria-hidden="true"></span>'+extras().map(x=>{const n=x.badge?x.badge(c):0;return `<button role="tab" aria-selected="${x.id===tab}" class="${x.id===tab?'active':''}${n&&x.alert?' alert':''}" data-action="layer-tab" data-id="${esc(x.id)}">${esc(x.label)}${n?` <b>${n}</b>`:''}</button>`}).join('');
  const body=extra?extra.html(c):`<p class="muted small">${esc(spec.desc)}</p><div class="list">${L[tab].length?L[tab].map(i=>itemHTML(c,tab,i)).join(''):`<div class="card empty"><span class="symbol">${spec.icon}</span>No ${esc(spec.label.toLowerCase())} yet.<br>Add one to start shaping this layer.</div>`}</div>`;
  $('#content').innerHTML=head('BRAIN LAYERS','The structure behind your story.','Approved definitions of what you sell, who you serve and how you win, linked together. Switch an item off to keep it out of drafts, agents and the AI context export. Every change is recorded in History.',`${globalThis.researchPanel?'<button data-action="research-open">Research company</button> ':''}${action}`)
    +(globalThis.researchPanel?globalThis.researchPanel():'')
    +`<div class="tabs" role="tablist">${tabs}</div>`+body;
}
function form(item){
  const c=current(),key=tab,spec=SPECS[key],L=layersOf(c);
  const linked=new Set(item?E.linksOf(c,key,item.id).map(l=>l.layer+':'+l.id):[]);
  const others=LAYER_KEYS.map(k=>[k,L[k].filter(x=>!(item&&k===key&&x.id===item.id))]).filter(([,a])=>a.length);
  const linkHTML=others.length?`<details class="link-picker"${linked.size?' open':''}><summary>Linked items (${linked.size})</summary>${others.map(([k,a])=>`<div class="link-group"><strong>${esc(SPECS[k].label)}</strong>${a.map(x=>`<label class="link-row"><input type="checkbox" name="lk:${esc(k)}:${esc(x.id)}" ${linked.has(k+':'+x.id)?'checked':''}> ${esc(x.name)}</label>`).join('')}</div>`).join('')}</details>`:'';
  const f=item&&item.fields||{};
  const fieldHTML=spec.fields.map(([k,label])=>key==='personas'&&k==='kind'
    ?`<label>${esc(label)}<select name="f:kind">${[['','Not set'],['buyer','Buyer (decides or approves)'],['user','User (uses it day to day)']].map(([v,t])=>`<option value="${v}" ${(f.kind||'')===v?'selected':''}>${t}</option>`).join('')}</select></label>`
    :`<label>${esc(label)}<textarea name="f:${esc(k)}" maxlength="2000" style="min-height:70px">${esc(f[k]||'')}</textarea></label>`).join('');
  modal((item?'Update ':'Add ')+spec.single,
    `<label>Name<input name="name" required maxlength="160" value="${esc(item?.name||'')}"></label>`
    +`<label>Summary<textarea name="summary" maxlength="1000" style="min-height:80px" placeholder="One or two sentences.">${esc(item?.summary||'')}</textarea></label>`
    +fieldHTML
    +(E.QUESTION_LAYERS.includes(key)?questionsEditor(item):'')
    +`<label>Details<textarea name="details" maxlength="6000" style="min-height:110px" placeholder="Anything else worth knowing…">${esc(item?.details||'')}</textarea></label>`
    +`<label>Confidence<select name="confidence">${CONFIDENCE.map(v=>`<option value="${v}" ${(item?.confidence||'')===v?'selected':''}>${v||'Not set'}</option>`).join('')}</select></label>`
    +`<label>Sources (one http or https link per line)<textarea name="sources" style="min-height:70px" placeholder="https://…">${esc((item?.sources||[]).map(s=>s.url).join('\n'))}</textarea></label>`
    +linkHTML,
    v=>{
      const name=v.name.trim();if(!name)return toast('Enter a name.');
      const {sources,ignored}=parseSources(v.sources,item?.sources);
      const fields=Object.fromEntries(spec.fields.map(([k])=>[k,v['f:'+k]||'']));
      const selected=Object.keys(v).filter(k=>k.startsWith('lk:')).map(k=>{const rest=k.slice(3),at=rest.indexOf(':');return {layer:rest.slice(0,at),id:rest.slice(at+1)}});
      try{
        const data={name,summary:v.summary,details:v.details,confidence:v.confidence,fields,sources};
        if(E.QUESTION_LAYERS.includes(key))data.questions=readQuestions(v);
        const saved=E.applyEntity(c,key,data,{id:item&&item.id,source:{type:'manual'}});
        E.setLinks(c,key,saved.id,selected,{source:{type:'manual'}});
      }catch(e){return toast(e.message)}
      log((item?'Updated ':'Added ')+spec.single+': '+name);render();
      if(ignored)toast(ignored+' source line(s) were not valid http or https links and were ignored.');
    });
}
document.addEventListener('click',e=>{
  const q=e.target.closest&&e.target.closest('[data-action="q-add"],[data-action="q-remove"]');
  const act=q&&q.dataset&&q.dataset.action;
  if(act!=='q-add'&&act!=='q-remove')return;
  if(act==='q-remove'){const row=q.closest('[data-q]');if(row)row.remove();return}
  const box=document.querySelector('#qRows');
  if(box&&box.querySelectorAll('[data-q]').length<E.MAX_QUESTIONS)box.insertAdjacentHTML('beforeend',qRow({}));
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action^="layer-"]');if(!b)return;
  const a=b.dataset.action,id=b.dataset.id,c=current(),find=()=>layersOf(c)[tab]&&layersOf(c)[tab].find(x=>x.id===id);
  if(a==='layer-tab'){if(LAYER_KEYS.includes(id)||extras().some(x=>x.id===id)){tab=id;layersView()}}
  else if(a==='layer-add'&&LAYER_KEYS.includes(tab))form();
  else if(a==='layer-edit'){const i=find();if(i)form(i)}
  else if(a==='layer-toggle'){const i=find();if(i){const r=E.toggleEntity(c,tab,id,{source:{type:'manual'}});log((r.active?'Activated ':'Deactivated ')+SPECS[tab].single+': '+r.name);render()}}
  else if(a==='layer-delete'){const i=find(),key=tab;if(i)modal('Delete '+SPECS[key].single+'?',`<p>Remove ${esc(i.name)} from your brain layers? You can restore it from History.</p>`,()=>{E.removeEntity(current(),key,id,{source:{type:'manual'}});log('Deleted '+SPECS[key].single+': '+i.name);render()})}
});
globalThis.layersView=layersView;
globalThis.LayersUI={setTab:t=>{tab=t},get tab(){return tab}};
})();
