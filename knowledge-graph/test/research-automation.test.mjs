import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {CloudGraph} from '../cloudflare/graph.mjs';
import {ensureJobs,tick,websiteOf,sameSite,robotAllows,requestResearch,researchStatus} from '../cloudflare/research.mjs';
import {cleanFacts,coverage,parseFactsJson} from '../cloudflare/enrichment.mjs';
function setup(t){const sqlite=new DatabaseSync(':memory:');for(const f of ['schema.sql','research-schema.sql'])sqlite.exec(readFileSync(new URL('../cloudflare/'+f,import.meta.url),'utf8'));t.after(()=>sqlite.close());const statement=(sql,args=[])=>({bind(...values){return statement(sql,values);},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){sqlite.prepare(sql).run(...args);}});const db={prepare:sql=>statement(sql),async batch(list){sqlite.exec('BEGIN');try{const rows=[];for(const s of list)rows.push(await s.all());sqlite.exec('COMMIT');return rows;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};return {db,sqlite};}
const row=owner=>({user_id:owner,revision:1,payload:{accountOwnerId:owner,workspaceId:'w',companies:[{id:'c',name:'Acme',website:'https://acme.com'}]}});
test('domain discovery and crawling reject private hosts, credentials and cross-site redirects',()=>{
  assert.equal(websiteOf({name:'Acme',website:'http://127.0.0.1'}),'');assert.equal(sameSite('https://evil.example/path','https://acme.com'),'');assert.equal(sameSite('http://user:password@acme.com','https://acme.com'),'');assert.equal(sameSite('/pricing','https://acme.com'),'https://acme.com/pricing');
  assert.equal(websiteOf({name:'Acme',layers:{proof:[{sources:[{url:'https://www.acme.com/about'}]}]}}),'https://www.acme.com');
  assert.equal(robotAllows('User-agent: *\nDisallow: /private\nAllow: /private/public','/private/secret'),false);assert.equal(robotAllows('User-agent: *\nDisallow: /private\nAllow: /private/public','/private/public/page'),true);
});
test('automatic jobs crawl, validate quoted AI facts, resolve duplicates and retain cited evidence per account',async t=>{
  const {db,sqlite}=setup(t),g=new CloudGraph(db,'alice:w',1);await g.sync(row('alice'));await ensureJobs(db,'alice:w',row('alice').payload.companies);
  const body='Acme uses HubSpot to manage its marketing. Jane Doe is the CEO of Acme. The product serves global teams and improves their customer workflow.';
  const ai={run:async()=>({response:JSON.stringify({facts:[{kind:'technology',name:'HubSpot',quote:'Acme uses HubSpot to manage its marketing.'},{kind:'person',name:'Jane Doe',quote:'Jane Doe is the CEO of Acme.'},{kind:'funding_round',name:'Series Z',quote:'Acme raised a billion in Series Z.'}]})})};
  const fetcher=async url=>String(url).includes('robots.txt')?new Response('User-agent: *\nAllow: /',{headers:{'content-type':'text/plain'}}):String(url).includes('sitemap.xml')||String(url).includes('news.google.com')?new Response('',{status:404}):new Response('<html>mock</html>',{headers:{'content-type':'text/html'}});
  const extract=async(html,url)=>({title:'About Acme',body,links:url.endsWith('/pricing')?[]:['https://acme.com/pricing']});
  await tick(db,'alice:w',{ai,fetcher,extract,limit:1});
  assert.equal(sqlite.prepare('SELECT status FROM research_jobs').get().status,'complete');assert.equal(sqlite.prepare('SELECT count(*) n FROM claims').get().n,4);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM nodes WHERE kind='person'").get().n,1);assert.equal(sqlite.prepare("SELECT count(*) n FROM nodes WHERE kind='funding_round'").get().n,0);
  assert.ok((await g.context('c','HubSpot')).claims.length);assert.ok((await coverage(db,'alice:w','c')).gaps.includes('funding_round'));
  const b=new CloudGraph(db,'bob:w',1);await b.sync(row('bob'));assert.equal((await b.search('c','HubSpot')).length,0);
});
test('blocked public sources show gaps and are retried; deleted companies are not researched',async t=>{
  const {db,sqlite}=setup(t),g=new CloudGraph(db,'alice:w',1);await g.sync(row('alice'));await ensureJobs(db,'alice:w',row('alice').payload.companies);
  await tick(db,'alice:w',{fetcher:async()=>new Response('User-agent: *\nDisallow: /',{headers:{'content-type':'text/plain'}}),extract:async()=>{throw Error('must not extract');}});
  assert.equal(sqlite.prepare('SELECT status FROM research_jobs').get().status,'blocked');assert.equal((await g.search('c','HubSpot')).length,0);
  sqlite.exec("UPDATE nodes SET active=0 WHERE kind='company';UPDATE research_jobs SET next_due='2000-01-01'");await tick(db,'alice:w');assert.equal(sqlite.prepare('SELECT count(*) n FROM research_jobs').get().n,0);
});
test('AI claims require exact evidence, rather than invented facts or name-only identity guesses',()=>{
  const result=cleanFacts({facts:[{kind:'person',name:'Jane Doe',quote:'Jane Doe is CEO of Acme.',email:'private@example.com'},{kind:'person',name:'Other Person',quote:'Jane Doe is CEO of Acme.'},{kind:'unknown',name:'Acme',quote:'Jane Doe is CEO of Acme.'}]},'Jane Doe is CEO of Acme.');assert.equal(result.length,1);assert.equal(result[0].email,'');
});
test('facts JSON parsing accepts fenced or repeated model objects without treating trailing prose as JSON',()=>{
  assert.deepEqual(parseFactsJson('```json\n{"facts":[]}\n```\n{"other":"extra"}'),{facts:[]});
  assert.equal(parseFactsJson('Explanation {"other":"skip"} then {"facts":[{"quote":"Contains { braces } and \\"quotes\\""}]}').facts.length,1);
  assert.throws(()=>parseFactsJson('{"facts":['),/no complete/);
});
test('on-demand research starts a fresh cycle, preserves history, and never resets an active job',async t=>{
  const {db,sqlite}=setup(t),g=new CloudGraph(db,'alice:w',1);await g.sync(row('alice'));await ensureJobs(db,'alice:w',row('alice').payload.companies);
  sqlite.exec("UPDATE research_jobs SET status='complete',pages=12,visited='[\"https://acme.com\"]',next_due='9999-12-31T23:59:59.999Z'");
  assert.equal((await researchStatus(db,'alice:w'))[0].next_due,null);
  const before=(await g.stats()).documents;assert.equal((await requestResearch(db,'alice:w','c')).status,'queued');
  const job=sqlite.prepare('SELECT * FROM research_jobs').get();assert.equal(job.pages,0);assert.equal(job.visited,'[]');assert.ok(job.next_due<new Date(Date.now()+1000).toISOString());assert.equal((await g.stats()).documents,before);
  sqlite.prepare("UPDATE research_jobs SET status='running',pages=2,lease_until=?").run(new Date(Date.now()+60000).toISOString());
  assert.equal((await requestResearch(db,'alice:w','c')).status,'running');assert.equal(sqlite.prepare('SELECT pages FROM research_jobs').get().pages,2);
  await assert.rejects(requestResearch(db,'bob:w','c'),/website/);
});
