'use strict';
/* From calls: paste a call transcript and the brain-agents function proposes what the call teaches. Each finding comes with a
   quote the server has checked really appears in the transcript, and arrives in the Suggestions queue (never straight into the
   brain), so a person decides what to keep. The transcript is sent for analysis and is not stored anywhere.
   Shares app globals (current, db, toast, log, render, esc, layersView, ENTITY_SPECS, Entities) and AgentsUI. */
(function(){
const SPECS=globalThis.ENTITY_SPECS,E=globalThis.Entities;
const MAX_CHARS=60000,MIN_CHARS=200;
let draft={text:'',label:''};
let state=null;   // {status:'running'|'done'|'error', dbRef, message, result, counts}

const clip=(s,n)=>{s=typeof s==='string'?s.trim():'';return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
const redraw=()=>{if(view==='layers'&&typeof layersView==='function')layersView()};

/** Turns verified findings into pending suggestions. Existing items are only ever refined, and only with what is new. */
function propose(c,findings,label){
  const counts={added:0,refined:0,unchanged:0,duplicate:0,failed:0};
  const before=new Set((c.suggestions||[]).map(s=>s.id));
  const sig=x=>JSON.stringify([x.summary||'',x.details||'',x.fields||{}]);
  for(const f of Array.isArray(findings)?findings:[]){
    try{
      if(!f||!SPECS[f.layer]||typeof f.name!=='string'||!f.name.trim()){counts.failed++;continue}
      const allowed=new Set(SPECS[f.layer].fields.map(x=>x[0])),fields={};
      for(const [k,v] of Object.entries(f.fields&&typeof f.fields==='object'?f.fields:{}))if(allowed.has(k)&&typeof v==='string'&&v.trim())fields[k]=v;
      const proposed={name:f.name,summary:f.summary,details:f.details,confidence:f.confidence,fields,sources:[]};
      const target=(f.kind==='refine'&&E.find(c,f.layer,f.targetId))||layersOf(c)[f.layer].find(x=>String(x.name).trim().toLowerCase()===f.name.trim().toLowerCase())||null;
      const evidence=[{quote:f.quote}],source={type:'transcript',label:clip(label,100)||'Call transcript'};
      let sug;
      if(target){
        /* A refinement never replaces an existing summary, so what the call said would be lost. Keep it as added detail instead. */
        const have=(String(target.summary||'')+'\n'+String(target.details||'')).toLowerCase(),said=String(proposed.summary||'').trim();
        if(String(target.summary||'').trim()&&said&&!have.includes(said.toLowerCase()))proposed.details=[proposed.details,said].filter(x=>x&&String(x).trim()).join('\n');
        if(sig(E.refineData(target,proposed))===sig(target)){counts.unchanged++;continue}
        sug=E.addSuggestion(c,{kind:'refine',layer:f.layer,targetId:target.id,proposed,evidence,source});
      }else sug=E.addSuggestion(c,{kind:'create',layer:f.layer,proposed,evidence,source});
      if(before.has(sug.id))counts.duplicate++;else{before.add(sug.id);target?counts.refined++:counts.added++}
    }catch{counts.failed++}
  }
  return counts;
}

async function analyze(){
  if(state&&state.status==='running')return;
  const text=draft.text.trim();
  if(text.length<MIN_CHARS)return toast('Paste the call transcript first. It looks too short to learn anything from.');
  if(text.length>MAX_CHARS)return toast('That transcript is too long. The limit is '+MAX_CHARS.toLocaleString('en-US')+' characters. Paste one call at a time.');
  const c=current(),ref=db;
  state={status:'running',dbRef:ref};redraw();
  try{
    const data=await AgentsUI.callAgent({action:'analyze_transcript',company:c.id,transcript:text,label:clip(draft.label,100)});
    if(db!==ref){state=null;redraw();return toast('The workspace changed while the call was being analysed, so the answer was discarded.')}
    const r=data.result,counts=propose(current(),r.findings,draft.label);
    const made=counts.added+counts.refined;
    if(made)log('Call transcript'+(draft.label.trim()?' ('+clip(draft.label,60)+')':'')+': proposed '+made+' brain update'+(made===1?'':'s'));
    state={status:'done',dbRef:ref,result:r,counts};
    draft.text='';draft.label='';render();
  }catch(e){
    if(db!==ref){state=null;redraw();return}
    state={status:'error',message:AgentsUI.readable(e)};redraw();
  }
}

/* ---------- Showing it ---------- */
function resultHTML(){
  const r=state.result,n=state.counts,made=n.added+n.refined;
  const parts=[n.added&&n.added+' new item'+(n.added===1?'':'s'),n.refined&&n.refined+' addition'+(n.refined===1?'':'s')+' to existing items'].filter(Boolean);
  const skipped=[n.unchanged&&n.unchanged+' already in your brain',n.duplicate&&n.duplicate+' already waiting for review',n.failed&&n.failed+' could not be used',r.dropped_unverified>0&&r.dropped_unverified+' left out because the quote was not in the transcript'].filter(Boolean);
  const list=(Array.isArray(r.findings)?r.findings:[]).filter(f=>f&&SPECS[f.layer]).map(f=>`<li><strong>${esc(f.name)}</strong> <span class="small muted">(${esc(SPECS[f.layer].single)}${f.kind==='refine'?', adds to “'+esc(f.targetName||f.name)+'”':''})</span><blockquote class="evidence-quote">“${esc(f.quote)}”</blockquote></li>`).join('');
  return `<section class="card agent-panel"><div class="card-head"><h2>${made?`Proposed ${esc(parts.join(' and '))}`:'Nothing new to propose'}</h2><div class="row">${made?'<button class="primary" data-action="calls-review">Review suggestions</button>':''}<button data-action="calls-dismiss">Dismiss</button></div></div>${r.summary?`<p>${esc(r.summary)}</p>`:''}${list?`<ul class="agent-list">${list}</ul>`:''}${skipped.length?`<p class="source">Skipped: ${esc(skipped.join(', '))}.</p>`:''}<p class="source">Nothing has been added to your brain yet. Accept or reject each proposal in the Suggestions tab.</p></section>`;
}
function html(){
  const running=state&&state.status==='running';
  const panel=!state?'':running?'<section class="card agent-panel" role="status"><h2>Reading the call…</h2><p class="muted small">Finding what it teaches and checking each quote against the transcript. This usually takes under a minute.</p></section>'
    :state.status==='error'?`<section class="card agent-panel" role="alert"><div class="card-head"><h2>The call was not analysed</h2><button class="text-button" data-action="calls-dismiss">Dismiss</button></div><p>${esc(state.message)}</p></section>`
    :resultHTML();
  return `<p class="muted small">Paste a call transcript and the brain proposes what the call teaches: objections, competitors, how buyers solve it today, triggers and more. Every proposal carries a quote from the call, checked against what you pasted, and waits in Suggestions until you accept it.</p>
    <section class="card"><label for="callLabel">Call name (optional)</label><input id="callLabel" data-calls="label" maxlength="100" value="${esc(draft.label)}" placeholder="Discovery call with Contoso"><label for="callText">Transcript</label><textarea id="callText" data-calls="text" maxlength="${MAX_CHARS}" style="min-height:220px" placeholder="Paste the transcript here…">${esc(draft.text)}</textarea><p class="small muted"><span id="callCount">${draft.text.length.toLocaleString('en-US')}</span> of ${MAX_CHARS.toLocaleString('en-US')} characters. The transcript is sent for analysis and is not stored.</p><div class="actions"><button class="primary" data-action="calls-run"${running?' disabled':''}>Find what this call teaches</button></div></section>${panel}`;
}

globalThis.LayersExtra=globalThis.LayersExtra||[];
globalThis.LayersExtra.push({id:'calls',label:'From calls',badge:()=>0,html,action:()=>''});

document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-action^="calls-"]');if(!b)return;
  const a=b.dataset.action;
  if(a==='calls-run')analyze();
  else if(a==='calls-dismiss'){state=null;redraw()}
  else if(a==='calls-review'){state=null;if(globalThis.LayersUI)globalThis.LayersUI.setTab('suggestions');redraw()}
});
document.addEventListener('input',e=>{
  const t=e.target&&e.target.dataset&&e.target.dataset.calls;if(!t)return;
  if(t==='text'){draft.text=String(e.target.value||'').slice(0,MAX_CHARS);const n=document.querySelector('#callCount');if(n)n.textContent=draft.text.length.toLocaleString('en-US')}
  else if(t==='label')draft.label=String(e.target.value||'').slice(0,100);
});
globalThis.CallsUI={analyze,propose,get state(){return state},draft,html};
})();
