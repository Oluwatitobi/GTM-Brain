'use strict';
/* Suggestions queue and change history, shown as two extra tabs on the Brain layers page. Proposed changes (from research,
   call transcripts and agents) wait here until a person accepts or rejects them; every applied change is in History and can
   be restored. Shares app globals (current, modal, toast, log, render, esc, date, ENTITY_SPECS, Entities). */
(function(){
const SPECS=globalThis.ENTITY_SPECS,E=globalThis.Entities;
const SOURCE_LABELS={research:'Company research',transcript:'Call transcript',agent:'Agent',manual:'You',restore:'Restore',suggestion:'Suggestion'};
const ACTIONS={create:'Added',update:'Edited',toggle:'Switched',delete:'Deleted'};
let showMore=false,showDecided=false;
const PAGE=30;

const clip=(s,n)=>{s=String(s||'').trim();return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
function safeUrl(u){try{const x=new URL(String(u).trim());return x.protocol==='https:'||x.protocol==='http:'?x.href:''}catch{return ''}}
const when=s=>s?new Date(s).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
const label=src=>(SOURCE_LABELS[src&&src.type]||'Unknown')+(src&&src.label?': '+src.label:'');

/* ---------- What a proposal would change ---------- */
function previewLines(c,s){
  const p=s.proposed,lines=[];
  const spec=SPECS[s.layer];
  if(s.kind==='refine'){
    const t=E.find(c,s.layer,s.targetId);
    if(!t)return ['The item this refines no longer exists.'];
    const m=E.refineData(t,p);
    if(!String(t.summary||'').trim()&&m.summary)lines.push(['Summary',m.summary]);
    if((m.details||'')!==(t.details||'')){lines.push(['Details (added)',clip(m.details.slice((t.details||'').length).trim(),600)])}
    for(const [k,lab] of spec.fields){const a=String((t.fields||{})[k]||''),b=String((m.fields||{})[k]||'');if(b&&b!==a)lines.push([lab+(a?' (added)':''),clip(a?b.slice(a.length).trim():b,600)])}
    const nu=(m.sources||[]).length-(t.sources||[]).length;if(nu>0)lines.push(['Sources',nu+' new source'+(nu===1?'':'s')]);
    if(!lines.length)lines.push(['Nothing new','Everything proposed is already in this item.']);
  }else{
    if(p.summary)lines.push(['Summary',p.summary]);
    if(p.details)lines.push(['Details',clip(p.details,600)]);
    for(const [k,lab] of spec.fields)if(p.fields&&p.fields[k])lines.push([lab,clip(p.fields[k],600)]);
  }
  return lines;
}
function sourceLinks(list){return (list||[]).map(x=>({url:safeUrl(x.url),title:x.title})).filter(x=>x.url).map(x=>`<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title||x.url)}</a>`).join(' · ')}

function suggestionCard(c,s){
  const spec=SPECS[s.layer],target=s.kind==='refine'?E.find(c,s.layer,s.targetId):null;
  const title=s.kind==='refine'?`Refine ${spec.single}: ${esc(target?target.name:s.proposed.name)}`:`New ${spec.single}: ${esc(s.proposed.name)}`;
  const ev=(s.evidence||[]).map(e=>`<blockquote class="evidence-quote">“${esc(e.quote)}”${safeUrl(e.url)?` <a href="${esc(safeUrl(e.url))}" target="_blank" rel="noopener noreferrer">source</a>`:''}</blockquote>`).join('');
  const lines=previewLines(c,s).map(([k,v])=>`<p class="small layer-field"><b>${esc(k)}</b><br><span class="evidence">${esc(v)}</span></p>`).join('');
  const src=sourceLinks(s.proposed.sources);
  return `<article class="card suggestion"><div class="prospect-header"><div><h3 style="margin:0 0 6px">${title}</h3><span class="muted small">${esc(label(s.source))} · ${esc(when(s.created))}${s.proposed.confidence?' · '+esc(s.proposed.confidence)+' confidence':''}</span></div><span class="pill">${s.kind==='refine'?'Refine':'New'}</span></div>${s.reason?`<p class="small">${esc(s.reason)}</p>`:''}${lines}${ev}${src?`<p class="source">Sources: ${src}</p>`:''}<div class="actions"><button data-action="sug-reject" data-id="${esc(s.id)}">Reject</button><button class="primary" data-action="sug-accept" data-id="${esc(s.id)}">Accept</button></div></article>`;
}
function suggestionsHTML(c){
  const all=Array.isArray(c.suggestions)?c.suggestions:[],pending=all.filter(s=>s.status==='pending'),done=all.filter(s=>s.status!=='pending');
  const doneHTML=done.length?`<p><button class="text-button" data-action="sug-toggle-decided">${showDecided?'Hide':'Show'} decided (${done.length})</button></p>${showDecided?done.slice(0,50).map(s=>`<article class="card suggestion decided"><div class="prospect-header"><div><h3 style="margin:0 0 4px">${esc(SPECS[s.layer].single)}: ${esc(s.proposed.name)}</h3><span class="muted small">${esc(label(s.source))} · ${esc(when(s.decided||s.created))}</span></div><span class="pill">${esc(s.status)}</span></div></article>`).join(''):''}`:'';
  return `<p class="muted small">Proposed changes wait here for your decision. Accepting a refinement only adds to an item; it never overwrites what you wrote.</p><div class="list">${pending.length?pending.map(s=>suggestionCard(c,s)).join(''):'<div class="card empty"><span class="symbol">✦</span>No suggestions waiting.<br>Research, call transcripts and agents will propose changes here.</div>'}</div>${doneHTML}`;
}

/* ---------- History ---------- */
function changeLines(r){
  const b=r.before||{},a=r.after||{},out=[];
  const show=(k,x,y)=>{if(String(x||'')!==String(y||''))out.push(`${k}: ${x?'“'+clip(x,90)+'”':'(empty)'} → ${y?'“'+clip(y,90)+'”':'(empty)'}`)};
  if(r.action==='update'){
    show('Name',b.name,a.name);show('Summary',b.summary,a.summary);show('Details',b.details,a.details);show('Confidence',b.confidence,a.confidence);
    const spec=SPECS[r.layer];for(const [k,lab] of spec?spec.fields:[])show(lab,(b.fields||{})[k],(a.fields||{})[k]);
    const bs=(b.sources||[]).length,as=(a.sources||[]).length;if(bs!==as)out.push(`Sources: ${bs} → ${as}`);
    const bl=(b.linkedTo||[]).length,al=(a.linkedTo||[]).length;if(bl!==al)out.push(`Links: ${bl} → ${al}`);
  }else if(r.action==='toggle')out.push(a.active===false?'Switched off':'Switched on');
  return out.slice(0,6);
}
function historyHTML(c){
  const revs=Array.isArray(c.revisions)?c.revisions:[],shown=showMore?revs:revs.slice(0,PAGE);
  if(!revs.length)return '<div class="card empty"><span class="symbol">◷</span>No changes recorded yet.<br>Every change to your brain layers is kept here and can be restored.</div>';
  return `<p class="muted small">Every change to your brain layers, newest first. Restoring a change is itself recorded. History keeps the most recent changes.</p><div class="list">${shown.map(r=>{
    const lines=changeLines(r).map(l=>`<p class="small evidence">${esc(l)}</p>`).join('');
    return `<article class="card revision"><div class="prospect-header"><div><h3 style="margin:0 0 6px">${esc(ACTIONS[r.action]||r.action)}: ${esc(r.entityName)}</h3><span class="muted small">${esc(SPECS[r.layer]?SPECS[r.layer].single:r.layer)} · ${esc(label(r.source))} · ${esc(when(r.at))}</span></div><button data-action="hist-restore" data-id="${esc(r.id)}" title="Undo this change">Restore</button></div>${lines}</article>`}).join('')}</div>${revs.length>PAGE&&!showMore?`<p><button class="text-button" data-action="hist-more">Show all ${revs.length} changes</button></p>`:''}`;
}

/* ---------- Tabs ---------- */
globalThis.LayersExtra=globalThis.LayersExtra||[];
globalThis.LayersExtra.push(
  {id:'suggestions',label:'Suggestions',alert:true,badge:c=>E.pendingSuggestions(c).length,html:suggestionsHTML,action:c=>E.pendingSuggestions(c).length>1?'<button data-action="sug-reject-all">Reject all</button> <button class="primary" data-action="sug-accept-all">Accept all ('+E.pendingSuggestions(c).length+')</button>':''},
  {id:'history',label:'History',badge:c=>0,html:historyHTML,action:()=>''}
);

/* ---------- Actions ---------- */
function decide(fn,okMsg){try{fn();render();if(okMsg)toast(okMsg)}catch(e){render();toast(e.message)}}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-action^="sug-"],[data-action^="hist-"]');if(!b)return;
  const a=b.dataset.action,id=b.dataset.id,c=current();
  if(a==='sug-accept')decide(()=>{const it=E.acceptSuggestion(c,id);log('Accepted suggestion: '+it.name)},'Accepted');
  else if(a==='sug-reject')decide(()=>{E.rejectSuggestion(c,id);log('Rejected a suggestion')},'Rejected');
  else if(a==='sug-accept-all')decide(()=>{let n=0,skipped=0;for(const s of E.pendingSuggestions(c).slice()){try{E.acceptSuggestion(c,s.id);n++}catch{skipped++}}log('Accepted '+n+' suggestion'+(n===1?'':'s'));toast('Accepted '+n+(skipped?' ('+skipped+' could not be applied)':''))});
  else if(a==='sug-reject-all')modal('Reject all suggestions?',`<p>Reject the ${E.pendingSuggestions(c).length} waiting suggestions? Nothing is deleted from your brain.</p>`,()=>decide(()=>{const n=E.pendingSuggestions(c).length;for(const s of E.pendingSuggestions(c).slice())E.rejectSuggestion(c,s.id);log('Rejected '+n+' suggestions')},'Rejected'));
  else if(a==='sug-toggle-decided'){showDecided=!showDecided;render()}
  else if(a==='hist-more'){showMore=true;render()}
  else if(a==='hist-restore'){
    const r=(c.revisions||[]).find(x=>x.id===id);if(!r)return;
    const what={create:'This removes the item that was added.',update:'This puts back the earlier text, fields and links.',toggle:'This switches the item back.',delete:'This brings back the deleted item and its links.'}[r.action]||'';
    modal('Restore this change?',`<p><b>${esc(ACTIONS[r.action]||r.action)}: ${esc(r.entityName)}</b></p><p class="small">${esc(what)} The restore is recorded in History.</p>`,()=>decide(()=>{E.restoreRevision(current(),id);log('Restored: '+r.entityName)},'Restored'));
  }
});
globalThis.SuggestionsUI={suggestionsHTML,historyHTML,previewLines,changeLines};
})();
