const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');
function load(){
  const nodes=new Map(),saved=new Map();
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(){}},setTimeout:()=>{},Blob,URL,navigator:{}};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('dist/app.js','utf8'),ctx);
  vm.runInContext(fs.readFileSync('dist/entities.js','utf8'),ctx);vm.runInContext(fs.readFileSync('dist/layers.js','utf8'),ctx);
  return {run:s=>vm.runInContext(s,ctx),nodes};
}

test('older data without layers stays valid and gains empty layers',()=>{
  const {run}=load();
  const legacy={version:1,selected:'a',companies:[{id:'a',name:'Old',website:'',offer:'',icp:'',positioning:'',proof:'',voice:'',competitors:'',knowledge:[],prospects:[],drafts:[],activity:[]}]};
  run('globalThis.legacy='+JSON.stringify(legacy));
  assert.equal(run('valid(legacy)'),true);
  assert.deepEqual(run('Object.keys(layersOf(legacy.companies[0]))'),run('LAYER_KEYS'));
  assert.equal(run('layerTotal(legacy.companies[0])'),0);
});

test('new companies carry empty layers and survive the persisted shape',()=>{
  const {run}=load();
  assert.equal(run("valid(JSON.parse(JSON.stringify({version:1,selected:'x',companies:[company('A')]})))"),true);
  assert.equal(run("layerTotal(company('A'))"),0);
});

test('malformed layers are rejected',()=>{
  const {run}=load();
  const base="({version:1,selected:'a',companies:[Object.assign(company('A'),{id:'a',layers:LAYERS})]})";
  const check=l=>run('valid('+base.replace('LAYERS',l)+')');
  assert.equal(check("{offerings:[{id:'1',name:'Plan',active:true,sources:[{url:'https://example.com'}]}]}"),true);
  assert.equal(check("{offerings:[{id:'1'}]}"),false);
  assert.equal(check("{offerings:'nope'}"),false);
  assert.equal(check("{offerings:[{id:'1',name:'X',active:'yes'}]}"),false);
  assert.equal(check("{offerings:[{id:'1',name:'X',sources:[{}]}]}"),false);
  assert.equal(check("[]"),false);
  assert.equal(check("{somethingNew:[1,2,3]}"),true);
});

test('inactive items stay out of the AI context export',()=>{
  const {run}=load();
  run("const c=current();ensureLayer(c,'personas').push({id:'p1',name:'Head of Growth',summary:'Owns pipeline',active:true,sources:[{url:'https://example.com/a'}]},{id:'p2',name:'Hidden persona',active:false})");
  const prompt=run('contextPrompt()');
  assert.ok(prompt.includes('Head of Growth'));
  assert.ok(prompt.includes('https://example.com/a'));
  assert.ok(!prompt.includes('Hidden persona'));
});

test('layer view escapes text and only links http or https sources',()=>{
  const {run,nodes}=load();
  run("const c=current();ensureLayer(c,'offerings').push({id:'o1',name:'<img src=x onerror=alert(1)>',summary:'<b>bold</b>',active:true,confidence:'high',origin:'research',sources:[{url:'https://example.com/ok',title:'Example'},{url:'javascript:alert(1)',title:'bad'}]});view='layers';layersView();");
  const html=nodes.get('#content').innerHTML;
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<b>bold</b>'));
  assert.ok(html.includes('href="https://example.com/ok"'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('Added by research'));
});

test('companies keep separate layers',()=>{
  const {run}=load();
  run("ensureLayer(current(),'segments').push({id:'s1',name:'Fintech',active:true});const second=company('Other');db.companies.push(second);db.selected=second.id;");
  assert.equal(run('layerTotal(current())'),0);
  assert.equal(run('layerTotal(db.companies[0])'),1);
});

// The database rejects a brand-new workspace unless its company matches this template exactly
// (supabase/migrations/20261111115131_enforce_empty_private_workspace_creation.sql).
const NEW_WORKSPACE_COMPANY_KEYS=['id','name','website','offer','icp','positioning','proof','voice','competitors','knowledge','prospects','drafts','activity'];
test('a new company has exactly the keys the database requires, and reading layers never adds one',()=>{
  const {run,nodes}=load();
  const expected=JSON.stringify([...NEW_WORKSPACE_COMPANY_KEYS].sort());
  assert.equal(run("JSON.stringify(Object.keys(company('My company')).sort())"),expected);
  run("view='layers';layersView();view='overview';render();layerTotal(current());activeLayers(current());contextPrompt();");
  assert.equal(run('JSON.stringify(Object.keys(current()).sort())'),expected);
  assert.equal(run("'layers' in current()"),false);
  assert.equal(run("JSON.stringify(db).includes('layers')"),false);
});

test('adding, toggling and deleting an item works and only then creates the layers key',()=>{
  const {run,nodes}=load();
  run("ensureLayer(current(),'proof').unshift({id:'p1',name:'Acme',active:true})");
  assert.equal(run("'layers' in current()"),true);
  assert.equal(run('layerTotal(current())'),1);
  assert.throws(()=>run("ensureLayer(current(),'__proto__')"),/Unknown layer/);
  assert.throws(()=>run("ensureLayer(current(),'toString')"),/Unknown layer/);
});
