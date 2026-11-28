const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load({fetchImpl,token='tok-123'}={}){
  const nodes=new Map(),saved=new Map(),calls=[];
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(){}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{}};
  ctx.GTM_AUTH_CONFIG={url:'https://proj.supabase.co',key:'sb_publishable_test'};
  ctx.GTM_ACCOUNT={projectUrl:()=>'https://proj.supabase.co',accessToken:async()=>token};
  ctx.fetch=async(url,opts)=>{calls.push({url,opts});return fetchImpl?fetchImpl(url,opts,run):okResponse(goodBody())};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js','dist/suggestions.js','dist/research.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx);
  return {run,nodes,calls,ctx};
}
const okResponse=body=>({ok:true,status:200,json:async()=>body});
const errResponse=(status,body)=>({ok:false,status,json:async()=>body});
const item=(over={})=>({name:'Item',summary:'s',details:'d',confidence:'medium',sources:[{url:'https://example.com/pricing',title:'Pricing'}],...over});
const goodBody=(layers={},context)=>({ok:true,summary:'A company.',gaps:['No pricing found'],dropped:2,layers:{offerings:[item({name:'Pro plan'})],proof:[item({name:'Acme'})],...layers},...(context===undefined?{}:{context}),sources:[{id:'S1',url:'https://example.com/',title:'Home',kind:'site'},{id:'S2',url:'https://news.test/x',title:'News',kind:'web'}]});
const field=(text,urls=['https://example.com/pricing'])=>({text,sources:urls.map(url=>({url,title:'Src'}))});

test('approved research flows into context, prospect suggestions and automatic email drafts',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({
    offerings:[item({name:'Analytics',summary:'Understand product usage'})],
    segments:[item({name:'Software teams'})],personas:[item({name:'Product leads'})],
    usecases:[item({name:'Improve onboarding'})],triggers:[item({name:'New product launch'})]
  }))});
  await h.run("GTMResearch.run('example.com')");
  assert.equal(h.run("linkedContext(current()).offer"),'','unapproved results must not propagate');
  h.run('GTMResearch.applyAll()');
  assert.match(h.run('linkedContext(current()).offer'),/Analytics/);
  assert.match(h.run('linkedContext(current()).icp'),/Software teams/);
  assert.match(h.run('linkedContext(current()).icp'),/Product leads/);
  assert.match(h.run('suggestedOpportunity(current())'),/New product launch/);
  h.run('knowledge()');
  assert.match(h.nodes.get('#content').innerHTML,/From Brain layers/);
  assert.match(h.nodes.get('#content').innerHTML,/Understand product usage/);
  h.run("current().prospects.push({id:'target',name:'Target Co',contact:'',notes:'Target Co sells workflow software to manufacturers and is rolling out a new onboarding process for its customers.',opportunity:''});emails()");
  assert.equal(h.nodes.get('#draftProspect').value,'target');
  assert.match(h.nodes.get('#body').value,/Analytics/);
  assert.match(h.nodes.get('#body').value,/Improve onboarding/);
  assert.ok(h.nodes.get('#body').value.trim().split(/\s+/).length >= 40);
  assert.doesNotMatch(h.nodes.get('#body').value,/From the context I have:/,'seller layers must not become invented prospect facts');
  assert.equal(h.run("current().offer"),'','derived context must not become a stored manual override');
});

test('layer context tracks edits, activation and deletion without changing manual overrides or other companies',()=>{
  const h=load();
  h.run("ensureLayer(current(),'offerings').push({id:'offer',name:'Initial offer',active:true})");
  assert.match(h.run('linkedContext(current()).offer'),/Initial offer/);
  h.run("layersOf(current()).offerings[0].name='Updated offer'");
  assert.match(h.run('linkedContext(current()).offer'),/Updated offer/);
  h.run("layersOf(current()).offerings[0].active=false");
  assert.equal(h.run('linkedContext(current()).offer'),'');
  h.run("layersOf(current()).offerings[0].active=true;current().offer='My edited offer'");
  assert.equal(h.run('linkedContext(current()).offer'),'My edited offer');
  h.run("current().offer='';ensureLayer(current(),'offerings').splice(0,1)");
  assert.equal(h.run('linkedContext(current()).offer'),'');
  h.run("const other=company('Other');db.companies.push(other);db.selected=other.id");
  assert.equal(h.run('linkedContext(current()).offer'),'');
  assert.equal(h.run("'layers' in current()"),false);
});

