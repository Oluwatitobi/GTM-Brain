'use strict';
/* Import prospects from a CSV file (or pasted CSV). Columns are matched by name, a preview shows exactly what will be added and
   what will be skipped, and nothing is saved until the person confirms. Rows already in the workspace are skipped, not overwritten.
   Shares app globals (current, modal, toast, log, render, esc, uid, download). */
(function(){
const MAX_ROWS=500,MAX_BYTES=1048576,STATUSES=['Researching','Qualified','Draft ready','Contacted','Not a fit'];
const LIMITS={name:200,contact:200,role:200,email:200,website:300,notes:6000,opportunity:3000,source:300};
const SYNONYMS={
  name:['name','company','companyname','account','accountname','organization','organisation','prospect','prospectcompany','business'],
  contact:['contact','contactname','fullname','person','lead','leadname'],
  role:['role','title','jobtitle','position','jobrole'],
  email:['email','emailaddress','workemail','businessemail','contactemail'],
  website:['website','url','domain','site','companywebsite','web'],
  notes:['notes','note','context','companycontext','description','about','summary'],
  opportunity:['opportunity','relevantopportunity','pitch','angle'],
  source:['source','reference','leadsource','sourcereference','origin'],
  status:['status','stage']
};
const FIRST=['firstname','givenname','first'],LAST=['lastname','surname','familyname','last'];
const TEMPLATE='Company,Contact name,Role,Email,Website,Stage,Company context,Relevant opportunity,Source\n"Contoso Freight","Sam Lee","COO","sam@contoso.example","contoso.example","Researching","Runs 12 depots and is hiring dispatchers.","Cut driver onboarding time.","Referral"\n';
let state=null;   // {records, skippedEmpty, skippedDuplicate, fixedEmails, unknown, total}

const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const clip=(s,n)=>{s=String(s==null?'':s).replace(/\u0000/g,'').trim();return s.length>n?s.slice(0,n):s};

/* ---------- Reading CSV ---------- */
/** RFC 4180 style: quoted values may hold commas, quotes ("") and line breaks. The delimiter (comma, semicolon or tab) is guessed from the header line. */
function parseCsv(text){
  text=String(text==null?'':text).replace(/^﻿/,'');
  const head=text.split(/\r\n|\n|\r/)[0]||'';
  const count=d=>head.split(d).length-1;
  const delim=[',',';','\t'].map(d=>[d,count(d)]).sort((a,b)=>b[1]-a[1])[0];
  const d=delim[1]>0?delim[0]:',';
  const rows=[];let row=[],f='',q=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(q){if(ch==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=ch}
    else if(ch==='"'&&f==='')q=true;
    else if(ch===d){row.push(f);f=''}
    else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(f);f='';rows.push(row);row=[]}
    else f+=ch;
  }
  if(q)return {rows:[],error:'A quoted value is never closed. Check the file for a stray double quote.'};
  if(f!==''||row.length){row.push(f);rows.push(row)}
  return {rows:rows.filter(r=>r.some(x=>String(x).trim()!==''))};
}

/** Which column holds which prospect field, matched by header name. */
function mapHeaders(header){
  const keys=header.map(norm),map={},used=new Set();
  for(const [field,names] of Object.entries(SYNONYMS)){
    const i=keys.findIndex((k,idx)=>!used.has(idx)&&names.includes(k));
    if(i>=0){map[field]=i;used.add(i)}
  }
  const fi=keys.findIndex((k,idx)=>!used.has(idx)&&FIRST.includes(k)),li=keys.findIndex((k,idx)=>!used.has(idx)&&LAST.includes(k));
  if(map.contact===undefined&&(fi>=0||li>=0)){map.first=fi;map.last=li;if(fi>=0)used.add(fi);if(li>=0)used.add(li)}
  const unknown=header.filter((h,i)=>!used.has(i)&&String(h).trim()!=='');
  return {map,unknown};
}
const stageOf=v=>STATUSES.find(s=>norm(s)===norm(v))||'Researching';
const looksLikeEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const keyOf=p=>[p.name,p.email||p.contact].map(x=>String(x||'').trim().toLowerCase()).join('|');

/** Turns CSV text into prospects ready to add, plus a count of everything left out and why. */
function analyze(text,existing){
  const out={records:[],total:0,skippedEmpty:0,skippedDuplicate:0,fixedEmails:0,unknown:[],error:''};
  if(String(text||'').trim()==='')return out;
  const parsed=parseCsv(text);
  if(parsed.error){out.error=parsed.error;return out}
  const [header,...data]=parsed.rows;
  if(!header)return out;
  const {map,unknown}=mapHeaders(header);
  out.unknown=unknown;
  if(map.name===undefined){out.error='No company column found. Add a header named Company or Name (see the template).';return out}
  if(data.length>MAX_ROWS){out.error='That file has '+data.length+' rows. Import up to '+MAX_ROWS+' at a time.';return out}
  out.total=data.length;
  const seen=new Set((existing||[]).map(keyOf));
  const cell=(row,field)=>map[field]===undefined?'':row[map[field]];
  for(const row of data){
    const rec={};
    for(const f of Object.keys(LIMITS))rec[f]=clip(cell(row,f),LIMITS[f]);
    if(map.first!==undefined||map.last!==undefined)rec.contact=clip([row[map.first],row[map.last]].filter(x=>x&&String(x).trim()).join(' '),LIMITS.contact);
    rec.status=stageOf(cell(row,'status'));
    if(!rec.name){out.skippedEmpty++;continue}
    if(rec.email&&!looksLikeEmail(rec.email)){rec.email='';out.fixedEmails++}
    const k=keyOf(rec);
    if(seen.has(k)){out.skippedDuplicate++;continue}
    seen.add(k);out.records.push(rec);
  }
  return out;
}

/* ---------- The dialog ---------- */
function previewHTML(a){
  if(a.error)return `<p class="hint" role="alert">${esc(a.error)}</p>`;
  if(!a.total&&!a.records.length)return '<p class="small muted">Choose a CSV file or paste CSV above. A preview appears here before anything is saved.</p>';
  const notes=[a.skippedDuplicate&&a.skippedDuplicate+' already in this workspace',a.skippedEmpty&&a.skippedEmpty+' without a company name',a.fixedEmails&&a.fixedEmails+' email'+(a.fixedEmails===1?'':'s')+' that did not look valid and were left blank'].filter(Boolean);
  const rows=a.records.slice(0,5).map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.contact)}</td><td>${esc(r.role)}</td><td>${esc(r.email)}</td><td>${esc(r.status)}</td></tr>`).join('');
  return `<p><strong>${a.records.length}</strong> prospect${a.records.length===1?'':'s'} will be added${notes.length?'. Left out: '+esc(notes.join(', ')):''}.</p>`
    +(rows?`<div class="motion-grid-wrap"><table class="motion-grid"><thead><tr><th>Company</th><th>Contact</th><th>Role</th><th>Email</th><th>Stage</th></tr></thead><tbody>${rows}</tbody></table></div>${a.records.length>5?`<p class="small muted">and ${a.records.length-5} more</p>`:''}`:'')
    +(a.unknown.length?`<p class="small muted">Columns not used: ${esc(a.unknown.slice(0,8).join(', '))}${a.unknown.length>8?'…':''}</p>`:'');
}
function show(a){state=a;const box=document.querySelector('#csvPreview');if(box)box.innerHTML=previewHTML(a)}
function open(){
  state=null;
  modal('Import prospects from CSV',
    `<p class="small muted">One row per prospect. Needs a Company column; Contact name, Role, Email, Website, Stage, Company context, Relevant opportunity and Source are optional. Columns are matched by their header. Prospects already in this workspace are skipped, and nothing is changed until you press Save.</p>`
    +`<div class="actions" style="justify-content:flex-start;margin-top:0"><button type="button" class="text-button" data-action="csv-template">Download a template</button></div>`
    +`<label for="csvFile">CSV file</label><input id="csvFile" type="file" accept=".csv,text/csv,text/plain" data-csv="file">`
    +`<label for="csvPaste">Or paste CSV</label><textarea id="csvPaste" data-csv="paste" spellcheck="false" style="min-height:90px" placeholder="Company,Contact name,Role,Email"></textarea>`
    +`<div id="csvPreview" aria-live="polite" style="margin-top:16px">${previewHTML({records:[],total:0,unknown:[],skippedEmpty:0,skippedDuplicate:0,fixedEmails:0,error:''})}</div>`,
    ()=>{
      if(!state||state.error||!state.records.length){toast(state&&state.error?state.error:'Choose a file with at least one new prospect first.');return false}
      const c=current(),now=new Date().toISOString();
      for(const r of state.records)c.prospects.push({...r,id:uid(),updated:now});
      const n=state.records.length,left=state.skippedDuplicate+state.skippedEmpty;
      log('Imported '+n+' prospect'+(n===1?'':'s')+' from CSV');
      state=null;render();
      toast('Imported '+n+' prospect'+(n===1?'':'s')+(left?'. '+left+' left out.':'.'));
    });
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-action="import-prospects"],[data-action="csv-template"]');if(!b)return;
  if(b.dataset.action==='import-prospects')open();else download('prospects-template.csv',TEMPLATE,'text/csv');
});
document.addEventListener('change',async e=>{
  const t=e.target;if(!t||!t.dataset||t.dataset.csv!=='file')return;
  const file=t.files&&t.files[0];if(!file)return;
  if(file.size>MAX_BYTES)return show({records:[],total:0,unknown:[],skippedEmpty:0,skippedDuplicate:0,fixedEmails:0,error:'That file is larger than 1 MB. Split it and import the parts.'});
  try{show(analyze(await file.text(),current().prospects))}catch{show({records:[],total:0,unknown:[],skippedEmpty:0,skippedDuplicate:0,fixedEmails:0,error:'That file could not be read.'})}
});
document.addEventListener('input',e=>{
  const t=e.target;if(!t||!t.dataset||t.dataset.csv!=='paste')return;
  const text=String(t.value||'');
  if(text.length>MAX_BYTES)return show({records:[],total:0,unknown:[],skippedEmpty:0,skippedDuplicate:0,fixedEmails:0,error:'That is more than 1 MB of text. Split it and import the parts.'});
  show(analyze(text,current().prospects));
});
globalThis.ProspectImport={parseCsv,mapHeaders,analyze,open,TEMPLATE,MAX_ROWS,get state(){return state}};
})();
