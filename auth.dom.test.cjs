const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const {browserTests, mockClient} = require('./auth.browser.cjs');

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
