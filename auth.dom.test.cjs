const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const {browserTests, mockClient} = require('./auth.browser.cjs');

test('saved company knowledge appears once in the library, updates and survives reload without crossing companies', t => {
  const html = fs.readFileSync('dist/index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '').replace('id="accountGate"', 'id="unusedGate"');
  const make = saved => {
    const dom = new JSDOM(html, {url: 'https://app.example/', runScripts: 'outside-only'});
    t.after(() => dom.window.close());
    const w=dom.window;
    w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
    if(saved)w.localStorage.setItem('context-gtm-brain-v1',saved);
    w.eval(fs.readFileSync('dist/app.js','utf8'));
    return w;
  };
  const w=make(),d=w.document;
  d.querySelector('[data-view="knowledge"]').click();
  d.querySelector('#name').value='Test company';
  d.querySelector('#offer').value='Product <safe> & services';
  d.querySelector('#icp').value='Small software teams';
  d.querySelector('#knowledgeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(d.querySelector('#companyKnowledgeEntry').textContent,/Product <safe> & services/);
  assert.match(d.querySelector('#companyKnowledgeEntry').textContent,/Small software teams/);
  assert.equal(d.querySelector('#companyKnowledgeEntry safe'),null);
  d.querySelector('#offer').value='Updated product';
  d.querySelector('#knowledgeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(d.querySelectorAll('#companyKnowledgeEntry').length,1);
  assert.match(d.querySelector('#companyKnowledgeEntry').textContent,/Updated product/);
  assert.doesNotMatch(d.querySelector('#companyKnowledgeEntry').textContent,/Product <safe>/);
  const saved=w.localStorage.getItem('context-gtm-brain-v1');
  assert.equal(JSON.parse(saved).companies[0].knowledge.length,0,'saving fields must not duplicate them as notes');
  const reload=make(saved);
  reload.document.querySelector('[data-view="knowledge"]').click();
  assert.match(reload.document.querySelector('#companyKnowledgeEntry').textContent,/Updated product/);
  d.querySelector('#newCompany').click();
  d.querySelector('#modalForm [name="name"]').value='Other company';
  d.querySelector('#modalForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(d.querySelector('#companyKnowledgeEntry'),null);
  assert.doesNotMatch(d.querySelector('#content').textContent,/Updated product/);
});

test('layer form feeds the context form and a draft through normal tab clicks', t => {
  const html = fs.readFileSync('dist/index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '').replace('id="accountGate"', 'id="unusedGate"');
  const dom = new JSDOM(html, {url: 'https://app.example/', runScripts: 'outside-only'});
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.eval(fs.readFileSync('dist/app.js', 'utf8')+'\n'+fs.readFileSync('dist/entities.js', 'utf8')+'\n'+fs.readFileSync('dist/layers.js', 'utf8'));
  const submit = () => d.getElementById('modalForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  d.querySelector('[data-view="layers"]').click();
  d.querySelector('[data-action="layer-add"]').click();
  d.querySelector('#modalForm [name="name"]').value='Analytics platform';
  d.querySelector('#modalForm [name="summary"]').value='Understand product usage';
  submit();
  d.querySelector('[data-view="knowledge"]').click();
  assert.match(d.querySelector('#offer').value,/Analytics platform/);
  assert.match(d.querySelector('#offer').value,/Understand product usage/);
  d.querySelector('[data-view="prospects"]').click();
  d.querySelector('[data-action="add-prospect"]').click();
  d.querySelector('#modalForm [name="name"]').value='Target company';
  d.querySelector('#modalForm [name="notes"]').value='Target company sells inventory software and recently added an onboarding team to help merchants set up their first catalog.';
  submit();
  d.querySelector('[data-view="emails"]').click();
  assert.equal(d.querySelector('#editor').hidden,false);
  assert.match(d.querySelector('#body').value,/Analytics platform/);
  assert.match(d.querySelector('#body').value,/Target company/);
  const words = d.querySelector('#body').value.trim().split(/\s+/).length;
  assert.ok(words >= 40 && words <= 80);
  assert.doesNotMatch(d.querySelector('#body').value,/From the context I have:/);
});

test('company names can be created, renamed independently, and restored after reload', t => {
  const html = fs.readFileSync('dist/index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '').replace('id="accountGate"', 'id="unusedGate"');
  const dom = new JSDOM(html, {url: 'https://app.example/', runScripts: 'outside-only'});
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.eval(fs.readFileSync('dist/app.js', 'utf8'));
  const submit = name => {
    d.querySelector('#modalForm [name="name"]').value = name;
    d.getElementById('modalForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  };
  d.getElementById('newCompany').click(); submit('First company');
  d.getElementById('newCompany').click(); submit('Second company');
  const selected = d.getElementById('companySelect');
  const firstId = selected.options[1].value, secondId = selected.value;
  d.getElementById('renameCompany').click(); submit('  Second renamed <safe>  ');
  assert.equal(selected.selectedOptions[0].textContent, 'Second renamed <safe>');
  assert.equal(d.querySelector('#companySelect safe'), null);
  selected.value = firstId; selected.dispatchEvent(new w.Event('change'));
  assert.equal(selected.selectedOptions[0].textContent, 'First company');
  d.getElementById('renameCompany').click(); submit('   ');
  assert.ok(d.getElementById('modal').hasAttribute('open'));
  assert.equal(selected.selectedOptions[0].textContent, 'First company');
  d.getElementById('cancelModal').click();
  d.getElementById('renameCompany').click();
  selected.value = secondId; selected.dispatchEvent(new w.Event('change'));
  submit('Wrong company');
  assert.equal(selected.selectedOptions[0].textContent, 'Second renamed <safe>');
  const saved = w.localStorage.getItem('context-gtm-brain-v1');
  const reload = new JSDOM(html, {url: 'https://app.example/', runScripts: 'outside-only'});
  t.after(() => reload.window.close());
  reload.window.localStorage.setItem('context-gtm-brain-v1', saved);
  reload.window.eval(fs.readFileSync('dist/app.js', 'utf8'));
  assert.equal(reload.window.document.getElementById('companySelect').selectedOptions[0].textContent, 'Second renamed <safe>');
});

test('account startup never reads or overwrites unowned browser storage', t => {
  const html = fs.readFileSync('dist/index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '');
  const dom = new JSDOM(html, {url: 'https://app.example/', runScripts: 'outside-only'});
  t.after(() => dom.window.close());
  const w = dom.window, key = 'context-gtm-brain-v1';
  w.GTM_AUTH_CONFIG = {url: 'https://test.supabase.co', key: 'sb_publishable_test'};
  w.localStorage.setItem(key, 'legacy backup must remain untouched');
  let sharedReads = 0;
  const get = w.Storage.prototype.getItem;
  w.Storage.prototype.getItem = function (name) { if (name === key) sharedReads++; return get.call(this, name); };
  w.eval(fs.readFileSync('dist/app.js', 'utf8'));
  assert.equal(sharedReads, 0);
  assert.equal(get.call(w.localStorage, key), 'legacy backup must remain untouched');
});

test('account screens and session isolation', async t => {
  const html = fs.readFileSync('dist/index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '');
  let dom;
  t.after(() => dom?.window.close());
  const results = await browserTests(async options => {
    dom?.window.close();
    dom = new JSDOM(html, {url: 'https://app.example/', runScripts: 'outside-only', pretendToBeVisual: true});
    const w = dom.window;
    w.GTM_AUTH_CONFIG = options.config;
    // jsdom does not implement the native dialog methods used by the app.
    w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    w.testOptions = options;
    w.eval(fs.readFileSync('dist/app.js', 'utf8') + '\n(' + mockClient.toString() + ')();\n' +
      fs.readFileSync('dist/cloud-sync.js', 'utf8') + '\n' + fs.readFileSync('dist/cloud-account.js', 'utf8'));
    return {w, d: w.document, api: w.testApi};
  }, 'https://app.example');
  for (const result of results) await t.test(result.name, () => assert.ok(result.pass, result.error));
});
