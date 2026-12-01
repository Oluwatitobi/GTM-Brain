import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAccountService,serveAccounts} from '../multiuser.mjs';

function workspace(owner){return {accountOwnerId:owner,workspaceId:'workspace-'+owner,companies:[{id:'same-company-id',name:owner+' Company',layers:{offerings:[{id:'offer',name:owner+' private service'}]}}]};}
function mock(){
  const states=new Map(['alice','bob','new-account'].map(owner=>[owner,{user_id:owner,payload:workspace(owner),revision:1}]));
  const fetcher=async(url,options)=>{const owner=options.headers.Authorization.slice(7),u=new URL(url);if(owner==='expired')return {ok:false};if(u.pathname==='/auth/v1/user')return {ok:true,json:async()=>({id:owner})};assert.equal(u.searchParams.get('user_id'),'eq.'+owner);return {ok:true,json:async()=>states.has(owner)?[states.get(owner)]:[]};};
  return {states,fetcher};
}
async function setup(t){const dir=await mkdtemp(join(tmpdir(),'iconic-kg-'));t.after(()=>rm(dir,{recursive:true,force:true}));const remote=mock();return {dir,...remote,service:createAccountService({supabaseUrl:'https://example.supabase.co',key:'public',dataDir:dir,fetcher:remote.fetcher})};}
test('every verified account automatically gets its own durable graph, including brand new accounts',async t=>{
  const {service,dir}=await setup(t);
  for(const owner of ['alice','bob','new-account'])await service.withAccount(owner,g=>{assert.equal(g.companies()[0].label,owner+' Company');g.finding({companyId:'same-company-id',title:'Private memo',body:owner+' secret knowledge'});});
  for(const owner of ['alice','bob','new-account'])await service.withAccount(owner,g=>{const bodies=g.search('same-company-id','secret').map(p=>p.body);assert.deepEqual(bodies,[owner+' secret knowledge']);});
  assert.equal((await readdir(dir)).length,3);
});
test('invalid sessions, empty cloud workspaces and mismatched ownership fail closed',async t=>{
  const {service,states}=await setup(t);
  await assert.rejects(service.withAccount('',()=>{}),/Sign in/);await assert.rejects(service.withAccount('expired',()=>{}),/expired/);
  await assert.rejects(service.withAccount('not-initialized',()=>{}),/initializing/);
  states.set('bob',{user_id:'bob',payload:workspace('alice')});await assert.rejects(service.withAccount('bob',()=>{}),/ownership/);
});
test('new cloud revisions refresh automatically, while workspace replacement gets a separate database',async t=>{
  const {service,states}=await setup(t);await service.withAccount('alice',g=>g.finding({companyId:'same-company-id',title:'Old workspace',body:'Old private history'}));
  const row=states.get('alice');row.revision++;row.payload.companies[0].layers.offerings[0].name='A refreshed service';
  await service.withAccount('alice',g=>{assert.ok(g.search('same-company-id','refreshed').length);assert.ok(g.search('same-company-id','history').length);});
  row.payload.workspaceId='replacement-workspace';row.revision++;
  await service.withAccount('alice',g=>assert.equal(g.search('same-company-id','history').length,0));
});
test('same-account concurrent requests serialize; different accounts cannot select another database',async t=>{
  const {service}=await setup(t);let running=0;
  await Promise.all(Array.from({length:3},()=>service.withAccount('alice',async()=>{running++;assert.equal(running,1);await new Promise(r=>setTimeout(r,5));running--;})));
  await service.withAccount('bob',g=>assert.equal(g.search('same-company-id','alice').length,0));
});
test('shared HTTP routes use verified token identity and expose no private database files',async t=>{
  const {dir,fetcher}=await setup(t),server=serveAccounts({supabaseUrl:'https://example.supabase.co',key:'public',dataDir:dir,fetcher,port:0});
  await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));const url='http://127.0.0.1:'+server.address().port;
  const headers={Authorization:'Bearer bob'};
  assert.equal((await fetch(url+'/knowledge-api/companies')).status,401);
  const own=await (await fetch(url+'/knowledge-api/companies?owner=alice',{headers})).json();assert.equal(own[0].label,'bob Company');
  assert.equal((await fetch(url+'/knowledge-api/stats',{headers:{...headers,Origin:'https://foreign.example'}})).status,403);
  assert.equal((await fetch(url+'/private-data/knowledge.sqlite',{headers})).status,404);
  assert.equal((await fetch(url+'/knowledge-api/context?company=unknown&q=secret',{headers})).status,400);
});
