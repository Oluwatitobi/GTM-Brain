// Export a verified workspace as parameter-escaped SQL for first-time D1 seeding.
// Research output is private: write it outside Git (for example private-data/seed.sql).
import {readFile,writeFile} from 'node:fs/promises';
import {CloudGraph} from './graph.mjs';
import {ensureJobs} from './research.mjs';
const [input,expectedOwner,output]=process.argv.slice(2);if(!output)throw Error('Usage: node export-sql.mjs workspace.json owner-uuid private-output.sql');
const row=JSON.parse(await readFile(input,'utf8')),p=row.payload;
if(row.user_id!==expectedOwner||p?.accountOwnerId!==expectedOwner||!p.workspaceId)throw Error('Workspace ownership is invalid');
const literal=v=>v===null?'NULL':typeof v==='number'?String(v):"'"+String(v).replaceAll("'","''")+"'";
let statements=[],complete=false;
const db={prepare(sql){return {bind(...params){return {sql,params,async first(){return complete?{revision:Number(row.revision)}:null;}};}};},async batch(list){statements.push(...list);complete=true;}};
if(!process.argv.includes('--jobs-only'))await new CloudGraph(db,expectedOwner+':'+p.workspaceId,Number(row.revision)).sync(row);
await ensureJobs(db,expectedOwner+':'+p.workspaceId,p.companies);
const lines=['CREATE TABLE IF NOT EXISTS seed_parts(id TEXT,part INTEGER,body TEXT,PRIMARY KEY(id,part));'];let serial=0;
for(const {sql,params} of statements){
  const values=params.map(value=>{
    if(typeof value!=='string'||value.length<20000)return literal(value);
    const key='seed-'+(++serial);lines.push('DELETE FROM seed_parts WHERE id='+literal(key)+';');
    for(let i=0,part=0;i<value.length;i+=16000,part++)lines.push('INSERT INTO seed_parts VALUES('+[key,part,value.slice(i,i+16000)].map(literal).join(',')+');');
    return '(SELECT group_concat(body,\'\') FROM (SELECT body FROM seed_parts WHERE id='+literal(key)+' ORDER BY part))';
  });let i=0;lines.push(sql.replaceAll('?',()=>values[i++])+';');
}
lines.push('DELETE FROM seed_parts;');await writeFile(output,lines.join('\n'));console.log('Exported '+statements.length+' scoped statements for '+p.companies.length+' companies.');
