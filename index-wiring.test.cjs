// index.html is rewritten by more than one workflow (hosting publishes, design refreshes). This test fails loudly if a
// script the app needs silently drops out of it, which already happened once and hid the Connect tools button.
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
const html=fs.readFileSync('dist/index.html','utf8');
const assets=[...html.matchAll(/<(?:script src|link rel="stylesheet" href)="([^"]+)"/g)].map(m=>m[1]);
const scripts=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
const file=a=>a.split('?')[0];
const order=name=>scripts.findIndex(s=>file(s)===name);

test('every local script and stylesheet exists and carries a ?v= cache tag',()=>{
  for(const a of assets){
    if(/^https?:/.test(a))continue;
    assert.ok(fs.existsSync('dist/'+file(a)),a+' is referenced but missing from dist/');
    if(!file(a).startsWith('vendor/'))assert.match(a,/\?v=[\w.-]+$/,a+' needs a ?v= cache tag so republishing is not served from stale caches');
  }
});

test('every script the app needs is loaded, exactly once',()=>{
  for(const name of ['auth-config.js','app.js','entities.js','layers.js','suggestions.js','agents.js','motions.js','transcripts.js','export.js','guidance.js','prospect-import.js','research.js','cloud-sync.js','cloud-account.js','connections.js']){
    assert.equal(scripts.filter(s=>file(s)===name).length,1,name+' must be loaded exactly once by dist/index.html');
  }
  assert.ok(scripts.some(s=>file(s).startsWith('vendor/supabase')),'the Supabase SDK must be loaded');
});

test('scripts load in an order that works',()=>{
  const before=(a,b)=>assert.ok(order(a)>=0&&order(b)>=0&&order(a)<order(b),a+' must load before '+b);
  before('auth-config.js','app.js');
  before('app.js','entities.js');     // entities.js uses LAYER_KEYS and helpers from app.js
  before('entities.js','layers.js');  // layers.js reads ENTITY_SPECS and Entities
  before('entities.js','research.js');
  before('layers.js','suggestions.js'); // suggestions.js adds tabs to the layers page
  before('layers.js','agents.js');      // agents.js adds a tab to the layers page
  before('layers.js','motions.js');     // motions.js adds a tab to the layers page
  before('agents.js','motions.js');     // motions.js calls AgentsUI
  before('layers.js','transcripts.js'); // transcripts.js adds a tab to the layers page
  before('agents.js','transcripts.js'); // transcripts.js calls AgentsUI
  before('entities.js','transcripts.js');
  before('layers.js','export.js');      // export.js adds a tab to the layers page
  before('motions.js','export.js');     // export.js reads motions' status
  before('app.js','layers.js');       // layers.js uses globals defined by app.js
  before('layers.js','research.js');  // the research panel is shown inside the layers page
  before('app.js','cloud-account.js');
  before('cloud-sync.js','cloud-account.js');
  before('cloud-account.js','connections.js'); // connections.js puts its button after the Account button cloud-account.js creates
  const sdk=scripts.findIndex(s=>file(s).startsWith('vendor/supabase'));
  assert.ok(sdk>=0&&sdk<order('cloud-sync.js'),'the Supabase SDK must load before cloud-sync.js and cloud-account.js');
});

test('the Connect tools styles are shipped in style.css',()=>{
  const css=fs.readFileSync('dist/style.css','utf8');
  for(const sel of ['#connectTools','.connect-token','.connect-pre'])assert.ok(css.includes(sel),sel+' missing from style.css');
});
