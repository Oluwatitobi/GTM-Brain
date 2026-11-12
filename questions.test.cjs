const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load(){
  const nodes=new Map(),listeners={click:[],change:[],input:[]};
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',innerHTML:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){ctx.__closed=(ctx.__closed||0)+1},addEventListener(){},insertAdjacentHTML(w,h){this.innerHTML+=h},querySelectorAll(){return []}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(listeners[t])listeners[t].push(f)}},setTimeout:()=>{},Blob,URL,FormData:class{[Symbol.iterator](){return (ctx.__form||[])[Symbol.iterator]()}}};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)}");
  const click=(action,data={})=>listeners.click.forEach(f=>f({target:{closest:()=>({dataset:{action,...data},closest:()=>({remove(){ctx.__removed=(ctx.__removed||0)+1}})})}}));
  const submit=entries=>{ctx.__form=entries;nodes.get('#modalForm').onsubmit({preventDefault(){},target:{}})};
  return {run,j,nodes,click,submit,ctx,modal:()=>node('#modalContent').innerHTML,toasts:()=>ctx.__toasts||[]};
}
const q=(text,over={})=>({text,why:'',fit:'good',weight:'medium',...over});

test('questions are cleaned: trimmed, limited, defaulted, given ids, and capped at 12',()=>{
  const h=load();
  const out=h.j(`Entities.cleanQuestions(${JSON.stringify([q('  Runs 10+ depots?  ',{why:'w'.repeat(500),fit:'bad',weight:'instant',id:'keep-me'}),{text:'No type',fit:'weird',weight:'huge'},{text:''},{text:'   '},null,'x',{why:'no text'},...Array.from({length:20},(_,i)=>q('Q'+i))])})`);
  assert.equal(out.length,12);
  assert.deepEqual([out[0].text,out[0].why.length,out[0].fit,out[0].weight,out[0].id],['Runs 10+ depots?',300,'bad','instant','keep-me']);
  assert.deepEqual([out[1].fit,out[1].weight],['good','medium'],'unknown values fall back');
  assert.ok(out.every(x=>typeof x.id==='string'&&x.id.length>0&&x.text));
  assert.equal(new Set(out.map(x=>x.id)).size,out.length,'generated ids are unique');
  assert.deepEqual(h.j('Entities.cleanQuestions(undefined)'),[]);
});

test('only offerings, segments and personas hold questions, and callers that send none never change them',()=>{
  const h=load();
  h.run(`globalThis.p=Entities.applyEntity(current(),'personas',{name:'VP Ops',summary:'x',questions:${JSON.stringify([q('Has 10+ depots?'),q('Is a charity',{fit:'bad',weight:'instant'})])}},{source:{type:'manual'}})`);
  assert.equal(h.j('p.questions.length'),2);
  assert.equal(h.run("Entities.applyEntity(current(),'usecases',{name:'UC',questions:[{text:'ignored'}]},{source:{type:'manual'}}).questions"),undefined,'other layers ignore questions');
  // research, suggestions and refinements pass no questions: they must be left alone
  h.run("Entities.applyEntity(current(),'personas',{name:'VP Ops',summary:'refined',fields:{pains:'Slow'}},{id:p.id,source:{type:'research'}})");
  assert.equal(h.j('p.questions.length'),2);assert.equal(h.run('p.summary'),'refined');
  h.run("Entities.addSuggestion(current(),{kind:'refine',layer:'personas',targetId:p.id,proposed:{name:'VP Ops',details:'More detail'},source:{type:'transcript',label:'x'}})");
  h.run("Entities.acceptSuggestion(current(),current().suggestions[0].id)");
  assert.equal(h.j('p.questions.length'),2,'accepting a refinement keeps the questions');
  // sending an empty list clears them and removes the key
  h.run("Entities.applyEntity(current(),'personas',{name:'VP Ops',summary:'refined',questions:[]},{id:p.id,source:{type:'manual'}})");
  assert.equal(h.run('p.questions'),undefined);
});

test('history records questions and restoring a change brings them back',()=>{
  const h=load();
  h.run(`globalThis.p=Entities.applyEntity(current(),'segments',{name:'Mid-market',questions:${JSON.stringify([q('Revenue over $100M?',{weight:'high'})])}},{source:{type:'manual'}})`);
  h.run("Entities.applyEntity(current(),'segments',{name:'Mid-market',questions:[]},{id:p.id,source:{type:'manual'}})");
  assert.equal(h.run('p.questions'),undefined);
  const upd=h.j("current().revisions[0]");assert.deepEqual(upd.before.questions.map(x=>x.text),['Revenue over $100M?']);assert.deepEqual(upd.after.questions,[]);
  h.run(`Entities.restoreRevision(current(),'${upd.id}')`);
  assert.deepEqual(h.j('p.questions.map(x=>[x.text,x.weight])'),[['Revenue over $100M?','high']]);
  // delete then restore
  h.run("Entities.removeEntity(current(),'segments',p.id,{source:{type:'manual'}})");
  const del=h.j('current().revisions[0]');h.run(`Entities.restoreRevision(current(),'${del.id}')`);
  assert.equal(h.j("layersOf(current()).segments[0].questions.length"),1);
  // an old revision that never recorded questions leaves current questions alone
  h.run("current().revisions.push({id:'old',at:'2026-01-01T00:00:00Z',layer:'segments',entityId:layersOf(current()).segments[0].id,entityName:'Mid-market',action:'update',before:{name:'Mid-market',summary:'old',details:'',confidence:'',fields:{},sources:[]},after:{},source:{type:'manual'}})");
  h.run("Entities.restoreRevision(current(),'old')");
  assert.equal(h.j("layersOf(current()).segments[0].questions.length"),1);assert.equal(h.run("layersOf(current()).segments[0].summary"),'old');
});

