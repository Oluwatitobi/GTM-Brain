const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load({fetchImpl,token='tok-123'}={}){
  const nodes=new Map(),saved=new Map(),calls=[];
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(){}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{}};
  ctx.GTM_AUTH_CONFIG={url:'https://proj.supabase.co',key:'sb_publishable_test'};
  ctx.GTM_ACCOUNT={projectUrl:()=>'https://proj.supabase.co',accessToken:async()=>token};
  ctx.fetch=async(url,opts)=>{calls.push({url,opts});return fetchImpl?fetchImpl(url,opts,run):okResponse(goodBody())};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/layers.js','dist/research.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx);
  return {run,nodes,calls,ctx};
}
const okResponse=body=>({ok:true,status:200,json:async()=>body});
const errResponse=(status,body)=>({ok:false,status,json:async()=>body});
const item=(over={})=>({name:'Item',summary:'s',details:'d',confidence:'medium',sources:[{url:'https://example.com/pricing',title:'Pricing'}],...over});
const goodBody=(layers={})=>({ok:true,summary:'A company.',gaps:['No pricing found'],dropped:2,layers:{offerings:[item({name:'Pro plan'})],proof:[item({name:'Acme'})],...layers},sources:[{id:'S1',url:'https://example.com/',title:'Home'}]});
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
