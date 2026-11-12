const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load(){
  const nodes=new Map(),listeners={click:[],change:[],input:[]},downloads=[];
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',innerHTML:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(listeners[t])listeners[t].push(f)}},setTimeout:()=>{},Blob,URL,FormData:class{[Symbol.iterator](){return [][Symbol.iterator]()}}};
  node('#modal').close=()=>{ctx.__closed=(ctx.__closed||0)+1};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/prospect-import.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)};download=(n,t,ty)=>{(globalThis.__dl=globalThis.__dl||[]).push({name:n,text:t,type:ty})}");
  const click=a=>listeners.click.forEach(f=>f({target:{closest:()=>({dataset:{action:a}})}}));
  const paste=text=>listeners.input.forEach(f=>f({target:{dataset:{csv:'paste'},value:text}}));
  const choose=async file=>{for(const f of listeners.change)await f({target:{dataset:{csv:'file'},files:[file]}})};
  const submit=()=>nodes.get('#modalForm').onsubmit({preventDefault(){},target:{}});
  return {closed:()=>ctx.__closed||0,run,j,nodes,click,paste,choose,submit,toasts:()=>ctx.__toasts||[],dl:()=>ctx.__dl||[],preview:()=>node('#csvPreview').innerHTML,modal:()=>node('#modalContent').innerHTML};
}
const csv=(...lines)=>lines.join('\n');
const parse=(h,t)=>JSON.parse(JSON.stringify(h.run(`ProspectImport.parseCsv(${JSON.stringify(t)})`)));

test('the reader handles quotes, commas, line breaks, escaped quotes, CRLF, a BOM and blank lines',()=>{
  const h=load();
  assert.deepEqual(parse(h,'\uFEFFa,b,c\r\n1,"x, y",3\r\n\r\n"line\nbreak","say ""hi""",\r\n').rows,[['a','b','c'],['1','x, y','3'],['line\nbreak','say "hi"','']]);
  assert.deepEqual(parse(h,'a;b\n1;2').rows,[['a','b'],['1','2']],'semicolons');
  assert.deepEqual(parse(h,'a\tb\n1\t2').rows,[['a','b'],['1','2']],'tabs');
  assert.deepEqual(parse(h,'a,b\n1,2').rows,[['a','b'],['1','2']]);
  assert.deepEqual(parse(h,'a,b\n1').rows,[['a','b'],['1']],'a short row is kept');
  assert.deepEqual(parse(h,'').rows,[]);
  assert.match(parse(h,'a,b\n"unclosed,2').error,/never closed/);
  assert.deepEqual(parse(h,'name\nO\'Brien "Bob" Ltd').rows,[['name'],['O\'Brien "Bob" Ltd']],'a quote in the middle of a value is just text');
});

test('columns are matched by header name, including first and last name',()=>{
  const h=load();
  const map=x=>JSON.parse(JSON.stringify(h.run(`ProspectImport.mapHeaders(${JSON.stringify(x)})`)));
  assert.deepEqual(map(['Company Name','Full Name','Job Title','Work Email','Domain','Stage','Notes','Lead Source','Extra']).map,{name:0,contact:1,role:2,email:3,website:4,status:5,notes:6,source:7});
  assert.deepEqual(map(['Company Name','Full Name','Job Title','Work Email','Domain','Stage','Notes','Lead Source','Extra']).unknown,['Extra']);
  const fl=map(['Account','First name','Last name','Email']);
  assert.deepEqual([fl.map.name,fl.map.first,fl.map.last,fl.map.email],[0,1,2,3]);
  assert.equal(map(['x','y']).map.name,undefined);
});

test('rows become prospects: trimmed, limited, stage matched, bad emails blanked, duplicates and empty names skipped',()=>{
  const h=load();
  h.run("current().prospects.push({id:'e1',name:'Existing Co',contact:'',email:'sam@existing.test',notes:'',status:'Researching'})");
  const a=JSON.parse(JSON.stringify(h.run(`ProspectImport.analyze(${JSON.stringify(csv(
    'Company,First name,Last name,Email,Stage,Website,Company context,Colour',
    ' Contoso ,Sam,Lee,sam@contoso.test,contacted,contoso.test,Runs depots,red',
    'Existing Co,Sam,Lee,sam@existing.test,Qualified,,,',      // already in the workspace
    'Contoso,Sam,Lee,sam@contoso.test,Qualified,,,',           // duplicate within the file
    ',Ana,Ruiz,ana@x.test,,,,',                                 // no company name
    'Fabrikam,Ana,Ruiz,not-an-email,Nonsense,,'+'n'.repeat(7000)+',',
  ))},current().prospects)`)));
  assert.equal(a.total,5);assert.deepEqual([a.skippedDuplicate,a.skippedEmpty,a.fixedEmails],[2,1,1]);
  assert.deepEqual(a.unknown,['Colour']);
  assert.equal(a.records.length,2);
  assert.deepEqual([a.records[0].name,a.records[0].contact,a.records[0].email,a.records[0].status,a.records[0].website,a.records[0].notes],['Contoso','Sam Lee','sam@contoso.test','Contacted','contoso.test','Runs depots']);
  assert.deepEqual([a.records[1].name,a.records[1].email,a.records[1].status,a.records[1].notes.length],['Fabrikam','','Researching',6000]);
  assert.match(h.run("ProspectImport.analyze('a,b\\n1,2',[]).error"),/No company column/);
  assert.match(h.run("ProspectImport.analyze('Company\\n'+Array.from({length:501},(_,i)=>'C'+i).join('\\n'),[]).error"),/501 rows/);
  assert.equal(h.run("ProspectImport.analyze('Company\\n'+Array.from({length:500},(_,i)=>'C'+i).join('\\n'),[]).records.length"),500);
  assert.equal(h.run("ProspectImport.analyze('   ',[]).total"),0);
});

