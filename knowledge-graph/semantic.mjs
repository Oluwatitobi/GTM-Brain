// Provider-neutral: callers supply an embedding function; credentials stay outside SQLite.
const valid = v => Array.isArray(v)&&v.length>0&&v.every(Number.isFinite)&&v.some(x=>x!==0);
export async function indexEmbeddings(graph,model,embed) {
  if(!model) throw Error('Embedding model identity is required');
  const rows=graph.db.prepare('SELECT c.id,c.body FROM chunks c LEFT JOIN embeddings e ON e.chunk_id=c.id WHERE e.model IS NULL OR e.model<>?').all(model);
  let count=0;
  for(let i=0;i<rows.length;i+=16) {
    const batch=rows.slice(i,i+16), vectors=await embed(batch.map(r=>r.body));
    if(vectors.length!==batch.length||!vectors.every(valid)||new Set(vectors.map(v=>v.length)).size!==1) throw Error('Invalid embedding response');
    graph.atomic(()=>batch.forEach((r,j)=>graph.db.prepare('INSERT INTO embeddings VALUES(?,?,?) ON CONFLICT(chunk_id) DO UPDATE SET model=excluded.model,vector=excluded.vector').run(r.id,model,JSON.stringify(vectors[j]))));count+=batch.length;
  }
  return count;
}
export async function semanticSearch(graph,companyId,query,model,embed,limit=60) {
  graph.company(companyId);const [q]=await embed([query]);if(!valid(q)) throw Error('Invalid query embedding');
  const rows=graph.db.prepare(`SELECT c.*,d.title,d.source,d.metadata,e.vector FROM embeddings e JOIN chunks c ON c.id=e.chunk_id JOIN documents d ON d.id=c.document_id
    WHERE d.company_id=? AND e.model=? AND COALESCE(json_extract(d.metadata,'$.kind'),'') NOT IN ('revisions','suggestions','drafts','activity') AND (json_extract(d.metadata,'$.recordNode') IS NULL OR EXISTS(SELECT 1 FROM nodes n JOIN node_versions nv ON nv.node_id=n.id WHERE n.id=json_extract(d.metadata,'$.recordNode') AND n.active=1 AND nv.hash=json_extract(d.metadata,'$.versionHash') AND n.data=nv.data))`).all(companyId,model);
  return rows.map(({vector,...r})=>{const v=JSON.parse(vector);if(v.length!==q.length) throw Error('Embedding dimensions changed; reindex with a new model identity');return {...r,similarity:v.reduce((s,x,i)=>s+x*q[i],0)/(Math.hypot(...v)*Math.hypot(...q))};}).sort((a,b)=>b.similarity-a.similarity).slice(0,limit);
}
