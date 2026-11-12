const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load(){
  const nodes=new Map(),saved=new Map();
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(){}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{}};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx);
  return {run,j:s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx))};
}
const T=(h,n)=>h.run(`Entities.applyEntity(current(),'${n[0]}',${JSON.stringify(n[1])},${JSON.stringify(n[2]||{})}).id`);

test('every layer type has a spec, fields are cleaned to the spec, and unknown layers are refused',()=>{
  const h=load();
  assert.deepEqual(h.j('LAYER_KEYS'),['offerings','segments','personas','usecases','objections','competitors','alternatives','proof','references','triggers']);
  assert.deepEqual(h.j('Object.keys(ENTITY_SPECS)'),h.j('LAYER_KEYS'));
  const id=T(h,['personas',{name:'VP Ops',fields:{pains:'Slow onboarding',bogus:'dropped',goals:'  '}}]);
  assert.deepEqual(h.j(`Entities.find(current(),'personas','${id}').fields`),{pains:'Slow onboarding'});
  assert.throws(()=>h.run("Entities.applyEntity(current(),'nope',{name:'x'})"),/Unknown layer/);
  assert.throws(()=>h.run("Entities.applyEntity(current(),'personas',{name:'   '})"),/name is required/i);
  assert.throws(()=>h.run("Entities.applyEntity(current(),'personas',{name:'x'},{id:'missing'})"),/no longer exists/);
});

test('extra keys are created only when used, so a new workspace keeps the exact company shape the database requires',()=>{
  const h=load();
  const keys=()=>h.j('Object.keys(current()).sort()').join(',');
  const fresh=keys();
  h.run("Entities.linksOf(current(),'personas','x');Entities.pendingSuggestions(current());layerTotal(current());activeLayers(current());");
  assert.equal(keys(),fresh,'reading must not add keys');
  T(h,['personas',{name:'A'}]);
  assert.ok(h.j('current().layers')&&h.j('current().revisions').length===1);
  assert.equal(h.run("'suggestions' in current()"),false);
});

test('create, update, toggle and delete each record a revision with before and after',()=>{
  const h=load();
  const id=T(h,['offerings',{name:'Acme Flow',summary:'v1'}]);
  h.run(`Entities.applyEntity(current(),'offerings',{name:'Acme Flow',summary:'v2'},{id:'${id}',source:{type:'research',label:'acme.com'}})`);
  h.run(`Entities.toggleEntity(current(),'offerings','${id}')`);
  h.run(`Entities.removeEntity(current(),'offerings','${id}')`);
  const revs=h.j('current().revisions');
  assert.deepEqual(revs.map(r=>r.action),['delete','toggle','update','create']);
  assert.equal(revs[2].before.summary,'v1');assert.equal(revs[2].after.summary,'v2');
  assert.equal(revs[2].source.type,'research');assert.equal(revs[2].source.label,'acme.com');
  assert.equal(revs[1].after.active,false);
  assert.equal(revs[0].before.name,'Acme Flow');
  assert.ok(revs.every(r=>r.entityName==='Acme Flow'&&r.id&&r.at));
  assert.equal(h.run(`Entities.removeEntity(current(),'offerings','${id}')`),false,'deleting twice does nothing');
});

