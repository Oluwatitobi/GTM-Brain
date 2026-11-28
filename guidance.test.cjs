const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');
function load(){
  const nodes=new Map(),listeners={click:[],change:[],input:[]};
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',innerHTML:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(listeners[t])listeners[t].push(f)}},setTimeout:()=>{},Blob,URL,FormData:class{[Symbol.iterator](){return [][Symbol.iterator]()}}};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js','dist/guidance.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)}");
  const change=(key,value)=>listeners.change.forEach(f=>f({target:{dataset:{guidance:key},value}}));
  return {run,j,nodes,change,toasts:()=>ctx.__toasts||[]};
}
test('the tab lists every layer with three boxes, and creates nothing until something is typed',()=>{
  const h=load();
  assert.ok(h.run("LayersExtra.some(x=>x.id==='guidance')"));
  const html=h.run('Guidance.html(current())');
  for(const w of ['Offerings','Personas','Buying triggers','When generating','When refining','When matching','id="g-personas-match"','data-guidance="personas:match"','cannot override'])assert.ok(html.includes(w),w);
  assert.equal((html.match(/<textarea/g)||[]).length,30);
  assert.equal(h.run('current().guidance'),undefined,'rendering creates no key (the database guards new workspaces)');
});
test('typing saves, trims and limits; clearing removes the entry and finally the key; the workspace stays valid',()=>{
  const h=load();
  h.change('personas:match','  Prefer the economic buyer.  ');
  assert.deepEqual(h.j('current().guidance'),{personas:{match:'Prefer the economic buyer.'}});
  h.change('personas:generate','x'.repeat(4000));
  assert.equal(h.run('current().guidance.personas.generate.length'),1500);
  assert.equal(h.run('valid({version:1,selected:db.selected,companies:db.companies})'),true);
  assert.equal(h.run('Guidance.total(current())'),2);
  assert.ok(h.run('Guidance.html(current())').includes('2 set')&&h.run('Guidance.html(current())').includes('Prefer the economic buyer.'));
  assert.ok(h.run('current().activity[0].text').includes('Updated AI guidance for personas (generate)'));
  h.change('personas:generate','   ');
  assert.deepEqual(h.j('current().guidance'),{personas:{match:'Prefer the economic buyer.'}});
  h.change('personas:match','');
  assert.equal(h.run('current().guidance'),undefined);
  assert.ok(h.toasts().includes('Guidance saved.'));
});
test('unknown layers or modes are refused and a malformed stored value is rejected by validation',()=>{
  const h=load();
  h.change('bogus:match','x');h.change('personas:nonsense','x');h.change('personas','x');
  assert.equal(h.run('current().guidance'),undefined);
  assert.ok(h.toasts().some(t=>/Unknown guidance/.test(t)));
  for(const bad of ['"x"','[1]','{"bogus":{"match":"x"}}','{"personas":{"match":5}}','{"personas":{"weird":"x"}}','{"personas":[]}']){
    h.run(`current().guidance=${bad}`);assert.equal(h.run('valid({version:1,selected:db.selected,companies:db.companies})'),false,bad);
  }
  h.run('delete current().guidance');
});
test('guidance text is escaped in the boxes',()=>{
  const h=load();h.change('segments:refine','<script>alert(1)</script>');
  const html=h.run('Guidance.html(current())');
  assert.ok(!html.includes('<script>alert(1)</script>')&&html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});
