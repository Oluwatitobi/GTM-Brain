const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load({fetchImpl,token='jwt-abc'}={}){
  const nodes=new Map(),saved=new Map(),calls=[],listeners={click:[],change:[],input:[]};
  const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',style:{},dataset:{},classList:{toggle(){}},scrollIntoView(){},showModal(){},close(){},addEventListener(){}});return nodes.get(s)};
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},document:{querySelector:node,querySelectorAll:()=>[],addEventListener(t,f){if(listeners[t])listeners[t].push(f)}},setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{clipboard:{writeText:async t=>{ctx.__copied=t}}},FormData:class{[Symbol.iterator](){return [][Symbol.iterator]()}}};
  ctx.GTM_AUTH_CONFIG={url:'https://proj.supabase.co',key:'sb_publishable_test'};
  ctx.GTM_ACCOUNT={projectUrl:()=>'https://proj.supabase.co',accessToken:async()=>token};
  ctx.fetch=async(url,opts)=>{calls.push({url,opts});return fetchImpl?fetchImpl(url,opts,run):okResponse(qualifyBody())};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/entities.js','dist/layers.js','dist/agents.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(vm.runInContext('JSON.stringify('+s+')',ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)}");
  run("current().prospects.push({id:'r1',name:'Contoso Freight',contact:'Sam Lee',role:'COO',status:'Qualified',notes:'Runs 12 depots.',opportunity:''},{id:'r2',name:'Fabrikam',status:'Researching',notes:''})");
  const fire=(t,ev)=>listeners[t].forEach(f=>f(ev));
  const click=(action,data={})=>fire('click',{target:{closest:()=>({dataset:{action,...data}})}});
  return {run,j,calls,click,fire,ctx,html:()=>run('AgentsUI.html(current())'),toasts:()=>ctx.__toasts||[]};
}
const okResponse=body=>({ok:true,status:200,json:async()=>body});
const errResponse=(status,body)=>({ok:false,status,json:async()=>body});
const ref=(layer,id,name)=>({layer,id,name});
const qualifyBody=()=>({ok:true,action:'qualify_company',used_website:true,result:{fit:'strong',summary:'Runs 12 depots and struggles with onboarding.',reasons:[{point:'Onboarding pain',evidence:'Notes mention it',refs:[ref('personas','p1','VP Operations'),ref('usecases','u1','Faster onboarding')]}],matched_persona:ref('personas','p1','VP Operations'),matched_segment:null,concerns:['Small team'],recommended_next_step:'Call the COO',missing_info:['Budget'],dropped_refs:1}});
const seqBody=()=>({ok:true,action:'sequence',result:{emails:[{subject:'Onboarding at Contoso',body:'Hi Sam, we cut onboarding by 31%.',angle:'proof',refs:[ref('proof','pr1','Northwind result')],ungrounded_figures:[]},{subject:'Second',body:'We save $2 million.',angle:'claim',refs:[],ungrounded_figures:['$2 million']}],notes:'Lead with proof.',missing_info:['Budget'],warnings:['Email 2 mentions $2 million'],dropped_refs:0}});
const prepBody=()=>({ok:true,action:'call_prep',result:{objective:'Book a pilot',discovery_questions:[{question:'How long does onboarding take?',why:'Sizing',refs:[ref('personas','p1','VP Operations')]}],talking_points:[{point:'Ramp time',refs:[]}],likely_objections:[{objection:'Too expensive',response:'Show total cost',refs:[ref('objections','o1','Too expensive')]}],proof_to_cite:[{point:'Northwind',refs:[]}],risks:['No budget'],dropped_refs:0}});
const tick=()=>new Promise(r=>setImmediate(r));

test('the Agents tab asks for a prospect, and shows a friendly empty state without any',()=>{
  const h=load();
  let html=h.html();
  assert.ok(html.includes('Contoso Freight')&&html.includes('Fabrikam'));
  assert.ok(html.includes('data-action="agent-run" data-id="qualify_company"')&&html.includes('Write sequence')&&html.includes('Prep call'));
  assert.ok(html.includes('Agents read your last saved brain'));
  h.run('current().prospects.length=0');
  assert.ok(h.html().includes('Add a prospect first'));
  assert.deepEqual(h.j('LayersExtra.map(x=>x.id)').includes('agents'),true);
});

