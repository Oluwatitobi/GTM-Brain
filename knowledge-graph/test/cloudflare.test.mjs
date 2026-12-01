import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {CloudGraph} from '../cloudflare/graph.mjs';
import {handle,withCors} from '../cloudflare/worker.mjs';
function d1(t){const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../cloudflare/schema.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../cloudflare/research-schema.sql',import.meta.url),'utf8'));t.after(()=>db.close());const bound=(sql,args=[])=>({bind(...values){return bound(sql,values.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v));},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){db.prepare(sql).run(...args);return {success:true};}});return {prepare:sql=>bound(sql),async batch(statements){db.exec('BEGIN');try{const rows=[];for(const s of statements)rows.push(await s.all());db.exec('COMMIT');return rows;}catch(e){db.exec('ROLLBACK');throw e;}}};}
const row=(owner,revision=1)=>({user_id:owner,revision,payload:{accountOwnerId:owner,workspaceId:'w',companies:[{id:'same-id',name:owner,layers:{offerings:[{id:'p',name:owner+' payroll',summary:'Stablecoin payroll',sources:[{url:'https://example.com'}]}]},revisions:[{id:'old',after:{summary:'Outdated xyz fact'}}]}]}});
test('D1 SQLite adapter imports real graph SQL and scopes all search/graph records by tenant',async t=>{
  const db=d1(t),a=new CloudGraph(db,'alice:w',1),b=new CloudGraph(db,'bob:w',1);await a.sync(row('alice'));await b.sync(row('bob'));
  assert.equal((await a.companies())[0].label,'alice');assert.equal((await b.companies())[0].label,'bob');assert.ok((await a.search('same-id','stablecoin'))[0].citation);
  await a.finding('same-id',{title:'Interview',body:'Alice confidential evidence'});assert.equal((await b.search('same-id','confidential')).length,0);assert.equal((await a.search('same-id','Outdated')).length,0);
  assert.ok((await a.graph('same-id')).edges.some(e=>e.relation==='supported_by'));
  assert.ok(!(JSON.stringify(await a.context('same-id','stablecoin'))).includes('Outdated xyz fact'));
});
test('D1 imports preserve history, do not regress on stale snapshots, and retain findings/uploads',async t=>{
  const db=d1(t),g=new CloudGraph(db,'alice:w',1);await g.sync(row('alice'));const bytes=new TextEncoder().encode('Original source document'),upload='11111111-1111-4111-8111-111111111111';
  await g.upload('same-id',upload,0,bytes.buffer);await g.document('same-id',{title:'memo.txt',body:'Independent customer finding',uploadId:upload,partCount:1,format:'txt'});
  const next=row('alice',2);next.payload.companies[0].layers.offerings[0].summary='Fiat payroll';await g.sync(next);assert.equal((await g.search('same-id','stablecoin')).length,0);assert.ok((await g.search('same-id','Independent')).length);
  await g.sync(row('alice'));assert.equal(g.revision,2);assert.equal((await g.stats()).snapshots,2);
  await assert.rejects(g.document('same-id',{title:'bad',body:'bad',uploadId:'missing',partCount:1}),/incomplete/);
});
test('Worker verifies Supabase account and cannot be steered by owner query parameters',async t=>{
  const db=d1(t),env={DB:db,KG_SUPABASE_URL:'https://example.supabase.co',KG_SUPABASE_KEY:'public',ASSETS:{fetch:async()=>new Response('app')}};
  const fetcher=async(url,opts)=>{assert.equal(opts.headers.Authorization,'Bearer alice');return {ok:true,json:async()=>String(url).includes('/auth/')?{id:'alice'}:[row('alice')]};};
  const req=path=>new Request('https://brain.example/knowledge-api/'+path,{headers:{Authorization:'Bearer alice'}});
  assert.equal((await handle(new Request('https://brain.example/knowledge-api/companies'),env,fetcher)).status,401);
  const response=await handle(req('companies?owner=bob'),env,fetcher);assert.equal((await response.json())[0].label,'alice');
  const blocked=await handle(new Request('https://brain.example/knowledge-api/companies',{headers:{Authorization:'Bearer alice',Origin:'https://evil.example'}}),env,fetcher);assert.equal(blocked.status,403);
});
test('original app origins receive explicit CORS preflight while unknown origins are rejected',async t=>{
  const env={DB:d1(t),KG_ALLOWED_ORIGINS:'https://gtm-brain-alpha.vercel.app,https://iconic-gtm-context.ovalwhale8.chatgpt.site'};
  for(const origin of env.KG_ALLOWED_ORIGINS.split(',')){const req=new Request('https://worker.example/knowledge-api/companies',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Headers':'authorization'}});const response=withCors(await handle(req,env),req,env);assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);}
  assert.equal((await handle(new Request('https://worker.example/knowledge-api/companies',{method:'OPTIONS',headers:{Origin:'https://evil.example'}}),env)).status,403);
});
test('Brain layer updates return current sourced claims only for the verified company and account',async t=>{
  const db=d1(t),g=new CloudGraph(db,'alice:w',1);await g.sync(row('alice'));
  await db.batch([
    db.prepare('INSERT INTO nodes VALUES(?,?,?,?,?,?,?,?)').bind('alice:w',0,'product-node','__shared__','product','Acme Payroll','{}',1),
    db.prepare('INSERT INTO auto_sources VALUES(?,?,?,?,?,?)').bind('alice:w','same-id','https://acme.com/product','doc','hash','2026-12-01'),
    db.prepare('INSERT INTO claims VALUES(?,?,?,?,?,?,?,?,?,?)').bind('claim','alice:w','same-id','product-node','offers_product','Acme Payroll handles payroll for global teams.','https://acme.com/product','2026-12-01','source-supported AI extraction','doc')
  ]);
  const env={DB:db,KG_SUPABASE_URL:'https://example.supabase.co',KG_SUPABASE_KEY:'public'},fetcher=async url=>({ok:true,json:async()=>String(url).includes('/auth/')?{id:'alice'}:[row('alice')]});
  const response=await handle(new Request('https://brain.example/knowledge-api/layer-updates?company=same-id',{headers:{Authorization:'Bearer alice'}}),env,fetcher),data=await response.json();
  assert.equal(data.accountOwnerId,'alice');assert.equal(data.workspaceId,'w');assert.equal(data.entries[0].layer,'offerings');assert.equal(data.entries[0].data.name,'Acme Payroll');
  await assert.rejects(handle(new Request('https://brain.example/knowledge-api/layer-updates?company=other-account-company',{headers:{Authorization:'Bearer alice'}}),env,fetcher),/Unknown company/);
});
