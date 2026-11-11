'use strict';
(() => {
  const $ = id => document.getElementById(id);
  $('checkForm').onsubmit = async event => {
    event.preventDefault();
    const button = $('runCheck'), status = $('checkStatus'), list = $('checks');
    button.disabled = true; list.replaceChildren();
    const client = supabase.createClient(GTM_AUTH_CONFIG.url, GTM_AUTH_CONFIG.key, {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const report = (name, pass) => { const li=document.createElement('li');li.textContent=(pass?'PASS: ':'FAIL: ')+name;list.append(li);if(!pass)throw Error('Isolation check failed. Stop and investigate.'); };
    try {
      status.textContent = 'Signing in to the test account…';
      const email=$('testEmail').value.trim(), password=$('testPassword').value, target=$('targetUser').value.trim();
      const result=await client.auth.signInWithPassword({email,password});
      $('testPassword').value='';
      if(result.error)throw Error('Sign-in failed. Check the credentials in this page.');
      const verified=await client.auth.getUser();
      if(verified.error||!verified.data.user)throw Error('Account verification failed.');
      const me=verified.data.user.id;
      if(me===target)throw Error('Use a different account from the target account.');
      status.textContent='Signed in and verified. Checking isolation…';
      let own=await client.from('gtm_active_brains').select('user_id,payload,revision').eq('user_id',me).maybeSingle();
      if(own.error)throw Error('Could not load the test account’s active workspace.');
      if(!own.data){
        const companyId=crypto.randomUUID();
        const company={id:companyId,name:'My company',website:'',offer:'',icp:'',positioning:'',proof:'',voice:'Clear, direct, helpful. Avoid hype and unsupported claims.',competitors:'',knowledge:[],prospects:[],drafts:[],activity:[]};
        const initial={version:1,accountOwnerId:me,workspaceId:crypto.randomUUID(),selected:companyId,companies:[company]};
        const created=await client.rpc('save_active_gtm_brain',{p_payload:initial,p_expected_revision:0});
        report('Account can create a separate empty active workspace',!created.error&&created.data===1);
        own=await client.from('gtm_active_brains').select('user_id,payload,revision').eq('user_id',me).maybeSingle();
      }
      report('Account can load its own active workspace',!own.error&&own.data?.user_id===me&&own.data.payload.accountOwnerId===me);
      const probeId=crypto.randomUUID();
      const probeKey='__privacyVerification_'+probeId;
      const probe={...own.data.payload,[probeKey]:true};
      const saved=await client.rpc('save_active_gtm_brain',{p_payload:probe,p_expected_revision:own.data.revision});
      report('Account can save synthetic work',!saved.error&&saved.data===own.data.revision+1);
      const reloaded=await client.from('gtm_active_brains').select('user_id,payload,revision').eq('user_id',me).maybeSingle();
      report('Independent API reload returns the saved work',!reloaded.error&&reloaded.data?.payload[probeKey]===true&&reloaded.data.revision===saved.data);
      const cleaned={...reloaded.data.payload};delete cleaned[probeKey];
      const cleanedSave=await client.rpc('save_active_gtm_brain',{p_payload:cleaned,p_expected_revision:reloaded.data.revision});
      report('Synthetic marker is removed without changing historical work',!cleanedSave.error);
      const unfiltered=await client.from('gtm_active_brains').select('user_id');
      report('Unfiltered API query returns only the signed-in account',!unfiltered.error&&unfiltered.data.every(row=>row.user_id===me));
      const read=await client.from('gtm_active_brains').select('user_id,revision').eq('user_id',target);
      report('Other account’s active record cannot be read',!read.error&&read.data.length===0);
      const write=await client.from('gtm_active_brains').update({revision:2147483646}).eq('user_id',target).select('user_id');
      report('Other account’s active record cannot be updated',!write.error&&write.data.length===0);
      const foreign={version:1,accountOwnerId:target,workspaceId:crypto.randomUUID(),companies:[{name:'SYNTHETIC ISOLATION PROBE'}]};
      const insert=await client.from('gtm_active_brains').insert({user_id:target,payload:foreign,revision:1});
      report('Forged insert for another account is denied by RLS',insert.error?.code==='42501');
      const forged=await client.rpc('save_active_gtm_brain',{p_payload:foreign,p_expected_revision:1});
      report('Forged save RPC for another account is denied',forged.error?.code==='42501');
      const oldRead=await client.from('gtm_brains').select('user_id').eq('user_id',target);
      report('Other account’s quarantined record cannot be read',!oldRead.error&&oldRead.data.length===0);
      await client.auth.signOut({scope:'local'});
      const session=await client.auth.getSession();
      report('Test sign-out clears the test session',!session.data.session);
      const signedOut=await client.from('gtm_active_brains').select('user_id').eq('user_id',target);
      report('Signed-out API access is denied',!!signedOut.error);
      status.textContent='All checks passed over the live API. No workspace contents were displayed.';
    } catch(error) {
      status.textContent=error.message||'Verification could not complete.';
    } finally {
      $('testPassword').value='';
      await client.auth.signOut({scope:'local'}).catch(()=>{});
      button.disabled=false;
    }
  };
})();