test('links work in both directions, can be edited from either side, and are cleaned up on delete',()=>{
  const h=load();
  const p=T(h,['personas',{name:'VP Ops'}]),u=T(h,['usecases',{name:'Onboarding'}]),o=T(h,['objections',{name:'Too costly'}]);
  h.run(`Entities.setLinks(current(),'personas','${p}',[{layer:'usecases',id:'${u}'},{layer:'objections',id:'${o}'}])`);
  assert.deepEqual(h.j(`Entities.linksOf(current(),'usecases','${u}').map(l=>l.name)`),['VP Ops'],'the other side sees it');
  assert.deepEqual(h.j(`Entities.linksOf(current(),'personas','${p}').map(l=>l.name).sort()`),['Onboarding','Too costly']);
  // edit from the use case side: unlink the persona
  h.run(`Entities.setLinks(current(),'usecases','${u}',[])`);
  assert.deepEqual(h.j(`Entities.linksOf(current(),'personas','${p}').map(l=>l.name)`),['Too costly']);
  // links to missing items and self links are ignored
  h.run(`Entities.setLinks(current(),'personas','${p}',[{layer:'personas',id:'${p}'},{layer:'usecases',id:'ghost'},{layer:'bogus',id:'x'},{layer:'objections',id:'${o}'}])`);
  assert.equal(h.j(`Entities.linksOf(current(),'personas','${p}')`).length,1);
  // deleting an item removes links that point at it
  h.run(`Entities.removeEntity(current(),'objections','${o}')`);
  assert.equal(h.j(`Entities.linksOf(current(),'personas','${p}')`).length,0);
  // no change means no revision
  const n=h.j('current().revisions.length');h.run(`Entities.setLinks(current(),'personas','${p}',[])`);assert.equal(h.j('current().revisions.length'),n);
});

test('suggestions: create and refine are reviewed, accepting applies them and records the source, rejecting changes nothing',()=>{
  const h=load();
  const sug=h.j("Entities.addSuggestion(current(),{kind:'create',layer:'objections',proposed:{name:'We built it in house',details:'Heard on 3 calls',sources:[{url:'https://a.test/x'}]},evidence:[{quote:'We hired BDRs for this',url:'https://a.test/x'}],source:{type:'transcript',label:'Call with Northwind'}})");
  assert.equal(sug.status,'pending');assert.equal(h.j('Entities.pendingSuggestions(current()).length'),1);
  assert.equal(h.j("layersOf(current()).objections.length"),0,'nothing is applied before review');
  h.run(`Entities.acceptSuggestion(current(),'${sug.id}')`);
  const item=h.j("layersOf(current()).objections[0]");
  assert.equal(item.name,'We built it in house');assert.equal(item.origin,'transcript');
  const rev=h.j('current().revisions[0]');assert.equal(rev.suggestionId,sug.id);assert.equal(rev.source.label,'Call with Northwind');
  assert.equal(h.j(`current().suggestions.find(s=>s.id==='${sug.id}').status`),'accepted');
  assert.throws(()=>h.run(`Entities.acceptSuggestion(current(),'${sug.id}')`),/not pending/);
  const rej=h.j("Entities.addSuggestion(current(),{kind:'create',layer:'triggers',proposed:{name:'Funding round'},source:{type:'research',label:''}})");
  h.run(`Entities.rejectSuggestion(current(),'${rej.id}')`);
  assert.equal(h.j("layersOf(current()).triggers.length"),0);
  assert.equal(h.j(`current().suggestions.find(s=>s.id==='${rej.id}').status`),'rejected');
});

test('refine is additive: it fills gaps and appends, but never overwrites what the user wrote',()=>{
  const h=load();
  const id=T(h,['personas',{name:'VP Ops',summary:'My own summary',details:'Owns delivery.',fields:{pains:'Slow onboarding'},confidence:'high',sources:[{url:'https://mine.test/'}]}]);
  const s=h.j(`Entities.addSuggestion(current(),{kind:'refine',layer:'personas',targetId:'${id}',proposed:{name:'Renamed by model',summary:'Model summary',details:'Cost pressure.',fields:{pains:'Cost pressure',goals:'Faster ramp'},confidence:'low',sources:[{url:'https://new.test/'},{url:'https://mine.test/'}]},source:{type:'transcript',label:'call'}})`);
  h.run(`Entities.acceptSuggestion(current(),'${s.id}')`);
  const i=h.j(`Entities.find(current(),'personas','${id}')`);
  assert.equal(i.name,'VP Ops');assert.equal(i.summary,'My own summary');assert.equal(i.confidence,'high');
  assert.equal(i.details,'Owns delivery.\nCost pressure.');
  assert.equal(i.fields.pains,'Slow onboarding\nCost pressure');assert.equal(i.fields.goals,'Faster ramp');
  assert.deepEqual(i.sources.map(x=>x.url),['https://mine.test/','https://new.test/']);
  // repeating the same text does not duplicate it
  const s2=h.j(`Entities.addSuggestion(current(),{kind:'refine',layer:'personas',targetId:'${id}',proposed:{name:'x',fields:{pains:'cost pressure'}},source:{type:'research'}})`);
  h.run(`Entities.acceptSuggestion(current(),'${s2.id}')`);
  assert.equal(h.j(`Entities.find(current(),'personas','${id}').fields.pains`),'Slow onboarding\nCost pressure');
});

