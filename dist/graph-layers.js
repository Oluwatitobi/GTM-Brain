'use strict';
/* Pure merge logic, shared by the modern entity engine and the original Brain layers app. */
(function(root){
  const clone=x=>JSON.parse(JSON.stringify(x));
  const norm=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
  const snapshot=i=>({name:i.name||'',summary:i.summary||'',details:i.details||'',confidence:i.confidence||'',fields:{...(i.fields||{})},sources:(i.sources||[]).map(s=>({url:s.url,title:s.title||s.url}))});
  const structure=i=>({links:clone(i.links||[]),questions:clone(i.questions||[])});
  function apply(brain,payload,options={}){
    if(!brain.accountOwnerId||payload?.accountOwnerId!==brain.accountOwnerId||!brain.workspaceId||payload.workspaceId!==brain.workspaceId)throw Error('Graph update does not belong to this account and workspace.');
    const c=brain.companies.find(x=>x.id===payload.companyId);if(!c)throw Error('Graph update company is not in this workspace.');
    const keys=options.layerKeys||[],now=options.now||new Date().toISOString(),uid=options.uid||(()=>crypto.randomUUID()),engine=options.engine;
    let changed=0,created=0,updated=0,retired=0;
    const ledger=c.graphLayerSync||{},seen=new Set();
    function save(layer,item,data,action){
      if(engine){return engine.applyEntity(c,layer,data,{...(item?{id:item.id}:{newId:uid()}),origin:'research-graph',now,source:{type:'research-graph',label:'Automatic graph update'}});}
      const before=item?snapshot(item):null;
      if(item)Object.assign(item,clone(data),{updated:now});else{item={id:uid(),active:true,origin:'research-graph',...clone(data),updated:now};if(!c.layers)c.layers={};if(!Array.isArray(c.layers[layer]))c.layers[layer]=[];c.layers[layer].unshift(item);}
      if(!Array.isArray(c.revisions))c.revisions=[];c.revisions.unshift({id:uid(),at:now,layer,entityId:item.id,entityName:item.name,action:action||(!before?'create':'update'),before,after:snapshot(item),source:{type:'research-graph',label:'Automatic graph update'}});c.revisions=c.revisions.slice(0,150);return item;
    }
    for(const entry of Array.isArray(payload.entries)?payload.entries:[]){
      if(typeof entry.key!=='string'||typeof entry.signature!=='string'||!entry.data?.name||!entry.data.sources?.length)continue;
      const previous=ledger[entry.key],layer=previous?.layer||(keys.includes(entry.layer)?entry.layer:entry.fallbackLayer);
      if(!keys.includes(layer))continue;seen.add(entry.key);
      const list=c.layers?.[layer]||[];
      let item=previous?list.find(i=>i.id===previous.itemId):list.find(i=>norm(i.name)===norm(entry.data.name));
      // A previously imported item that was deleted stays deleted, even when the graph still contains its source.
      if(previous&&!item)continue;
      if(previous?.retired&&item.active===false&&!previous.protected&&same(snapshot(item),previous.lastApplied)&&same(structure(item),previous.lastStructure)){
        if(engine)engine.toggleEntity(c,layer,item.id,{now,source:{type:'research-graph',label:'Current source supports this graph item again'}});
        else{item.active=true;item.updated=now;if(!Array.isArray(c.revisions))c.revisions=[];c.revisions.unshift({id:uid(),at:now,layer,entityId:item.id,entityName:item.name,action:'toggle',before:{...snapshot(item),active:false},after:{...snapshot(item),active:true},source:{type:'research-graph',label:'Current source supports this graph item again'}});c.revisions=c.revisions.slice(0,150);}
        previous.retired=false;changed++;updated++;
      }
      if(previous?.signature===entry.signature)continue;
      const generated=clone(entry.data),overrides={...(previous?.overrides||{})};let data=clone(generated),baseDetails=previous?.baseDetails||'',protectedItem=previous?.protected||false;
      if(item){
        const current=snapshot(item),baseline=previous?.lastApplied;
        if(!previous){protectedItem=true;for(const k of ['name','summary','confidence'])if(current[k])overrides[k]=true;baseDetails=current.details;if(baseDetails&&baseDetails!==generated.details)data.details=(baseDetails+'\n\n[Research graph update]\n'+generated.details).slice(0,6000);for(const [k,v]of Object.entries(current.fields))if(v)overrides['fields.'+k]=true;}
        else {for(const k of ['name','summary','details','confidence'])if(!same(current[k],baseline?.[k])){overrides[k]=true;protectedItem=true;}for(const k of new Set([...Object.keys(current.fields),...Object.keys(baseline?.fields||{})]))if(!same(current.fields[k],baseline?.fields?.[k])){overrides['fields.'+k]=true;protectedItem=true;}if(baseDetails&&!overrides.details)data.details=(baseDetails+'\n\n[Research graph update]\n'+generated.details).slice(0,6000);}
        for(const k of ['name','summary','details','confidence'])if(overrides[k])data[k]=current[k];
        data.fields={...current.fields,...generated.fields};for(const token of Object.keys(overrides))if(token.startsWith('fields.')&&overrides[token]){const k=token.slice(7);if(Object.hasOwn(current.fields,k))data.fields[k]=current.fields[k];else delete data.fields[k];}
        if(previous&&!same(structure(item),previous.lastStructure))protectedItem=true;
        if(previous&&!same(current.sources,previous.lastApplied?.sources))protectedItem=true;
        data.sources=previous&&!protectedItem&&same(current.sources,previous.lastApplied?.sources)?generated.sources:[...new Map([...current.sources,...generated.sources].map(s=>[s.url,s])).values()].slice(0,10);
      }
      if(!item||!same(snapshot(item),data)){const existed=!!item;item=save(layer,item,data);changed++;if(existed)updated++;else created++;}
      ledger[entry.key]={itemId:item.id,layer,signature:entry.signature,lastApplied:snapshot(item),lastStructure:structure(item),overrides,baseDetails,protected:protectedItem,claimIds:entry.claimIds||[]};
      c.graphLayerSync=ledger;
    }
    if(payload.complete===true){for(const [key,record]of Object.entries(ledger)){
      if(seen.has(key)||record.protected)continue;const item=c.layers?.[record.layer]?.find(i=>i.id===record.itemId);
      if(!item||item.active===false||item.origin!=='research-graph'||!same(snapshot(item),record.lastApplied)||!same(structure(item),record.lastStructure))continue;
      if(engine)engine.toggleEntity(c,record.layer,item.id,{now,source:{type:'research-graph',label:'Source no longer supports this graph item'}});
      else{const before=snapshot(item);item.active=false;item.updated=now;if(!Array.isArray(c.revisions))c.revisions=[];c.revisions.unshift({id:uid(),at:now,layer:record.layer,entityId:item.id,entityName:item.name,action:'toggle',before:{...before,active:true},after:{...before,active:false},source:{type:'research-graph',label:'Source no longer supports this graph item'}});c.revisions=c.revisions.slice(0,150);}
      changed++;retired++;
      record.retired=true;
    }}
    return {changed,created,updated,retired};
  }
  const api={apply};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.GTMGraphLayers=api;
})(typeof globalThis!=='undefined'?globalThis:this);
