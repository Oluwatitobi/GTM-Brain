import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Graph } from '../store.mjs';
import { syncSupabase } from '../sync.mjs';
import { indexEmbeddings, semanticSearch } from '../semantic.mjs';
import { ingestBuffer } from '../ingest.mjs';
import { serve } from '../server.mjs';
import { request } from 'node:http';

const owner='owner-a';
function fixture() {return {accountOwnerId:owner,workspaceId:'w1',companies:[{id:'acme',name:'Acme',website:'https://acme.example',layers:{offerings:[{id:'payroll',name:'Payroll',summary:'Global stablecoin payroll',confidence:'high',sources:[{url:'https://acme.example/payroll',title:'Payroll'}],links:[{layer:'personas',id:'hr'}]}],personas:[{id:'hr',name:'HR leader'}]},knowledge:[{id:'note',title:'Interview',text:'Buyers value compliance'}]},{id:'beta',name:'Beta',layers:{offerings:[{id:'payroll',name:'Private payroll beta'}]}}]};}
function setup(t){const g=new Graph(':memory:');t.after(()=>g.close());g.importWorkspace(fixture(),owner);return g;}
test('imports all records, scopes IDs, preserves sources and links, and is repeatable',t=>{
  const g=setup(t),before=g.stats();g.importWorkspace(fixture(),owner);assert.deepEqual(g.stats(),before);
  assert.equal(g.companies().length,2);assert.ok(g.neighborhood('acme','acme:offerings:payroll',1).edges.some(e=>e.relation==='linked_to'));
  assert.ok(g.search('acme','stablecoin')[0].citation);assert.equal(g.search('beta','stablecoin').length,0);
  assert.ok(g.context('acme','stablecoin').graph[0].nodes.some(n=>n.kind==='source'));
});
test('failed or foreign imports roll back, with ownership and workspace protection',t=>{
  const g=setup(t),before=g.stats();assert.throws(()=>g.importWorkspace({...fixture(),accountOwnerId:'other'},owner),/ownership/);
  assert.throws(()=>g.importWorkspace({...fixture(),workspaceId:'other'},owner),/identity/);
  const broken=fixture();broken.companies.push({name:'missing ID'});assert.throws(()=>g.importWorkspace(broken,owner));assert.deepEqual(g.stats(),before);
});
test('changed, removed and inactive records are archived and excluded from current retrieval',t=>{
  const g=setup(t);let f=fixture();f.companies[0].layers.offerings[0].summary='New fiat-only product';g.importWorkspace(f,owner);
  assert.equal(g.search('acme','stablecoin').length,0);assert.ok(g.search('acme','fiat').length);
  f.companies[0].layers.offerings[0].active=false;g.importWorkspace(f,owner);assert.equal(g.search('acme','fiat').length,0);
  assert.ok(g.db.prepare('SELECT count(*) n FROM node_versions WHERE node_id=?').get('acme:offerings:payroll').n>=3);
  f.companies[0].layers.offerings=[];g.importWorkspace(f,owner);assert.ok(g.stats().documents>0);
});
test('manual findings and uploaded originals persist across imports; no cross-company links',async t=>{
  const g=setup(t);const id=g.finding({companyId:'acme',title:'Funding round',body:'Raised ten million',source:'Interview',links:['acme:personas:hr']});
  assert.throws(()=>g.finding({companyId:'acme',title:'Bad',body:'bad',links:['beta']}),/belong/);
  await ingestBuffer(g,'acme','memo.txt',Buffer.from('A new product launch'));
  g.importWorkspace(fixture(),owner);assert.ok(g.search('acme','million').length);assert.ok(g.search('acme','launch').length);assert.ok(g.neighborhood('acme',id).nodes.length);
  assert.equal(g.db.prepare('SELECT original FROM documents WHERE title=?').get('memo.txt').original.length,20);
  await assert.rejects(ingestBuffer(g,'acme','binary.exe',Buffer.from('bad')),/Unsupported/);
  assert.deepEqual(g.search('acme','" OR * NEAR()').length,0);
});
test('semantic retrieval and hybrid context stay company scoped and reject bad embeddings',async t=>{
  const g=setup(t),embed=async texts=>texts.map(s=>s.includes('stablecoin')?[1,0]:[0,1]);
  assert.ok(await indexEmbeddings(g,'test-v1',embed));const hits=await semanticSearch(g,'acme','stablecoin','test-v1',embed);
  assert.ok(hits.every(h=>!h.body.includes('Private payroll beta')));assert.ok(g.context('acme','payments',8,hits).passages.length);
  await assert.rejects(indexEmbeddings(g,'bad',async()=>[[NaN]]),/Invalid/);
});
test('Supabase importer validates verified identity and fails closed',async t=>{
  const g=setup(t),response=data=>({ok:true,json:async()=>data});const row={user_id:owner,payload:fixture(),revision:1};
  const calls=[];const fetcher=async(url,opts)=>{calls.push(String(url));assert.equal(opts.headers.Authorization,'Bearer session');return response(String(url).includes('/auth/')?{id:owner}:[row]);};
  await syncSupabase(g,{url:'https://example.supabase.co',key:'public',token:'session',owner},fetcher);assert.ok(calls[1].includes('user_id=eq.'));
  await assert.rejects(syncSupabase(g,{url:'https://example.supabase.co',owner:'other'},async()=>response({id:owner})),/match/);
});
test('local API requires token and blocks cross-origin and host spoofing',async t=>{
  const g=setup(t),token='x'.repeat(40),server=serve(g,{token,port:0});await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(url+'/api/companies')).status,401);
  assert.equal((await fetch(url+'/api/companies',{headers:{Authorization:'Bearer '+token,Origin:'https://evil.example'}})).status,403);
  const spoofed=await new Promise((resolve,reject)=>{const req=request(url+'/api/companies',{headers:{Authorization:'Bearer '+token,Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();});
  assert.equal(spoofed,403);
  assert.equal((await fetch(url+'/api/companies',{headers:{Authorization:'Bearer '+token}})).status,200);
  assert.equal((await fetch(url)).status,200);
});