test('saving an unrelated context edit keeps layer-derived fields linked',()=>{
  const h=load();
  h.run("ensureLayer(current(),'offerings').push({id:'offer',name:'Live offering',active:true});knowledge()");
  h.ctx.FormData=class{constructor(){return [['name','Renamed'],['website',''],['offer','Live offering'],['icp',''],['positioning',''],['proof',''],['voice','Clear, direct, helpful. Avoid hype and unsupported claims.'],['competitors','']];}};
  h.nodes.get('#knowledgeForm').onsubmit({preventDefault(){},target:{}});
  assert.equal(h.run('current().name'),'Renamed');
  assert.equal(h.run('current().offer'),'');
  h.run("layersOf(current()).offerings[0].name='New live offering'");
  assert.equal(h.run('linkedContext(current()).offer'),'New live offering');
});

test('linked context survives storage reload and inactive items stay out of the email prompt',()=>{
  const h=load();
  h.run("ensureLayer(current(),'offerings').push({id:'a',name:'Visible offer',active:true},{id:'b',name:'Hidden offer',active:false});persist();db=JSON.parse(localStorage.getItem(KEY))");
  assert.match(h.run('linkedContext(current()).offer'),/Visible offer/);
  assert.doesNotMatch(h.run('contextPrompt()'),/Hidden offer/);
  assert.equal(h.run('valid(db)'),true);
});
const state=h=>JSON.parse(h.run('JSON.stringify(GTMResearch.state&&{status:GTMResearch.state.status,message:GTMResearch.state.message,picked:[...(GTMResearch.state.picked||[])]})')||'null');

test('a successful run sends the signed-in user\'s token and lands in review without touching the workspace',async()=>{
  const h=load();
  await h.run("GTMResearch.run('example.com')");
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].url,'https://proj.supabase.co/functions/v1/research-company');
  assert.equal(h.calls[0].opts.method,'POST');
  assert.equal(h.calls[0].opts.headers.Authorization,'Bearer tok-123');
  assert.equal(h.calls[0].opts.headers.apikey,'sb_publishable_test');
  assert.deepEqual(JSON.parse(h.calls[0].opts.body),{website:'example.com',companyName:'My company'});
  assert.equal(state(h).status,'review');
  assert.equal(state(h).picked.length,2);
  assert.equal(h.run("'layers' in current()"),false,'reviewing must not add a layers key');
  assert.equal(h.run('layerTotal(current())'),0);
});

test('applying adds only the picked, sourced items, marked as researched',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({personas:[item({name:'No sources',sources:[]}),item({name:'Bad link',sources:[{url:'javascript:alert(1)',title:'x'}]}),item({name:'Head of Growth'})]}))});
  await h.run("GTMResearch.run('example.com')");
  assert.deepEqual(JSON.parse(h.run("JSON.stringify(GTMResearch.state.result.layers.personas.map(p=>p.name))")),['Head of Growth']);
  h.run("GTMResearch.state.picked.delete('proof:0')"); // user unticks Acme
  h.run('GTMResearch.apply()');
  assert.equal(h.run('GTMResearch.state'),null);
  const names=JSON.parse(h.run("JSON.stringify(LAYER_KEYS.flatMap(k=>layersOf(current())[k].map(i=>k+':'+i.name+':'+i.origin+':'+i.active)))"));
  assert.deepEqual(names.sort(),['offerings:Pro plan:research:true','personas:Head of Growth:research:true']);
  assert.equal(h.run("valid({version:1,selected:db.selected,companies:db.companies})"),true);
});

test('items whose name already exists in that layer are skipped, not duplicated',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({offerings:[item({name:'pro PLAN'})]}))});
  h.run("ensureLayer(current(),'offerings').push({id:'m1',name:'Pro plan',active:true,origin:'manual'})");
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.apply()');
  assert.equal(h.run("layersOf(current()).offerings.length"),1);
  assert.equal(h.run("layersOf(current()).offerings[0].origin"),'manual');
  // The new information is offered as a refinement for review, and is not applied or queued twice.
  assert.equal(h.run("Entities.pendingSuggestions(current()).length"),1);
  assert.equal(h.run("Entities.pendingSuggestions(current())[0].kind"),'refine');
  assert.ok(!h.run("layersOf(current()).offerings[0].details"),'a refinement is not applied before it is accepted');
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.apply()');
  assert.equal(h.run("Entities.pendingSuggestions(current()).length"),1,'the same proposal is not queued again');
});

