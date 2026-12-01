// Uses the signed-in user's JWT and RLS; never requires a service-role key.
export async function syncSupabase(graph,{url,key,token,owner},fetcher=fetch) {
  const base=new URL(url);if(base.protocol!=='https:') throw Error('Supabase URL must use HTTPS');
  const headers={apikey:key,Authorization:'Bearer '+token};
  const identity=await fetcher(new URL('/auth/v1/user',base),{headers,signal:AbortSignal.timeout(30000)});
  if(!identity.ok) throw Error('Supabase session expired or invalid');
  const user=await identity.json();if(!owner||user.id!==owner) throw Error('Supabase account does not match configured owner');
  const endpoint=new URL('/rest/v1/gtm_active_brains',base);endpoint.search=new URLSearchParams({select:'user_id,payload,revision,updated_at',user_id:'eq.'+owner});
  const response=await fetcher(endpoint,{headers,signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw Error('Supabase read failed: '+response.status);
  const rows=await response.json();if(rows.length!==1||rows[0].user_id!==owner) throw Error('No verified active workspace for this account');
  return graph.importWorkspace(rows[0],owner);
}