test('a fit check sends the signed-in session, the saved company and prospect ids, and shows reasons with the brain items they rely on',async()=>{
  const h=load();h.html();
  await h.run("AgentsUI.run('qualify_company')");
  const c=h.calls[0];
  assert.equal(c.url,'https://proj.supabase.co/functions/v1/brain-agents');
  assert.equal(c.opts.headers.Authorization,'Bearer jwt-abc');assert.equal(c.opts.headers.apikey,'sb_publishable_test');
  const body=JSON.parse(c.opts.body);
  assert.equal(body.action,'qualify_company');assert.equal(body.prospectId,'r1');assert.equal(body.company,h.run('current().id'));assert.equal(body.research,true);
  assert.ok(!('emails' in body)&&!('tone' in body),'sequence options are not sent for other actions');
  assert.ok(!c.opts.body.includes('Runs 12 depots'),'brain and prospect text are never sent from the browser');
  const html=h.html();
  assert.ok(html.includes('Strong fit')&&html.includes('Onboarding pain')&&html.includes('Evidence: Notes mention it'));
  assert.ok(html.includes('persona: VP Operations')&&html.includes('use case: Faster onboarding'));
  assert.ok(html.includes('Call the COO')&&html.includes('Budget')&&html.includes('Small team'));
  assert.ok(html.includes('1 reference to items that do not exist in your brain were removed')||html.includes('1 reference to items'));
  assert.ok(html.includes('used their website'));
});

test('a sequence sends the options, warns about unverified figures, copies, and saves drafts only on request',async()=>{
  const h=load({fetchImpl:async()=>okResponse(seqBody())});h.html();
  h.run("Object.assign(AgentsUI.choice,{prospectId:'r2',emails:2,tone:'Direct',goal:'Book a demo',sender:'Sam',research:false})");
  await h.run("AgentsUI.run('sequence')");
  const body=JSON.parse(h.calls[0].opts.body);
  assert.deepEqual([body.prospectId,body.emails,body.tone,body.goal,body.sender,body.research],['r2',2,'Direct','Book a demo','Sam',false]);
  const html=h.html();
  assert.ok(html.includes('Email 1: Onboarding at Contoso')&&html.includes('Hi Sam, we cut onboarding by 31%.')&&html.includes('proof point: Northwind result'));
  assert.ok(html.includes('Check before sending')&&html.includes('$2 million'));
  assert.equal(h.j('current().drafts.length'),0,'nothing is saved yet');
  h.click('agent-copy',{index:'0'});await tick();
  assert.equal(h.ctx.__copied,'Subject: Onboarding at Contoso\n\nHi Sam, we cut onboarding by 31%.');
  h.click('agent-save-drafts');
  const drafts=h.j('current().drafts');
  assert.deepEqual(drafts.map(d=>d.subject),['Onboarding at Contoso','Second'],'same order as the sequence');
  assert.ok(drafts.every(d=>d.prospectId==='r2'&&d.prospectName==='Fabrikam'&&d.id&&d.updated));
  assert.equal(h.run('AgentsUI.state'),null);
  assert.equal(h.run("valid({version:1,selected:db.selected,companies:db.companies})"),true);
});

test('call prep shows every section with its sources',async()=>{
  const h=load({fetchImpl:async()=>okResponse(prepBody())});h.html();
  await h.run("AgentsUI.run('call_prep')");
  const html=h.html();
  for(const w of ['Book a pilot','Discovery questions','How long does onboarding take?','Sizing','Talking points','Likely objections','Show total cost','objection: Too expensive','Proof to cite','Risks','No budget'])assert.ok(html.includes(w),w);
});

test('a fit check can be added to the prospect\'s notes without replacing what is there',async()=>{
  const h=load();h.html();
  await h.run("AgentsUI.run('qualify_company')");
  h.click('agent-save-note');
  const notes=h.run("current().prospects[0].notes");
  assert.ok(notes.startsWith('Runs 12 depots.\n\nFit check (')&&notes.includes('Strong fit. Runs 12 depots and struggles with onboarding.'));
  assert.equal(h.run('AgentsUI.state'),null);
});

