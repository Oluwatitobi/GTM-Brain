import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { ingestBuffer, MAX_BYTES } from './ingest.mjs';

async function body(req) {
  const parts=[];let total=0;
  for await(const part of req) {total+=part.length;if(total>MAX_BYTES) throw Error('Request exceeds 25 MB');parts.push(part);}
  return Buffer.concat(parts);
}
export function serve(graph,{token,port=4781}={}) {
  if(typeof token!=='string'||token.length<32) throw Error('Set KG_TOKEN to a random secret of at least 32 characters');
  const server=createServer(async(req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
    try {
      const host=req.headers.host;
      if(!/^127\.0\.0\.1:\d+$/.test(host??'')) return send(403,{error:'Invalid host'});
      if(req.headers.origin&&req.headers.origin!==`http://${host}`) return send(403,{error:'Cross-origin access denied'});
      const url=new URL(req.url,'http://'+host);
      if(req.method==='GET'&&url.pathname==='/') {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'",'Cache-Control':'no-store'});
        return res.end(await readFile(new URL('./ui.html',import.meta.url)));
      }
      if(req.method==='GET'&&['/ui.js','/ui.css'].includes(url.pathname)) {
        res.writeHead(200,{'Content-Type':url.pathname.endsWith('.js')?'text/javascript':'text/css','X-Content-Type-Options':'nosniff'});return res.end(await readFile(new URL('.'+url.pathname,import.meta.url)));
      }
      const supplied=Buffer.from((req.headers.authorization??'').replace(/^Bearer /,'')),expected=Buffer.from(token);
      if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)) return send(401,{error:'Service token required'});
      const companyId=url.searchParams.get('company');
      if(req.method==='GET'&&url.pathname==='/api/companies') return send(200,graph.companies());
      if(req.method==='GET'&&url.pathname==='/api/stats') return send(200,graph.stats());
      if(req.method==='GET'&&url.pathname==='/api/context') return send(200,graph.context(companyId,url.searchParams.get('q')??''));
      if(req.method==='GET'&&url.pathname==='/api/graph') return send(200,graph.neighborhood(companyId,url.searchParams.get('node')||companyId,url.searchParams.get('depth')??1));
      if(req.method==='POST'&&url.pathname==='/api/documents') return send(201,{id:await ingestBuffer(graph,companyId,url.searchParams.get('name')??'document.txt',await body(req),url.searchParams.get('source')||url.searchParams.get('name')||'upload')});
      if(req.method==='POST'&&url.pathname==='/api/findings') return send(201,{id:graph.finding({...JSON.parse((await body(req)).toString()),companyId})});
      if(req.method==='POST'&&url.pathname==='/api/import') return send(200,graph.importWorkspace(JSON.parse((await body(req)).toString()),graph.db.prepare("SELECT value FROM metadata WHERE key='owner'").get()?.value));
      return send(404,{error:'Not found'});
    } catch(e) {send(400,{error:e.message});}
  });
  server.requestTimeout=60000;server.headersTimeout=10000;
  server.listen(port,'127.0.0.1');return server;
}