test('refining an existing item through research only adds, and is recorded with its source once accepted',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({personas:[item({name:'VP Ops',summary:'Model summary',details:'Cost pressure.',fields:{pains:'Cost pressure'}})]}))});
  h.run("Entities.applyEntity(current(),'personas',{name:'VP Ops',summary:'Mine',details:'Owns delivery.',fields:{pains:'Slow onboarding'}})");
  await h.run("GTMResearch.run('example.com')");
  h.run("GTMResearch.state.picked.forEach(id=>{if(!id.startsWith('personas'))GTMResearch.state.picked.delete(id)})");
  h.run('GTMResearch.apply()');
  const s=JSON.parse(h.run("JSON.stringify(Entities.pendingSuggestions(current())[0])"));
  assert.equal(s.source.type,'research');assert.equal(s.source.label,'example.com');
  h.run(`Entities.acceptSuggestion(current(),'${s.id}')`);
  const p=JSON.parse(h.run("JSON.stringify(layersOf(current()).personas[0])"));
  assert.equal(p.summary,'Mine');assert.equal(p.details,'Owns delivery.\nCost pressure.');assert.equal(p.fields.pains,'Slow onboarding\nCost pressure');
  assert.equal(h.run("current().revisions[0].source.type"),'research');
});

test('researched items are recorded in History with their source and carry structured fields',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({personas:[item({name:'Head of Growth',fields:{pains:'Pipeline gaps',bogus:'dropped',kind:'buyer'}})]}))});
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.apply()');
  const p=JSON.parse(h.run("JSON.stringify(layersOf(current()).personas[0])"));
  assert.deepEqual(p.fields,{pains:'Pipeline gaps',kind:'buyer'});assert.equal(p.origin,'research');
  const rev=JSON.parse(h.run("JSON.stringify(current().revisions.find(r=>r.entityName==='Head of Growth'))"));
  assert.equal(rev.action,'create');assert.equal(rev.source.type,'research');assert.equal(rev.source.label,'example.com');
});

test('applying with nothing selected adds nothing and still creates no layers key',async()=>{
  const h=load();
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.state.picked.clear();GTMResearch.apply()');
  assert.equal(h.run("'layers' in current()"),false);
});

test('server errors become clear messages',async()=>{
  const cases=[[401,{error:'x'},/expired/i],[404,null,/not deployed/i],[429,{error:'Daily research limit (5) reached. Try again tomorrow.'},/Daily research limit/],[400,{error:'Enter a public company domain such as example.com.'},/public company domain/],[500,{error:'Research is not configured on the server yet.'},/not configured/],[502,{error:'Research failed. Please try again.'},/failed/i]];
  for(const [status,body,re] of cases){
    const h=load({fetchImpl:async()=>errResponse(status,body)});
    await h.run("GTMResearch.run('example.com')");
    assert.equal(state(h).status,'error',String(status));
    assert.match(state(h).message,re,String(status));
  }
});

test('network failure, unreadable answers and missing sign-in end in a readable error',async()=>{
  let h=load({fetchImpl:async()=>{throw new Error('Failed to fetch')}});
  await h.run("GTMResearch.run('example.com')");
  assert.equal(state(h).status,'error');
  assert.match(state(h).message,/Failed to fetch/);

  h=load({fetchImpl:async()=>okResponse({ok:true,layers:{offerings:'nope'}})});
  await h.run("GTMResearch.run('example.com')");
  assert.match(state(h).message,/unexpected answer/);

  h=load({fetchImpl:async()=>({ok:true,status:200,json:async()=>{throw new Error('bad json')}})});
  await h.run("GTMResearch.run('example.com')");
  assert.match(state(h).message,/unexpected answer/);

  h=load({token:null});
  await h.run("GTMResearch.run('example.com')");
  assert.match(state(h).message,/Sign in/);
  assert.equal(h.calls.length,0,'must not call the function without a token');
});

