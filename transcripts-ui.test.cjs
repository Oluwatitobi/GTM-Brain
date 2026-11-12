const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load({fetchImpl,token='jwt'}={}){
  const nodes=new Map(),calls=[],listeners={click:[],change:[],input:[]};
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},textContent:'',classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:()=>null,setItem(){}},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(listeners[t])listeners[t].push(f)}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{clipboard:{writeText:async()=>{}}},FormData:class{[Symbol.iterator](){return [][Symbol.iterator]()}}};
  ctx.GTM_AUTH_CONFIG={url:'https://proj.supabase.co',key:'k'};
  ctx.GTM_ACCOUNT={projectUrl:()=>'https://proj.supabase.co',accessToken:async()=>token};
  ctx.fetch=async(url,opts)=>{const body=JSON.parse(opts.body);calls.push({url,body});return fetchImpl(body,run)};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js','dist/agents.js','dist/transcripts.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)}");
  const fire=(t,ev)=>listeners[t].forEach(f=>f(ev));
  const click=(action,data={})=>fire('click',{target:{closest:()=>({dataset:{action,...data}})}});
  const type=(field,value)=>fire('input',{target:{dataset:{calls:field},value}});
  return {run,j,calls,click,type,ctx,toasts:()=>ctx.__toasts||[],html:()=>run('CallsUI.html()')};
}
const CALL=('Rep: How do you handle driver onboarding today?\nSam: Honestly it is a spreadsheet and a lot of phone calls, about three weeks per driver.\nRep: What would change that?\nSam: Under a week, but legal must approve any vendor and that takes six to eight weeks.\n').repeat(3);
const f=(over={})=>({layer:'alternatives',kind:'new',targetId:'',targetName:'',name:'Spreadsheets and phone calls',summary:'Drivers are onboarded with a spreadsheet.',details:'',fields:{why:'Already in place',bogus:'x'},confidence:'high',quote:'it is a spreadsheet and a lot of phone calls',...over});
const ok=(findings,extra={})=>async()=>({ok:true,status:200,json:async()=>({ok:true,action:'analyze_transcript',result:{summary:'A discovery call about onboarding.',findings,dropped_unverified:0,dropped_invalid:0,...extra}})});
const tick=()=>new Promise(r=>setImmediate(r));
const typeCall=(h,label='Discovery call with Contoso')=>{h.type('label',label);h.type('text',CALL)};

test('the tab explains itself and does nothing with an empty or oversized transcript',async()=>{
  const h=load({fetchImpl:ok([])});
  assert.ok(h.html().includes('is not stored')&&h.html().includes('0</span> of 60,000 characters'));
  assert.ok(h.run("LayersExtra.map(x=>x.id)").includes('calls'));
  await h.run('CallsUI.analyze()');
  assert.equal(h.calls.length,0);assert.ok(h.toasts().some(t=>/too short/.test(t)));
  h.type('text','x'.repeat(70000));
  assert.equal(h.run('CallsUI.draft.text.length'),60000,'typing is capped');
});

