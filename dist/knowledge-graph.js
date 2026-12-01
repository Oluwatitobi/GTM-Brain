'use strict';
(function(){
  const dialog=document.createElement('dialog');dialog.id='researchLibraryDialog';document.body.append(dialog);
  const button=document.createElement('button');button.id='researchLibrary';button.textContent='Research graph';
  (document.getElementById('connectTools')||document.getElementById('cloudAccount')).after(button);
  let generation=0,timer,statusTimer,layerTimer,layerBusy=false,requestController=null,browserExtraction=false;
  const serviceOrigin='https://iconic-gtm-brain.iconic-gtm-cloudflare.workers.dev';
  const base=()=>globalThis.GTM_KNOWLEDGE_CONFIG?.url||(location.origin==='https://iconic-gtm-context.ovalwhale8.chatgpt.site'?serviceOrigin+'/knowledge-api':'/knowledge-api');
  function clear(){generation++;clearTimeout(timer);clearInterval(statusTimer);requestController?.abort();requestController=null;if(dialog.open)dialog.close();dialog.replaceChildren();}
  window.addEventListener('gtm-account-locked',clear);window.addEventListener('pagehide',clear);
  const stopLayerSync=()=>{clearInterval(layerTimer);layerTimer=null;};
  window.addEventListener('gtm-account-locked',stopLayerSync);window.addEventListener('pagehide',stopLayerSync);
  async function api(route,options={}) {
    const ref=db,ticket=generation,token=await globalThis.GTM_ACCOUNT?.accessToken();
    if(!token||ref!==db||ticket!==generation)throw Error('Sign in to open your research graph.');
    const url=new URL(base(),location.href);if(url.origin!==location.origin&&url.origin!==serviceOrigin)throw Error('Research service must use the approved backend.');
    const controller=new AbortController();requestController=controller;
    const response=await fetch(url.href.replace(/\/$/,'')+route,{...options,headers:{Authorization:'Bearer '+token,...options.headers},signal:controller.signal});
    const content=response.headers.get('content-type')||'';
    if(!content.includes('application/json'))throw Error('Research service is not deployed on this site yet.');
    const data=await response.json();
    if(ref!==db||ticket!==generation)throw Error('Account changed. Reopen your research graph.');
    if(!response.ok)throw Error(data.error||'Research request failed.');return data;
  }
  const scope=id=>'?company='+encodeURIComponent(id);
  function message(s){const el=dialog.querySelector('[data-kg-status]');if(el)el.textContent=s;}
  async function run(fn){try{await fn();}catch(e){if(e.name!=='AbortError')message(e.message);}}
  async function open(){
    clear();const ticket=generation,ref=db;const token=await globalThis.GTM_ACCOUNT?.accessToken();if(!token||ref!==db||ticket!==generation)return toast('Sign in to open your research graph.');
    dialog.innerHTML=`<div class="card-head"><h2>Research graph</h2><button type="button" data-kg-close aria-label="Close research graph">✕</button></div><p class="small muted">Your account’s company research, source evidence and documents.</p><p data-kg-status role="status">Loading your graph…</p><label>Company<select data-kg-company></select></label><form data-kg-search><label>Research question<input name="query" required placeholder="What do we know about pricing?"></label><div class="actions"><button class="primary">Find evidence</button><button type="button" data-kg-graph>View connections</button></div></form><div data-kg-results></div><hr><h3>Add documents</h3><p class="small muted">PDF, Office, OpenDocument, RTF, EPUB, HTML, text, CSV and JSON. Up to 25 MB each; scans need OCR first.</p><input data-kg-files type="file" multiple><button type="button" data-kg-upload>Store documents</button><hr><h3>Record a finding</h3><form data-kg-finding><label>Title<input name="title" required></label><label>Source / reference<input name="source"></label><label>Finding<textarea name="body" required rows="5"></textarea></label><label>Confidence<select name="confidence"><option>unknown</option><option>low</option><option>medium</option><option>high</option></select></label><button class="primary">Save finding</button></form>`;
    dialog.showModal();
    const auto=document.createElement('section');auto.dataset.kgAutomatic='';const heading=document.createElement('h3');heading.textContent='Company research';const researchNow=document.createElement('button');researchNow.type='button';researchNow.dataset.kgResearchNow='';researchNow.className='primary';researchNow.textContent='Research now';const progress=document.createElement('p');progress.dataset.kgProgress='';progress.setAttribute('role','status');progress.textContent='Checking research progress…';auto.append(heading,researchNow,progress);dialog.querySelector('[data-kg-results]').before(auto);
    const brief=document.createElement('button');brief.type='button';brief.dataset.kgBrief='';brief.textContent='Account brief';dialog.querySelector('[data-kg-search] .actions').append(brief);
    await run(async()=>{const [companies,stats,config]=await Promise.all([api('/companies'),api('/stats'),api('/config')]);if(ticket!==generation)return;browserExtraction=config.browserExtraction===true;
      const select=dialog.querySelector('[data-kg-company]');for(const c of companies){const option=document.createElement('option');option.value=c.id;option.textContent=c.label;select.append(option);}if(companies.some(c=>c.id===current().id))select.value=current().id;
      message(`${stats.nodes} entities · ${stats.edges} connections · ${stats.documents} evidence records`);
      if(config.automaticResearch){await refreshResearch();statusTimer=setInterval(()=>run(refreshResearch),15000);}else progress.textContent='Automatic research is available in the hosted account service.';
    });
  }
  button.onclick=open;
  dialog.addEventListener('close',()=>{generation++;clearInterval(statusTimer);requestController?.abort();dialog.replaceChildren();});
  dialog.addEventListener('change',e=>{if(e.target.matches('[data-kg-company]')){dialog.querySelector('[data-kg-results]').replaceChildren();run(refreshResearch);}});
  dialog.addEventListener('submit',e=>{e.preventDefault();const form=e.target,id=dialog.querySelector('[data-kg-company]').value;
    if(form.matches('[data-kg-search]'))run(async()=>{const data=await api('/context'+scope(id)+'&q='+encodeURIComponent(new FormData(form).get('query')));const target=dialog.querySelector('[data-kg-results]');target.replaceChildren();for(const p of data.passages){const article=document.createElement('article'),h=document.createElement('h3'),cite=document.createElement('p'),body=document.createElement('pre');h.textContent=p.title;cite.textContent=p.citation+' · '+p.source;body.textContent=p.body;body.className='connect-pre';article.append(h,cite,body);target.append(article);}message(data.passages.length?'Retrieved '+data.passages.length+' cited passages.':'No supporting evidence found.');});
    else if(form.matches('[data-kg-finding]'))run(async()=>{await api('/findings'+scope(id),{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(form)))});form.reset();message('Finding saved to your account’s graph.');});
  });
  dialog.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-kg-close'))return dialog.close();const id=dialog.querySelector('[data-kg-company]')?.value;
    if(b.hasAttribute('data-kg-upload'))run(async()=>{const owner=db,ticket=generation;b.disabled=true;try{for(const f of dialog.querySelector('[data-kg-files]').files){const guard=()=>{if(owner!==db||ticket!==generation)throw new DOMException('Account changed','AbortError');};guard();message('Extracting '+f.name+'…');if(browserExtraction)await browserUpload(f,id,guard);else await api('/documents'+scope(id)+'&name='+encodeURIComponent(f.name),{method:'POST',body:f});}message('Documents stored in your account’s graph.');}finally{b.disabled=false;}});
    if(b.hasAttribute('data-kg-graph'))run(async()=>{const graph=await api('/graph'+scope(id)),labels=new Map(graph.nodes.map(n=>[n.id,n.label])),pre=document.createElement('pre');pre.className='connect-pre';pre.textContent=graph.edges.map(e=>`${labels.get(e.source)} → ${e.relation} → ${labels.get(e.target)}`).join('\n')||'No connections yet.';dialog.querySelector('[data-kg-results]').replaceChildren(pre);});
    if(b.hasAttribute('data-kg-brief'))run(async()=>{const data=await api('/brief'+scope(id)),pre=document.createElement('pre');pre.className='connect-pre';pre.textContent=['SOURCE-SUPPORTED FINDINGS',...(data.claims||[]).map(c=>`${c.relation}: ${c.quote}\nSource: ${c.source}\nChecked: ${c.observed_at}`),'\nRESEARCH GAPS',(data.coverage?.gaps||[]).join(', '),'\nEVIDENCE',...data.passages.map(p=>p.citation+' '+p.body)].join('\n\n');dialog.querySelector('[data-kg-results]').replaceChildren(pre);});
    if(b.hasAttribute('data-kg-research-now'))run(async()=>{b.disabled=true;try{const result=await api('/research-now'+scope(id),{method:'POST'});message(result.message);await refreshResearch();}finally{b.disabled=false;}});
  });
  function scheduleSync(){clearTimeout(timer);timer=setTimeout(()=>api('/sync',{method:'POST'}).then(()=>syncLayers()).catch(()=>{}),1200);}
  async function syncLayers(companyId){
    if(layerBusy||!globalThis.GTMGraphLayers||document.querySelector('#modal')?.open||document.visibilityState==='hidden')return;
    const id=companyId||current().id;layerBusy=true;
    try{const data=await api('/layer-updates'+scope(id));const result=globalThis.GTMGraphLayers.apply(db,data,{layerKeys:LAYER_KEYS,engine:globalThis.Entities,uid});
      if(result.changed){const c=db.companies.find(c=>c.id===id);c.activity.unshift({date:new Date().toISOString(),text:`Research graph updated Brain layers: ${result.created} new, ${result.updated} updated, ${result.retired} inactive.`});persist();if(current().id===id){const count=document.getElementById('layerCount');if(count)count.textContent=layerTotal(current());if(view==='layers')render();}message('Brain layers updated from the research graph.');}
    }finally{layerBusy=false;}
  }
  async function browserUpload(file,companyId,guard){
    if(file.size>25*1024*1024)throw Error('File exceeds 25 MB.');
    const format=file.name.split('.').pop().toLowerCase();let body;
    if(['txt','md','csv','tsv','json','jsonl','xml','yaml','yml','log'].includes(format))body=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    else {
      if(!['pdf','docx','pptx','xlsx','odt','odp','ods','rtf','html','htm','epub'].includes(format))throw Error('Convert this file to a supported searchable document format first.');
      const {OfficeParser}=await import('/vendor/officeparser.browser.mjs');guard();
      const ast=await OfficeParser.parseOffice(file,{fileType:format==='htm'?'html':format,ocr:false,extractAttachments:false,allowRemoteAssets:false,pdfWorkerSrc:'/vendor/pdf.worker.min.mjs',decompressionLimits:{maxUncompressedBytes:64*1024*1024,maxXmlElements:200000,maxTableCells:100000}});
      body=(await ast.to('text')).value;
    }
    guard();if(!body?.trim())throw Error('No extractable text. Scanned files need OCR first.');
    if(body.length>250000)throw Error('Free hosting accepts 250,000 extracted characters per document. Split this document into smaller files.');
    const uploadId=crypto.randomUUID();let part=0;
    for(let offset=0;offset<file.size;offset+=128*1024){guard();message('Storing '+file.name+' ('+Math.round(offset/file.size*100)+'%)');await api('/uploads'+scope(companyId)+'&upload='+uploadId+'&part='+part,{method:'PUT',body:file.slice(offset,offset+128*1024)});part++;}
    guard();await api('/documents'+scope(companyId),{method:'POST',body:JSON.stringify({uploadId,partCount:part,title:file.name,source:file.name,format,body})});
  }
  window.addEventListener('gtm-workspace-ready',scheduleSync);window.addEventListener('gtm-workspace-saved',scheduleSync);
  function startLayerSync(){stopLayerSync();layerTimer=setInterval(()=>syncLayers().catch(()=>{}),30000);}
  window.addEventListener('gtm-workspace-ready',startLayerSync);
  setTimeout(async()=>{try{if(await globalThis.GTM_ACCOUNT?.accessToken()){scheduleSync();startLayerSync();}}catch{}},0);
  async function refreshResearch(){
    const id=dialog.querySelector('[data-kg-company]')?.value;if(!id||!dialog.open)return;
    const data=await api('/research-status'+scope(id));if(dialog.querySelector('[data-kg-company]')?.value!==id)return;
    await syncLayers(id);
    const job=data.jobs.find(j=>j.company_id===id),target=dialog.querySelector('[data-kg-progress]');if(!target)return;
    const labels={queued:'Queued for automatic research',running:'Researching public sources',complete:'Research updated',blocked:'Public source access is blocked',error:'Research will retry'};
    target.textContent=job?`${labels[job.status]||job.status} · ${job.pages} pages read. ${job.error||''}\nRe-research whenever you need using Research now. No weekly waiting period.\nGaps: ${(data.coverage?.gaps||[]).join(', ')||'none detected'}.`:'Add the company’s public website once; research will then start automatically.';
  }
})();
