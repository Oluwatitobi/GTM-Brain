const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');

function load({fetchImpl,token='jwt-abc'}={}){
  const calls=[],stored=[],listeners={},toasts=[];
  const mk=()=>({value:'',style:{},dataset:{},classList:{toggle(){}},innerHTML:'',open:false,children:[],append(){},after(){},addEventListener(t,f){(this.listeners??={})[t]=f},showModal(){this.open=true},close(){this.open=false;this.listeners?.close&&this.listeners.close()},querySelector(){return this._label||(this._label={value:''})},scrollIntoView(){}});
  const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,mk());return nodes.get(s)};
  const created=[];
  const ctx={console,crypto:require('crypto').webcrypto,localStorage:{getItem:()=>null,setItem:(k,v)=>stored.push([k,v])},sessionStorage:{setItem:(k,v)=>stored.push([k,v]),getItem:()=>null},
    document:{querySelector:node,querySelectorAll:()=>[],addEventListener(){},createElement:()=>{const n=mk();created.push(n);return n},body:{append(){}},getElementById:()=>({after(){}})},
    setTimeout:()=>{},Blob,URL,AbortSignal,navigator:{clipboard:{writeText:async t=>{ctx.__copied=t}}},addEventListener(t,f){listeners[t]=f}};
  ctx.GTM_AUTH_CONFIG={url:'https://proj.supabase.co',key:'sb_publishable_test'};
  ctx.GTM_ACCOUNT={projectUrl:()=>'https://proj.supabase.co',accessToken:async()=>token};
  ctx.fetch=async(url,opts)=>{calls.push({url,opts});return fetchImpl?fetchImpl(url,opts):defaultFetch(url,opts)};
  vm.createContext(ctx);
  for(const f of ['dist/app.js','dist/connections.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  const run=s=>vm.runInContext(s,ctx);
  run("toast=(function(orig){return t=>{globalThis.__toasts=(globalThis.__toasts||[]);globalThis.__toasts.push(t)}})(toast)");
  const dialog=created.find(n=>n.listeners&&n.listeners.click)||created[0];
  const click=(conn,id)=>dialog.listeners.click({target:{closest:()=>({dataset:{conn,id}})}});
  const submit=label=>{dialog._label={value:label};let prevented=false;dialog.listeners.submit({target:{id:'connectForm'},preventDefault(){prevented=true}});return prevented};
  return {run,ctx,calls,stored,dialog,click,submit,listeners,toasts:()=>ctx.__toasts||[]};
}
const json=(status,body)=>({ok:status<400,status,json:async()=>body});
const TOKEN='gtmb_'+'ab12'.repeat(16);
function defaultFetch(url,opts){
  if(url.includes('/rest/v1/mcp_tokens'))return json(200,[{id:'t1',label:'Claude Code',token_prefix:'gtmb_ab12',created_at:'2026-11-10T10:00:00Z',last_used_at:null}]);
  if(url.endsWith('/rpc/create_mcp_token'))return json(200,{id:'t2',token:TOKEN,label:JSON.parse(opts.body).p_label});
  if(url.endsWith('/rpc/revoke_mcp_token'))return json(200,true);
  return json(404,null);
}
const tick=()=>new Promise(r=>setImmediate(r));

test('opening the panel lists active tokens using the signed-in user\'s session',async()=>{
  const h=load();
  await h.run('GTMConnections.open()');await tick();
  const list=h.calls.find(c=>c.url.includes('/rest/v1/mcp_tokens'));
  assert.ok(list,'tokens were requested');
  assert.match(list.url,/^https:\/\/proj\.supabase\.co\/rest\/v1\/mcp_tokens\?select=id,label,token_prefix,created_at,last_used_at&revoked_at=is\.null/);
  assert.ok(!list.url.includes('token_hash'),'the hash is never requested');
  assert.equal(list.opts.headers.Authorization,'Bearer jwt-abc');
  assert.equal(list.opts.headers.apikey,'sb_publishable_test');
  assert.ok(h.dialog.open);
  assert.ok(h.dialog.innerHTML.includes('Claude Code')&&h.dialog.innerHTML.includes('gtmb_ab12…'));
  assert.ok(h.dialog.innerHTML.includes('https://proj.supabase.co/functions/v1/brain-mcp'));
  assert.ok(/read-only/i.test(h.dialog.innerHTML));
});

test('creating a token shows it once with ready-made commands, and closing the panel clears it',async()=>{
  const h=load();
  await h.run('GTMConnections.open()');await tick();
  assert.equal(h.submit('  Cursor  '),true,'the form submit is intercepted');
  await tick();await tick();
  const post=h.calls.find(c=>c.url.endsWith('/rpc/create_mcp_token'));
  assert.equal(post.opts.method,'POST');
  assert.deepEqual(JSON.parse(post.opts.body),{p_label:'Cursor'});
  assert.equal(h.run('GTMConnections.fresh.token'),TOKEN);
  const html=h.dialog.innerHTML;
  assert.ok(html.includes(TOKEN));
  assert.ok(html.includes('claude mcp add --transport http gtm-brain https://proj.supabase.co/functions/v1/brain-mcp --header &quot;Authorization: Bearer '+TOKEN));
  assert.ok(html.includes('mcpServers')&&html.includes('shown only once'));
  assert.ok(!html.includes('id="connectForm"'),'the create form is replaced while a new token is shown');
  h.dialog.close();
  assert.equal(h.run('GTMConnections.fresh'),null);
  assert.ok(!h.dialog.innerHTML.includes(TOKEN),'the token is gone from the page after closing');
});

test('the token is never written to browser storage',async()=>{
  const h=load();
  await h.run('GTMConnections.open()');await tick();
  h.submit('x');await tick();await tick();
  assert.equal(h.run('GTMConnections.fresh.token'),TOKEN);
  assert.ok(!JSON.stringify(h.stored).includes('gtmb_'),'nothing token-like was stored');
  assert.ok(!JSON.stringify(h.stored).includes('jwt-abc'));
});

test('copy buttons copy the right values',async()=>{
  const h=load();
  await h.run('GTMConnections.open()');await tick();
  h.click('copy-url');await tick();
  assert.equal(h.ctx.__copied,'https://proj.supabase.co/functions/v1/brain-mcp');
  h.submit('x');await tick();await tick();
  h.click('copy-token');await tick();
  assert.equal(h.ctx.__copied,TOKEN);
});

test('revoking posts the token id and refreshes the list',async()=>{
  const h=load();
  await h.run('GTMConnections.open()');await tick();
  const before=h.calls.length;
  h.click('revoke','t1');await tick();await tick();
  const post=h.calls.find(c=>c.url.endsWith('/rpc/revoke_mcp_token'));
  assert.deepEqual(JSON.parse(post.opts.body),{p_id:'t1'});
  assert.ok(h.calls.length>before+1,'the list was reloaded');
  assert.ok(h.dialog.innerHTML.includes('Token revoked'));
});

test('signed-out users cannot open the panel or call the server',async()=>{
  const h=load({token:null});
  await h.run('GTMConnections.open()');await tick();
  assert.equal(h.calls.length,0,'no request without a session');
  assert.ok(!h.dialog.open);
  assert.ok(h.toasts().some(t=>/Sign in/.test(t)));
});

test('server errors become readable messages and never show raw details',async()=>{
  let h=load({fetchImpl:async(u)=>u.includes('/rest/v1/mcp_tokens')?json(404,{message:'relation does not exist'}):json(404,null)});
  await h.run('GTMConnections.open()');await tick();await tick();
  assert.ok(h.dialog.innerHTML.includes('not set up on the server yet'));
  assert.ok(!h.dialog.innerHTML.includes('relation does not exist'));

  h=load({fetchImpl:async(u)=>u.includes('/rpc/create_mcp_token')?json(400,{message:'Revoke an existing token first (limit 5).'}):defaultFetch(u,{})});
  await h.run('GTMConnections.open()');await tick();
  h.submit('sixth');await tick();await tick();
  assert.ok(h.dialog.innerHTML.includes('Revoke an existing token first (limit 5).'));
  assert.equal(h.run('GTMConnections.fresh'),null);

  h=load({fetchImpl:async(u)=>json(401,{message:'JWT expired'})});
  await h.run('GTMConnections.open()');await tick();await tick();
  assert.ok(h.dialog.innerHTML.includes('session has expired'));

  h=load({fetchImpl:async(u)=>u.includes('/rpc/create_mcp_token')?json(200,{id:'x'}):defaultFetch(u,{})});
  await h.run('GTMConnections.open()');await tick();
  h.submit('x');await tick();await tick();
  assert.equal(h.run('GTMConnections.fresh'),null,'an answer without a token is rejected');
});

test('token labels and server text are escaped in the panel',async()=>{
  const h=load({fetchImpl:async(u,o)=>u.includes('/rest/v1/mcp_tokens')?json(200,[{id:'t9',label:'<img src=x onerror=alert(1)>',token_prefix:'gtmb_<b>',created_at:'2026-11-10T10:00:00Z',last_used_at:null}]):defaultFetch(u,o)});
  await h.run('GTMConnections.open()');await tick();await tick();
  assert.ok(h.dialog.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!h.dialog.innerHTML.includes('<img src=x')&&!h.dialog.innerHTML.includes('gtmb_<b>'));
});

test('hiding the page closes the panel and clears a freshly created token',async()=>{
  const h=load();
  await h.run('GTMConnections.open()');await tick();
  h.submit('x');await tick();await tick();
  assert.equal(h.run('GTMConnections.fresh.token'),TOKEN);
  assert.ok(h.dialog.open&&h.dialog.innerHTML.includes(TOKEN));
  assert.equal(typeof h.listeners.pagehide,'function','a pagehide handler is registered');
  h.listeners.pagehide();
  assert.ok(!h.dialog.open);
  assert.equal(h.run('GTMConnections.fresh'),null);
  assert.ok(!h.dialog.innerHTML.includes(TOKEN));
  assert.deepEqual(JSON.parse(h.run('JSON.stringify(GTMConnections.tokens)')),[]);
});