test('the Import CSV button opens a dialog; a pasted file shows a preview and saves only on confirmation',()=>{
  const h=load();
  h.run("prospects()");
  assert.ok(h.nodes.get('#content').innerHTML.includes('data-action="import-prospects"')&&h.nodes.get('#content').innerHTML.includes('Add prospect'));
  h.click('import-prospects');
  assert.ok(h.modal().includes('Import prospects from CSV')&&h.modal().includes('Download a template')&&h.modal().includes('nothing is changed until you press Save'));
  h.paste(csv('Company,Contact name,Role,Email','Contoso,Sam Lee,COO,sam@contoso.test','Fabrikam,Ana Ruiz,Head of Ops,'));
  const p=h.preview();
  assert.ok(p.includes('<strong>2</strong> prospects will be added')&&p.includes('Contoso')&&p.includes('Ana Ruiz'));
  assert.equal(h.run('current().prospects.length'),0,'nothing is saved before Save');
  h.submit();assert.equal(h.closed(),1,'the dialog closes after a successful import');
  const list=h.j('current().prospects');
  assert.deepEqual(list.map(x=>x.name),['Contoso','Fabrikam']);
  assert.ok(list.every(x=>x.id&&x.updated&&typeof x.notes==='string'&&x.status==='Researching'));
  assert.ok(h.toasts().some(t=>/Imported 2 prospects/.test(t)));
  assert.ok(h.run('current().activity[0].text').includes('Imported 2 prospects from CSV'));
  assert.equal(h.run("valid({version:1,selected:db.selected,companies:db.companies})"),true,'the workspace is still valid');
  // importing the same file again adds nothing and says why
  h.click('import-prospects');h.paste(csv('Company,Contact name,Role,Email','Contoso,Sam Lee,COO,sam@contoso.test'));
  assert.ok(h.preview().includes('<strong>0</strong> prospects will be added')&&h.preview().includes('1 already in this workspace'));
  h.submit();assert.equal(h.closed(),1,'nothing to add, so the dialog stays open');assert.equal(h.j('current().prospects.length'),2);
});

test('a chosen file is read, a big or unreadable file is refused, and errors are shown instead of imported',async()=>{
  const h=load();h.click('import-prospects');
  await h.choose({size:80,text:async()=>csv('Name,Email','Acme,a@acme.test')});
  assert.ok(h.preview().includes('<strong>1</strong> prospect will be added'));
  await h.choose({size:2*1024*1024,text:async()=>'x'});
  assert.ok(h.preview().includes('larger than 1 MB'));
  await h.choose({size:10,text:async()=>{throw new Error('nope')}});
  assert.ok(h.preview().includes('could not be read'));
  await h.choose({size:10,text:async()=>csv('Foo,Bar','1,2')});
  assert.ok(h.preview().includes('No company column')&&h.preview().includes('role="alert"'));
  h.submit();assert.equal(h.closed(),0,'the dialog stays open on an error');assert.equal(h.j('current().prospects.length'),0);
  assert.ok(h.toasts().some(t=>/No company column/.test(t)));
});

test('everything from the file is escaped in the preview, and the template downloads',()=>{
  const h=load();h.click('import-prospects');
  h.paste(csv('Company,Contact name,Foo<b>','<img src=x onerror=alert(1)>,<script>alert(1)</script>,x'));
  const p=h.preview();
  assert.ok(!p.includes('<img src=x')&&!p.includes('<script>')&&!p.includes('Foo<b>')&&p.includes('&lt;img src=x onerror=alert(1)&gt;')&&p.includes('Foo&lt;b&gt;'));
  h.click('csv-template');
  const d=h.dl()[0];
  assert.equal(d.name,'prospects-template.csv');assert.equal(d.type,'text/csv');
  const a=h.j(`ProspectImport.analyze(${JSON.stringify(d.text)},[])`);
  assert.equal(a.records.length,1);assert.equal(a.records[0].name,'Contoso Freight');assert.equal(a.records[0].email,'sam@contoso.example');assert.equal(a.records[0].status,'Researching');assert.deepEqual(a.unknown,[]);
});