test('results are discarded if the workspace was replaced while researching',async()=>{
  const h=load({fetchImpl:async(u,o,run)=>{run('db=JSON.parse(JSON.stringify(db))');return okResponse(goodBody())}});
  await h.run("GTMResearch.run('example.com')");
  assert.equal(h.run('GTMResearch.state'),null);
  assert.equal(h.run('layerTotal(current())'),0);
});

test('a second run is ignored while one is in progress',async()=>{
  let release;const h=load({fetchImpl:()=>new Promise(r=>{release=()=>r(okResponse(goodBody()))})});
  const first=h.run("GTMResearch.run('example.com')");
  await new Promise(r=>setImmediate(r));
  await h.run("GTMResearch.run('other.com')");
  assert.equal(h.calls.length,1);
  assert.equal(state(h).status,'running');
  release();await first;
  assert.equal(state(h).status,'review');
});

test('the review panel escapes text and never links unsafe URLs',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({offerings:[item({name:'<img src=x onerror=alert(1)>',summary:'<script>alert(1)</script>',sources:[{url:'https://example.com/ok',title:'<b>T</b>'},{url:'javascript:alert(1)',title:'bad'}]})],proof:[]}))});
  await h.run("GTMResearch.run('<b>site</b>.com')");
  const html=h.run('researchPanel()');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<img src=x')&&!html.includes('<script>'));
  assert.ok(html.includes('href="https://example.com/ok"'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('&lt;b&gt;T&lt;/b&gt;'));
});

test('the layers page shows the Research button and the panel',async()=>{
  const h=load();
  h.run("view='layers';layersView();");
  assert.ok(h.nodes.get('#content').innerHTML.includes('data-action="research-open"'));
  await h.run("GTMResearch.run('example.com')");
  assert.ok(h.nodes.get('#content').innerHTML.includes('Review research for example.com'));
});

const CTX={offer:field('We sell workflow software.'),icp:field('Mid-market logistics firms.'),positioning:field('Faster onboarding than rivals.'),proof:field('Northwind cut onboarding 31%.'),voice:field('Plain and direct.'),competitors:field('Rivals include Foo and Bar.')};

test('drafted context fills only empty fields, treats the default voice as empty, and records sources in a note',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({},CTX))});
  h.run("current().icp='Our existing ICP text';current().positioning='   '");
  await h.run("GTMResearch.run('example.com')");
  assert.equal(h.run('current().offer'),'','reviewing must not change any field');
  assert.equal(h.run('current().voice'),'Clear, direct, helpful. Avoid hype and unsupported claims.','the untouched default voice is what gets replaced');
  const picked=state(h).picked;
  assert.ok(picked.includes('ctx:offer')&&picked.includes('ctx:voice')&&picked.includes('ctx:positioning'));
  assert.ok(!picked.includes('ctx:icp'),'a field that already has text is never selected');
  h.run('GTMResearch.apply()');
  assert.equal(h.run('current().offer'),'We sell workflow software.');
  assert.equal(h.run('current().icp'),'Our existing ICP text','existing text is never overwritten');
  assert.equal(h.run('current().positioning'),'Faster onboarding than rivals.');
  assert.equal(h.run('current().voice'),'Plain and direct.');
  assert.equal(h.run('current().competitors'),'Rivals include Foo and Bar.');
  const note=JSON.parse(h.run('JSON.stringify(current().knowledge[0])'));
  assert.match(note.title,/Research sources: example\.com/);
  assert.equal(note.source,'Company research');
  assert.ok(note.text.includes('Offer & products')&&note.text.includes('https://example.com/pricing'));
  assert.ok(!note.text.includes('Ideal customer profile'),'unfilled fields are not listed');
  assert.equal(h.run("valid({version:1,selected:db.selected,companies:db.companies})"),true);
});

