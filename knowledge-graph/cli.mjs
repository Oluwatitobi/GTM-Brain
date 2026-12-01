#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { backup } from 'node:sqlite';
import { Graph } from './store.mjs';
import { ingestFile } from './ingest.mjs';
import { syncSupabase } from './sync.mjs';
import { serve } from './server.mjs';
import { serveAccounts } from './multiuser.mjs';

const [command,...args]=process.argv.slice(2);
if(!command||command==='help') {
  console.log(`Iconic GTM Knowledge Graph — Node 24+
KG_DB selects SQLite file (default private-data/knowledge.sqlite).
  import <workspace.json> <owner-id>  Import a verified brain backup or Supabase row
  sync                              Read current workspace using KG_SUPABASE_URL, KG_SUPABASE_KEY, KG_SUPABASE_TOKEN, KG_OWNER
  companies                         List company IDs
  ingest <company-id> <file...>      Ingest documents (25 MB per file)
  finding <company-id> <json-file>   Append a finding with title, body, source, confidence, links
  search <company-id> <query>        Return source-cited passages
  context <company-id> <query>       Return RAG evidence pack and graph links
  graph <company-id> [node-id]       Return graph neighborhood
  stats                             Show counts
  backup <destination.sqlite>        Consistent SQLite backup, including original files
  serve                             Local UI/API (KG_TOKEN, optional KG_PORT)
  serve-accounts                    Shared authenticated app/API (KG_SUPABASE_URL, KG_SUPABASE_KEY, KG_DATA_DIR)
Examples: node cli.mjs companies; node cli.mjs search COMPANY "pricing payroll"`);
  process.exit(0);
}
if(command==='serve-accounts') {
  const server=serveAccounts({supabaseUrl:process.env.KG_SUPABASE_URL,key:process.env.KG_SUPABASE_KEY,dataDir:process.env.KG_DATA_DIR||'private-data/accounts',port:Number(process.env.PORT||process.env.KG_PORT||4781),host:process.env.KG_HOST||'127.0.0.1',publicOrigin:process.env.KG_PUBLIC_ORIGIN});
  server.on('listening',()=>console.log('Account research service listening on port '+server.address().port));
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
} else {
const graph=new Graph(process.env.KG_DB);
try {
  let result;
  if(command==='import') result=graph.importWorkspace(JSON.parse(await readFile(args[0],'utf8')),args[1]);
  else if(command==='sync') result=await syncSupabase(graph,{url:process.env.KG_SUPABASE_URL,key:process.env.KG_SUPABASE_KEY,token:process.env.KG_SUPABASE_TOKEN,owner:process.env.KG_OWNER});
  else if(command==='companies') result=graph.companies();
  else if(command==='stats') result=graph.stats();
  else if(command==='ingest') {if(args.length<2) throw Error('Supply company ID and file path');result=[];for(const path of args.slice(1)) result.push({path,id:await ingestFile(graph,args[0],path)});}
  else if(command==='finding') result=graph.finding({...JSON.parse(await readFile(args[1],'utf8')),companyId:args[0]});
  else if(command==='search') result=graph.search(args[0],args.slice(1).join(' '));
  else if(command==='context') result=graph.context(args[0],args.slice(1).join(' '));
  else if(command==='graph') result=graph.neighborhood(args[0],args[1]||args[0],1);
  else if(command==='backup') {await backup(graph.db,args[0]);result={backup:args[0]};}
  else if(command==='serve') {const server=serve(graph,{token:process.env.KG_TOKEN,port:Number(process.env.KG_PORT||4781)});server.on('listening',()=>console.log('Knowledge graph: http://127.0.0.1:'+server.address().port));for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(()=>{graph.close();process.exit(0);}));}
  else throw Error('Unknown command. Run node cli.mjs help');
  if(command!=='serve') {console.log(JSON.stringify(result,null,2));graph.close();}
} catch(e) {console.error(e.message);graph.close();process.exitCode=1;}
}
