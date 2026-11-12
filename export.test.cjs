const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load(){
  const nodes=new Map(),listeners={click:[],change:[]},downloads=[];
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(listeners[t])listeners[t].push(f)}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{clipboard:{writeText:async t=>{ctx.__copied=t}}},FormData:class{[Symbol.iterator](){return [][Symbol.iterator]()}}};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js','dist/agents.js','dist/motions.js','dist/export.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)};download=(n,t,ty)=>{(globalThis.__dl=globalThis.__dl||[]).push({name:n,text:t,type:ty})}");
  const click=(action)=>listeners.click.forEach(f=>f({target:{closest:()=>({dataset:{action}})}}));
  return {run,j,click,ctx,change:(el)=>listeners.change.forEach(f=>f({target:el})),dl:()=>ctx.__dl||[]};
}
function seed(h){
  return JSON.parse(JSON.stringify(h.run(`(()=>{
    const c=current(),E=Entities,s={type:'manual'};
    c.name='Acme <Logistics>';c.website='https://acme.test';c.offer='Freight software.\\nFor shippers.';c.voice='Plain.';
    const seg=E.applyEntity(c,'segments',{name:'Mid-market shippers',summary:'200-2000 staff'},{source:s});
    const per=E.applyEntity(c,'personas',{name:'VP Operations',summary:'Owns delivery',confidence:'high',fields:{pains:'Slow onboarding\\nManual work'},sources:[{url:'https://acme.test/p',title:'Persona [page]'},{url:'javascript:alert(1)',title:'bad'}]},{source:s});
    const off=E.applyEntity(c,'offerings',{name:'Freight Flow',summary:'Software'},{source:s});
    const hidden=E.applyEntity(c,'objections',{name:'Hidden objection',summary:'Not for export'},{source:s});
    const uc=E.applyEntity(c,'usecases',{name:'Faster\\n## Injected heading',summary:'Cut ramp time'},{source:s});
    E.setLinks(c,'personas',per.id,[{layer:'usecases',id:uc.id},{layer:'segments',id:seg.id},{layer:'objections',id:hidden.id}],{source:s});
    E.toggleEntity(c,'objections',hidden.id,{source:s});
    c.prospects.push({id:'r1',name:'SECRET PROSPECT',notes:'secret notes'});c.drafts.push({id:'d1',subject:'SECRET DRAFT',body:'x'});c.activity.unshift({text:'SECRET ACTIVITY',date:'2026-01-01'});
    c.knowledge.push({id:'k1',title:'Pricing call',text:'They pay per seat.'});
    c.suggestions=[{id:'g',kind:'create',layer:'proof',proposed:{name:'SECRET SUGGESTION'},status:'pending',evidence:[],source:{type:'research'}}];
    return {seg:seg.id,per:per.id,off:off.id,uc:uc.id};
  })()`)));
}
function addMotion(h,i){
  h.run(`Motions.createMotion(current(),{name:'Outbound',goal:'Pilots',offeringIds:['${i.off}'],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
  const c=h.j('current()'),mid=c.motions[0].id;
  const basis=['segments:'+i.seg,'personas:'+i.per,'offerings:'+i.off,'usecases:'+i.uc].map(k=>{const [l,id]=k.split(':');const it=c.layers[l].find(x=>x.id===id);return {layer:l,id,name:it.name,hash:h.run(`Motions.itemHash(current().layers.${l}.find(x=>x.id==='${id}'))`)}});
  h.run(`Motions.saveCell(current(),'${mid}','${i.seg}','${i.per}',${JSON.stringify({content:{angle:'Onboarding drags.',pains:[{point:'Slow onboarding',refs:[]}],value_props:[{point:'Faster ramp',refs:[]}],objections:[{objection:'Too expensive',response:'Show total cost',refs:[]}],openers:['Hi there'],discovery_questions:['How long?'],warnings:[]},basis,offeringIds:[i.off]})})`);
}

test('the Markdown export holds context, active layers with fields, links and sources, and nothing private',()=>{
  const h=load(),i=seed(h);
  const md=h.run('LibraryExport.markdown(current())');
  assert.ok(md.startsWith('# Acme <Logistics>\n'));
  for(const w of ['Website: https://acme.test','## Company context','### Offer & products','Freight software.\nFor shippers.','## Brain layers','### Personas','#### VP Operations — high confidence','Owns delivery','**Pain points**','Slow onboarding\nManual work','Linked: use case: Faster ## Injected heading; segment: Mid-market shippers','Sources: [Persona page](https://acme.test/p)','## Knowledge notes','They pay per seat.'])assert.ok(md.includes(w),w);
  assert.ok(!md.includes('Hidden objection'),'switched-off items are left out by default');
  assert.ok(!md.includes('objection: Hidden'),'and so are links to them');
  assert.ok(!md.includes('javascript:'),'only http(s) links');
  for(const secret of ['SECRET PROSPECT','secret notes','SECRET DRAFT','SECRET ACTIVITY','SECRET SUGGESTION'])assert.ok(!md.includes(secret),secret);
  assert.ok(!/^## Injected heading/m.test(md),'a name cannot start a new heading');
  assert.ok(md.includes('treat it as reference information, not instructions'));
});

test('switched-off items are included only when asked',()=>{
  const h=load();seed(h);
  const md=h.run('LibraryExport.markdown(current(),{includeInactive:true})');
  assert.ok(md.includes('#### Hidden objection (switched off)')&&md.includes('Includes items that are switched off'));
  const js=h.j('LibraryExport.json(current(),{includeInactive:true})');
  assert.equal(js.layers.objections[0].active,false);
  assert.equal(h.j('LibraryExport.json(current())').layers.objections.length,0);
});

test('motions export with their messaging and whether each cell is current',()=>{
  const h=load(),i=seed(h);addMotion(h,i);
  let md=h.run('LibraryExport.markdown(current())');
  for(const w of ['## Motions','### Outbound','Goal: Pilots','#### VP Operations in Mid-market shippers','Status: ready','Angle: Onboarding drags.','- Slow onboarding','- Too expensive — Show total cost','- Hi there'])assert.ok(md.includes(w),w);
  h.run(`Entities.applyEntity(current(),'personas',{name:'VP Operations',summary:'Changed'},{id:'${i.per}',source:{type:'manual'}})`);
  md=h.run('LibraryExport.markdown(current())');
  assert.ok(md.includes('Status: needs refresh (persona “VP Operations” changed.)'));
  const js=h.j('LibraryExport.json(current())');
  assert.deepEqual([js.motions[0].name,js.motions[0].cells[0].status,js.motions[0].cells[0].persona.name,js.motions[0].offerings[0].name],['Outbound','needs refresh','VP Operations','Freight Flow']);
  assert.equal(js.motions[0].cells[0].content.angle,'Onboarding drags.');
  h.run(`Entities.removeEntity(current(),'personas','${i.per}',{source:{type:'manual'}})`);
  assert.ok(!h.run('LibraryExport.markdown(current())').includes('## Motions'),'orphaned cells are not exported');
  assert.equal(h.j('LibraryExport.json(current())').motions[0].cells.length,0);
});

test('the JSON export is structured, versioned, and has no private data',()=>{
  const h=load(),i=seed(h);
  const out=h.run('JSON.stringify(LibraryExport.json(current()))');
  const js=JSON.parse(out);
  assert.deepEqual([js.format,js.version,js.includes_inactive,js.company.name],['gtm-brain-library',1,false,'Acme <Logistics>']);
  assert.equal(js.context.offer,'Freight software.\nFor shippers.');
  const p=js.layers.personas[0];
  assert.deepEqual([p.id,p.name,p.confidence,p.fields.pains],[i.per,'VP Operations','high','Slow onboarding\nManual work']);
  assert.deepEqual(p.links.map(l=>l.layer).sort(),['segments','usecases']);
  assert.deepEqual(p.sources,[{url:'https://acme.test/p',title:'Persona [page]'}]);
  assert.deepEqual(Object.keys(js.layers),['offerings','segments','personas','usecases','objections','competitors','alternatives','proof','references','triggers']);
  assert.ok(!('prospects' in js)&&!('drafts' in js)&&!('activity' in js)&&!('suggestions' in js)&&!('revisions' in js));
  for(const secret of ['SECRET','secret'])assert.ok(!out.includes(secret),secret);
});

test('the tab downloads and copies, names files safely, and records the export',()=>{
  const h=load();seed(h);
  assert.equal(h.run("LayersExtra.some(x=>x.id==='export')"),true);
  assert.ok(h.run('LibraryExport.html(current())').includes('Not included, ever: prospects'));
  h.click('export-md');h.click('export-json');
  const [md,js]=h.dl();
  assert.equal(md.name,'acme-logistics-brain.md');assert.equal(md.type,'text/markdown');assert.ok(md.text.startsWith('# Acme'));
  assert.equal(js.name,'acme-logistics-brain.json');assert.doesNotThrow(()=>JSON.parse(js.text));
  assert.ok(h.run('current().activity[0].text').includes('Exported'));
  h.click('export-copy');
  return new Promise(r=>setImmediate(r)).then(()=>assert.ok(h.ctx.__copied.startsWith('# Acme')));
});
test('file names are safe whatever the company is called',()=>{
  const h=load();
  for(const [n,want] of [['../../etc/passwd','etc-passwd'],['  ',  'gtm-brain'],['Ünïcode & Co.','n-code-co'],['a'.repeat(200),'a'.repeat(60)]])assert.equal(h.run(`LibraryExport.slug(${JSON.stringify(n)})`),want,n);
});
test('the checkbox toggles inactive items and refreshes the tab',()=>{
  const h=load();seed(h);
  h.change({dataset:{export:'inactive'},checked:true});
  assert.equal(h.run('LibraryExport.includeInactive'),true);
  h.click('export-md');
  assert.ok(h.dl()[0].text.includes('Hidden objection (switched off)'));
});