test('unticked context fields are not applied, and Add all ignores unticking',async()=>{
  let h=load({fetchImpl:async()=>okResponse(goodBody({},CTX))});
  await h.run("GTMResearch.run('example.com')");
  h.run("GTMResearch.state.picked.delete('ctx:offer');GTMResearch.state.picked.delete('offerings:0')");
  h.run('GTMResearch.apply()');
  assert.equal(h.run('current().offer'),'');
  assert.equal(h.run("layersOf(current()).offerings.length"),0);
  assert.equal(h.run('current().icp'),'Mid-market logistics firms.');

  h=load({fetchImpl:async()=>okResponse(goodBody({},CTX))});
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.state.picked.clear()');
  h.run('GTMResearch.applyAll()');
  assert.equal(h.run('GTMResearch.state'),null);
  assert.equal(h.run('current().offer'),'We sell workflow software.');
  assert.equal(h.run('layerTotal(current())'),2);
});

test('context without a usable source, or in the wrong shape, is ignored by the browser',async()=>{
  const bad={offer:field('No link',['javascript:alert(1)']),icp:{text:'No sources',sources:[]},positioning:'plain string',proof:null,voice:field('Good voice'),competitors:{text:5,sources:[{url:'https://example.com/'}]}};
  const h=load({fetchImpl:async()=>okResponse(goodBody({},bad))});
  await h.run("GTMResearch.run('example.com')");
  assert.deepEqual(JSON.parse(h.run('JSON.stringify(Object.keys(GTMResearch.state.result.context))')),['voice']);
  let h2=load({fetchImpl:async()=>okResponse(goodBody({},'nonsense'))});
  await h2.run("GTMResearch.run('example.com')");
  assert.match(state(h2).message,/unexpected answer/);
  const h3=load({fetchImpl:async()=>okResponse(goodBody({}))}); // older server without context
  await h3.run("GTMResearch.run('example.com')");
  assert.equal(state(h3).status,'review');
});

test('the review panel lists context fields, marks filled ones as kept, and offers Add all with a count',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({},CTX))});
  h.run("current().icp='Already here'");
  await h.run("GTMResearch.run('example.com')");
  const html=h.run('researchPanel()');
  assert.ok(html.includes('Company context'));
  assert.ok(html.includes('We sell workflow software.'));
  assert.ok(html.includes('already filled, kept as is'));
  assert.ok(html.includes('data-action="research-apply-all"'));
  assert.ok(html.includes('Add all (7)'),'2 layer items + 5 fillable context fields');
  assert.ok(html.includes('7 of 7 selected'));
  assert.ok(html.includes('Sources read (2)')&&html.includes('web search'));
  assert.ok(!html.includes('javascript:'));
});

test('context text is escaped in the review panel',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({},{offer:field('<img src=x onerror=alert(1)>')}))});
  await h.run("GTMResearch.run('example.com')");
  const html=h.run('researchPanel()');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;')&&!html.includes('<img src=x'));
});

test('research results lose em dashes on arrival, urls untouched',async()=>{
  const body=goodBody({offerings:[item({name:'Pro plan \u2014 annual',summary:'Fast \u2014 and cheap',sources:[{url:'https://example.com/a\u2014b',title:'T \u2014 U'}]})]});
  const h=load({fetchImpl:async()=>okResponse(body)});
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.applyAll()');
  const o=JSON.parse(h.run("JSON.stringify(layersOf(current()).offerings.find(x=>x.name.startsWith('Pro plan')))"));
  assert.equal(o.name,'Pro plan, annual');assert.equal(o.summary,'Fast, and cheap');
  assert.ok(!(o.name+o.summary+o.details).includes('\u2014'),'the AI-written fields are plain');
  assert.equal(o.sources[0].url,'https://example.com/a%E2%80%94b','urls are only normalised, never dash-stripped');assert.equal(o.sources[0].title,'T \u2014 U','third-party page titles stay as published');
});

test('competitors and alternatives from research reach the Brain layers like every other layer',async()=>{
  const h=load({fetchImpl:async()=>okResponse(goodBody({competitors:[item({name:'FlowCo',summary:'Rival workflow tool'})],alternatives:[item({name:'Spreadsheets'})]}))});
  await h.run("GTMResearch.run('example.com')");
  h.run('GTMResearch.applyAll()');
  assert.equal(h.run("layersOf(current()).competitors.length"),1);
  assert.equal(h.run("layersOf(current()).competitors[0].name"),'FlowCo');
  assert.equal(h.run("layersOf(current()).alternatives.length"),1);
});
