'use strict';
/* Entity engine for brain layers: structured fields per type, typed links between items, a suggestions queue and an
   immutable revision history. Every change to a layer item goes through these functions so it is always recorded.
   Shares app.js globals (LAYER_KEYS, uid, layersOf, ensureLayer). Keys such as links, suggestions and revisions are
   created only when first used, because the database requires a brand-new workspace's company to have no extra keys. */
(function(){
const SPECS={
  offerings:{label:'Offerings',single:'offering',icon:'◈',desc:'What you sell and how each offering is positioned.',fields:[['features','Core features'],['pricing','Pricing & packaging'],['differentiators','What makes it different'],['statusQuo','What it replaces (the status quo)'],['benefits','Customer benefits']]},
  segments:{label:'Segments',single:'segment',icon:'◎',desc:'Industries and company types you serve.',fields:[['firmographics','Firmographics (industry, size, region)'],['priorities','What this segment cares about'],['pressures','Market pressures'],['buyingDynamics','How they buy'],['fit','Why they are a strong fit']]},
  personas:{label:'Personas',single:'persona',icon:'◇',desc:'Buyers and users, with their roles, priorities and concerns.',fields:[['kind','Buyer or user'],['pains','Pain points'],['goals','Goals'],['responsibilities','Responsibilities'],['messaging','Messaging guidance'],['questions','Qualifying questions'],['concerns','Key concerns'],['buyingRole','Buying role and experience'],['whyWeMatter','Why we matter to them'],['titles','Common job titles']]},
  usecases:{label:'Use cases',single:'use case',icon:'▤',desc:'Scenarios where customers use what you sell.',fields:[['problem','Problem'],['outcome','Desired outcome'],['how','How it works'],['drivers','Business drivers'],['impact','Business impact']]},
  objections:{label:'Objections',single:'objection',icon:'⚑',desc:'Pushback buyers raise, and how to respond.',fields:[['response','Recommended response'],['reframe','Reframe'],['evidence','Evidence to cite'],['concern','Underlying concern'],['misconceptions','Assumptions and misconceptions'],['probe','What to probe']]},
  competitors:{label:'Competitors',single:'competitor',icon:'⇄',desc:'Named competitors and how you differ.',fields:[['strengths','Their strengths'],['weaknesses','Their weaknesses'],['counter','Counter-positioning'],['positioning','How they position'],['winReasons','Why we win'],['lossReasons','Why we lose']]},
  alternatives:{label:'Alternatives',single:'alternative',icon:'↔',desc:'Other ways buyers solve it, including doing nothing.',fields:[['why','Why buyers choose it'],['gap','Where it falls short'],['champions','Who champions it'],['hiddenCosts','Hidden costs and pitfalls']]},
  proof:{label:'Proof points',single:'proof point',icon:'✓',desc:'Measured results, quotes, awards and certifications.',fields:[['metric','Result or metric'],['customer','Customer'],['context','Context'],['supports','What it supports'],['phrasing','How we talk about it'],['whyItMatters','Why it matters']]},
  references:{label:'Reference customers',single:'reference customer',icon:'★',desc:'Customers who can be named or referred to.',fields:[['customer','Customer name'],['story','Story'],['permission','Contact or permission'],['challenge','Their challenge'],['whyChose','Why they chose us'],['impact','Impact they saw'],['stakeholders','Stakeholders involved']]},
  triggers:{label:'Buying triggers',single:'trigger',icon:'⚡',desc:'Events that make a company ready to buy.',fields:[['signal','How to spot it'],['timing','Why it matters now'],['urgency','Why it creates urgency'],['whoFeels','Who feels it most'],['costOfInaction','Cost of inaction'],['howWeHelp','How we help at that moment']]}
};
const CONF=['high','medium','low'];
/* Qualifying questions: a question tells you whether a prospect fits. "good" counts for them on yes, "bad" (a disqualifier) counts against; weight says how much, and "instant" settles it. */
const QUESTION_LAYERS=['offerings','segments','personas'],QUESTION_FIT=['good','bad'],QUESTION_WEIGHT=['low','medium','high','instant'],MAX_QUESTIONS=12;
function cleanQuestions(list){
  const out=[];
  for(const q of Array.isArray(list)?list:[]){
    const text=clip(q&&q.text,300);if(!text||out.length>=MAX_QUESTIONS)continue;
    out.push({id:typeof (q&&q.id)==='string'&&q.id.trim()?q.id.trim().slice(0,40):uid(),text,why:clip(q&&q.why,300),fit:QUESTION_FIT.includes(q&&q.fit)?q.fit:'good',weight:QUESTION_WEIGHT.includes(q&&q.weight)?q.weight:'medium'});
  }
  return out;
}
const MAX_FIELD=2000,MAX_REVISIONS=150,MAX_REVISION_BYTES=500000,MAX_SUGGESTIONS=300;

const clip=(s,n)=>{s=typeof s==='string'?s.trim():'';return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
function safeUrl(u){try{const x=new URL(String(u).trim());return x.protocol==='https:'||x.protocol==='http:'?x.href:''}catch{return ''}}
const cleanSources=l=>(Array.isArray(l)?l:[]).map(s=>({url:safeUrl(s&&s.url),title:clip(s&&s.title,200)})).filter(s=>s.url).map(s=>({url:s.url,title:s.title||s.url})).filter((s,i,a)=>a.findIndex(x=>x.url===s.url)===i).slice(0,10);
function cleanFields(layer,f){const out={};for(const [k] of SPECS[layer].fields){const v=clip(f&&f[k],MAX_FIELD);if(v)out[k]=v}return out}
function needLayer(layer){if(!SPECS[layer]||!LAYER_KEYS.includes(layer))throw Error('Unknown layer')}
const find=(c,layer,id)=>layersOf(c)[layer].find(i=>i.id===id)||null;
const nameOf=(c,layer,id)=>{const i=find(c,layer,id);return i?i.name:''};

/* ---------- Links ---------- */
const linkKey=l=>l.layer+':'+l.id;
/** Links in both directions: those stored on the item, and items that link to it. */
function linksOf(c,layer,id){
  const L=layersOf(c),found=new Map(),me=find(c,layer,id);
  if(me)for(const l of Array.isArray(me.links)?me.links:[])if(LAYER_KEYS.includes(l.layer)&&find(c,l.layer,l.id)&&!(l.layer===layer&&l.id===id))found.set(linkKey(l),{layer:l.layer,id:l.id});
  for(const k of LAYER_KEYS)for(const x of L[k])if((Array.isArray(x.links)?x.links:[]).some(l=>l.layer===layer&&l.id===id)&&!(k===layer&&x.id===id))found.set(k+':'+x.id,{layer:k,id:x.id});
  return [...found.values()].map(l=>({...l,name:nameOf(c,l.layer,l.id)}));
}

/* ---------- Revisions ---------- */
function snap(c,layer,item){
  return {name:item.name,summary:item.summary||'',details:item.details||'',confidence:item.confidence||'',active:item.active!==false,origin:item.origin||'manual',fields:{...(item.fields||{})},...(QUESTION_LAYERS.includes(layer)?{questions:(item.questions||[]).map(q=>({...q}))}:{}),sources:(item.sources||[]).map(s=>({url:s.url,title:s.title})),linkedTo:linksOf(c,layer,item.id).map(l=>({layer:l.layer,id:l.id}))};
}
function trimRevisions(c){
  while(c.revisions.length>MAX_REVISIONS)c.revisions.pop();
  while(c.revisions.length>1&&JSON.stringify(c.revisions).length>MAX_REVISION_BYTES)c.revisions.pop();
}
function recordRevision(c,r){
  if(!Array.isArray(c.revisions))c.revisions=[];
  const rev={id:uid(),at:r.now||new Date().toISOString(),layer:r.layer,entityId:r.entityId,entityName:r.entityName,action:r.action,before:r.before||null,after:r.after||null,source:{type:(r.source&&r.source.type)||'manual',label:clip(r.source&&r.source.label,200)},...(r.suggestionId?{suggestionId:r.suggestionId}:{})};
  c.revisions.unshift(rev);trimRevisions(c);return rev;
}

/* ---------- Create, update, delete, toggle ---------- */
function cleanData(layer,d){
  const o={name:clip(d.name,160),summary:clip(d.summary,1000),details:clip(d.details,6000),confidence:CONF.includes(d.confidence)?d.confidence:'',fields:cleanFields(layer,d.fields),sources:cleanSources(d.sources)};
  /* Only when the caller sent questions: research, suggestions and refinements never touch them. */
  if(QUESTION_LAYERS.includes(layer)&&d.questions!==undefined)o.questions=cleanQuestions(d.questions);
  return o;
}
/** Creates an item, or updates the one named by opts.id with the full data given. */
function applyEntity(c,layer,data,opts={}){
  needLayer(layer);
  const clean=cleanData(layer,data||{});if(!clean.name)throw Error('A name is required.');
  const now=opts.now||new Date().toISOString(),source=opts.source||{type:'manual',label:''};
  let item=opts.id?find(c,layer,opts.id):null;
  if(opts.id&&!item)throw Error('That item no longer exists.');
  if(item){
    const before=snap(c,layer,item);
    Object.assign(item,clean,{updated:now});
    if(item.questions&&!item.questions.length)delete item.questions;
    recordRevision(c,{now,layer,entityId:item.id,entityName:item.name,action:'update',before,after:snap(c,layer,item),source,suggestionId:opts.suggestionId});
  }else{
    item={id:opts.newId||uid(),active:true,origin:opts.origin||(source.type==='manual'?'manual':source.type),...clean,updated:now};
    if(item.questions&&!item.questions.length)delete item.questions;
    ensureLayer(c,layer).unshift(item);
    recordRevision(c,{now,layer,entityId:item.id,entityName:item.name,action:'create',after:snap(c,layer,item),source,suggestionId:opts.suggestionId});
  }
  return item;
}
function removeEntity(c,layer,id,opts={}){
  needLayer(layer);
  const item=find(c,layer,id);if(!item)return false;
  const before=snap(c,layer,item),arr=ensureLayer(c,layer);
  arr.splice(arr.findIndex(x=>x.id===id),1);
  for(const k of LAYER_KEYS)for(const x of layersOf(c)[k])if(Array.isArray(x.links))x.links=x.links.filter(l=>!(l.layer===layer&&l.id===id));
  recordRevision(c,{now:opts.now,layer,entityId:id,entityName:item.name,action:'delete',before,source:opts.source||{type:'manual',label:''}});
  return true;
}
function toggleEntity(c,layer,id,opts={}){
  needLayer(layer);
  const item=find(c,layer,id);if(!item)return null;
  const now=opts.now||new Date().toISOString(),before=snap(c,layer,item);
  item.active=item.active===false;item.updated=now;
  recordRevision(c,{now,layer,entityId:id,entityName:item.name,action:'toggle',before,after:snap(c,layer,item),source:opts.source||{type:'manual',label:''}});
  return item;
}
/** Makes the item's links exactly `selected` ([{layer,id}]), in both directions, and records one revision. */
function setLinks(c,layer,id,selected,opts={}){
  needLayer(layer);
  const item=find(c,layer,id);if(!item)throw Error('That item no longer exists.');
  const want=new Set((Array.isArray(selected)?selected:[]).filter(l=>l&&LAYER_KEYS.includes(l.layer)&&find(c,l.layer,l.id)&&!(l.layer===layer&&l.id===id)).map(linkKey));
  const have=new Set(linksOf(c,layer,id).map(linkKey));
  if(want.size===have.size&&[...want].every(k=>have.has(k)))return item;
  const before=snap(c,layer,item);
  for(const k of have)if(!want.has(k)){
    const [l,i]=[k.slice(0,k.indexOf(':')),k.slice(k.indexOf(':')+1)],other=find(c,l,i);
    item.links=(item.links||[]).filter(x=>linkKey(x)!==k);
    if(other&&Array.isArray(other.links))other.links=other.links.filter(x=>!(x.layer===layer&&x.id===id));
  }
  for(const k of want)if(!have.has(k)){const l=k.slice(0,k.indexOf(':')),i=k.slice(k.indexOf(':')+1);item.links=[...(item.links||[]),{layer:l,id:i}]}
  if(item.links&&!item.links.length)delete item.links;
  const now=opts.now||new Date().toISOString();item.updated=now;
  recordRevision(c,{now,layer,entityId:id,entityName:item.name,action:'update',before,after:snap(c,layer,item),source:opts.source||{type:'manual',label:''}});
  return item;
}

/* ---------- Suggestions ---------- */
function addSuggestion(c,s,opts={}){
  needLayer(s.layer);
  const proposed=cleanData(s.layer,s.proposed||{});if(!proposed.name)throw Error('A suggestion needs a name.');
  const kind=s.kind==='refine'?'refine':'create';
  if(kind==='refine'&&!find(c,s.layer,s.targetId))throw Error('The item to refine no longer exists.');
  if(!Array.isArray(c.suggestions))c.suggestions=[];
  /* The same proposal is not queued twice while it is still waiting for a decision. */
  const sig=x=>JSON.stringify([x.kind,x.layer,x.targetId||'',String(x.proposed.name).toLowerCase(),x.proposed.summary,x.proposed.details,x.proposed.fields]);
  const probe={kind,layer:s.layer,targetId:kind==='refine'?s.targetId:'',proposed};
  const dup=c.suggestions.find(x=>x.status==='pending'&&sig(x)===sig(probe));
  if(dup)return dup;
  const sug={id:uid(),kind,layer:s.layer,...(kind==='refine'?{targetId:s.targetId}:{}),proposed,evidence:(Array.isArray(s.evidence)?s.evidence:[]).map(e=>({quote:clip(e&&e.quote,600),...(safeUrl(e&&e.url)?{url:safeUrl(e.url)}:{})})).filter(e=>e.quote).slice(0,5),reason:clip(s.reason,400),source:{type:(s.source&&s.source.type)||'research',label:clip(s.source&&s.source.label,200)},status:'pending',created:opts.now||new Date().toISOString()};
  c.suggestions.unshift(sug);
  while(c.suggestions.length>MAX_SUGGESTIONS){const i=[...c.suggestions].reverse().findIndex(x=>x.status!=='pending');if(i<0)break;c.suggestions.splice(c.suggestions.length-1-i,1)}
  return sug;
}
const sugOf=(c,id)=>(Array.isArray(c.suggestions)?c.suggestions:[]).find(s=>s.id===id)||null;
const pendingSuggestions=c=>(Array.isArray(c.suggestions)?c.suggestions:[]).filter(s=>s.status==='pending');
/** Additive merge used by refine: fills empty fields, appends new text, never overwrites what the user wrote. */
function refineData(item,p){
  const addText=(cur,add)=>{cur=String(cur||'').trim();add=String(add||'').trim();if(!add)return cur;if(!cur)return add;return cur.toLowerCase().includes(add.toLowerCase())?cur:cur+'\n'+add};
  const fields={...(item.fields||{})};for(const [k,v] of Object.entries(p.fields||{}))fields[k]=addText(fields[k],v);
  const urls=new Set((item.sources||[]).map(s=>s.url));
  return {name:item.name,summary:item.summary?item.summary:p.summary,details:addText(item.details,p.details),confidence:item.confidence||p.confidence,fields,sources:[...(item.sources||[]),...(p.sources||[]).filter(s=>!urls.has(s.url))]};
}
function acceptSuggestion(c,id,opts={}){
  const s=sugOf(c,id);if(!s||s.status!=='pending')throw Error('That suggestion is not pending.');
  const now=opts.now||new Date().toISOString(),source={type:s.source.type,label:s.source.label};
  let item;
  if(s.kind==='refine'){
    const target=find(c,s.layer,s.targetId);
    if(!target){s.status='rejected';s.decided=now;s.note='The item was removed before this was reviewed.';throw Error('The item to refine no longer exists.')}
    item=applyEntity(c,s.layer,refineData(target,s.proposed),{id:s.targetId,source,suggestionId:s.id,now});
  }else item=applyEntity(c,s.layer,s.proposed,{source,suggestionId:s.id,now});
  s.status='accepted';s.decided=now;s.resultId=item.id;
  return item;
}
function rejectSuggestion(c,id,opts={}){
  const s=sugOf(c,id);if(!s||s.status!=='pending')throw Error('That suggestion is not pending.');
  s.status='rejected';s.decided=opts.now||new Date().toISOString();return s;
}

/* ---------- Restore ---------- */
function restoreRevision(c,revId,opts={}){
  const rev=(Array.isArray(c.revisions)?c.revisions:[]).find(r=>r.id===revId);if(!rev)throw Error('That revision no longer exists.');
  const now=opts.now||new Date().toISOString(),source={type:'restore',label:'Restored a change from '+rev.at.slice(0,10)};
  const data=b=>({name:b.name,summary:b.summary,details:b.details,confidence:b.confidence,fields:b.fields,sources:b.sources,...(Array.isArray(b.questions)?{questions:b.questions}:{})});
  if(rev.action==='create'){
    if(!find(c,rev.layer,rev.entityId))throw Error('That item no longer exists.');
    removeEntity(c,rev.layer,rev.entityId,{now,source});return null;
  }
  if(rev.action==='delete'){
    if(find(c,rev.layer,rev.entityId))throw Error('That item already exists.');
    const item=applyEntity(c,rev.layer,data(rev.before),{newId:rev.entityId,source,now,origin:rev.before.origin});
    item.active=rev.before.active!==false;
    setLinks(c,rev.layer,item.id,rev.before.linkedTo||[],{now,source});
    return item;
  }
  const item=find(c,rev.layer,rev.entityId);if(!item)throw Error('That item no longer exists.');
  const before=snap(c,rev.layer,item);
  Object.assign(item,cleanData(rev.layer,data(rev.before)),{active:rev.before.active!==false,updated:now});
  if(item.questions&&!item.questions.length)delete item.questions;
  recordRevision(c,{now,layer:rev.layer,entityId:item.id,entityName:item.name,action:'update',before,after:snap(c,rev.layer,item),source});
  if(rev.before.linkedTo)setLinks(c,rev.layer,item.id,rev.before.linkedTo,{now,source});
  return item;
}

globalThis.ENTITY_SPECS=SPECS;
/** AI answers read plainly: em dashes (and spaced en dashes) become commas. Quotes, ids, urls and titles stay as they were. Mirrors the server. */
const KEEP_KEYS=new Set(['quote','id','url','title']);
const noDashes=t=>t.replace(/\s*\u2014\s*|\s+\u2013\s+/g,', ').replace(/^,\s+/,'');
function stripDashes(v,key){
  if(typeof v==='string')return KEEP_KEYS.has(key)?v:noDashes(v);
  if(Array.isArray(v))return v.map(x=>stripDashes(x,key));
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,stripDashes(x,k)]));
  return v;
}
globalThis.stripDashes=stripDashes;
globalThis.Entities={QUESTION_LAYERS,QUESTION_FIT,QUESTION_WEIGHT,MAX_QUESTIONS,cleanQuestions,SPECS,CONF,linksOf,applyEntity,removeEntity,toggleEntity,setLinks,addSuggestion,acceptSuggestion,rejectSuggestion,pendingSuggestions,restoreRevision,recordRevision,refineData,find,snap,MAX_REVISIONS};
})();