test('a transcript becomes pending suggestions with verified quotes, and changes nothing else in the brain',async()=>{
  const h=load({fetchImpl:ok([f(),f({layer:'objections',name:'Legal review',summary:'Legal approves vendors.',fields:{},quote:'legal must approve any vendor and that takes six to eight weeks'})])});
  typeCall(h);
  await h.run('CallsUI.analyze()');
  assert.equal(h.calls[0].url,'https://proj.supabase.co/functions/v1/brain-agents');
  assert.deepEqual(h.calls[0].body,{action:'analyze_transcript',company:h.run('current().id'),transcript:CALL.trim(),label:'Discovery call with Contoso'});
  const sugs=h.j('current().suggestions');
  assert.equal(sugs.length,2);
  assert.ok(sugs.every(s=>s.status==='pending'&&s.kind==='create'&&s.source.type==='transcript'&&s.source.label==='Discovery call with Contoso'));
  const alt=sugs.find(s=>s.layer==='alternatives');
  assert.deepEqual(alt.evidence,[{quote:'it is a spreadsheet and a lot of phone calls'}]);
  assert.deepEqual(alt.proposed.fields,{why:'Already in place'},'fields outside the layer are dropped');
  assert.equal(alt.proposed.confidence,'high');
  assert.deepEqual(h.j('Object.values(layersOf(current())).flat().length'),0,'nothing reaches the layers until accepted');
  assert.equal(h.run('current().revisions'),undefined);
  assert.deepEqual([h.run('CallsUI.draft.text'),h.run('CallsUI.draft.label')],['',''],'the transcript is not kept after a successful run');
  const html=h.html();
  assert.ok(html.includes('Proposed 2 new items')&&html.includes('Review suggestions')&&html.includes('A discovery call about onboarding.')&&html.includes('Nothing has been added to your brain yet'));
  assert.ok(h.run('current().activity[0].text').includes('proposed 2 brain updates'));
  // accepting one creates the item and records where it came from
  const id=alt.id;h.run(`Entities.acceptSuggestion(current(),'${id}')`);
  assert.equal(h.j("layersOf(current()).alternatives[0].name"),'Spreadsheets and phone calls');
  assert.equal(h.j("current().revisions[0].source.type"),'transcript');
});

test('findings about items already in the brain are proposed as additions, skipped when nothing is new, and not queued twice',async()=>{
  const h=load({fetchImpl:async()=>({ok:false,status:500,json:async()=>({})})});
  const fc=h.j("(()=>{const c=current(),E=Entities,s={type:'manual'};const a=E.applyEntity(c,'competitors',{name:'FlowCo',summary:'Rival',fields:{strengths:'Brand'}},{source:s});E.applyEntity(c,'objections',{name:'Too expensive',summary:'Already known'},{source:s});return a.id})()");
  h.ctx.fetch=async(u,o)=>({ok:true,status:200,json:async()=>({ok:true,result:{summary:'s',findings:[f({layer:'competitors',kind:'refine',targetId:fc,targetName:'FlowCo',name:'FlowCo',summary:'Too complicated.',fields:{weaknesses:'Too complicated for dispatchers'},quote:'a spreadsheet and a lot of phone calls'}),f({layer:'objections',name:'too expensive',summary:'Already known',fields:{},quote:'legal must approve any vendor'})],dropped_unverified:2}})});
  typeCall(h);await h.run('CallsUI.analyze()');
  let sugs=h.j('current().suggestions');
  assert.equal(sugs.length,1);assert.equal(sugs[0].kind,'refine');assert.equal(sugs[0].targetId,fc);
  assert.equal(h.run("layersOf(current()).competitors[0].fields.weaknesses"),undefined,'the existing item is untouched');
  let html=h.html();
  assert.ok(html.includes('Proposed 1 addition to existing items')&&html.includes('adds to “FlowCo”'));
  assert.ok(html.includes('1 already in your brain')&&html.includes('2 left out because the quote was not in the transcript'));
  // the same call again: the identical proposal is already waiting
  typeCall(h);await h.run('CallsUI.analyze()');
  assert.equal(h.j('current().suggestions.length'),1);
  assert.ok(h.html().includes('Nothing new to propose')&&h.html().includes('1 already waiting for review'));
});

test('findings the browser cannot use are counted, not crashed on',async()=>{
  const h=load({fetchImpl:ok([f({layer:'nonsense'}),f({name:''}),null,'x',f({name:'Fine'})])});
  typeCall(h);await h.run('CallsUI.analyze()');
  assert.equal(h.j('current().suggestions.length'),1);
  assert.equal(h.run('CallsUI.state.counts.failed'),4);
  assert.ok(h.html().includes('4 could not be used'));
});