test('the workspace validates with questions, and malformed ones are refused',()=>{
  const h=load();
  h.run(`Entities.applyEntity(current(),'offerings',{name:'Flow',questions:${JSON.stringify([q('Fits?')])}},{source:{type:'manual'}})`);
  assert.equal(h.run('valid({version:1,selected:db.selected,companies:db.companies})'),true);
  h.run("layersOf(current()).offerings[0].questions=[{id:5,text:'x'}]");
  assert.equal(h.run('valid({version:1,selected:db.selected,companies:db.companies})'),false);
  h.run("layersOf(current()).offerings[0].questions='nope'");
  assert.equal(h.run('valid({version:1,selected:db.selected,companies:db.companies})'),false);
});

test('the form for offerings, segments and personas has a question editor, other layers do not, and saving reads the rows',()=>{
  const h=load();
  h.run("LayersUI.setTab('usecases');layersView()");h.click('layer-add');
  assert.ok(!h.modal().includes('Qualifying questions'));
  h.run("LayersUI.setTab('personas');layersView()");h.click('layer-add');
  const m=h.modal();
  assert.ok(m.includes('Qualifying questions')&&m.includes('data-action="q-add"')&&m.includes('id="qRows"'));
  // adding a row appends an editable row
  h.click('q-add');
  assert.ok(h.nodes.get('#qRows').innerHTML.includes('name="q:0:text"')&&h.nodes.get('#qRows').innerHTML.includes('Disqualifier')&&h.nodes.get('#qRows').innerHTML.includes('Instant'));
  // submitting: rows are read in order, empty ones dropped, values cleaned
  h.submit([['name','VP Ops'],['summary','Owns delivery'],['details',''],['confidence',''],['sources',''],['f:pains','Slow'],
    ['q:0:id',''],['q:0:text','Has 10+ depots?'],['q:0:why','Check the site'],['q:0:fit','good'],['q:0:weight','high'],
    ['q:1:id',''],['q:1:text','   '],['q:1:why',''],['q:1:fit','good'],['q:1:weight','low'],
    ['q:2:id','keep'],['q:2:text','Is a charity'],['q:2:why',''],['q:2:fit','bad'],['q:2:weight','instant']]);
  const p=h.j("layersOf(current()).personas[0]");
  assert.deepEqual(p.questions.map(x=>[x.text,x.fit,x.weight,x.id==='keep'?'kept':'new']),[['Has 10+ depots?','good','high','new'],['Is a charity','bad','instant','kept']]);
  assert.equal(h.ctx.__closed,1);
  // the card shows them
  h.run("LayersUI.setTab('personas');layersView()");
  const html=h.nodes.get('#content').innerHTML;
  assert.ok(html.includes('Qualifying questions')&&html.includes('Has 10+ depots?')&&html.includes('Disqualifier')&&html.includes('Instant')&&html.includes('Check the site'));
  // editing keeps existing rows and removal works
  h.click('layer-edit',{id:p.id});
  assert.ok(h.modal().includes('value="Has 10+ depots?"')&&h.modal().includes('value="keep"'));
  h.run("LayersUI.setTab('personas')");h.submit([['name','VP Ops'],['summary',''],['details',''],['confidence',''],['sources','']]);
  assert.equal(h.run("layersOf(current()).personas[0].questions"),undefined,'submitting with no rows clears them');
});

test('question text is escaped in the editor and on the card',()=>{
  const h=load();
  h.run(`Entities.applyEntity(current(),'segments',{name:'S',questions:${JSON.stringify([q('<img src=x onerror=alert(1)>',{why:'<script>1</script>'})])}},{source:{type:'manual'}})`);
  h.run("LayersUI.setTab('segments');layersView()");
  const html=h.nodes.get('#content').innerHTML;
  assert.ok(!html.includes('<img src=x')&&!html.includes('<script>')&&html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  h.click('layer-edit',{id:h.run("layersOf(current()).segments[0].id")});
  assert.ok(!h.modal().includes('<img src=x')&&h.modal().includes('&lt;img src=x'));
});
