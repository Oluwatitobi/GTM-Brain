const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load(){
  const nodes=new Map(),saved=new Map(),listeners=[],toasts=[];
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(t==='click')listeners.push(f)}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{},FormData:class{[Symbol.iterator](){return [][Symbol.iterator]()}}};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js','dist/suggestions.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(run('JSON.stringify('+s+')'));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)}");
  const click=(action,id)=>listeners.forEach(f=>f({target:{closest:()=>({dataset:{action,id}})}}));
  const confirm=()=>nodes.get('#modalForm').onsubmit({preventDefault(){},target:{}});
  const show=tab=>{run(`LayersUI.setTab('${tab}');view='layers';layersView()`);return nodes.get('#content').innerHTML};
  return {run,j,click,confirm,show,toasts:()=>ctx.__toasts||[],nodes};
}
const addSug=(h,s)=>h.j(`Entities.addSuggestion(current(),${JSON.stringify(s)})`);
const addItem=(h,l,d,o)=>h.j(`Entities.applyEntity(current(),'${l}',${JSON.stringify(d)},${JSON.stringify(o||{})})`);

test('the suggestions tab lists pending proposals with kind, source, evidence and what they would add',()=>{
  const h=load();
  const p=addItem(h,'personas',{name:'VP Ops',summary:'Mine',fields:{pains:'Slow onboarding'}});
  addSug(h,{kind:'create',layer:'objections',proposed:{name:'We built it in house',fields:{response:'Show total cost'}},evidence:[{quote:'We hired BDRs to do this',url:'https://calls.test/1'}],reason:'Raised on 3 calls',source:{type:'transcript',label:'Northwind call'}});
  addSug(h,{kind:'refine',layer:'personas',targetId:p.id,proposed:{name:'x',fields:{pains:'Cost pressure',goals:'Faster ramp'}},source:{type:'research',label:'acme.com'}});
  const html=h.show('suggestions');
  assert.ok(html.includes('New objection: We built it in house'));
  assert.ok(html.includes('Refine persona: VP Ops'));
  assert.ok(html.includes('Call transcript: Northwind call')&&html.includes('Company research: acme.com'));
  assert.ok(html.includes('“We hired BDRs to do this”')&&html.includes('href="https://calls.test/1"'));
  assert.ok(html.includes('Raised on 3 calls'));
  assert.ok(html.includes('Cost pressure')&&html.includes('Pain points (added)'),'refine shows only what would be added');
  assert.ok(!html.includes('Slow onboarding'),'existing text is not repeated as a change');
  assert.ok(html.includes('Faster ramp'));
  assert.ok(html.includes('data-action="sug-accept-all"')&&html.includes('Accept all (2)'));
  assert.match(html,/Suggestions <b>2<\/b>/);
});

test('accepting applies the change, records it in History with its source, and clears the badge',()=>{
  const h=load();
  const s=addSug(h,{kind:'create',layer:'objections',proposed:{name:'Too costly'},source:{type:'transcript',label:'call'}});
  h.click('sug-accept',s.id);
  assert.equal(h.j("layersOf(current()).objections[0].name"),'Too costly');
  assert.equal(h.j('Entities.pendingSuggestions(current()).length'),0);
  const hist=h.show('history');
  assert.ok(hist.includes('Added: Too costly')&&hist.includes('Call transcript: call'));
  assert.ok(!h.show('suggestions').includes('class="active alert"'));
});

test('rejecting changes nothing in the brain and is remembered under decided',()=>{
  const h=load();
  const s=addSug(h,{kind:'create',layer:'triggers',proposed:{name:'Funding round'},source:{type:'research'}});
  h.click('sug-reject',s.id);
  assert.equal(h.j("layersOf(current()).triggers.length"),0);
  let html=h.show('suggestions');
  assert.ok(html.includes('No suggestions waiting')&&html.includes('Show decided (1)'));
  h.click('sug-toggle-decided');
  html=h.show('suggestions');
  assert.ok(html.includes('Funding round')&&html.includes('rejected'));
});