test('errors are readable, keep what was pasted, and a second click while running does nothing',async()=>{
  let release;
  let h=load({fetchImpl:()=>new Promise(r=>{release=()=>r({ok:true,status:200,json:async()=>({ok:true,result:{summary:'',findings:[]}})})})});
  typeCall(h);
  const first=h.run('CallsUI.analyze()');await tick();
  h.click('calls-run');
  assert.equal(h.calls.length,1);assert.ok(h.html().includes('Reading the call'));
  release();await first;assert.ok(h.html().includes('Nothing new to propose'));
  for(const [status,body,re] of [[429,{error:'Daily agent limit (40) reached. Try again tomorrow.'},/Daily agent limit/],[400,{error:'That transcript is too long (the limit is 60,000 characters). Paste one call at a time, or a shorter part of it.'},/too long/],[401,{},/expired/],[502,{error:'The agent failed. Please try again.'},/failed/]]){
    h=load({fetchImpl:async()=>({ok:false,status:status,json:async()=>body})});
    typeCall(h);await h.run('CallsUI.analyze()');
    assert.equal(h.run('CallsUI.state.status'),'error');assert.match(h.run('CallsUI.state.message'),re);
    assert.equal(h.run('CallsUI.draft.text'),CALL,'the pasted transcript is kept so you can retry');
    assert.ok(h.html().includes('The call was not analysed'));
    assert.equal(h.run('current().suggestions'),undefined);
  }
  h=load({fetchImpl:ok([]),token:null});typeCall(h);await h.run('CallsUI.analyze()');
  assert.equal(h.calls.length,0);assert.match(h.run('CallsUI.state.message'),/Sign in/);
});

test('an answer that arrives after the workspace was replaced is discarded',async()=>{
  const h=load({fetchImpl:async(b,run)=>{run('db=JSON.parse(JSON.stringify(db))');return ok([f()])()}});
  typeCall(h);await h.run('CallsUI.analyze()');
  assert.equal(h.run('current().suggestions'),undefined);assert.equal(h.run('CallsUI.state'),null);
  assert.ok(h.toasts().some(t=>/discarded/.test(t)));
});

test('everything from the model is escaped, and Review suggestions opens the queue',async()=>{
  const h=load({fetchImpl:ok([f({name:'<img src=x onerror=alert(1)>',quote:'<script>alert(1)</script> a spreadsheet and a lot of phone calls'})],{summary:'<b>bold</b>'})});
  typeCall(h,'<i>call</i>');await h.run('CallsUI.analyze()');
  const html=h.html();
  assert.ok(!html.includes('<img src=x')&&!html.includes('<script>')&&!html.includes('<b>bold</b>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;')&&html.includes('&lt;b&gt;bold&lt;/b&gt;'));
  h.click('calls-review');
  assert.equal(h.run('LayersUI.tab'),'suggestions');assert.equal(h.run('CallsUI.state'),null);
});

test('what a call says about an item that already has a summary is kept as added detail, not lost',async()=>{
  const h=load({fetchImpl:async()=>({})});
  const id=h.j("(()=>{const a=Entities.applyEntity(current(),'competitors',{name:'FlowCo',summary:'Rival',details:'Known since 2024.'},{source:{type:'manual'}});return a.id})()");
  h.ctx.fetch=async()=>({ok:true,status:200,json:async()=>({ok:true,result:{summary:'s',findings:[f({layer:'competitors',kind:'refine',targetId:id,targetName:'FlowCo',name:'FlowCo',summary:'Too complicated for dispatchers.',fields:{},quote:'it was too complicated for our dispatchers'})]}})});
  typeCall(h);await h.run('CallsUI.analyze()');
  const sug=h.j('current().suggestions[0]');
  assert.equal(sug.kind,'refine');assert.equal(sug.proposed.details,'Too complicated for dispatchers.');
  h.run(`Entities.acceptSuggestion(current(),'${sug.id}')`);
  const item=h.j("layersOf(current()).competitors[0]");
  assert.equal(item.summary,'Rival');assert.equal(item.details,'Known since 2024.\nToo complicated for dispatchers.');
  // saying what the brain already holds proposes nothing
  h.run("CallsUI.draft.text=''");typeCall(h);await h.run('CallsUI.analyze()');
  assert.equal(h.run('CallsUI.state.counts.unchanged'),1);assert.equal(h.j('current().suggestions.filter(s=>s.status==="pending")').length,0);
});