test('a refine suggestion for a removed item is rejected safely',()=>{
  const h=load();
  const id=T(h,['personas',{name:'Gone soon'}]);
  const s=h.j(`Entities.addSuggestion(current(),{kind:'refine',layer:'personas',targetId:'${id}',proposed:{name:'x'},source:{type:'research'}})`);
  h.run(`Entities.removeEntity(current(),'personas','${id}')`);
  assert.throws(()=>h.run(`Entities.acceptSuggestion(current(),'${s.id}')`),/no longer exists/);
  assert.equal(h.j(`current().suggestions.find(x=>x.id==='${s.id}').status`),'rejected');
  assert.throws(()=>h.run("Entities.addSuggestion(current(),{kind:'refine',layer:'personas',targetId:'ghost',proposed:{name:'x'}})"),/no longer exists/);
});

test('suggestion evidence is clipped and only keeps http(s) links',()=>{
  const h=load();
  const s=h.j("Entities.addSuggestion(current(),{kind:'create',layer:'objections',proposed:{name:'x',sources:[{url:'javascript:alert(1)'},{url:'https://ok.test/'}]},evidence:[{quote:'q'.repeat(2000),url:'javascript:alert(1)'},{quote:''},{quote:'ok',url:'https://e.test/'}],source:{type:'transcript'}})");
  assert.deepEqual(s.proposed.sources.map(x=>x.url),['https://ok.test/']);
  assert.equal(s.evidence.length,2);assert.ok(s.evidence[0].quote.length<=600);assert.ok(!('url' in s.evidence[0]));assert.equal(s.evidence[1].url,'https://e.test/');
});

test('restore: undoing an update, a toggle, a create and a delete (with its links) all work and are themselves recorded',()=>{
  const h=load();
  const p=T(h,['personas',{name:'VP Ops',summary:'first'}]),u=T(h,['usecases',{name:'Onboarding'}]);
  h.run(`Entities.setLinks(current(),'personas','${p}',[{layer:'usecases',id:'${u}'}])`);
  const rid=n=>h.j(`current().revisions.find(r=>${n}).id`);
  // update
  h.run(`Entities.applyEntity(current(),'personas',{name:'VP Ops',summary:'second'},{id:'${p}'})`);
  h.run(`Entities.restoreRevision(current(),'${rid("r.action==='update'&&r.after.summary==='second'")}')`);
  assert.equal(h.j(`Entities.find(current(),'personas','${p}').summary`),'first');
  // toggle
  h.run(`Entities.toggleEntity(current(),'personas','${p}')`);
  h.run(`Entities.restoreRevision(current(),'${rid("r.action==='toggle'")}')`);
  assert.equal(h.j(`Entities.find(current(),'personas','${p}').active`),true);
  // delete restores the item and its link
  h.run(`Entities.removeEntity(current(),'personas','${p}')`);
  assert.equal(h.j("layersOf(current()).personas.length"),0);
  h.run(`Entities.restoreRevision(current(),'${rid("r.action==='delete'")}')`);
  assert.equal(h.j(`Entities.find(current(),'personas','${p}').name`),'VP Ops');
  assert.deepEqual(h.j(`Entities.linksOf(current(),'personas','${p}').map(l=>l.name)`),['Onboarding']);
  assert.throws(()=>h.run(`Entities.restoreRevision(current(),'${rid("r.action==='delete'")}')`),/already exists/);
  // create: restoring removes the item
  const q=T(h,['offerings',{name:'Temp'}]);
  h.run(`Entities.restoreRevision(current(),'${rid(`r.action==='create'&&r.entityId==='${q}'`)}')`);
  assert.equal(h.j("layersOf(current()).offerings.length"),0);
  assert.ok(h.j("current().revisions.filter(r=>r.source.type==='restore').length")>=4,'restores are recorded too');
  assert.throws(()=>h.run("Entities.restoreRevision(current(),'nope')"),/no longer exists/);
});

