const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load({fetchImpl,token='jwt-abc'}={}){
  const nodes=new Map(),saved=new Map(),calls=[],listeners={click:[],change:[],input:[],toggle:[]};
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

test('the options form shows one call to action per email, locks the length for cold sequences, and explains why',()=>{
  const h=load();
  let html=h.html();
  for(const id of ['agentType','agentLevel','agentLength','agentFocus','agentInstructions','agentMethod'])assert.ok(html.includes('id="'+id+'"'),id);
  assert.equal((html.match(/id="agentCta\d"/g)||[]).length,3,'three emails, three call-to-action rows');
  assert.ok(/id="agentLength"[^>]*disabled/.test(html)&&html.includes('Cold emails are always 40 to 80 words'));
  h.run("Object.assign(AgentsUI.choice,{sequenceType:'warm',emails:2})");
  html=h.html();
  assert.equal((html.match(/id="agentCta\d"/g)||[]).length,2);
  assert.ok(!/id="agentLength"[^>]*disabled/.test(html)&&!html.includes('Cold emails are always'));
  h.run("AgentsUI.choice.sequenceType='custom'");
  assert.ok(h.html().includes('follows your extra instructions'));
  assert.ok(h.html().includes('value="SPIN"')&&h.html().includes('Lead with the problem')&&h.html().includes('Ask for a short meeting'));
});

test('changing the number of emails or the sequence type redraws the form; other choices do not',()=>{
  const h=load();h.html();
  h.run("view='layers';layersView=()=>{globalThis.__redraws=(globalThis.__redraws||0)+1}");
  h.fire('change',{target:{dataset:{agent:'tone'},value:'Warm'}});
  h.fire('change',{target:{dataset:{agent:'focus'},value:'pain'}});
  assert.equal(h.ctx.__redraws||0,0);
  h.fire('change',{target:{dataset:{agent:'emails'},value:'2'}});
  h.fire('change',{target:{dataset:{agent:'sequenceType'},value:'warm'}});
  assert.equal(h.ctx.__redraws,2);
  h.fire('toggle',{target:{dataset:{agentDetails:''},open:true}});
  assert.ok(h.html().includes('data-agent-details open'),'the disclosure stays open across redraws');
});

test('a sequence sends every control, trims the call to actions to the email count, and falls back to safe values',async()=>{
  const h=load({fetchImpl:async()=>okResponse(seqBody())});h.html();
  h.run("Object.assign(AgentsUI.choice,{emails:2,sequenceType:'inbound',readingLevel:'plain',length:'short',focus:'benefits',cta1:'meeting',cta2:'',cta3:'intro',instructions:'  Mention SOC 2  '})");
  await h.run("AgentsUI.run('sequence')");
  const b=JSON.parse(h.calls[0].opts.body);
  assert.deepEqual([b.sequenceType,b.readingLevel,b.length,b.focus,b.instructions],['inbound','plain','short','benefits','Mention SOC 2']);
  assert.deepEqual(b.ctas,['meeting',''],'one entry per email; the third is dropped');
  assert.ok(!('methodology' in b));
  // nothing chosen: no ctas or instructions are sent, defaults are explicit
  const g=load({fetchImpl:async()=>okResponse(seqBody())});g.html();
  await g.run("AgentsUI.run('sequence')");
  const d=JSON.parse(g.calls[0].opts.body);
  assert.deepEqual([d.sequenceType,d.readingLevel,d.length,d.focus],['cold','professional','medium','neutral']);
  assert.ok(!('ctas' in d)&&!('instructions' in d));
  // junk in the form state never reaches the server
  const k=load({fetchImpl:async()=>okResponse(seqBody())});k.html();
  k.run("Object.assign(AgentsUI.choice,{sequenceType:'__proto__',readingLevel:'constructor',length:'huge',focus:'x',cta1:'toString',instructions:'i'.repeat(900)})");
  await k.run("AgentsUI.run('sequence')");
  const j=JSON.parse(k.calls[0].opts.body);
  assert.deepEqual([j.sequenceType,j.readingLevel,j.length,j.focus],['cold','professional','medium','neutral']);
  assert.ok(!('ctas' in j));assert.equal(j.instructions.length,400);
});

test('call prep sends the chosen method only, and qualify never sends sequence or method options',async()=>{
  const h=load({fetchImpl:async()=>okResponse(prepBody())});h.html();
  await h.run("AgentsUI.run('call_prep')");
  assert.ok(!('methodology' in JSON.parse(h.calls[0].opts.body)),'no method chosen');
  h.run("AgentsUI.choice.methodology='MEDDIC'");
  await h.run("AgentsUI.run('call_prep')");
  const b=JSON.parse(h.calls[1].opts.body);
  assert.equal(b.methodology,'MEDDIC');assert.ok(!('sequenceType' in b)&&!('ctas' in b));
  h.run("AgentsUI.choice.methodology='nope'");
  await h.run("AgentsUI.run('call_prep')");
  assert.ok(!('methodology' in JSON.parse(h.calls[2].opts.body)),'an unknown method is not sent');
  const q=load();q.html();q.run("AgentsUI.choice.methodology='SPIN';AgentsUI.choice.sequenceType='warm'");
  await q.run("AgentsUI.run('qualify_company')");
  const qb=JSON.parse(q.calls[0].opts.body);
  assert.ok(!('methodology' in qb)&&!('sequenceType' in qb)&&!('instructions' in qb));
});

test('every answer shows how well the brain grounded it and which library items it used; low confidence is flagged',async()=>{
  const used=[{layer:'personas',label:'Personas',count:2,names:['VP Operations','CFO']},{layer:'proof',label:'Proof points',count:1,names:['Northwind result']}];
  for(const [make,expect] of [[qualifyBody,'qualify_company'],[seqBody,'sequence'],[prepBody,'call_prep']]){
    const body=make();body.result.grounding={confidence:'high',note:'Persona and proof matched.'};body.result.used_items=used;
    const h=load({fetchImpl:async()=>okResponse(body)});h.html();
    await h.run("AgentsUI.run('"+expect+"')");
    const html=h.html();
    assert.ok(html.includes('Grounding: High')&&html.includes('Persona and proof matched.'),expect);
    assert.ok(html.includes('Used 3 library items: Personas (2: VP Operations, CFO); Proof points (1: Northwind result).'),expect);
    assert.ok(!/pill stale">Grounding/.test(html),'high confidence is not flagged');
  }
  const low=qualifyBody();low.result.grounding={confidence:'low',note:'Brain is thin.'};low.result.used_items=[];
  let h=load({fetchImpl:async()=>okResponse(low)});h.html();await h.run("AgentsUI.run('qualify_company')");
  assert.ok(/pill stale">Grounding: Low/.test(h.html())&&h.html().includes('No library items were used'));
  // old answers without the new fields still render, and hostile values are escaped or ignored
  h=load();h.html();await h.run("AgentsUI.run('qualify_company')");
  assert.ok(!h.html().includes('Grounding')&&h.html().includes('Strong fit'));
  const evil=qualifyBody();evil.result.grounding={confidence:'<b>high</b>',note:'<img src=x onerror=1>'};evil.result.used_items=[{label:'<i>L</i>',count:'2',names:['<u>n</u>']},{label:'x',count:0,names:[]},null,{count:3}];
  h=load({fetchImpl:async()=>okResponse(evil)});h.html();await h.run("AgentsUI.run('qualify_company')");
  const html=h.html();
  assert.ok(!html.includes('<img src=x')&&!html.includes('<i>L</i>')&&!html.includes('<u>n</u>')&&!html.includes('<b>high</b>'));
  assert.ok(/Grounding: Low/.test(html),'an unknown confidence reads as low');
  assert.ok(html.includes('Used 2 library items: &lt;i&gt;L&lt;/i&gt; (2: &lt;u&gt;n&lt;/u&gt;).'));
});

test('sequence emails show their word count and a flag when over the limit, and call prep questions show the method element',async()=>{
  const body=seqBody();body.result.emails[0].words=62;body.result.emails[0].over_length=false;body.result.emails[1].words=205;body.result.emails[1].over_length=true;
  let h=load({fetchImpl:async()=>okResponse(body)});h.html();await h.run("AgentsUI.run('sequence')");
  let html=h.html();
  assert.ok(html.includes('Angle: proof · 62 words')&&html.includes('Angle: claim · 205 words'));
  assert.equal((html.match(/Over the length limit/g)||[]).length,1);
  const prep=prepBody();prep.result.discovery_questions[0].element='Implication <b>I</b>';
  h=load({fetchImpl:async()=>okResponse(prep)});h.html();await h.run("AgentsUI.run('call_prep')");
  html=h.html();
  assert.ok(html.includes('Implication &lt;b&gt;I&lt;/b&gt;')&&!html.includes('<b>I</b>'));
  // answers from before this release have no counts or elements and still render
  h=load({fetchImpl:async()=>okResponse(seqBody())});h.html();await h.run("AgentsUI.run('sequence')");
  assert.ok(h.html().includes('Angle: proof')&&!h.html().includes('words</p>'));
});
