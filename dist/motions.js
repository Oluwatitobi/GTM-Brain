'use strict';
/* Motions: a named go-to-market play (for example "Mid-market outbound") with a grid of messaging cells, one per persona
   and segment. Each cell is written by the brain-agents function from the brain items it is built from, and remembers
   exactly which items (and which version of each) it used, so the app can say when a cell has gone stale and why.
   Shares app globals (current, db, modal, toast, log, render, esc, uid, date, layersOf, ENTITY_SPECS) and AgentsUI. */
(function(){
const SPECS=globalThis.ENTITY_SPECS;
const MAX_MOTIONS=10,MAX_AXIS=5,MAX_OFFERINGS=3,MAX_LINKED=24,BULK_MAX=6,MAX_REASONS=5;
const LAYER_ORDER=Object.keys(SPECS);
const HASH_RE=/^[0-9a-f]{14}$/;

const clip=(s,n)=>{s=typeof s==='string'?s.trim():'';return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
const motionsOf=c=>Array.isArray(c.motions)?c.motions:[];
const getMotion=(c,id)=>motionsOf(c).find(m=>m&&m.id===id)||null;
const cellKey=(s,p)=>s+':'+p;

/* ---------- Change detection (must match supabase/functions/brain-agents/lib.ts; a test keeps them identical) ---------- */
function hashText(text){
  let h1=0xdeadbeef,h2=0x41c6ce57;
  for(let i=0;i<text.length;i++){const ch=text.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677)}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return (4294967296*(2097151&h2)+(h1>>>0)).toString(16).padStart(14,'0');
}
function itemHash(i){
  const f=i&&i.fields&&typeof i.fields==='object'&&!Array.isArray(i.fields)?i.fields:{};
  const fields=Object.entries(f).filter(([,v])=>typeof v==='string'&&v.trim()).sort(([a],[b])=>a<b?-1:a>b?1:0);
  const s=v=>typeof v==='string'?v:'';
  return hashText(JSON.stringify([s(i.name),s(i.summary),s(i.details),s(i.confidence),i.active!==false,fields]));
}

/* ---------- What a cell is built from ---------- */
function activeMap(c){
  const L=layersOf(c),m=new Map();
  for(const k of LAYER_ORDER)for(const i of L[k])if(i&&i.active!==false&&i.id&&i.name)m.set(k+':'+i.id,i);
  return m;
}
/** Active items linked to any root, in either direction. Same rule as the server's cellInputs. */
function linkedTo(active,rootKeys){
  const found=[];
  for(const [key,x] of active){
    if(rootKeys.includes(key))continue;
    const layer=key.slice(0,key.indexOf(':'));
    const outgoing=(Array.isArray(x.links)?x.links:[]).some(l=>l&&rootKeys.includes(l.layer+':'+l.id));
    const incoming=rootKeys.some(rk=>{const r=active.get(rk);return r&&(Array.isArray(r.links)?r.links:[]).some(l=>l&&l.layer===layer&&l.id===x.id)});
    if(outgoing||incoming)found.push(key);
  }
  return found.slice(0,MAX_LINKED);
}
const rootKeysOf=(segId,perId,offIds)=>['segments:'+segId,'personas:'+perId,...offIds.map(o=>'offerings:'+o)];

/** Offerings a request should use: those of the motion that exist and are switched on. */
function activeOfferings(c,m){const active=activeMap(c);return (m.offeringIds||[]).filter(id=>active.has('offerings:'+id))}

/* ---------- Is a cell still up to date? ---------- */
function cellStatus(c,m,cell){
  const L=layersOf(c),get=(layer,id)=>(L[layer]||[]).find(i=>i.id===id);
  if(!get('segments',cell.segmentId)||!get('personas',cell.personaId))return {state:'orphaned',reasons:['The segment or persona for this cell was deleted.']};
  const reasons=[];
  for(const b of cell.basis||[]){
    const it=get(b.layer,b.id),label=(SPECS[b.layer]?SPECS[b.layer].single:b.layer)+' “'+(it?it.name:b.name)+'”';
    if(!it)reasons.push(label+' was deleted.');
    else if(it.active===false)reasons.push(label+' was switched off.');
    else if(itemHash(it)!==b.hash)reasons.push(label+' changed.');
  }
  const wanted=activeOfferings(c,m),had=cell.offeringIds||[];
  for(const id of wanted)if(!had.includes(id)){const o=get('offerings',id);reasons.push('Offering “'+(o?o.name:id)+'” is now part of this motion.')}
  for(const id of had)if(!(m.offeringIds||[]).includes(id)){const o=get('offerings',id);reasons.push('Offering “'+(o?o.name:id)+'” was removed from this motion.')}
  if((cell.goal||'')!==(m.goal||''))reasons.push('The goal of this motion changed.');
  const active=activeMap(c),roots=rootKeysOf(cell.segmentId,cell.personaId,had);
  if(roots.every(k=>active.has(k))){
    const known=new Set((cell.basis||[]).map(b=>b.layer+':'+b.id));
    for(const key of linkedTo(active,roots))if(!known.has(key))reasons.push('New related '+SPECS[key.slice(0,key.indexOf(':'))].single+' “'+active.get(key).name+'”.');
  }
  return {state:reasons.length?'stale':'fresh',reasons};
}
const pairs=(c,m)=>{const L=layersOf(c);return m.personaIds.filter(p=>L.personas.some(x=>x.id===p)).flatMap(p=>m.segmentIds.filter(s=>L.segments.some(x=>x.id===s)).map(s=>({segmentId:s,personaId:p,key:cellKey(s,p)})))};
const cellOf=(m,key)=>(m.cells||[]).find(x=>x.id===key)||null;
function summary(c,m){
  let ready=0,stale=0,empty=0;
  for(const p of pairs(c,m)){const cell=cellOf(m,p.key);if(!cell)empty++;else if(cellStatus(c,m,cell).state==='stale')stale++;else ready++}
  return {ready,stale,empty,total:ready+stale+empty};
}
const staleCount=c=>motionsOf(c).reduce((n,m)=>n+summary(c,m).stale,0);

/* ---------- Changing motions ---------- */
function cleanMotion(c,d){
  const L=layersOf(c),name=clip(d.name,120);
  if(!name)throw Error('Enter a name for this motion.');
  const pick=(list,layer,max,what)=>{
    const ids=[...new Set((Array.isArray(list)?list:[]).filter(x=>typeof x==='string'))].filter(id=>L[layer].some(i=>i.id===id));
    if(ids.length>max)throw Error('Choose up to '+max+' '+what+'.');
    return ids;
  };
  const segmentIds=pick(d.segmentIds,'segments',MAX_AXIS,'segments'),personaIds=pick(d.personaIds,'personas',MAX_AXIS,'personas');
  if(!segmentIds.length)throw Error('Choose at least one segment.');
  if(!personaIds.length)throw Error('Choose at least one persona.');
  return {name,goal:clip(d.goal,300),offeringIds:pick(d.offeringIds,'offerings',MAX_OFFERINGS,'offerings'),segmentIds,personaIds};
}
function createMotion(c,d){
  const clean=cleanMotion(c,d);
  if(motionsOf(c).length>=MAX_MOTIONS)throw Error('You can keep up to '+MAX_MOTIONS+' motions. Delete one first.');
  if(!Array.isArray(c.motions))c.motions=[];
  const now=new Date().toISOString(),m={id:uid(),...clean,active:true,created:now,updated:now,cells:[]};
  c.motions.push(m);return m;
}
function updateMotion(c,id,d){
  const m=getMotion(c,id);if(!m)throw Error('That motion no longer exists.');
  Object.assign(m,cleanMotion(c,d),{updated:new Date().toISOString()});
  prune(m);return m;
}
function prune(m){m.cells=(m.cells||[]).filter(x=>m.segmentIds.includes(x.segmentId)&&m.personaIds.includes(x.personaId))}
function removeMotion(c,id){const i=motionsOf(c).findIndex(m=>m.id===id);if(i<0)throw Error('That motion no longer exists.');return c.motions.splice(i,1)[0]}

const points=v=>(Array.isArray(v)?v:[]).slice(0,8).map(x=>({point:clip(x&&x.point,400),refs:cleanRefs(x&&x.refs)})).filter(x=>x.point);
const cleanRefs=v=>(Array.isArray(v)?v:[]).filter(r=>r&&SPECS[r.layer]&&typeof r.id==='string'&&typeof r.name==='string').slice(0,8).map(r=>({layer:r.layer,id:r.id.slice(0,100),name:clip(r.name,160)}));
const texts=(v,n,len)=>(Array.isArray(v)?v:[]).filter(x=>typeof x==='string'&&x.trim()).slice(0,n).map(x=>clip(x,len));
function cleanContent(o){
  o=o&&typeof o==='object'?o:{};
  return {angle:clip(o.angle,400),pains:points(o.pains),value_props:points(o.value_props),proof:points(o.proof),
    objections:(Array.isArray(o.objections)?o.objections:[]).slice(0,6).map(x=>({objection:clip(x&&x.objection,300),response:clip(x&&x.response,500),refs:cleanRefs(x&&x.refs)})).filter(x=>x.objection),
    openers:texts(o.openers,3,300),discovery_questions:texts(o.discovery_questions,4,300),missing_info:texts(o.missing_info,6,200),
    warnings:texts(o.warnings,3,300)};
}
/** Stores a generated cell with the record of what it was built from. */
function saveCell(c,motionId,segmentId,personaId,answer){
  const m=getMotion(c,motionId);if(!m)throw Error('That motion no longer exists.');
  if(!m.segmentIds.includes(segmentId)||!m.personaIds.includes(personaId))throw Error('That segment and persona are not part of this motion.');
  const basis=(Array.isArray(answer.basis)?answer.basis:[]).filter(b=>b&&SPECS[b.layer]&&typeof b.id==='string'&&typeof b.name==='string'&&HASH_RE.test(b.hash)).slice(0,MAX_LINKED+MAX_OFFERINGS+2).map(b=>({layer:b.layer,id:b.id,name:clip(b.name,160),hash:b.hash}));
  if(basis.length<2)throw Error('The answer did not say what it was built from, so it was not saved.');
  const cell={id:cellKey(segmentId,personaId),segmentId,personaId,offeringIds:[...new Set((Array.isArray(answer.offeringIds)?answer.offeringIds:[]).filter(x=>typeof x==='string'))].slice(0,MAX_OFFERINGS),goal:m.goal||'',content:cleanContent(answer.content),basis,generatedAt:new Date().toISOString()};
  m.cells=(m.cells||[]).filter(x=>x.id!==cell.id).concat(cell);m.updated=cell.generatedAt;
  return cell;
}

/* ---------- Generating ---------- */
let busy=null;      // {motionId, done, total, label}
let notice='';      // last error or note, shown above the motions
let viewing=null;   // {motionId, key}
const redraw=()=>{if(view==='layers'&&typeof layersView==='function')layersView()};
const nameOf=(c,layer,id)=>{const i=layersOf(c)[layer].find(x=>x.id===id);return i?i.name:''};

async function generateOne(motionId,segmentId,personaId){
  const c=current(),m=getMotion(c,motionId),ref=db;
  if(!m)return 'discarded';
  const offeringIds=activeOfferings(c,m);
  const data=await AgentsUI.callAgent({action:'generate_icp_cell',company:c.id,segmentId,personaId,offeringIds,goal:m.goal||''});
  if(db!==ref)return 'discarded';
  const r=data.result;
  if(!getMotion(current(),motionId))return 'discarded';
  saveCell(current(),motionId,segmentId,personaId,{content:r,basis:data.basis,offeringIds});
  return 'saved';
}
/** Generates the given cells one after another. Stops at the first failure (for example the daily limit). */
async function generate(motionId,list){
  if(busy)return;
  const c0=current(),ref=db;let saved=0;
  notice='';
  try{
    for(let i=0;i<list.length;i++){
      const {segmentId,personaId}=list[i];
      busy={motionId,done:i,total:list.length,label:nameOf(c0,'personas',personaId)+' × '+nameOf(c0,'segments',segmentId)};redraw();
      const r=await generateOne(motionId,segmentId,personaId);
      if(r==='discarded'){busy=null;if(db!==ref)toast('The workspace changed while the agent was working, so the answer was discarded.');redraw();return}
      saved++;viewing={motionId,key:cellKey(segmentId,personaId)};
    }
  }catch(e){notice=(saved?saved+' cell'+(saved===1?'':'s')+' saved. ':'')+AgentsUI.readable(e)}
  busy=null;
  if(db===ref&&saved)log('Generated '+saved+' messaging cell'+(saved===1?'':'s')+' for motion: '+((getMotion(current(),motionId)||{}).name||''));
  redraw();
}

/* ---------- Showing it ---------- */
const PILL={fresh:['Ready','pill'],stale:['Needs refresh','pill stale'],empty:['Not generated','pill muted-pill']};
function sectionHTML(title,items){return items?`<p class="small layer-field"><b>${esc(title)}</b></p>${items}`:''}
const pointsHTML=l=>l.length?`<ul class="agent-list">${l.map(x=>`<li>${esc(x.point)}${AgentsUI.chips(x.refs)}</li>`).join('')}</ul>`:'';
const plainHTML=l=>l.length?`<ul class="agent-list">${l.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
function cellPanel(c,m,key){
  const cell=cellOf(m,key);if(!cell)return '';
  const st=cellStatus(c,m,cell);
  if(st.state==='orphaned')return '';   // its persona or segment was deleted; the grid no longer shows it
  const k=cell.content,title=nameOf(c,'personas',cell.personaId)+' in '+nameOf(c,'segments',cell.segmentId);
  const reasons=st.state==='stale'?`<div class="hint" role="status"><b>This cell may be out of date.</b><ul class="agent-list">${st.reasons.slice(0,MAX_REASONS).map(r=>`<li>${esc(r)}</li>`).join('')}${st.reasons.length>MAX_REASONS?`<li>and ${st.reasons.length-MAX_REASONS} more</li>`:''}</ul></div>`:'';
  const warn=k.warnings.length?`<p class="hint">${k.warnings.map(w=>esc(w)).join('<br>')}</p>`:'';
  const objections=k.objections.length?`<ul class="agent-list">${k.objections.map(x=>`<li><strong>${esc(x.objection)}</strong><br>${esc(x.response)}${AgentsUI.chips(x.refs)}</li>`).join('')}</ul>`:'';
  return `<section class="card agent-panel" aria-label="${esc(title)}"><div class="card-head"><h2>${esc(title)}</h2><span class="${PILL[st.state][1]}">${PILL[st.state][0]}</span></div>${reasons}${warn}
    ${k.angle?`<p><strong>Angle:</strong> ${esc(k.angle)}</p>`:''}${sectionHTML('Pains',pointsHTML(k.pains))}${sectionHTML('Value',pointsHTML(k.value_props))}${sectionHTML('Proof',pointsHTML(k.proof))}${sectionHTML('Objections',objections)}${sectionHTML('Opening lines',plainHTML(k.openers))}${sectionHTML('Discovery questions',plainHTML(k.discovery_questions))}${sectionHTML('Still missing',plainHTML(k.missing_info))}
    <p class="source">Written by AI from the ${cell.basis.length} brain item${cell.basis.length===1?'':'s'} it relies on, on ${esc(date(cell.generatedAt))}. Review before using.</p>
    <div class="actions"><button data-action="motion-close">Close</button><button data-action="motion-copy" data-id="${esc(m.id)}" data-key="${esc(key)}">Copy as text</button><button class="primary" data-action="motion-gen" data-id="${esc(m.id)}" data-key="${esc(key)}"${busy?' disabled':''}>${st.state==='stale'?'Refresh':'Regenerate'}</button></div></section>`;
}
function matrixHTML(c,m){
  const L=layersOf(c),segs=m.segmentIds.map(id=>L.segments.find(x=>x.id===id)).filter(Boolean),pers=m.personaIds.map(id=>L.personas.find(x=>x.id===id)).filter(Boolean);
  const head=`<tr><th scope="col"><span class="small muted">Persona ╲ Segment</span></th>${segs.map(s=>`<th scope="col">${esc(s.name)}${s.active===false?' <span class="small muted">(off)</span>':''}</th>`).join('')}</tr>`;
  const rows=pers.map(p=>`<tr><th scope="row">${esc(p.name)}${p.active===false?' <span class="small muted">(off)</span>':''}</th>${segs.map(s=>{
    const key=cellKey(s.id,p.id),cell=cellOf(m,key),state=cell?cellStatus(c,m,cell).state:'empty',off=s.active===false||p.active===false;
    const label=`${p.name} in ${s.name}`;
    const open=cell?`<button class="text-button" data-action="motion-view" data-id="${esc(m.id)}" data-key="${esc(key)}" aria-label="Open ${esc(label)}">Open</button>`:`<button class="text-button" data-action="motion-gen" data-id="${esc(m.id)}" data-key="${esc(key)}" aria-label="Generate ${esc(label)}"${busy||off?' disabled':''}>Generate</button>`;
    return `<td><span class="${PILL[state][1]}">${PILL[state][0]}</span><br>${open}</td>`;
  }).join('')}</tr>`).join('');
  return `<div class="motion-grid-wrap"><table class="motion-grid"><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
}
function motionCard(c,m){
  const sm=summary(c,m),running=busy&&busy.motionId===m.id;
  const offerings=m.offeringIds.map(id=>nameOf(c,'offerings',id)).filter(Boolean);
  const bulk=sm.empty?`<button data-action="motion-gen-missing" data-id="${esc(m.id)}"${busy?' disabled':''}>Generate missing (${Math.min(sm.empty,BULK_MAX)}${sm.empty>BULK_MAX?' of '+sm.empty:''})</button>`:'';
  const refresh=sm.stale?`<button class="primary" data-action="motion-refresh" data-id="${esc(m.id)}"${busy?' disabled':''}>Refresh stale (${Math.min(sm.stale,BULK_MAX)}${sm.stale>BULK_MAX?' of '+sm.stale:''})</button>`:'';
  const progress=running?`<p class="small" role="status">Writing cell ${busy.done+1} of ${busy.total}: ${esc(busy.label)}… Each cell takes about half a minute.</p>`:'';
  return `<article class="card motion"><div class="prospect-header"><div><h3 style="margin:0 0 6px">${esc(m.name)}</h3><span class="muted small">${sm.ready} ready${sm.stale?` · <b>${sm.stale} need refresh</b>`:''}${sm.empty?` · ${sm.empty} not generated`:''} · ${esc(offerings.length?'Offerings: '+offerings.join(', '):'All offerings')}</span>${m.goal?`<p class="small" style="margin:6px 0 0">Goal: ${esc(m.goal)}</p>`:''}</div><div class="row"><button data-action="motion-edit" data-id="${esc(m.id)}">Edit</button><button class="danger" data-action="motion-delete" data-id="${esc(m.id)}">Delete</button></div></div>${progress}${matrixHTML(c,m)}<div class="actions">${bulk}${refresh}</div>${viewing&&viewing.motionId===m.id?cellPanel(c,m,viewing.key):''}</article>`;
}
function html(c){
  const L=layersOf(c),active=k=>L[k].filter(x=>x.active!==false).length;
  const intro='<p class="muted small">A motion is a play you run, such as “mid-market outbound”. It gets one messaging cell for each persona and segment, written from your brain. When an item behind a cell changes, the cell is marked so you know to refresh it.</p>';
  const note=notice?`<p class="hint" role="alert">${esc(notice)}</p>`:'';
  if(!active('segments')||!active('personas'))return intro+'<div class="card empty"><span class="symbol">▦</span>Add at least one segment and one persona in Brain layers first.<br>A motion combines them into messaging cells.</div>';
  const list=motionsOf(c);
  return intro+note+(list.length?`<div class="list">${list.map(m=>motionCard(c,m)).join('')}</div>`:'<div class="card empty"><span class="symbol">▦</span>No motions yet.<br>Create one to generate messaging for each persona and segment.</div>');
}

/* ---------- Form ---------- */
function form(m){
  const c=current(),L=layersOf(c);
  const group=(prefix,layer,title,selected)=>{
    const items=L[layer].filter(x=>x.active!==false||selected.includes(x.id));
    return `<fieldset class="link-group"><legend><strong>${esc(title)}</strong></legend>${items.length?items.map(x=>`<label class="link-row"><input type="checkbox" name="${prefix}:${esc(x.id)}" ${selected.includes(x.id)?'checked':''}> ${esc(x.name)}</label>`).join(''):'<p class="small muted">None yet.</p>'}</fieldset>`;
  };
  const has=m&&(m.cells||[]).length;
  modal(m?'Edit motion':'New motion',
    `<label>Name<input name="name" required maxlength="120" value="${esc(m?m.name:'')}" placeholder="Mid-market outbound"></label>`
    +`<label>Goal (optional)<input name="goal" maxlength="300" value="${esc(m?m.goal:'')}" placeholder="Book discovery calls with operations leaders"></label>`
    +group('off','offerings','Offerings (up to '+MAX_OFFERINGS+'; none means all)',m?m.offeringIds:[])
    +group('seg','segments','Segments (up to '+MAX_AXIS+')',m?m.segmentIds:[])
    +group('per','personas','Personas (up to '+MAX_AXIS+')',m?m.personaIds:[])
    +(has?'<p class="small muted">Removing a segment or persona deletes its cells.</p>':''),
    v=>{
      const pick=p=>Object.keys(v).filter(k=>k.startsWith(p+':')).map(k=>k.slice(p.length+1));
      try{
        const data={name:v.name,goal:v.goal,offeringIds:pick('off'),segmentIds:pick('seg'),personaIds:pick('per')};
        if(m){updateMotion(current(),m.id,data);log('Updated motion: '+data.name)}
        else{createMotion(current(),data);log('Created motion: '+data.name.trim())}
      }catch(e){toast(e.message);return false}
      viewing=null;render();
    });
}

/* ---------- Actions ---------- */
function cellText(c,m,cell){
  const k=cell.content,sec=(t,a)=>a.length?['',t+':',...a.map(x=>'- '+x)]:[];
  return [nameOf(c,'personas',cell.personaId)+' in '+nameOf(c,'segments',cell.segmentId)+' ('+m.name+')',k.angle&&'Angle: '+k.angle,
    ...sec('Pains',k.pains.map(x=>x.point)),...sec('Value',k.value_props.map(x=>x.point)),...sec('Proof',k.proof.map(x=>x.point)),
    ...sec('Objections',k.objections.map(x=>x.objection+' — '+x.response)),...sec('Opening lines',k.openers),...sec('Discovery questions',k.discovery_questions)].filter(x=>typeof x==='string').join('\n').trim();
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-action^="motion-"]');if(!b)return;
  const a=b.dataset.action,c=current(),m=getMotion(c,b.dataset.id);
  if(a==='motion-new')return form(null);
  if(a==='motion-close'){viewing=null;return redraw()}
  if(!m)return;
  if(a==='motion-edit')form(m);
  else if(a==='motion-delete')modal('Delete motion?',`<p>Delete “${esc(m.name)}” and its ${(m.cells||[]).length} generated cell${(m.cells||[]).length===1?'':'s'}? This cannot be undone.</p>`,()=>{try{removeMotion(current(),m.id)}catch(err){return toast(err.message)}if(viewing&&viewing.motionId===m.id)viewing=null;log('Deleted motion: '+m.name);render()});
  else if(a==='motion-view'){viewing={motionId:m.id,key:b.dataset.key};redraw()}
  else if(a==='motion-copy'){const cell=cellOf(m,b.dataset.key);if(cell)navigator.clipboard.writeText(cellText(c,m,cell)).then(()=>toast('Copied'),()=>toast('Copy failed. Select the text and copy it manually.'))}
  else if(a==='motion-gen'){const p=pairs(c,m).find(x=>x.key===b.dataset.key);if(p)generate(m.id,[p])}
  else if(a==='motion-gen-missing')generate(m.id,pairs(c,m).filter(p=>!cellOf(m,p.key)).slice(0,BULK_MAX));
  else if(a==='motion-refresh')generate(m.id,pairs(c,m).filter(p=>{const cell=cellOf(m,p.key);return cell&&cellStatus(c,m,cell).state==='stale'}).slice(0,BULK_MAX));
});

globalThis.LayersExtra=globalThis.LayersExtra||[];
globalThis.LayersExtra.push({id:'motions',label:'Motions',alert:true,badge:staleCount,html,action:()=>'<button class="primary" data-action="motion-new">＋ New motion</button>'});
globalThis.Motions={MAX_MOTIONS,MAX_AXIS,hashText,itemHash,cellStatus,summary,staleCount,pairs,createMotion,updateMotion,removeMotion,saveCell,cleanContent,activeOfferings,cellText,generate,get busy(){return busy},get notice(){return notice},html,get viewing(){return viewing},setViewing:v=>{viewing=v}};
})();
