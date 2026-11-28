'use strict';
/* Agents tab on the Brain layers page: Check fit, Write sequence and Prep call for a prospect. The brain-agents function reads the
   signed-in user's saved brain on the server and returns answers whose claims cite real brain items. Nothing is saved until the
   user chooses to. Shares app globals (current, db, modal, toast, log, render, esc, uid, ENTITY_SPECS). */
(function(){
const SPECS=globalThis.ENTITY_SPECS;
const TONES=['Conversational','Direct','Warm'];
/* Options sent to brain-agents. Keys match the function's own tables; the labels are what people read. */
const SEQ_TYPES={cold:'Cold outreach',warm:'Warm outreach',inbound:'Inbound follow-up',custom:'Custom (follow my instructions)'};
const LEVELS={plain:'Plain words (8th grade)',general:'Everyday language (high school)',educated:'Educated (college)',professional:'Professional'};
const LENGTHS={short:'Short (about 70 words)',medium:'Medium (about 110 words)',long:'Long (about 160 words)'};
const FOCUSES={pain:'Lead with the problem',neutral:'Balanced',benefits:'Lead with the benefits'};
const CTA_LABEL={'':'Let the agent choose',conversation:'Start a conversation',meeting:'Ask for a short meeting',intro:'Ask for an introduction',feedback:'Ask for their view',time:'Ask when to talk',disengage:'Close the loop politely',none:'Make no ask'};
const METHODS={'':'No methodology',SPIN:'SPIN (situation, problem, implication, need-payoff)',BANT:'BANT (budget, authority, need, timeline)',MEDDIC:'MEDDIC (metrics, economic buyer, criteria, process, pain, champion)',SPICED:'SPICED (situation, pain, impact, critical event, decision)',CHALLENGER:'Challenger (teach, tailor, take control)',CHAMP:'CHAMP (challenges, authority, money, prioritization)'};
const TIMEOUT_MS=125000;
let state=null;   // {status:'running'|'done'|'error', action, prospectId, prospectName, dbRef, result, message}
let choice={prospectId:'',emails:3,tone:'Conversational',goal:'',sender:'',research:true,optionsOpen:false,sequenceType:'cold',readingLevel:'professional',length:'medium',focus:'neutral',cta1:'',cta2:'',cta3:'',cta4:'',instructions:'',methodology:''};
const oneOf=(v,table,fallback)=>Object.prototype.hasOwnProperty.call(table,v)?v:fallback;
const emailCount=()=>Math.min(4,Math.max(1,Number(choice.emails)||3));

const clip=(s,n)=>{s=typeof s==='string'?s.trim():'';return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
const redraw=()=>{if(view==='layers'&&typeof layersView==='function')layersView()};
const LABEL={qualify_company:'Fit check',sequence:'Email sequence',call_prep:'Call prep'};

function friendly(status,body){
  const m=typeof (body&&body.error)==='string'?body.error:'';
  if(status===401)return 'Your session has expired. Sign in again and retry.';
  if(status===404)return 'Agents are not deployed yet. See SUPABASE-SETUP.md.';
  if(status===429||status===400)return m||'The request was not accepted.';
  if(status===500)return m||'Agents are not set up on the server yet.';
  return m||'The agent failed. Please try again.';
}
const refsOf=list=>(Array.isArray(list)?list:[]).filter(r=>r&&SPECS[r.layer]&&typeof r.name==='string').slice(0,8);
const chips=list=>{const r=refsOf(list);return r.length?`<p class="source link-chips">Based on: ${r.map(x=>`<span class="pill">${esc(SPECS[x.layer].single)}: ${esc(x.name)}</span>`).join(' ')}</p>`:''};
const CONFIDENCE={high:'High',medium:'Medium',low:'Low'};
/** How well the brain covered this answer, and which library items it leaned on. Shown on every agent answer. */
function groundingHTML(r){
  const g=r&&r.grounding&&typeof r.grounding==='object'?r.grounding:null;
  const used=(Array.isArray(r&&r.used_items)?r.used_items:[]).filter(u=>u&&typeof u.label==='string'&&Number(u.count)>0);
  if(!g&&!used.length)return '';
  const conf=g&&CONFIDENCE[g.confidence]?g.confidence:'low',total=used.reduce((n,u)=>n+Number(u.count),0);
  const usedLine=used.length?`<p class="source">Used ${total} library item${total===1?'':'s'}: ${used.map(u=>esc(u.label)+' ('+Number(u.count)+(Array.isArray(u.names)&&u.names.length?': '+u.names.slice(0,4).map(esc).join(', ')+(u.names.length>4?'…':''):'')+')').join('; ')}.</p>`:'<p class="source">No library items were used. Add to the brain to ground these answers.</p>';
  return `<div class="grounding" role="group" aria-label="How well grounded this answer is"><p style="margin:0"><span class="pill ${conf==='low'?'stale':''}">Grounding: ${CONFIDENCE[conf]}</span>${g&&g.note?' <span class="small muted">'+esc(g.note)+'</span>':''}</p>${usedLine}</div>`;
}
const lines=(title,items)=>Array.isArray(items)&&items.length?`<p class="small layer-field"><b>${esc(title)}</b></p><ul class="agent-list">${items.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';

/** One request to the brain-agents function with the signed-in session. Returns the parsed answer or throws a readable error. */
async function callAgent(body){
  const account=globalThis.GTM_ACCOUNT,token=account&&await account.accessToken(),base=account&&account.projectUrl();
  if(!token||!base)throw new Error('Sign in to use agents.');
  const res=await fetch(base.replace(/\/+$/,'')+'/functions/v1/brain-agents',{method:'POST',headers:{'Authorization':'Bearer '+token,'apikey':(globalThis.GTM_AUTH_CONFIG&&globalThis.GTM_AUTH_CONFIG.key)||'','Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(TIMEOUT_MS)});
  let data=null;try{data=await res.json()}catch{}
  if(!res.ok)throw new Error(friendly(res.status,data));
  if(!data||data.ok!==true||!data.result||typeof data.result!=='object')throw new Error('The agent returned an unexpected answer.');
  return {...data,result:globalThis.stripDashes?globalThis.stripDashes(data.result):data.result};
}
const readable=e=>e&&e.name==='TimeoutError'?'The agent took too long. Please try again.':(e&&e.message)||'The agent failed.';

async function run(action){
  if(state&&state.status==='running')return;
  const c=current(),ref=db,p=c.prospects.find(x=>x.id===choice.prospectId);
  if(!p)return toast('Choose a prospect first.');
  state={status:'running',action,prospectId:p.id,prospectName:p.name,dbRef:ref};redraw();
  try{
    const body={action,prospectId:p.id,company:c.id,research:!!choice.research};
    if(action==='sequence'){
      const n=emailCount(),ctas=[1,2,3,4].slice(0,n).map(i=>oneOf(choice['cta'+i],CTA_LABEL,''));
      Object.assign(body,{emails:n,tone:TONES.includes(choice.tone)?choice.tone:'Conversational',goal:clip(choice.goal,300),sender:clip(choice.sender,80),sequenceType:oneOf(choice.sequenceType,SEQ_TYPES,'cold'),readingLevel:oneOf(choice.readingLevel,LEVELS,'professional'),length:oneOf(choice.length,LENGTHS,'medium'),focus:oneOf(choice.focus,FOCUSES,'neutral')});
      if(ctas.some(Boolean))body.ctas=ctas;
      if(clip(choice.instructions,400))body.instructions=clip(choice.instructions,400);
    }
    if(action==='call_prep'&&oneOf(choice.methodology,METHODS,'')) body.methodology=choice.methodology;
    const data=await callAgent(body);
    if(db!==ref){state=null;redraw();return toast('The workspace changed while the agent was working, so the answer was discarded.')}
    state={status:'done',action,prospectId:p.id,prospectName:p.name,dbRef:ref,result:data.result,usedWebsite:!!data.used_website};
  }catch(e){
    if(db!==ref){state=null;redraw();return}
    state={status:'error',action,prospectId:p.id,prospectName:p.name,message:readable(e)};
  }
  redraw();
}

/* ---------- Results ---------- */
const ANSWER={yes:'Yes',no:'No',unknown:'Unknown'},WEIGHT={low:'Low weight',medium:'Medium weight',high:'High weight',instant:'Instant'};
function scoreHTML(r){
  if(typeof r.score!=='number'||!isFinite(r.score))return '';
  const n=Math.max(0,Math.min(100,Math.round(r.score))),list=(Array.isArray(r.answers)?r.answers:[]).filter(a=>a&&typeof a.question==='string');
  const live=list.filter(a=>a.applicable),skipped=list.length-live.length;
  const rows=live.map(a=>`<li><strong>${esc(a.question)}</strong> <span class="pill ${a.answer==='yes'&&a.fit==='bad'?'stale':''}">${esc(ANSWER[a.answer]||'Unknown')}</span> <span class="pill muted-pill">${a.fit==='bad'?'Disqualifier':'Good fit'}, ${esc(WEIGHT[a.weight]||'')}</span>${a.evidence?`<br><span class="small muted">Evidence: ${esc(a.evidence)}</span>`:''}</li>`).join('');
  return `<div class="fit-score" role="group" aria-label="Fit score"><p style="margin:0"><strong>Score ${n} of 100</strong> <span class="small muted">${Number(r.answered)||0} of ${Number(r.applicable_questions)||0} applicable question${Number(r.applicable_questions)===1?'':'s'} answered</span></p><div class="progress" aria-hidden="true"><i style="width:${n}%"></i></div></div>`
    +(r.disqualified?'<p class="hint" role="alert">A disqualifier that settles it was answered yes, so this is not a fit.</p>':r.instant_qualifier?'<p class="hint">An instant qualifier was answered yes, so the score is at least 90.</p>':'')
    +(rows?`<p class="small layer-field"><b>Qualifying questions</b></p><ul class="agent-list">${rows}</ul>`:'')
    +`<p class="source">Score = the weight of yes answers to good-fit questions, minus yes answers to disqualifiers, divided by the good-fit questions that could be answered. Unknown answers are left out.${skipped?` ${skipped} question${skipped===1?'':'s'} for another persona or segment did not apply.`:''}</p>`;
}
function qualifyHTML(r){
  const fit={strong:'Strong fit',moderate:'Moderate fit',weak:'Weak fit',unknown:'Not enough to tell'}[r.fit]||'Not enough to tell';
  const reasons=(Array.isArray(r.reasons)?r.reasons:[]).map(x=>`<li><strong>${esc(x.point||'')}</strong>${x.evidence?`<br><span class="small muted">Evidence: ${esc(x.evidence)}</span>`:''}${chips(x.refs)}</li>`).join('');
  const match=[r.matched_persona&&`persona: ${esc(r.matched_persona.name)}`,r.matched_segment&&`segment: ${esc(r.matched_segment.name)}`].filter(Boolean).join(' · ');
  return `<div class="card-head"><h2>${esc(fit)}</h2><span class="pill">${esc(r.fit||'unknown')}</span></div>${groundingHTML(r)}${scoreHTML(r)}${r.summary?`<p>${esc(r.summary)}</p>`:''}${match?`<p class="small muted">Best match: ${match}</p>`:''}${reasons?`<p class="small layer-field"><b>Why</b></p><ul class="agent-list">${reasons}</ul>`:''}${lines('Concerns',r.concerns)}${r.recommended_next_step?`<p class="small layer-field"><b>Next step</b><br>${esc(r.recommended_next_step)}</p>`:''}${lines('Still missing',r.missing_info)}`;
}
function sequenceHTML(r){
  const emails=(Array.isArray(r.emails)?r.emails:[]).map((e,i)=>`<article class="card agent-email"><h3 style="margin:0 0 6px">Email ${i+1}: ${esc(e.subject||'')}</h3>${e.angle||Number(e.words)>0?`<p class="small muted">${e.angle?'Angle: '+esc(e.angle):''}${e.angle&&Number(e.words)>0?' · ':''}${Number(e.words)>0?Math.round(Number(e.words))+' words':''}${e.over_length===true?' <span class="pill stale">Over the length limit</span>':''}</p>`:''}<p class="evidence">${esc(e.body||'')}</p>${chips(e.refs)}${Array.isArray(e.ungrounded_figures)&&e.ungrounded_figures.length?`<p class="hint">Check before sending: this mentions ${esc(e.ungrounded_figures.join(', '))}, which is not in your brain or the prospect details.</p>`:''}<div class="actions"><button data-action="agent-copy" data-index="${i}">Copy</button></div></article>`).join('');
  return `<div class="card-head"><h2>Email sequence</h2><button class="primary" data-action="agent-save-drafts">Save as drafts</button></div>${groundingHTML(r)}${r.notes?`<p class="small">${esc(r.notes)}</p>`:''}${emails||'<p class="muted">No emails were produced. Try again, or add more to the brain.</p>'}${lines('Would make these stronger',r.missing_info)}`;
}
function callPrepHTML(r){
  const q=(Array.isArray(r.discovery_questions)?r.discovery_questions:[]).map(x=>`<li><strong>${esc(x.question||'')}</strong>${x.element?` <span class="pill muted-pill">${esc(x.element)}</span>`:''}${x.why?`<br><span class="small muted">${esc(x.why)}</span>`:''}${chips(x.refs)}</li>`).join('');
  const t=(Array.isArray(r.talking_points)?r.talking_points:[]).map(x=>`<li>${esc(x.point||'')}${chips(x.refs)}</li>`).join('');
  const o=(Array.isArray(r.likely_objections)?r.likely_objections:[]).map(x=>`<li><strong>${esc(x.objection||'')}</strong><br>${esc(x.response||'')}${chips(x.refs)}</li>`).join('');
  const pr=(Array.isArray(r.proof_to_cite)?r.proof_to_cite:[]).map(x=>`<li>${esc(x.point||'')}${chips(x.refs)}</li>`).join('');
  const sect=(title,html)=>html?`<p class="small layer-field"><b>${esc(title)}</b></p><ul class="agent-list">${html}</ul>`:'';
  return `<div class="card-head"><h2>Call prep</h2></div>${groundingHTML(r)}${r.objective?`<p><strong>Objective:</strong> ${esc(r.objective)}</p>`:''}${sect('Discovery questions',q)}${sect('Talking points',t)}${sect('Likely objections',o)}${sect('Proof to cite',pr)}${lines('Risks',r.risks)}`;
}
function panel(){
  if(!state)return '';
  if(state.status==='running')return `<section class="card agent-panel" role="status"><h2>${esc(LABEL[state.action])} for ${esc(state.prospectName)}…</h2><p class="muted small">Reading your brain${choice.research?' and the prospect’s website':''}. This usually takes under a minute.</p></section>`;
  if(state.status==='error')return `<section class="card agent-panel" role="alert"><div class="card-head"><h2>The agent did not finish</h2><button class="text-button" data-action="agent-dismiss">Dismiss</button></div><p>${esc(state.message)}</p></section>`;
  const r=state.result,body=state.action==='qualify_company'?qualifyHTML(r):state.action==='sequence'?sequenceHTML(r):callPrepHTML(r);
  const dropped=Number(r.dropped_refs)>0?`<p class="source">${r.dropped_refs} reference${r.dropped_refs===1?'':'s'} to items that do not exist in your brain were removed.</p>`:'';
  const warn=Array.isArray(r.warnings)&&r.warnings.length?`<p class="hint">${r.warnings.map(w=>esc(w)).join('<br>')}</p>`:'';
  return `<section class="card agent-panel"><p class="eyebrow">${esc(LABEL[state.action])} · ${esc(state.prospectName)}${state.usedWebsite?' · used their website':''}</p>${warn}${body}${dropped}<p class="source">Written by AI from your saved brain and what you know about this prospect. Review before using.</p><div class="actions"><button data-action="agent-dismiss">Dismiss</button>${state.action==='qualify_company'?'<button data-action="agent-save-note">Add to prospect notes</button>':''}</div></section>`;
}
const selectHTML=(id,key,table,label,extra='')=>`<div><label for="${id}">${label}</label><select id="${id}" data-agent="${key}" ${extra}>${Object.entries(table).map(([k,v])=>`<option value="${esc(k)}" ${k===choice[key]?'selected':''}>${esc(v)}</option>`).join('')}</select></div>`;
/** Extra controls for sequences and call prep, tucked in a disclosure so the basic form stays short. */
function optionsHTML(){
  const cold=oneOf(choice.sequenceType,SEQ_TYPES,'cold')==='cold',n=emailCount();
  const ctas=[1,2,3,4].slice(0,n).map(i=>selectHTML('agentCta'+i,'cta'+i,CTA_LABEL,'Email '+i+' call to action')).join('');
  return `<details class="agent-options" data-agent-details ${choice.optionsOpen?'open':''}><summary>Sequence and call options</summary><div class="form-grid">${selectHTML('agentType','sequenceType',SEQ_TYPES,'Sequence type')}${selectHTML('agentLevel','readingLevel',LEVELS,'Reading level')}${selectHTML('agentLength','length',LENGTHS,'Email length',cold?'disabled':'')}${selectHTML('agentFocus','focus',FOCUSES,'Focus')}${ctas}<div class="span-two"><label for="agentInstructions">Extra instructions for the sequence (optional)</label><textarea id="agentInstructions" data-agent="instructions" maxlength="400" style="min-height:70px" placeholder="For example: mention we are SOC 2 certified, avoid the word synergy">${esc(choice.instructions)}</textarea></div>${selectHTML('agentMethod','methodology',METHODS,'Call prep method')}</div><p class="source">${cold?'Cold emails are always 40 to 80 words, so the length setting applies to the other sequence types. ':''}${oneOf(choice.sequenceType,SEQ_TYPES,'cold')==='custom'?'A custom sequence follows your extra instructions, so describe what you want. ':''}The call prep method structures discovery questions around a sales framework.</p></details>`;
}
function html(c){
  const ps=c.prospects||[],hasProspects=ps.length>0;
  if(!choice.prospectId||!ps.some(p=>p.id===choice.prospectId))choice.prospectId=hasProspects?ps[0].id:'';
  const form=hasProspects?`<section class="card"><div class="form-grid"><div><label for="agentProspect">Prospect</label><select id="agentProspect" data-agent="prospectId">${ps.map(p=>`<option value="${esc(p.id)}" ${p.id===choice.prospectId?'selected':''}>${esc(p.name)}${p.contact?' · '+esc(p.contact):''}</option>`).join('')}</select></div><div><label for="agentSender">Your name (for emails)</label><input id="agentSender" data-agent="sender" maxlength="80" value="${esc(choice.sender)}"></div><div><label for="agentTone">Tone</label><select id="agentTone" data-agent="tone">${TONES.map(t=>`<option ${t===choice.tone?'selected':''}>${t}</option>`).join('')}</select></div><div><label for="agentEmails">Emails in the sequence</label><select id="agentEmails" data-agent="emails">${[1,2,3,4].map(n=>`<option ${n===Number(choice.emails)?'selected':''}>${n}</option>`).join('')}</select></div><div class="span-two"><label for="agentGoal">Goal of the sequence (optional)</label><input id="agentGoal" data-agent="goal" maxlength="300" placeholder="For example: book a 20 minute demo" value="${esc(choice.goal)}"></div></div>${optionsHTML()}<label class="link-row"><input type="checkbox" data-agent="research" ${choice.research?'checked':''}> Also read the prospect’s website if they have one</label><div class="actions" style="justify-content:flex-start"><button class="primary" data-action="agent-run" data-id="qualify_company">Check fit</button><button data-action="agent-run" data-id="sequence">Write sequence</button><button data-action="agent-run" data-id="call_prep">Prep call</button></div><p class="source">Agents read your last saved brain, not unsaved edits. Daily limits apply because each run costs money.</p></section>`
    :'<div class="card empty"><span class="symbol">◎</span>Add a prospect first.<br>Agents write fit checks, email sequences and call prep for the prospects you add.</div>';
  return `<p class="muted small">Agents use only what is in your brain and what you know about the prospect. Every claim shows which brain items it relies on, and nothing is saved until you choose to.</p>${form}${panel()}`;
}
globalThis.LayersExtra=globalThis.LayersExtra||[];
globalThis.LayersExtra.push({id:'agents',label:'Agents',badge:()=>0,html,action:()=>''});

/* ---------- Saving results ---------- */
function saveDrafts(){
  if(!state||state.status!=='done'||state.action!=='sequence'||db!==state.dbRef)return;
  const c=current(),p=c.prospects.find(x=>x.id===state.prospectId);
  const emails=(state.result.emails||[]).filter(e=>e&&e.subject&&e.body);
  if(!emails.length)return toast('There are no emails to save.');
  const now=new Date().toISOString();
  emails.slice().reverse().forEach(e=>c.drafts.unshift({id:uid(),subject:clip(e.subject,200),body:clip(e.body,6000),prospectId:p?p.id:'',prospectName:p?p.name:state.prospectName,updated:now}));
  log('Saved '+emails.length+' email draft'+(emails.length===1?'':'s')+' from an agent sequence');
  state=null;render();toast('Saved '+emails.length+' draft'+(emails.length===1?'':'s')+'. Find them in Email studio.');
}
function saveNote(){
  if(!state||state.status!=='done'||state.action!=='qualify_company'||db!==state.dbRef)return;
  const c=current(),p=c.prospects.find(x=>x.id===state.prospectId);if(!p)return;
  const r=state.result,stamp=new Date().toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  const line='Fit check ('+stamp+'): '+({strong:'Strong fit',moderate:'Moderate fit',weak:'Weak fit',unknown:'Not enough to tell'}[r.fit]||'Not enough to tell')+(typeof r.score==='number'?' (score '+Math.max(0,Math.min(100,Math.round(r.score)))+' of 100)':'')+'. '+clip(r.summary,600);
  p.notes=(p.notes?p.notes.trim()+'\n\n':'')+line;p.updated=new Date().toISOString();
  log('Added a fit check to prospect: '+p.name);state=null;render();toast('Added to the prospect’s notes.');
}
async function copy(text){try{await navigator.clipboard.writeText(text);toast('Copied')}catch{toast('Copy failed. Select the text and copy it manually.')}}

document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-action^="agent-"]');if(!b)return;
  const a=b.dataset.action;
  if(a==='agent-run'&&['qualify_company','sequence','call_prep'].includes(b.dataset.id))run(b.dataset.id);
  else if(a==='agent-dismiss'){state=null;redraw()}
  else if(a==='agent-save-drafts')saveDrafts();
  else if(a==='agent-save-note')saveNote();
  else if(a==='agent-copy'&&state&&state.status==='done'){const m=(state.result.emails||[])[Number(b.dataset.index)];if(m)copy('Subject: '+m.subject+'\n\n'+m.body)}
});
document.addEventListener('change',e=>{
  const t=e.target&&e.target.dataset&&e.target.dataset.agent;if(!t)return;
  const el=e.target;
  if(t==='research')choice.research=!!el.checked;else if(t in choice)choice[t]=el.value;
  if(t==='emails'||t==='sequenceType')redraw();   // the call-to-action rows and the length setting depend on these
});
document.addEventListener('toggle',e=>{if(e.target&&e.target.dataset&&e.target.dataset.agentDetails!==undefined)choice.optionsOpen=!!e.target.open},true);
document.addEventListener('input',e=>{const t=e.target&&e.target.dataset&&e.target.dataset.agent;if(t==='goal'||t==='sender'||t==='instructions')choice[t]=e.target.value});
globalThis.AgentsUI={run,get state(){return state},choice,html,callAgent,readable,refsOf,chips};
})();