test('errors become readable messages, and no request is made without a session',async()=>{
  const cases=[[401,{error:'x'},/expired/i],[404,null,/not deployed/i],[429,{error:'Daily agent limit (40) reached. Try again tomorrow.'},/Daily agent limit/],[400,{error:'That prospect was not found in your saved brain.'},/not found in your saved brain/],[500,{error:'Agents are not set up on the server yet.'},/not set up/],[502,{error:'The agent failed. Please try again.'},/failed/i]];
  for(const [status,body,re] of cases){
    const h=load({fetchImpl:async()=>errResponse(status,body)});h.html();
    await h.run("AgentsUI.run('qualify_company')");
    assert.equal(h.run('AgentsUI.state.status'),'error',String(status));
    assert.match(h.run('AgentsUI.state.message'),re,String(status));
    assert.ok(h.html().includes('The agent did not finish'));
  }
  let h=load({token:null});h.html();
  await h.run("AgentsUI.run('sequence')");
  assert.equal(h.calls.length,0);assert.match(h.run('AgentsUI.state.message'),/Sign in/);
  h=load({fetchImpl:async()=>{throw new Error('Failed to fetch')}});h.html();
  await h.run("AgentsUI.run('call_prep')");assert.match(h.run('AgentsUI.state.message'),/Failed to fetch/);
  h=load({fetchImpl:async()=>okResponse({ok:true,result:'nope'})});h.html();
  await h.run("AgentsUI.run('call_prep')");assert.match(h.run('AgentsUI.state.message'),/unexpected answer/);
  h=load({fetchImpl:async()=>({ok:true,status:200,json:async()=>{throw new Error('bad')}})});h.html();
  await h.run("AgentsUI.run('call_prep')");assert.match(h.run('AgentsUI.state.message'),/unexpected answer/);
});

test('the answer is discarded if the workspace was replaced, and only one run happens at a time',async()=>{
  let h=load({fetchImpl:async(u,o,run)=>{run('db=JSON.parse(JSON.stringify(db))');return okResponse(qualifyBody())}});h.html();
  await h.run("AgentsUI.run('qualify_company')");
  assert.equal(h.run('AgentsUI.state'),null);assert.ok(h.toasts().some(t=>/discarded/.test(t)));
  let release;h=load({fetchImpl:()=>new Promise(r=>{release=()=>r(okResponse(qualifyBody()))})});h.html();
  const first=h.run("AgentsUI.run('qualify_company')");await tick();
  await h.run("AgentsUI.run('sequence')");
  assert.equal(h.calls.length,1);assert.ok(h.html().includes('Check fit')||h.html().includes('Fit check'));
  release();await first;assert.equal(h.run('AgentsUI.state.status'),'done');
});

