import {CloudGraph} from './graph.mjs';
import {ensureJobs,tick,researchStatus,requestResearch} from './research.mjs';
import {coverage} from './enrichment.mjs';
import {projectLayers} from './layer-projection.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function allowedOrigin(request,env){const origin=request.headers.get('Origin');return !origin||origin===new URL(request.url).origin||String(env.KG_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).includes(origin);}
export function withCors(response,request,env){const origin=request.headers.get('Origin');if(!origin||!allowedOrigin(request,env))return response;const headers=new Headers(response.headers);headers.set('Access-Control-Allow-Origin',origin);headers.set('Vary','Origin');headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');headers.set('Access-Control-Allow-Methods','GET, POST, PUT, OPTIONS');return new Response(response.body,{status:response.status,headers});}
async function boundedBody(request,limit){
  if(Number(request.headers.get('Content-Length')||0)>limit)throw Error('Request too large');
  const reader=request.body?.getReader();if(!reader)return new Uint8Array();const parts=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw Error('Request too large');}parts.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}return bytes;
}
export async function handle(request,env,fetcher=fetch,ctx){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/knowledge-api/'))return env.ASSETS.fetch(request);
  if(!allowedOrigin(request,env))return json({error:'Cross-origin access denied'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204});
  const auth=request.headers.get('Authorization');if(!/^Bearer .+/.test(auth??''))return json({error:'Sign in to access research'},401);
  const headers={apikey:env.KG_SUPABASE_KEY,Authorization:auth},base=new URL(env.KG_SUPABASE_URL);
  const userResponse=await fetcher(new URL('/auth/v1/user',base),{headers,signal:AbortSignal.timeout(20000)});
  if(!userResponse.ok)return json({error:'Session expired. Sign in again.'},401);
  const user=await userResponse.json();if(!user.id)return json({error:'Invalid account'},401);
  const endpoint=new URL('/rest/v1/gtm_active_brains',base);endpoint.search=new URLSearchParams({select:'user_id,payload,revision,updated_at',user_id:'eq.'+user.id});
  const response=await fetcher(endpoint,{headers,signal:AbortSignal.timeout(20000)});if(!response.ok)return json({error:'Cloud workspace unavailable'},502);
  const rows=await response.json();if(rows.length!==1)return json({error:'Save your new workspace and retry.'},409);
  const row=rows[0],p=row.payload;if(row.user_id!==user.id||p?.accountOwnerId!==user.id||typeof p.workspaceId!=='string'||!p.workspaceId)return json({error:'Workspace ownership requires review'},403);
  const graph=new CloudGraph(env.DB,user.id+':'+p.workspaceId,Number(row.revision));await graph.sync(row);
  if(ctx)await ensureJobs(env.DB,graph.tenant,p.companies);
  const route=url.pathname.slice('/knowledge-api'.length),company=url.searchParams.get('company');
  if(request.method==='GET'&&route==='/layer-updates'){
    await graph.company(company);
    const claims=await graph.all(`SELECT c.*,a.fetched_at AS last_checked_at,n.kind,n.label FROM claims c JOIN auto_sources a ON a.tenant=c.tenant AND a.document_id=c.document_id JOIN nodes n ON n.tenant=c.tenant AND n.id=c.node_id AND n.revision=0 WHERE c.tenant=? AND c.company_id=? ORDER BY c.observed_at DESC LIMIT 501`,graph.tenant,company);
    return json({accountOwnerId:user.id,workspaceId:p.workspaceId,companyId:company,complete:claims.length<=500,entries:projectLayers(claims.slice(0,500))});
  }
  if(request.method==='POST'&&route==='/research-now'){
    await graph.company(company);const result=await requestResearch(env.DB,graph.tenant,company);
    if(ctx)ctx.waitUntil(tick(env.DB,graph.tenant,{ai:env.AI,limit:1,companyId:company}));
    return json(result,202);
  }
  if(ctx&&['/sync','/research-status'].includes(route))ctx.waitUntil(tick(env.DB,graph.tenant,{ai:env.AI,limit:1,companyId:company||p.selected}));
  if(request.method==='GET'&&route==='/research-status')return json({jobs:await researchStatus(env.DB,graph.tenant),coverage:company?await coverage(env.DB,graph.tenant,company):null});
  if(request.method==='GET'&&route==='/brief')return json({...await graph.context(company,'pricing product customer funding hiring buyer competition'),coverage:await coverage(env.DB,graph.tenant,company)});
  if(request.method==='GET'&&route==='/config')return json({browserExtraction:true,automaticResearch:true});
  if(request.method==='GET'&&route==='/companies')return json(await graph.companies());
  if(request.method==='GET'&&route==='/stats')return json(await graph.stats());
  if(request.method==='POST'&&route==='/sync')return json(await graph.stats());
  if(request.method==='GET'&&route==='/context')return json(await graph.context(company,url.searchParams.get('q')||''));
  if(request.method==='GET'&&route==='/graph')return json(await graph.graph(company));
  if(request.method==='PUT'&&route==='/uploads')return json(await graph.upload(company,url.searchParams.get('upload'),Number(url.searchParams.get('part')),(await boundedBody(request,128*1024)).buffer));
  if(request.method==='POST'&&['/documents','/findings'].includes(route)){
    const text=new TextDecoder().decode(await boundedBody(request,1100000));
    const input=JSON.parse(text);return json(route==='/documents'?await graph.document(company,input):await graph.finding(company,input));
  }
  return json({error:'Not found'},404);
}
export default {async fetch(request,env,ctx){let response;try{response=await handle(request,env,fetch,ctx);}catch{response=json({error:'Research request failed. Check format, size, and free-tier quotas, then retry.'},400);}return withCors(response,request,env);},async scheduled(event,env,ctx){ctx.waitUntil(tick(env.DB,null,{ai:env.AI}));}};