test('accept all applies every pending suggestion; reject all asks first and keeps the brain untouched',()=>{
  const h=load();
  for(const n of ['A','B','C'])addSug(h,{kind:'create',layer:'usecases',proposed:{name:n},source:{type:'research'}});
  h.click('sug-accept-all');
  assert.deepEqual(h.j("layersOf(current()).usecases.map(x=>x.name).sort()"),['A','B','C']);
  for(const n of ['D','E'])addSug(h,{kind:'create',layer:'usecases',proposed:{name:n},source:{type:'research'}});
  h.click('sug-reject-all');
  assert.equal(h.j('Entities.pendingSuggestions(current()).length'),2,'nothing happens until confirmed');
  h.confirm();
  assert.equal(h.j('Entities.pendingSuggestions(current()).length'),0);
  assert.equal(h.j("layersOf(current()).usecases.length"),3);
});

test('accept all skips a refinement whose target was deleted instead of failing the whole batch',()=>{
  const h=load();
  const p=addItem(h,'personas',{name:'Gone'});
  addSug(h,{kind:'refine',layer:'personas',targetId:p.id,proposed:{name:'x',summary:'s'},source:{type:'research'}});
  addSug(h,{kind:'create',layer:'usecases',proposed:{name:'Kept'},source:{type:'research'}});
  h.run(`Entities.removeEntity(current(),'personas','${p.id}')`);
  h.click('sug-accept-all');
  assert.equal(h.j("layersOf(current()).usecases.length"),1);
  assert.ok(h.toasts().some(t=>/could not be applied/.test(t)));
});

test('history shows what changed, restores on request after a confirmation, and records the restore',()=>{
  const h=load();
  const it=addItem(h,'offerings',{name:'Plan',summary:'before'});
  addItem(h,'offerings',{name:'Plan',summary:'after'},{id:it.id});
  let html=h.show('history');
  assert.ok(html.includes('Edited: Plan')&&html.includes('Summary: “before” → “after”'));
  const rid=h.j("current().revisions.find(r=>r.action==='update').id");
  h.click('hist-restore',rid);
  assert.equal(h.j("layersOf(current()).offerings[0].summary"),'after','confirm first');
  h.confirm();
  assert.equal(h.j("layersOf(current()).offerings[0].summary"),'before');
  html=h.show('history');
  assert.ok(html.includes('Restore: Restored a change from')||html.includes('Restore'));
  assert.ok(h.j("current().revisions.some(r=>r.source.type==='restore')"));
});

test('history paginates and escapes text',()=>{
  const h=load();
  const it=addItem(h,'offerings',{name:'<img src=x onerror=alert(1)>',summary:'<b>x</b>'});
  for(let i=0;i<40;i++)addItem(h,'offerings',{name:'<img src=x onerror=alert(1)>',summary:'v'+i},{id:it.id});
  let html=h.show('history');
  assert.equal((html.match(/class="card revision"/g)||[]).length,30);
  assert.ok(html.includes('Show all 41 changes'));
  assert.ok(!html.includes('<img src=x')&&html.includes('&lt;img src=x'));
  h.click('hist-more');
  assert.equal((h.show('history').match(/class="card revision"/g)||[]).length,41);
});

test('evidence and source links only render http(s) URLs, and suggestion text is escaped',()=>{
  const h=load();
  addSug(h,{kind:'create',layer:'objections',proposed:{name:'<script>alert(1)</script>',sources:[{url:'javascript:alert(1)',title:'bad'},{url:'https://ok.test/',title:'ok'}]},evidence:[{quote:'<b>q</b>',url:'javascript:alert(1)'}],source:{type:'transcript',label:'<i>x</i>'}});
  const html=h.show('suggestions');
  assert.ok(!html.includes('<script>')&&!html.includes('javascript:')&&!html.includes('<b>q</b>')&&!html.includes('<i>x</i>'));
  assert.ok(html.includes('href="https://ok.test/"'));
});

test('empty states are friendly and the tabs are registered once',()=>{
  const h=load();
  assert.ok(h.show('suggestions').includes('No suggestions waiting'));
  assert.ok(h.show('history').includes('No changes recorded yet'));
  assert.deepEqual(h.j("LayersExtra.map(x=>x.id)"),['suggestions','history']);
});
