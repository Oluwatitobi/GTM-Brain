const TARGETS={product:'offerings',segment:'segments',persona:'personas',use_case:'usecases',pain_point:'usecases',objection:'objections',competitor:'competitors',alternative:'alternatives',proof_point:'proof',customer:'references',funding_round:'triggers',job_posting:'triggers',market_signal:'triggers',buying_trigger:'triggers'};
export function projectLayers(claims){
  const groups=new Map();
  for(const c of claims){const layer=TARGETS[c.kind];if(!layer||!c.label?.trim()||!c.quote?.trim())continue;let source;try{source=new URL(c.source);if(!['http:','https:'].includes(source.protocol))continue;}catch{continue;}
    const key=c.kind+':'+c.node_id;
    if(!groups.has(key))groups.set(key,{key,layer,...(layer==='references'?{fallbackLayer:'proof'}:{}),name:['funding_round','job_posting','market_signal'].includes(c.kind)?'Observed signal: '+c.label:c.label,kind:c.kind,claims:[]});
    groups.get(key).claims.push({...c,source:source.href});
  }
  return [...groups.values()].map(g=>{
    const claims=g.claims.sort((a,b)=>a.id.localeCompare(b.id)),quotes=[...new Set(claims.map(c=>c.quote.trim()))],sources=[...new Map(claims.map(c=>[c.source,{url:c.source,title:'Research graph: '+g.name}])).values()].slice(0,10);
    const caution=g.name.startsWith('Observed signal:')?'Observed company event; buying intent has not been verified.\n\n':'';
    const data={name:g.name.slice(0,160),summary:quotes[0].slice(0,1000),details:(caution+quotes.join('\n\n')).slice(0,5500),confidence:'medium',fields:g.kind==='pain_point'?{problem:quotes[0].slice(0,2000)}:{},sources};
    return {key:g.key,layer:g.layer,...(g.fallbackLayer?{fallbackLayer:g.fallbackLayer}:{}),data,signature:JSON.stringify([data,claims.map(c=>c.id)]),claimIds:claims.map(c=>c.id),checkedAt:claims.map(c=>c.last_checked_at||c.observed_at).filter(Boolean).sort().at(-1)||null};
  });
}
