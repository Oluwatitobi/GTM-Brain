import {CloudGraph} from './graph.mjs';
import {normalizeDomain} from '../../supabase/functions/research-company/lib.ts';
import {analyze,coverage} from './enrichment.mjs';
const now=()=>new Date().toISOString();
const ON_DEMAND='9999-12-31T23:59:59.999Z',MAX_PAGES=12;
const query=(db,sql,...args)=>db.prepare(sql).bind(...args);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(b=>b.toString(16).padStart(2,'0')).join('');
export function websiteOf(c){
  if(c.website?.trim()){try{return normalizeDomain(c.website).origin;}catch{}}
  if(/^https?:|^[\w-]+\.[a-z]{2,}\/?$/i.test(c.name??'')){try{return normalizeDomain(c.name).origin;}catch{}}
  const name=String(c.name??'').toLowerCase().replace(/[^a-z0-9]/g,'');
  for(const item of Object.values(c.layers??{}).flat())for(const s of item.sources??[]){try{const d=normalizeDomain(s.url);if(name.length>2&&d.host.replace(/[^a-z0-9]/g,'').includes(name))return d.origin;}catch{}}
  return '';
}
export async function ensureJobs(db,tenant,companies){
  const statements=[];
  for(const c of companies){const website=websiteOf(c);if(!website)continue;const time=now();statements.push(query(db,`INSERT INTO research_jobs(tenant,company_id,website,name,next_due,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(tenant,company_id) DO UPDATE SET name=excluded.name,
    status=CASE WHEN research_jobs.website<>excluded.website THEN 'queued' ELSE research_jobs.status END,
    queue=CASE WHEN research_jobs.website<>excluded.website THEN '[]' ELSE research_jobs.queue END,
    visited=CASE WHEN research_jobs.website<>excluded.website THEN '[]' ELSE research_jobs.visited END,
    pages=CASE WHEN research_jobs.website<>excluded.website THEN 0 ELSE research_jobs.pages END,
    next_due=CASE WHEN research_jobs.website<>excluded.website THEN excluded.next_due ELSE research_jobs.next_due END,
    website=excluded.website,updated_at=excluded.updated_at WHERE research_jobs.name<>excluded.name OR research_jobs.website<>excluded.website`,tenant,c.id,website,c.name,time,time));}
  if(statements.length)await db.batch(statements);
}
export function sameSite(raw,base){
  try{const u=new URL(raw,base),site=normalizeDomain(base),candidate=normalizeDomain(u.origin);if(u.username||u.password||candidate.host.replace(/^www\./,'')!==site.host.replace(/^www\./,''))return '';u.hash='';if(/\.(pdf|zip|jpg|jpeg|png|webp|svg|mp4|woff2?|css|js)$/i.test(u.pathname)||u.search.length>100)return '';return u.href;}catch{return '';}
}
export function category(url){const path=new URL(url).pathname;return /pric|plans|billing/i.test(path)?'pricing':/customer|case-stud|testimonial/i.test(path)?'customers_and_proof':/career|jobs|hiring/i.test(path)?'hiring':/secur|trust|complian|privacy/i.test(path)?'security_and_compliance':/about|team|leadership/i.test(path)?'company_and_team':/compar|alternativ|versus/i.test(path)?'competitors':/news|press|blog/i.test(path)?'news':/product|solution|feature|service/i.test(path)?'products_and_solutions':'overview';}
export function robotAllows(robots,path){
  let relevant=false,best=null;
  for(const raw of robots.split(/\r?\n/)){const line=raw.split('#')[0].trim(),colon=line.indexOf(':');if(colon<0)continue;const key=line.slice(0,colon).toLowerCase(),value=line.slice(colon+1).trim();if(key==='user-agent'){relevant=value==='*'||/iconicgtmresearch/i.test(value);continue;}if(!relevant||!['allow','disallow'].includes(key)||!value)continue;const prefix=value.split('*')[0].replace(/\$$/,'');if(path.startsWith(prefix)&&(!best||prefix.length>best.length||prefix.length===best.length&&key==='allow'))best={length:prefix.length,allow:key==='allow'};}
  return best?.allow??true;
}
export function parseNews(xml){
  const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0,10).map(m=>{const get=tag=>decode(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)<\\/'+tag+'>','i').exec(m[1])?.[1]||'');return [get('title'),get('pubDate'),get('source'),get('link')].filter(Boolean).join(' | ');}).join('\n');
}
async function bounded(response,limit=1048576){const reader=response.body?.getReader(),parts=[];let n=0;if(!reader)return '';for(;;){const {done,value}=await reader.read();if(done)break;const part=value.subarray(0,limit-n);parts.push(part);n+=part.length;if(n===limit){await reader.cancel();break;}}const bytes=new Uint8Array(n);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}return new TextDecoder().decode(bytes);}
export async function publicPage(url,base,fetcher=fetch){
  let target=sameSite(url,base);if(!target)throw Error('Only the company public website can be crawled');
  for(let i=0;i<4;i++){const response=await fetcher(target,{redirect:'manual',headers:{'User-Agent':'IconicGTMResearch/1.0 (+https://iconic-gtm-brain.iconic-gtm-cloudflare.workers.dev)'},signal:AbortSignal.timeout(5000)});if(response.status>=300&&response.status<400){const next=sameSite(response.headers.get('location'),target);await response.body?.cancel();if(!next)throw Error('Redirect left the company public website');target=next;continue;}if(!response.ok)throw Error('Website returned HTTP '+response.status);const type=response.headers.get('content-type')??'';if(!/html|text|xml/.test(type))throw Error('Page has no readable public text');return {url:target,html:await bounded(response),type};}throw Error('Too many redirects');
}
export async function extractHtml(html,url){
  if(typeof HTMLRewriter==='undefined')throw Error('HTML extraction requires Cloudflare runtime');
  const parts=[],titles=[],links=[];
  await new HTMLRewriter().on('script,style,noscript,svg,nav,footer,header,form', {element(e){e.remove();}})
    .on('title',{text(t){titles.push(t.text);}}).on('a[href]',{element(e){const link=sameSite(e.getAttribute('href'),url);if(link)links.push(link);}})
    .on('body',{text(t){parts.push(t.text);}}).transform(new Response(html)).text();
  return {title:titles.join('').trim()||new URL(url).hostname,body:parts.join(' ').replace(/\s+/g,' ').trim().slice(0,60000),links:[...new Set(links)]};
}
async function storePage(db,job,page,extracted){
  if(extracted.body.length<80)throw Error('Page has too little readable text');
  const digest=await hash(extracted.body),prior=await query(db,'SELECT hash,document_id FROM auto_sources WHERE tenant=? AND company_id=? AND url=?',job.tenant,job.company_id,page.url).first();
  if(prior?.hash===digest){await query(db,'UPDATE auto_sources SET fetched_at=? WHERE tenant=? AND company_id=? AND url=?',now(),job.tenant,job.company_id,page.url).run();return prior.document_id;}
  const id=crypto.randomUUID(),graph=new CloudGraph(db,job.tenant,0),statements=[],kind=extracted.category||category(page.url),time=now(),sid='auto-source:'+job.company_id+':'+page.url;
  graph.planDocument(statements,{id,companyId:job.company_id,title:job.name+' / '+extracted.title,source:page.url,body:extracted.body,metadata:{origin:'automatic-research',category:kind,fetchedAt:time,claimType:'public_source_text',confidence:'source-claim',recordNode:sid,extraction:'bounded public page excerpt'}});
  statements.push(query(db,`INSERT INTO auto_sources VALUES(?,?,?,?,?,?) ON CONFLICT(tenant,company_id,url) DO UPDATE SET document_id=excluded.document_id,hash=excluded.hash,fetched_at=excluded.fetched_at`,job.tenant,job.company_id,page.url,id,digest,time));
  statements.push(query(db,`INSERT INTO nodes VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(tenant,revision,id) DO UPDATE SET label=excluded.label,data=excluded.data`,job.tenant,0,sid,job.company_id,'research_source',extracted.title,JSON.stringify({url:page.url,category:kind,fetchedAt:time,documentId:id}),1));
  statements.push(query(db,'INSERT OR IGNORE INTO edges VALUES(?,?,?,?,?)',job.tenant,0,job.company_id,'researched_'+kind,sid));await db.batch(statements);return id;
}
export async function runJob(db,job,{fetcher=fetch,extract=extractHtml,ai}={}){
  const lease=new Date(Date.now()+90000).toISOString();
  const claimed=await query(db,`UPDATE research_jobs SET status='running',lease_until=? WHERE tenant=? AND company_id=? AND (lease_until IS NULL OR lease_until<?) RETURNING company_id`,lease,job.tenant,job.company_id,now()).first();if(!claimed)return;
  let queue=JSON.parse(job.queue),visited=JSON.parse(job.visited),pages=job.pages,error='';
  if(['complete','blocked','error'].includes(job.status)){queue=[];visited=[];pages=0;}
  try{
    const tenant=await query(db,'SELECT revision FROM tenants WHERE tenant=?',job.tenant).first();
    if(!tenant||!(await query(db,"SELECT id FROM nodes WHERE tenant=? AND revision=? AND id=? AND kind='company' AND active=1",job.tenant,tenant.revision,job.company_id).first())){await query(db,'DELETE FROM research_jobs WHERE tenant=? AND company_id=?',job.tenant,job.company_id).run();return;}
    job.gaps=(await coverage(db,job.tenant,job.company_id)).gaps;
    let robots='';try{robots=(await publicPage(new URL('/robots.txt',job.website).href,job.website,fetcher)).html;}catch{}
    if(!queue.length&&(!visited.length||pages===0)){visited=[];queue=[job.website];try{const sitemap=(await publicPage(new URL('/sitemap.xml',job.website).href,job.website,fetcher)).html;const found=[...sitemap.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map(m=>sameSite(m[1].replaceAll('&amp;','&'),job.website)).filter(Boolean).sort((a,b)=>(category(a)==='overview'?1:0)-(category(b)==='overview'?1:0));queue.push(...found.slice(0,25));}catch{}}
    // Two pages per step keeps requests bounded; scheduled invocations continue without an open browser.
    for(let step=0;step<2&&queue.length&&pages<MAX_PAGES;step++){
      const url=queue.shift();if(visited.includes(url))continue;visited.push(url);
      if(!robotAllows(robots,new URL(url).pathname)){error='Some pages disallow automated crawling';continue;}
      try{const page=await publicPage(url,job.website,fetcher),content=await extract(page.html,page.url),documentId=await storePage(db,job,page,content);pages++;
        const known=new Set([...visited,...queue]);const discovered=content.links.filter(u=>!known.has(u)).sort((a,b)=>(category(a)==='overview'?1:0)-(category(b)==='overview'?1:0));queue.push(...discovered.slice(0,30));queue=[...new Set(queue)].slice(0,30);
        try{await analyze(db,job,documentId,page.url,content,ai);}catch(e){error=String(e.message).slice(0,200);}
      }catch(e){error=String(e.message).slice(0,200);}
    }
    const done=pages>=MAX_PAGES||!queue.length,status=done?(pages?'complete':'blocked'):'queued';
    if(status==='blocked'&&!error)error='No permitted readable company pages found';
    if(done&&pages){try{const newsUrl='https://news.google.com/rss/search?'+new URLSearchParams({q:job.name+' '+new URL(job.website).hostname,hl:'en-US',gl:'US',ceid:'US:en'});const response=await fetcher(newsUrl,{redirect:'error',signal:AbortSignal.timeout(5000)});if(response.ok){const body=parseNews(await bounded(response));if(body.length>80){const content={title:'Public news references',body,category:'news'},documentId=await storePage(db,job,{url:newsUrl},content);try{await analyze(db,job,documentId,newsUrl,content,ai);}catch(e){error=String(e.message).slice(0,200);}}}}catch{if(!error)error='Third-party news feed could not be read; company pages remain stored';}}
    await query(db,`UPDATE research_jobs SET status=?,queue=?,visited=?,pages=?,error=?,next_due=?,lease_until=NULL,updated_at=? WHERE tenant=? AND company_id=? AND website=?`,status,JSON.stringify(queue),JSON.stringify(visited.slice(0,100)),pages,error,done?(error.includes('AI enrichment')?new Date(Date.now()+86400000).toISOString():ON_DEMAND):now(),now(),job.tenant,job.company_id,job.website).run();
  }catch(e){await query(db,`UPDATE research_jobs SET status='error',error=?,next_due=?,lease_until=NULL,updated_at=? WHERE tenant=? AND company_id=?`,String(e.message).slice(0,200),new Date(Date.now()+86400000).toISOString(),now(),job.tenant,job.company_id).run();}
}
export async function tick(db,tenant=null,options={}){
  const jobs=(await query(db,`SELECT * FROM research_jobs WHERE next_due<=? AND (lease_until IS NULL OR lease_until<?) ${tenant?'AND tenant=?':''} ${options.companyId?'AND company_id=?':''} ORDER BY next_due LIMIT ${options.limit===1?1:2}`,now(),now(),...(tenant?[tenant]:[]),...(options.companyId?[options.companyId]:[])).all()).results;
  for(const job of jobs)await runJob(db,job,options);
}
export async function requestResearch(db,tenant,companyId){
  const job=await query(db,'SELECT * FROM research_jobs WHERE tenant=? AND company_id=?',tenant,companyId).first();
  if(!job)throw Error('Add a valid public company website before starting research.');
  const time=now();
  if(job.lease_until&&job.lease_until>time)return {status:'running',message:'Research is already in progress.'};
  if(job.status==='queued')return {status:'queued',message:'Research is starting now.'};
  const updated=await query(db,`UPDATE research_jobs SET status='queued',queue='[]',visited='[]',pages=0,error='',next_due=?,lease_until=NULL,updated_at=? WHERE tenant=? AND company_id=? AND status=? AND updated_at=? AND (lease_until IS NULL OR lease_until<?) RETURNING company_id`,time,time,tenant,companyId,job.status,job.updated_at,time).first();
  return updated?{status:'queued',message:'Fresh research is starting now.'}:{status:'running',message:'Research is already in progress.'};
}
export async function researchStatus(db,tenant){return (await query(db,'SELECT company_id,website,status,pages,error,next_due,updated_at FROM research_jobs WHERE tenant=?',tenant).all()).results.map(job=>({...job,refresh_policy:'on_demand',next_due:job.next_due===ON_DEMAND?null:job.next_due}));}
