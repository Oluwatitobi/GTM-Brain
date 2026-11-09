(function(root){
'use strict';
class BrainSync {
  constructor(client,userId,notify){this.client=client;this.userId=userId;this.notify=notify||(()=>{});this.revision=0;this.pending=null;this.inflight=null;this.blocked=false;this.stopped=false;this.generation=0;}
  async read(){const g=this.generation;const {data,error}=await this.client.from('gtm_brains').select('user_id,payload,revision,updated_at').eq('user_id',this.userId).maybeSingle();if(error)throw error;if(this.stopped||g!==this.generation)throw Error('Session changed');if(data&&data.user_id!==this.userId)throw Error('Workspace ownership mismatch. No data was loaded.');if(data&&data.payload?.accountOwnerId!==this.userId)throw Error('This workspace needs an ownership review. Its contents are hidden and have not been changed.');this.revision=data?Number(data.revision):0;return data;}
  enqueue(payload){if(this.stopped)return Promise.resolve();if(payload?.accountOwnerId!==this.userId)throw Error('Workspace ownership mismatch. No data was saved.');this.pending=JSON.parse(JSON.stringify(payload));if(this.blocked){this.notify('conflict');return Promise.resolve();}return this.flush();}
  flush(){if(this.inflight)return this.inflight;if(this.stopped||!this.pending||this.blocked)return Promise.resolve();this.inflight=this.drain().finally(()=>{this.inflight=null;});return this.inflight;}
  async drain(){while(this.pending&&!this.stopped&&!this.blocked){const snapshot=this.pending;this.pending=null;this.notify('saving');try{const {data,error}=await this.client.rpc('save_gtm_brain',{p_payload:snapshot,p_expected_revision:this.revision});if(this.stopped)return;if(error)throw error;if(!Number.isSafeInteger(Number(data))||Number(data)<=this.revision)throw Error('Invalid cloud revision');this.revision=Number(data);this.notify('saved',snapshot);}catch(error){if(this.stopped)return;this.pending=this.pending||snapshot;if(error.code==='40001'){this.blocked=true;this.notify('conflict',error);}else this.notify('error',error);return;}}}
  stop(){this.stopped=true;this.generation++;this.pending=null;}
}
if(typeof module!=='undefined'&&module.exports)module.exports=BrainSync;else root.BrainSync=BrainSync;
})(typeof globalThis!=='undefined'?globalThis:this);