test('history is bounded in count and in size',()=>{
  const h=load();
  const id=T(h,['offerings',{name:'Busy'}]);
  for(let i=0;i<200;i++)h.run(`Entities.applyEntity(current(),'offerings',{name:'Busy',summary:'s${i}'},{id:'${id}'})`);
  assert.ok(h.j('current().revisions.length')<=h.run('Entities.MAX_REVISIONS'));
  assert.equal(h.j('current().revisions[0].after.summary'),'s199','newest first');
  const big='x'.repeat(5900);
  for(let i=0;i<150;i++)h.run(`Entities.applyEntity(current(),'offerings',{name:'Busy',details:${JSON.stringify(big)}+${i}},{id:'${id}'})`);
  assert.ok(h.run('JSON.stringify(current().revisions).length')<=500000+30000,'size stays near the cap');
});

test('stored data stays valid for the app, and malformed extras are rejected',()=>{
  const h=load();
  const p=T(h,['personas',{name:'A',fields:{pains:'x'}}]),u=T(h,['usecases',{name:'B'}]);
  h.run(`Entities.setLinks(current(),'personas','${p}',[{layer:'usecases',id:'${u}'}])`);
  h.run("Entities.addSuggestion(current(),{kind:'create',layer:'objections',proposed:{name:'o'},source:{type:'research'}})");
  assert.equal(h.run("valid({version:1,selected:db.selected,companies:db.companies})"),true);
  const bad=x=>h.run(`(()=>{const c=JSON.parse(JSON.stringify(db.companies[0]));${x};return valid({version:1,selected:c.id,companies:[c]})})()`);
  assert.equal(bad("c.layers.personas[0].fields={pains:5}"),false);
  assert.equal(bad("c.layers.personas[0].links=[{layer:'nope',id:'x'}]"),false);
  assert.equal(bad("c.revisions='x'"),false);
  assert.equal(bad("c.suggestions=[{}]"),false);
  assert.equal(bad("c.motions=[5]"),false);
  assert.equal(bad("delete c.revisions"),true);
});

test('the shared context includes alternatives and reference customers, and the AI export carries structured fields',()=>{
  const h=load();
  T(h,['competitors',{name:'FlowCo'}]);T(h,['alternatives',{name:'Spreadsheets'}]);T(h,['proof',{name:'31% faster'}]);T(h,['references',{name:'Northwind'}]);
  T(h,['personas',{name:'VP Ops',fields:{pains:'Slow onboarding'}}]);
  const ctx=h.j('linkedContext(current())');
  assert.ok(ctx.competitors.includes('FlowCo')&&ctx.competitors.includes('Spreadsheets'));
  assert.ok(ctx.proof.includes('31% faster')&&ctx.proof.includes('Northwind'));
  assert.deepEqual(h.j('activeLayers(current()).personas[0].fields'),{pains:'Slow onboarding'});
});

test('an identical pending suggestion is not queued twice, but a different one is',()=>{
  const h=load();
  const mk=n=>h.j(`Entities.addSuggestion(current(),{kind:'create',layer:'objections',proposed:{name:'${n}',details:'d'},source:{type:'research'}})`);
  const a=mk('Too costly'),b=mk('too costly'),c=mk('Other');
  assert.equal(a.id,b.id,'same proposal returns the waiting one');
  assert.notEqual(a.id,c.id);
  assert.equal(h.j('Entities.pendingSuggestions(current()).length'),2);
  h.run(`Entities.rejectSuggestion(current(),'${a.id}')`);
  assert.notEqual(mk('Too costly').id,a.id,'after a decision the same proposal can come back');
});
