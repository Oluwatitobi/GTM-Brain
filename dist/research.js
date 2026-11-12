'use strict';
/* "Research company": calls the deployed research-company function as the signed-in user, shows the proposed
   brain-layer items and drafted context fields for review, and only adds what the user keeps. Shares app globals
   (current, db, fields, modal, toast, log, render, esc, uid, view, LAYER_KEYS, ensureLayer, layersOf). */
(function(){
const LABELS=Object.fromEntries(LAYER_KEYS.map(k=>[k,globalThis.ENTITY_SPECS[k].label]));
const CONTEXT_KEYS=['offer','icp','positioning','proof','voice','competitors'];
const DEFAULT_VOICE='Clear, direct, helpful. Avoid hype and unsupported claims.';
const CONFIDENCE=['high','medium','low'];
const KINDS={site:'company site',web:'web search',treg:'treg data'};
const MAX_ITEMS_PER_LAYER=6,MAX_CONTEXT_CHARS=1500,TIMEOUT_MS=145000;
let state=null; // {status:'running'|'review'|'error', website, companyId, dbRef, result, picked:Set, message}

const clip=(s,n)=>{s=typeof s==='string'?s.trim():'';return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
function safeUrl(u){try{const x=new URL(String(u).trim());return x.protocol==='https:'||x.protocol==='http:'?x.href:''}catch{return ''}}
const redraw=()=>{if(view==='layers'&&typeof layersView==='function')layersView()};
const cleanSources=list=>(Array.isArray(list)?list:[]).map(s=>({url:safeUrl(s&&s.url),title:clip(s&&s.title,200)})).filter(s=>s.url).map(s=>({url:s.url,title:s.title||s.url}));

/* The server already filters its answer; the browser still re-checks everything before it can reach the workspace. */
function clean(layers){
  const now=new Date().toISOString(),out={};
  for(const key of LAYER_KEYS){
    const seen=new Set(),items=[];
    for(const it of Array.isArray(layers&&layers[key])?layers[key]:[]){
      const name=clip(it&&it.name,160);if(!name||seen.has(name.toLowerCase())||items.length>=MAX_ITEMS_PER_LAYER)continue;
      seen.add(name.toLowerCase());
      const sources=cleanSources(it.sources);
      if(!sources.length)continue; // nothing unsourced enters the brain
      items.push({id:uid(),name,summary:clip(it.summary,1000),details:clip(it.details,6000),confidence:CONFIDENCE.includes(it.confidence)?it.confidence:'low',fields:cleanFieldValues(key,it.fields),sources,active:true,origin:'research',updated:now});
    }
    out[key]=items;
  }
  return out;
}
function cleanFieldValues(layer,f){const out={};if(f&&typeof f==='object'&&!Array.isArray(f))for(const [k] of globalThis.ENTITY_SPECS[layer].fields){const v=clip(f[k],2000);if(v)out[k]=v}return out}
function cleanContext(raw){
  const out={};
  for(const k of CONTEXT_KEYS){
    const f=raw&&typeof raw==='object'?raw[k]:null,text=clip(f&&f.text,MAX_CONTEXT_CHARS),sources=cleanSources(f&&f.sources);
    if(text&&sources.length)out[k]={text,sources};
  }
  return out;
}

/* The workspace this review belongs to, or null if it was replaced (sign-out, account switch, cloud reload). */
const researched=()=>state&&state.dbRef===db?db.companies.find(x=>x.id===state.companyId)||null:null;
/* Drafted context only ever fills an empty field. The untouched default voice counts as empty. */
function ctxFillable(c,k){const cur=String((c&&c[k])||'').trim();return !!c&&(!cur||(k==='voice'&&cur===DEFAULT_VOICE))}
function selectableIds(c){
  const r=state.result,ids=[];
  LAYER_KEYS.forEach(k=>r.layers[k].forEach((_,i)=>ids.push(k+':'+i)));
  CONTEXT_KEYS.forEach(k=>{if(r.context[k]&&ctxFillable(c,k))ids.push('ctx:'+k)});
  return ids;
}
const pickedCount=c=>selectableIds(c).filter(id=>state.picked.has(id)).length;

/* Shape only: clean() and cleanContext() check every item before anything can be kept. */
function shapeOk(b){const l=b&&b.layers;return !!b&&b.ok===true&&!!l&&typeof l==='object'&&!Array.isArray(l)&&LAYER_KEYS.every(k=>l[k]===undefined||Array.isArray(l[k]))&&(b.context===undefined||(!!b.context&&typeof b.context==='object'&&!Array.isArray(b.context)))}

function friendly(status,body){
  const msg=typeof (body&&body.error)==='string'?body.error:'';
  if(status===401)return 'Your session has expired. Sign in again and retry.';
  if(status===404)return 'The research service is not deployed yet. See SUPABASE-SETUP.md.';
  if(status===429||status===400)return msg||'The request was not accepted.';
  if(status===500)return msg||'Research is not set up on the server yet.';
  return msg||'Research failed. Please try again.';
}

async function run(website){
  if(state&&state.status==='running')return;
  const c=current(),ref=db,site=String(website||'').trim();
  if(!site)return toast('Enter the company website.');
  state={status:'running',website:site,companyId:c.id,dbRef:ref};redraw();
  try{
    const account=globalThis.GTM_ACCOUNT,token=account&&await account.accessToken(),base=account&&account.projectUrl();
    if(!token||!base)throw new Error('Sign in to research a company.');
    const res=await fetch(base+'/functions/v1/research-company',{method:'POST',headers:{'Authorization':'Bearer '+token,'apikey':(globalThis.GTM_AUTH_CONFIG&&globalThis.GTM_AUTH_CONFIG.key)||'','Content-Type':'application/json'},body:JSON.stringify({website:site,companyName:c.name}),signal:AbortSignal.timeout(TIMEOUT_MS)});
    let body=null;try{body=await res.json()}catch{}
    if(!res.ok)throw new Error(friendly(res.status,body));
    if(!shapeOk(body))throw new Error('The research service returned an unexpected answer.');
    if(globalThis.stripDashes)body=globalThis.stripDashes(body);
    if(db!==ref||!db.companies.some(x=>x.id===c.id)){state=null;redraw();return toast('The workspace changed while researching, so the results were discarded.')}
    state={status:'review',website:site,companyId:c.id,dbRef:ref,picked:new Set(),result:{summary:clip(body.summary,2000),gaps:(Array.isArray(body.gaps)?body.gaps:[]).map(g=>clip(g,300)).filter(Boolean).slice(0,10),dropped:Number(body.dropped)||0,layers:clean(body.layers),context:cleanContext(body.context),sources:(Array.isArray(body.sources)?body.sources:[]).map(s=>({url:safeUrl(s&&s.url),title:clip(s&&s.title,200),kind:KINDS[s&&s.kind]?s.kind:''})).filter(s=>s.url).slice(0,30)}};
    state.picked=new Set(selectableIds(c));
  }catch(e){
    if(db!==ref){state=null;redraw();return}
    state={status:'error',website:site,message:e&&e.name==='TimeoutError'?'Research took too long. Please try again.':(e&&e.message)||'Research failed.'};
  }
  redraw();
}

function apply(all){
  if(!state||state.status!=='review')return;
  const c=researched();
  if(!c){state=null;redraw();return toast('The workspace changed, so the results were discarded.')}
  const r=state.result,picks=all?new Set(selectableIds(c)):state.picked,filled=[];
  let added=0,skipped=0,proposed=0;
  for(const key of LAYER_KEYS)r.layers[key].forEach((item,i)=>{
    if(!picks.has(key+':'+i))return;
    const E=globalThis.Entities,existing=layersOf(c)[key].find(x=>String(x.name).trim().toLowerCase()===item.name.toLowerCase());
    if(existing){
      /* Already in the brain: propose what is new as an additive refinement for review, never overwrite it. */
      const m=E.refineData(existing,item),sig=x=>JSON.stringify([x.summary||'',x.details||'',x.fields||{},(x.sources||[]).map(z=>z.url)]);
      if(sig(m)===sig(existing)){skipped++;return}
      E.addSuggestion(c,{kind:'refine',layer:key,targetId:existing.id,proposed:item,source:{type:'research',label:state.website}});proposed++;return;
    }
    globalThis.Entities.applyEntity(c,key,item,{source:{type:'research',label:state.website},origin:'research'});added++;
  });
  for(const k of CONTEXT_KEYS)if(r.context[k]&&picks.has('ctx:'+k)&&ctxFillable(c,k)){c[k]=r.context[k].text;filled.push(k)}
  /* Provenance for drafted fields: the fields are plain text, so keep their sources in a knowledge note. */
  if(filled.length)c.knowledge.unshift({id:uid(),title:clip('Research sources: '+state.website,120),source:'Company research',text:filled.map(k=>fields[k]+':\n'+r.context[k].sources.map(s=>s.url).join('\n')).join('\n\n'),updated:new Date().toISOString()});
  const parts=[];
  if(added)parts.push('added '+added+' brain layer item'+(added===1?'':'s'));
  if(filled.length)parts.push('filled '+filled.length+' context field'+(filled.length===1?'':'s'));
  if(proposed)parts.push('proposed '+proposed+' refinement'+(proposed===1?'':'s')+' to existing items (see the Suggestions tab)');
  state=null;
  log('Researched '+c.name+(parts.length?': '+parts.join(' and '):': nothing new to add'));
  render();
  toast(parts.length?(parts.join(' and ').replace(/^./,m=>m.toUpperCase())+(skipped?' ('+skipped+' already existed)':'')+'.'):'Nothing new to add.');
}
function discard(){state=null;redraw()}

const links=list=>list.map(s=>`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join(' · ');

function panel(){
  if(!state)return '';
  if(state.status==='running')return `<section class="card research-panel" role="status"><h2>Researching ${esc(state.website)}…</h2><p class="muted small">Reading the company’s public pages and searching the web for competitors and news. This usually takes 30 to 90 seconds. You can keep working; results appear here for your review.</p></section>`;
  if(state.status==='error')return `<section class="card research-panel" role="alert"><div class="card-head"><h2>Research did not finish</h2><button class="text-button" data-action="research-discard">Dismiss</button></div><p>${esc(state.message)}</p></section>`;
  const c=researched(),r=state.result,total=selectableIds(c).length,chosen=pickedCount(c);
  const ctxRows=CONTEXT_KEYS.filter(k=>r.context[k]).map(k=>{
    const f=r.context[k],can=ctxFillable(c,k);
    return `<label class="research-item"><input type="checkbox" data-action="research-pick" data-key="ctx" data-index="${k}" ${can&&state.picked.has('ctx:'+k)?'checked':''} ${can?'':'disabled'}><span><strong>${esc(fields[k])}</strong> ${can?'':'<span class="pill">already filled, kept as is</span>'}<br><span class="small">${esc(f.text)}</span><br><span class="source">${links(f.sources)}</span></span></label>`;
  }).join('');
  const groups=LAYER_KEYS.filter(k=>r.layers[k].length).map(k=>`<h3 class="research-group">${esc(LABELS[k])}</h3>${r.layers[k].map((it,i)=>`<label class="research-item"><input type="checkbox" data-action="research-pick" data-key="${k}" data-index="${i}" ${state.picked.has(k+':'+i)?'checked':''}><span><strong>${esc(it.name)}</strong> <span class="pill">${esc(it.confidence)} confidence</span><br><span class="small">${esc(it.summary)}</span><br><span class="source">${links(it.sources)}</span></span></label>`).join('')}`).join('');
  const sourceList=r.sources.length?`<details class="source"><summary>Sources read (${r.sources.length})</summary>${r.sources.map(s=>`<div><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title||s.url)}</a>${s.kind?' · '+esc(KINDS[s.kind]):''}</div>`).join('')}</details>`:'';
  return `<section class="card research-panel"><div class="card-head"><h2>Review research for ${esc(state.website)}</h2><span class="pill">${chosen} of ${total} selected</span></div>${r.summary?`<p>${esc(r.summary)}</p>`:''}${ctxRows?`<h3 class="research-group">Company context <span class="muted small">(fills empty fields only)</span></h3>${ctxRows}`:''}${groups}${!ctxRows&&!groups?'<p class="muted">No sourced items were found. Try the company’s main website address.</p>':''}${r.gaps.length?`<p class="source">Not found in the sources: ${esc(r.gaps.join('; '))}</p>`:''}${r.dropped?`<p class="source">${r.dropped} unsupported item${r.dropped===1?'':'s'} left out because no source backed them.</p>`:''}${sourceList}<p class="source">Researched from public web pages and search results by AI. Check items before relying on them.</p><div class="actions"><button data-action="research-discard">Discard</button><button data-action="research-apply" ${chosen?'':'disabled'}>Add selected</button><button class="primary" data-action="research-apply-all" ${total?'':'disabled'}>Add all (${total})</button></div></section>`;
}

function openForm(){
  if(state&&state.status==='running')return toast('Research is already running.');
  const c=current(),submit=$('#modalForm button.primary');
  modal('Research a company',`<p class="muted small">Reads the company’s public website, searches the web for competitors and news, and uses AI to propose brain layers and draft your empty context fields, all with sources. You review everything before anything is saved. Daily limits apply because each run costs money.</p><label>Company website<input name="website" required placeholder="example.com" value="${esc(c.website||'')}"></label>`,v=>run(v.website));
  if(submit){const old=submit.textContent;submit.textContent='Start research';$('#modal').addEventListener('close',()=>{submit.textContent=old},{once:true})}
}

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action^="research-"]');if(!b)return;
  const a=b.dataset.action;
  if(a==='research-open')openForm();else if(a==='research-apply')apply(false);else if(a==='research-apply-all')apply(true);else if(a==='research-discard')discard();
});
document.addEventListener('change',e=>{
  const b=e.target.closest&&e.target.closest('[data-action="research-pick"]');
  if(!b||!state||state.status!=='review')return;
  const id=b.dataset.key+':'+b.dataset.index;
  if(b.checked)state.picked.add(id);else state.picked.delete(id);
  /* Update the counter and button in place so keyboard focus is not lost. */
  const c=researched(),pill=document.querySelector('.research-panel .card-head .pill'),addSelected=document.querySelector('[data-action="research-apply"]');
  if(pill)pill.textContent=pickedCount(c)+' of '+selectableIds(c).length+' selected';
  if(addSelected)addSelected.disabled=!pickedCount(c);
});

globalThis.researchPanel=panel;
globalThis.GTMResearch={run,apply:()=>apply(false),applyAll:()=>apply(true),discard,get state(){return state}};
})();
