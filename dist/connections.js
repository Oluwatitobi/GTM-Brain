'use strict';
/* "Connect tools": create and revoke personal access tokens for the read-only MCP server (brain-mcp) and show how to
   connect it. Talks to the signed-in user's own rows through the project's REST API. A newly created token is kept
   only in memory while this panel is open: it is never stored, and it is cleared when the panel closes. */
(function(){
const dialog=document.createElement('dialog');dialog.id='connectDialog';document.body.append(dialog);
const button=document.createElement('button');button.id='connectTools';button.textContent='Connect tools';
(document.getElementById('cloudAccount')||document.querySelector('aside nav')).after(button);

let fresh=null,tokens=[],loading=false,message='';

const clip=(s,n)=>{s=typeof s==='string'?s.trim():'';return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
function serverUrl(){const a=globalThis.GTM_ACCOUNT,base=a&&a.projectUrl();return base?base.replace(/\/+$/,'')+'/functions/v1/brain-mcp':''}

async function api(path,method,body){
  const a=globalThis.GTM_ACCOUNT,token=a&&await a.accessToken(),base=a&&a.projectUrl();
  if(!token||!base)throw new Error('Sign in to manage connected tools.');
  const res=await fetch(base.replace(/\/+$/,'')+'/rest/v1/'+path,{method,headers:{'apikey':(globalThis.GTM_AUTH_CONFIG&&globalThis.GTM_AUTH_CONFIG.key)||'','Authorization':'Bearer '+token,'Content-Type':'application/json','Accept':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  let data=null;try{data=await res.json()}catch{}
  if(!res.ok){
    const m=data&&typeof data.message==='string'?data.message:'';
    if(res.status===401||res.status===403)throw new Error('Your session has expired. Sign in again and retry.');
    if(res.status===404)throw new Error('Connected tools are not set up on the server yet. Apply the latest database migration (see SUPABASE-SETUP.md).');
    throw new Error(clip(m,200)||'Something went wrong. Please try again.');
  }
  return data;
}

async function refresh(){
  loading=true;draw();
  try{tokens=(await api('mcp_tokens?select=id,label,token_prefix,created_at,last_used_at&revoked_at=is.null&order=created_at.desc','GET'))||[];if(!Array.isArray(tokens))tokens=[]}
  catch(e){tokens=[];message=e.message}
  loading=false;draw();
}

function snippets(url,token){
  return [
    ['Claude Code',`claude mcp add --transport http gtm-brain ${url} --header "Authorization: Bearer ${token}"`],
    ['Cursor (.cursor/mcp.json)',JSON.stringify({mcpServers:{'gtm-brain':{url,headers:{Authorization:'Bearer '+token}}}},null,2)],
    ['Any other tool',`Server URL: ${url}\nHeader:     Authorization: Bearer ${token}`]
  ];
}
const fmt=s=>s?new Date(s).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'never';

function draw(){
  const url=serverUrl();
  dialog.innerHTML=`<div class="card-head"><h2>Connect tools</h2><button id="connectClose" aria-label="Close connect tools" data-conn="close">✕</button></div>
<p class="small muted">Let Claude Code, Cursor, Codex or any tool that supports MCP read your GTM Brain: company context, brain layers, notes and prospects. Access is read-only.</p>
${message?`<p class="hint" role="status">${esc(message)}</p>`:''}
<label>Server address</label><div class="row"><input id="connectUrl" readonly value="${esc(url)}"><button data-conn="copy-url">Copy</button></div>
${fresh?`<div class="connect-token"><strong>Your new token</strong><p class="small">Copy it now. For your security it is shown only once and cannot be recovered; if you lose it, revoke it and create another.</p><div class="row"><input id="connectToken" readonly value="${esc(fresh.token)}"><button data-conn="copy-token">Copy</button></div>${snippets(url,fresh.token).map(([t,c])=>`<h3 class="connect-h">${esc(t)}</h3><pre class="connect-pre">${esc(c)}</pre>`).join('')}</div>`:`<form id="connectForm" class="connect-form"><label for="connectLabel">Create an access token</label><div class="row"><input id="connectLabel" maxlength="60" placeholder="What will use it? For example Claude Code" required><button class="primary" type="submit">Create token</button></div></form>`}
<h3 class="connect-h">Your tokens</h3>
${loading?'<p class="small muted">Loading…</p>':tokens.length?tokens.map(t=>`<div class="knowledge-row"><div><h3>${esc(t.label)}</h3><p>${esc(t.token_prefix)}… · created ${esc(fmt(t.created_at))} · last used ${esc(fmt(t.last_used_at))}</p></div><button class="text-button danger" data-conn="revoke" data-id="${esc(t.id)}">Revoke</button></div>`).join(''):'<p class="small muted">No active tokens.</p>'}
<p class="source">A token can read everything in your brain, including prospect contact details. Keep it secret, and revoke any you no longer use. Tools that only offer a sign-in flow, such as the claude.ai and ChatGPT web connectors, are not supported yet.</p>`;
}

function reset(){fresh=null;tokens=[];message='';loading=false;dialog.innerHTML=''}
async function open(){
  const a=globalThis.GTM_ACCOUNT;
  if(!a||!(await a.accessToken()))return toast('Sign in to connect tools.');
  fresh=null;message='';draw();
  if(!dialog.open)dialog.showModal();
  refresh();
}
async function copy(text){try{await navigator.clipboard.writeText(text);toast('Copied')}catch{toast('Copy failed. Select the text and copy it manually.')}}

async function create(label){
  const name=clip(label,60);if(!name)return;
  try{const r=await api('rpc/create_mcp_token','POST',{p_label:name});if(!r||typeof r.token!=='string')throw new Error('Unexpected answer from the server.');fresh={id:r.id,token:r.token};message=''}
  catch(e){message=e.message}
  draw();if(fresh)refresh();
}
async function revoke(id){
  try{await api('rpc/revoke_mcp_token','POST',{p_id:id});message='Token revoked. Tools using it can no longer connect.'}
  catch(e){message=e.message}
  await refresh();
}

button.onclick=open;
dialog.addEventListener('close',reset);
dialog.addEventListener('click',e=>{
  const b=e.target&&e.target.closest&&e.target.closest('[data-conn]');if(!b)return;
  const a=b.dataset.conn;
  if(a==='close')dialog.close();
  else if(a==='copy-url')copy(serverUrl());
  else if(a==='copy-token'&&fresh)copy(fresh.token);
  else if(a==='revoke')revoke(b.dataset.id);
});
dialog.addEventListener('submit',e=>{
  if(!e.target||e.target.id!=='connectForm')return;
  e.preventDefault();
  const input=dialog.querySelector('#connectLabel');create(input&&input.value);
});
/* Never leave a token or another account's list on screen after the page is hidden or restored. */
globalThis.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();reset()});
globalThis.GTMConnections={open,create,revoke,get fresh(){return fresh},get tokens(){return tokens}};
})();
