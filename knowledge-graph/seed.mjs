import {Graph} from './store.mjs';
import {backup} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdir,open,unlink} from 'node:fs/promises';
import {join,dirname} from 'node:path';
const source=process.argv[2];if(!source)throw Error('Supply the path to an existing graph database');
const graph=new Graph(source),sha=s=>createHash('sha256').update(s).digest('hex');
try {
  const owner=graph.db.prepare("SELECT value FROM metadata WHERE key='owner'").get()?.value,workspace=graph.db.prepare("SELECT value FROM metadata WHERE key='workspace'").get()?.value;
  if(!owner||!workspace)throw Error('Source database lacks verified owner/workspace metadata');
  const dest=join(process.env.KG_DATA_DIR||'private-data/accounts',sha(owner),sha(workspace)+'.sqlite');
  await mkdir(dirname(dest),{recursive:true});
  // Exclusive reservation refuses accidental overwrites; remove only our own empty file on failure.
  const reserved=await open(dest,'wx');await reserved.close();
  try{await backup(graph.db,dest);}catch(e){await unlink(dest);throw e;}
  console.log('Seeded verified account graph: '+dest);
}finally{graph.close();}
