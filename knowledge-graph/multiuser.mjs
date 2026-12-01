import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve,extname} from 'node:path';
import {Graph} from './store.mjs';
import {ingestBuffer,MAX_BYTES} from './ingest.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
async function readBody(req){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>MAX_BYTES)throw new HttpError(413,'Request exceeds 25 MB');chunks.push(chunk);}return Buffer.concat(chunks);}

export function createAccountService({supabaseUrl,key,dataDir,fetcher=fetch}) {
  const base=new URL(supabaseUrl);if(base.protocol!=='https:')throw Error('Supabase URL must use HTTPS');
  if(!key||!dataDir)throw Error('Supabase publishable key and persistent data directory are required');
  const queues=new Map();
  async function identity(token) {
    if(!token)throw new HttpError(401,'Sign in to access your research graph');
    const headers={apikey:key,Authorization:'Bearer '+token};
    const response=await fetcher(new URL('/auth/v1/user',base),{headers,signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new HttpError(401,'Your Supabase session expired. Sign in again.');
    const user=await response.json();if(typeof user.id!=='string'||!user.id)throw new HttpError(401,'Invalid account');
    return {user,headers};
  }
  async function withAccount(token,action) {
    // Never accept an account ID, database path or workspace identity from a request.
    const {user,headers}=await identity(token),previous=queues.get(user.id)??Promise.resolve();
    const work=previous.catch(()=>{}).then(async()=>{
      const endpoint=new URL('/rest/v1/gtm_active_brains',base);endpoint.search=new URLSearchParams({select:'user_id,payload,revision,updated_at',user_id:'eq.'+user.id});
      const response=await fetcher(endpoint,{headers,signal:AbortSignal.timeout(30000)});
      if(!response.ok)throw new HttpError(502,'Unable to load your cloud workspace');
      const rows=await response.json();
      if(!Array.isArray(rows)||rows.length>1)throw new HttpError(502,'Invalid workspace response');
      if(!rows.length)throw new HttpError(409,'Your workspace is still initializing. Save your company and retry.');
      const row=rows[0],p=row.payload;
      if(row.user_id!==user.id||p?.accountOwnerId!==user.id||typeof p.workspaceId!=='string'||!p.workspaceId)throw new HttpError(403,'Workspace ownership must be verified before research is available');
      // One durable database per verified account AND workspace generation.
      const graph=new Graph(join(dataDir,sha(user.id),sha(p.workspaceId)+'.sqlite'));
      try {
        const snapshot=JSON.stringify(row),id=sha(snapshot);
        if(!graph.db.prepare('SELECT id FROM snapshots WHERE id=?').get(id))graph.importWorkspace(row,user.id);
        return await action(graph,user);
      } finally {graph.close();}
    });
    queues.set(user.id,work);
    try{return await work;}finally{if(queues.get(user.id)===work)queues.delete(user.id);}
  }
  return {withAccount};
}

export function serveAccounts({supabaseUrl,key,dataDir,fetcher=fetch,port=4781,host='127.0.0.1',publicOrigin,distDir=resolve('dist')}={}) {
  const service=createAccountService({supabaseUrl,key,dataDir,fetcher});
  const origin=publicOrigin?new URL(publicOrigin).origin:null;
  if(host!=='127.0.0.1'&&!origin)throw Error('KG_PUBLIC_ORIGIN is required for network hosting');
  const server=createServer(async(req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
    try {
      const expected=origin??`http://127.0.0.1:${server.address().port}`;
      if(req.headers.host!==new URL(expected).host)throw new HttpError(403,'Invalid host');
      if(req.headers.origin&&req.headers.origin!==expected)throw new HttpError(403,'Cross-origin access denied');
      const url=new URL(req.url,expected);
      if(url.pathname.startsWith('/knowledge-api/')) {
        const token=/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1];
        const result=await service.withAccount(token,async graph=>{
          const company=url.searchParams.get('company'),route=url.pathname.slice('/knowledge-api'.length);
          if(req.method==='GET'&&route==='/config')return {browserExtraction:false};
          if(req.method==='GET'&&route==='/companies')return graph.companies();
          if(req.method==='GET'&&route==='/stats')return graph.stats();
          if(req.method==='GET'&&route==='/context')return graph.context(company,url.searchParams.get('q')??'');
          if(req.method==='GET'&&route==='/graph')return graph.neighborhood(company,url.searchParams.get('node')||company,Number(url.searchParams.get('depth')??1));
          if(req.method==='POST'&&route==='/sync')return graph.stats();
          if(req.method==='POST'&&route==='/documents')return {id:await ingestBuffer(graph,company,url.searchParams.get('name')||'upload.txt',await readBody(req),url.searchParams.get('source')||url.searchParams.get('name')||'upload')};
          if(req.method==='POST'&&route==='/findings')return {id:graph.finding({...JSON.parse((await readBody(req)).toString()),companyId:company})};
          throw new HttpError(404,'Not found');
        });return send(200,result);
      }
      // Only public app assets are served. SQLite, exports and service code are never static resources.
      if(req.method!=='GET')throw new HttpError(405,'Method not allowed');
      const path=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1));
      if(!/^(?:[a-zA-Z0-9_-]+\.(?:html|js|css|svg|png|ico)|vendor\/[a-zA-Z0-9_.-]+\.js)$/.test(path))throw new HttpError(404,'Not found');
      let bytes;try{bytes=await readFile(join(distDir,path));}catch{throw new HttpError(404,'Not found');}
      const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
      res.writeHead(200,{'Content-Type':types[extname(path)],'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});res.end(bytes);
    }catch(e){send(e.status??400,{error:e.status?e.message:'Research request failed. Check the document format and retry.'});}
  });server.requestTimeout=60000;server.headersTimeout=10000;server.listen(port,host);return server;
}