test('saving is refused after the workspace changed, and answer text is escaped',async()=>{
  const h=load({fetchImpl:async()=>okResponse({ok:true,result:{emails:[{subject:'<img src=x onerror=alert(1)>',body:'<script>alert(1)</script>',angle:'<b>x</b>',refs:[ref('proof','p','<i>n</i>'),ref('bogus','x','bad')],ungrounded_figures:['<u>9%</u>']}],notes:'<b>n</b>',missing_info:[],warnings:['<s>w</s>'],dropped_refs:0}})});h.html();
  await h.run("AgentsUI.run('sequence')");
  const html=h.html();
  assert.ok(!html.includes('<img src=x')&&!html.includes('<script>')&&!html.includes('<b>x</b>')&&!html.includes('<i>n</i>')&&!html.includes('<u>9%</u>')&&!html.includes('<s>w</s>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('bogus'),'refs to unknown layer types are not rendered');
  h.run('db=JSON.parse(JSON.stringify(db))');
  h.click('agent-save-drafts');
  assert.equal(h.j('current().drafts.length'),0);
});

test('form choices are remembered, clamped and sent as typed',async()=>{
  const h=load({fetchImpl:async()=>okResponse(seqBody())});h.html();
  h.fire('change',{target:{dataset:{agent:'tone'},value:'Warm'}});h.fire('change',{target:{dataset:{agent:'emails'},value:'9'}});h.fire('input',{target:{dataset:{agent:'goal'},value:'g'.repeat(500)}});h.fire('change',{target:{dataset:{agent:'research'},checked:false}});
  await h.run("AgentsUI.run('sequence')");
  const b=JSON.parse(h.calls[0].opts.body);
  assert.equal(b.tone,'Warm');assert.equal(b.emails,4,'clamped to 4');assert.equal(b.goal.length,300);assert.equal(b.research,false);
});

test('agent answers lose their em dashes when they arrive, before anything is shown or saved',async()=>{
  const body=qualifyBody();body.result.summary='Runs 12 depots \u2014 struggles with onboarding.';body.result.reasons[0].point='Onboarding \u2014 pain';body.result.reasons[0].refs[0].id='p\u20141';
  const h=load({fetchImpl:async()=>okResponse(body)});h.html();
  await h.run("AgentsUI.run('qualify_company')");
  const html=h.html();
  assert.ok(!html.includes('\u2014'));
  assert.ok(html.includes('Runs 12 depots, struggles with onboarding.')&&html.includes('Onboarding, pain'));
  assert.equal(h.run('AgentsUI.state.result.reasons[0].refs[0].id'),'p\u20141','ids are never rewritten');
});

test('a scored fit check shows the score, each applicable answer with its evidence, and what did not apply; the note carries the score',async()=>{
  const body=qualifyBody();
  Object.assign(body.result,{fit:'moderate',score:67,answered:3,applicable_questions:4,disqualified:false,instant_qualifier:false,answers:[
    {id:'Q1',question:'Has 10+ depots?',answer:'yes',evidence:'Runs 12 depots',fit:'good',weight:'high',applicable:true,item:{layer:'personas',id:'p1',name:'VP Operations'}},
    {id:'Q2',question:'Is a <b>charity</b>?',answer:'no',evidence:'Commercial company',fit:'bad',weight:'instant',applicable:true,item:{layer:'personas',id:'p1',name:'VP Operations'}},
    {id:'Q3',question:'Revenue over $100M?',answer:'unknown',evidence:'',fit:'good',weight:'medium',applicable:true,item:{layer:'segments',id:'s1',name:'Mid'}},
    {id:'Q4',question:'On another segment',answer:'no',evidence:'x',fit:'good',weight:'low',applicable:false,item:{layer:'segments',id:'s9',name:'Other'}}]});
  const h=load({fetchImpl:async()=>okResponse(body)});h.html();
  await h.run("AgentsUI.run('qualify_company')");
  const html=h.html();
  assert.ok(html.includes('Score 67 of 100')&&html.includes('3 of 4 applicable questions answered')&&html.includes('width:67%'));
  assert.ok(html.includes('Has 10+ depots?')&&html.includes('Evidence: Runs 12 depots')&&html.includes('Disqualifier, Instant')&&html.includes('Good fit, High weight'));
  assert.ok(!html.includes('On another segment')&&html.includes('1 question for another persona or segment did not apply'));
  assert.ok(!html.includes('<b>charity</b>')&&html.includes('&lt;b&gt;charity&lt;/b&gt;'));
  assert.ok(html.includes('Unknown')&&html.includes('Score = the weight of yes answers'));
  h.click('agent-save-note');
  assert.ok(h.run("current().prospects[0].notes").includes('Moderate fit (score 67 of 100).'));
});

test('a disqualified fit check says so, an old answer with no score still renders, and a hostile score cannot break the page',async()=>{
  let body=qualifyBody();Object.assign(body.result,{fit:'weak',score:0,answered:2,applicable_questions:2,disqualified:true,instant_qualifier:false,answers:[]});
  let h=load({fetchImpl:async()=>okResponse(body)});h.html();await h.run("AgentsUI.run('qualify_company')");
  assert.ok(h.html().includes('Score 0 of 100')&&h.html().includes('settles it was answered yes'));
  body=qualifyBody();h=load({fetchImpl:async()=>okResponse(body)});h.html();await h.run("AgentsUI.run('qualify_company')");
  assert.ok(!h.html().includes('Score ')&&h.html().includes('Strong fit'),'an answer without a score is shown as before');
  body=qualifyBody();Object.assign(body.result,{score:9999,answered:'x',applicable_questions:null,answers:'nope'});
  h=load({fetchImpl:async()=>okResponse(body)});h.html();await h.run("AgentsUI.run('qualify_company')");
  assert.ok(h.html().includes('Score 100 of 100')&&h.html().includes('0 of 0 applicable questions answered'));
  body=qualifyBody();Object.assign(body.result,{score:'<img src=x>'});
  h=load({fetchImpl:async()=>okResponse(body)});h.html();await h.run("AgentsUI.run('qualify_company')");
  assert.ok(!h.html().includes('<img src=x>')&&!h.html().includes('Score '));
});
