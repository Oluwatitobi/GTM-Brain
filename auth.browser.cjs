// DOM regression tests in the installed Chrome, without downloading test tools.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const {spawn} = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

function browserTests(createFixture, origin = location.origin) {
  const results = [];
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); };
  const config = {url: 'https://test.supabase.co', key: 'sb_publishable_test'};
  let frame;
  async function fixture(options = {}) {
    if (createFixture) { const f = await createFixture({config, ...options}); await settle(); return f; }
    frame?.remove(); frame = document.createElement('iframe'); document.body.append(frame);
    const loaded = new Promise(resolve => frame.onload = resolve);
    frame.src = '/?fixture=' + encodeURIComponent(JSON.stringify({config, ...options}));
    await loaded; await settle();
    return {w: frame.contentWindow, d: frame.contentDocument, api: frame.contentWindow.testApi};
  }
  async function run(name, fn) {
    try { await fn(); results.push({name, pass: true}); }
    catch (e) { results.push({name, pass: false, error: e.stack || e.message}); }
  }
  const click = (d, id) => { const el = d.getElementById(id); check(el, 'Missing control: ' + id); el.click(); };
  const submit = (w, d, id) => d.getElementById(id).dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  return (async () => {
    await run('signed-out gate hides legacy workspace and configuration fields', async () => {
      const {w, d} = await fixture({legacy: true});
      check(d.body.classList.contains('auth-locked'), 'Workspace was exposed');
      check(d.getElementById('cloudAuthForm'), 'Sign-in form absent');
      check(!d.getElementById('supabaseUrl'), 'Visitor connection form remains');
      check(!d.querySelector('main').textContent.includes('Legacy private company'), 'Legacy data retained in rendered workspace');
      check(!d.getElementById('googleSignIn'), 'Unconfigured Google button visible');
      check(w.localStorage.getItem('context-gtm-brain-v1').includes('Legacy private company'), 'Legacy data was deleted');
    });
    await run('missing configuration and secret keys fail closed', async () => {
      for (const value of [null, {...config, key: 'sb_secret_never'}, {...config, key: 'eyJheader.' + btoa(JSON.stringify({role: 'service_role'})) + '.signature'}]) {
        const {d, api} = await fixture({config: value});
        check(d.body.classList.contains('auth-locked'), 'Configuration failure exposed workspace');
        check(!d.getElementById('cloudAuthForm'), 'Invalid config accepted');
        check(api.creates === 0, 'Client created with invalid config');
      }
    });
    await run('legacy configuration is retained and central configuration takes precedence', async () => {
      let f = await fixture({config: null, savedConfig: config});
      check(f.d.getElementById('cloudAuthForm'), 'Legacy connection lost');
      f = await fixture({savedConfig: {url: 'https://old.supabase.co', key: 'sb_publishable_old'}});
      check(f.api.url === config.url, 'Central config ignored');
    });
    await run('sign-up confirmation, auth errors, reset redirect and OAuth redirect', async () => {
      const {w, d, api} = await fixture({config: {...config, googleEnabled: true}});
      click(d, 'switchAuth'); d.getElementById('cloudEmail').value = 'person@example.com'; d.getElementById('cloudPassword').value = 'longpassword';
      submit(w, d, 'cloudAuthForm'); await settle();
      check(d.getElementById('accountGate').textContent.includes('confirm your account'), 'Confirmation message missing');
      check(api.signup.options.emailRedirectTo === origin + '/', 'Confirmation redirect incorrect');
      click(d, 'switchAuth'); api.authError = 'Invalid credentials <script>';
      d.getElementById('cloudEmail').value = 'person@example.com'; d.getElementById('cloudPassword').value = 'longpassword';
      submit(w, d, 'cloudAuthForm'); await settle();
      check(d.getElementById('accountGate').textContent.includes(api.authError), 'Auth error missing');
      check(!d.querySelector('#accountGate script'), 'Error injected markup');
      api.authError = null; click(d, 'forgotPassword'); d.getElementById('cloudEmail').value = 'person@example.com';
      submit(w, d, 'cloudAuthForm'); await settle();
      check(api.reset.options.redirectTo === origin + '/?flow=recovery', 'Recovery redirect incorrect');
      click(d, 'switchAuth'); click(d, 'googleSignIn'); await settle();
      check(api.oauth.provider === 'google' && api.oauth.options.redirectTo === origin + '/', 'OAuth redirect incorrect');
    });
    await run('new accounts cannot import another account’s unowned browser workspace', async () => {
      const {d, api, w} = await fixture({legacy: true, session: {user: {id: 'new-user', email: 'new@example.com'}}});
      check(!d.querySelector('main').textContent.includes('Legacy private company'), 'Automatic legacy import');
      check(api.writes.length === 0, 'New account wrote legacy data');
      check(!d.getElementById('uploadLocal'), 'Unowned browser import was offered');
      click(d, 'startEmpty'); await settle();
      check(api.writes[0].p_payload.companies[0].name === 'My company', 'New account received legacy data');
      check(w.localStorage.getItem('context-gtm-brain-v1').includes('Legacy private company'), 'Legacy recovery data was deleted');
    });
    await run('quarantined rows stay locked when RLS hides their payload', async () => {
      const {d, api} = await fixture({quarantined: true, session: {user: {id: 'a'}}});
      check(d.body.classList.contains('auth-locked'), 'Quarantined workspace was opened');
      check(d.getElementById('accountGate').textContent.includes('ownership review'), 'Review status was lost');
      check(!d.getElementById('startEmpty'), 'Quarantined row was treated as new');
      check(api.writes.length === 0, 'Quarantined row was overwritten');
    });
    await run('quarantined accounts can explicitly create a separate empty workspace', async () => {
      const {d, api} = await fixture({quarantined: true, legacy:true, session:{user:{id:'a'}}});
      check(d.getElementById('createFreshWorkspace'), 'Fresh workspace action missing');
      click(d,'createFreshWorkspace'); await settle();
      check(!d.body.classList.contains('auth-locked'), 'Fresh workspace did not load');
      check(api.writes.length===1, 'Expected exactly one creation');
      const saved=api.writes[0].p_payload;
      check(saved.accountOwnerId==='a' && saved.workspaceId, 'Fresh identity missing');
      check(saved.companies.length===1 && saved.companies[0].name==='My company', 'Workspace not empty');
      check(!JSON.stringify(saved).includes('Legacy private company'), 'Legacy content imported');
      check(api.reads.at(-1).id==='a', 'Reload used a different account');
    });
    await run('failed fresh creation stays locked and preserves the review action', async () => {
      const {d, api} = await fixture({quarantined:true,failFreshCreate:true,session:{user:{id:'a'}}});
      click(d,'createFreshWorkspace'); await settle();
      check(d.body.classList.contains('auth-locked'), 'Failed creation unlocked');
      check(d.getElementById('createFreshWorkspace'), 'Cannot retry failed creation');
      check(Object.keys(api.activeByUser).length===0, 'Failed creation changed storage');
    });
    await run('Start new workspace never imports legacy data', async () => {
      const {d, api} = await fixture({legacy: true, session: {user: {id: 'new-user'}}});
      click(d, 'startEmpty'); await settle();
      check(api.writes[0].p_payload.companies[0].name === 'My company', 'New workspace contains old data');
    });
    await run('duplicate auth events do not reload; switching users ignores stale reads', async () => {
      const {d, api} = await fixture({deferReads: true});
      api.emit('SIGNED_IN', {user: {id: 'a'}}); await settle();
      api.emit('SIGNED_IN', {user: {id: 'a'}}); await settle();
      check(api.reads.length === 1, 'Duplicate session loaded twice');
      api.emit('SIGNED_IN', {user: {id: 'b'}}); await settle();
      api.resolveRead('b', 'B private workspace'); await settle();
      api.resolveRead('a', 'A private workspace'); await settle();
      check(d.querySelector('main').textContent.includes('B private workspace'), 'New user workspace lost');
      check(!d.querySelector('main').textContent.includes('A private workspace'), 'Stale account leaked');
      api.emit('SIGNED_OUT', null); await settle();
      check(d.body.classList.contains('auth-locked'), 'Signout did not lock');
      check(!d.querySelector('main').textContent.includes('B private workspace'), 'Signout retained private DOM');
    });
    await run('dirty caches remain isolated per user and revision conflicts pause saves', async () => {
      const {d, api} = await fixture({dirtyUser: 'a', session: {user: {id: 'a'}}, existing: 'Cloud workspace'});
      check(d.querySelector('main').textContent.includes('Unsynced A'), 'Pending cache lost');
      check(d.getElementById('cloudBackup'), 'Conflict recovery absent');
      check(api.writes.length === 0, 'Conflict overwrote server');
      api.emit('SIGNED_IN', {user: {id: 'b'}}); await settle();
      check(!d.querySelector('main').textContent.includes('Unsynced A'), 'Other account cache leaked');
    });
    await run('password recovery gates the workspace, validates confirmation and updates password', async () => {
      const {w, d, api} = await fixture();
      api.emit('PASSWORD_RECOVERY', {user: {id: 'recover-user'}}); await settle();
      check(d.body.classList.contains('auth-locked'), 'Recovery exposed workspace');
      d.getElementById('newPassword').value = 'newpassword'; d.getElementById('confirmPassword').value = 'different';
      submit(w, d, 'passwordForm'); await settle();
      check(!api.password, 'Mismatched password accepted');
      d.getElementById('newPassword').value = 'newpassword'; d.getElementById('confirmPassword').value = 'newpassword';
      submit(w, d, 'passwordForm'); await settle();
      check(api.password === 'newpassword', 'Password not updated');
      check(d.getElementById('startEmpty'), 'Workspace did not load after reset');
    });
    await run('expired callback reports an error and removes sensitive callback parameters', async () => {
      const {d, w} = await fixture({callbackError: true});
      check(d.getElementById('accountGate').textContent.includes('invalid or expired'), 'Expired callback not explained');
      check(!w.location.hash && !w.location.search, 'Callback parameters remain');
    });
    await run('account switches discard pending imports and clear open editor callbacks', async () => {
      const {w, d, api} = await fixture({session: {user: {id: 'a'}}, existing: 'A private workspace'});
      const input = d.getElementById('restoreFile');
      let resolveText;
      Object.defineProperty(input, 'files', {value: [{size: 10, text: () => new Promise(resolve => resolveText = resolve)}]});
      input.dispatchEvent(new w.Event('change'));
      api.emit('SIGNED_IN', {user: {id: 'b'}}); await settle();
      resolveText(JSON.stringify(api.brain('Imported private A'))); await settle();
      check(!d.getElementById('modal').open, 'Stale import reopened an editor');
      check(!d.getElementById('modalContent').textContent, 'Previous account editor remained');
      check(!d.getElementById('modalForm').onsubmit, 'Previous account save callback remained');
      check(!d.getElementById('toast').textContent.includes('compatible'), 'Stale import was processed');
      check(!d.querySelector('main').textContent.includes('Imported private A'), 'Stale import leaked');
    });
    await run('sign out and sign in with another email loads only that account’s workspace', async () => {
      const {w, d, api} = await fixture({legacy: true, session: {user: {id: 'a', email: 'a@example.com'}}, existingByUser: {a: 'A private company', b: 'B private company'}});
      check(d.querySelector('main').textContent.includes('A private company'), 'Account A did not load');
      click(d, 'cloudAccount'); click(d, 'cloudSignout'); await settle();
      check(!d.querySelector('main').textContent.includes('A private company'), 'Signout left account A in the page');
      api.signinSession = {user: {id: 'b', email: 'b@example.com'}};
      d.getElementById('cloudEmail').value = 'b@example.com'; d.getElementById('cloudPassword').value = 'password-b';
      submit(w, d, 'cloudAuthForm'); await settle();
      check(d.querySelector('main').textContent.includes('B private company'), 'Account B did not load');
      check(!d.querySelector('main').textContent.includes('A private company'), 'Account A leaked into account B');
      check(d.getElementById('accountIdentity').textContent.includes('b@example.com'), 'Active account email is not visible');
      check(api.reads.at(-1).authorization === 'Bearer token-b', 'Account B data request used another account token');
    });
    await run('new account writes and token refresh remain bound to their account', async () => {
      const {d, api} = await fixture({session: {user: {id: 'a'}}});
      click(d, 'startEmpty'); await settle();
      check(api.writes.at(-1).authorization === 'Bearer token-a', 'Account A write did not pin its token');
      api.emit('SIGNED_IN', {user: {id: 'b'}}); await settle();
      click(d, 'startEmpty'); await settle();
      check(api.writes.at(-1).authorization === 'Bearer token-b', 'Account B write used account A token');
      api.emit('TOKEN_REFRESHED', {user: {id: 'b'}, access_token: 'refreshed-b'}); await settle();
      click(d, 'retrySync'); await settle();
      check(api.writes.at(-1).authorization === 'Bearer refreshed-b', 'Refreshed token was not applied');
    });
    await run('unverified sessions never read workspace records', async () => {
      for (const options of [{verificationError: true}, {verifiedId: 'other-user'}]) {
        const {d, api} = await fixture({...options, session: {user: {id: 'a'}}, existing: 'Private content'});
        check(d.body.classList.contains('auth-locked'), 'Unverified session unlocked');
        check(api.reads.length === 0, 'Unverified identity read data');
        check(!d.querySelector('main').textContent.includes('Private content'), 'Unverified identity rendered content');
      }
    });
    await run('legacy and wrong-owner cloud payloads are hidden without being changed', async () => {
      for (const payloadOwner of [null, 'b']) {
        const {d, api} = await fixture({session: {user: {id: 'a'}}, existing: 'Unreviewed private content', payloadOwner});
        check(d.body.classList.contains('auth-locked'), 'Unreviewed content unlocked');
        check(d.getElementById('accountGate').textContent.includes('ownership review'), 'Missing review explanation');
        check(!d.querySelector('main').textContent.includes('Unreviewed private content'), 'Unreviewed payload rendered');
        check(api.writes.length === 0, 'Unreviewed record overwritten');
        check(!d.getElementById('startEmpty'), 'Offered to overwrite an unreviewed record');
      }
    });
    await run('unowned and wrong-owner dirty caches cannot override verified cloud data', async () => {
      for (const cacheOwner of [null, 'b']) {
        const {d, api} = await fixture({session: {user: {id: 'a'}}, dirtyUser: 'a', cacheOwner, existing: 'Verified A company'});
        check(d.querySelector('main').textContent.includes('Verified A company'), 'Verified cloud data lost');
        check(!d.querySelector('main').textContent.includes('Unsynced A'), 'Untrusted cache rendered');
        check(api.writes.length === 0, 'Untrusted cache uploaded');
      }
    });
    await run('leaving a page clears its private content before browser history can restore it', async () => {
      const {w, d} = await fixture({session: {user: {id: 'a'}}, existing: 'Private A company'});
      w.dispatchEvent(new w.Event('pagehide'));
      check(d.body.classList.contains('auth-locked'), 'History page remained unlocked');
      check(!d.querySelector('main').textContent.includes('Private A company'), 'Private content retained for history');
    });
    await run('foreign and unmarked backups cannot replace the current account workspace', async () => {
      for (const owner of [null, 'b', 'a']) {
        const {w, d, api} = await fixture({session: {user: {id: 'a'}}, existing: 'Verified A company'});
        const input = d.getElementById('restoreFile');
        Object.defineProperty(input, 'files', {value: [{size: 10, text: async () => JSON.stringify({...api.brain('Foreign backup'), accountOwnerId: owner, workspaceId:'older-generation'})}]});
        await input.onchange({target: input});
        check(!d.getElementById('modal').open, 'Foreign backup confirmation opened');
        check(!d.querySelector('main').textContent.includes('Foreign backup'), 'Foreign backup displayed');
        check(api.writes.length === 0, 'Foreign backup uploaded');
      }
    });
    frame?.remove();
    if (createFixture) return results;
    document.body.innerHTML = '<pre id="result"></pre>';
    document.getElementById('result').textContent = btoa(unescape(encodeURIComponent(JSON.stringify(results))));
  })();
}

function mockClient() {
  const options = window.testOptions;
  const brain = name => { const c = company(name); return {version: 1, selected: c.id, companies: [c]}; };
  localStorage.clear();
  if (options.legacy) localStorage.setItem(KEY, JSON.stringify(brain('Legacy private company')));
  if (options.savedConfig) localStorage.setItem('context-supabase-config-v1', JSON.stringify(options.savedConfig));
  if (options.dirtyUser) localStorage.setItem('context-supabase-active-v3:https://test.supabase.co:' + options.dirtyUser + ':workspace-' + options.dirtyUser, JSON.stringify({data: {...brain('Unsynced A'), workspaceId: 'workspace-' + options.dirtyUser, accountOwnerId: 'cacheOwner' in options ? options.cacheOwner : options.dirtyUser}, userId: 'cacheOwner' in options ? options.cacheOwner : options.dirtyUser, projectUrl: 'https://test.supabase.co', revision: 1, dirty: true}));
  window.GTM_AUTH_CONFIG = options.config;
  if (options.callbackError) history.replaceState(null, '', '/?error_description=expired#access_token=expired');
  window.confirm = () => true;
  const api = window.testApi = {creates: 0, writes: [], reads: [], activeByUser: {}};
  api.brain = brain;
  let listener;
  const pending = new Map();
  const withToken = session => session ? {...session, access_token: session.access_token || 'token-' + session.user.id} : null;
  api.emit = (event, session) => listener(event, withToken(session));
  api.resolveRead = (id, name) => pending.get(id)({data: {user_id: id, payload: {...brain(name), workspaceId: 'workspace-' + id, accountOwnerId: id}, revision: 2}});
  window.supabase = {createClient(url, key, opts) {
    api.creates++; api.url = url; api.opts = opts;
    const authorization = opts?.global?.headers?.Authorization;
    return {
      auth: {
        onAuthStateChange(fn) { listener = fn; return {data: {subscription: {unsubscribe() {}}}}; },
        async getSession() { return {data: {session: withToken(options.session)}}; },
        async getUser(token) { api.verifiedToken = token; if (options.verificationError) return {data: {}, error: {message: 'Invalid token'}}; const id = options.verifiedId || token.replace(/^token-/, ''); return {data: {user: {id, email: id + '@example.com'}}}; },
        async signUp(args) { api.signup = args; return {data: {}, error: api.authError ? {message: api.authError} : null}; },
        async signInWithPassword(args) { api.signin = args; if (api.authError) return {data: {}, error: {message: api.authError}}; const session = withToken(api.signinSession); if (session) listener('SIGNED_IN', session); return {data: {session}}; },
        async resetPasswordForEmail(email, options) { api.reset = {email, options}; return {}; },
        async signInWithOAuth(args) { api.oauth = args; return {}; },
        async updateUser(args) { api.password = args.password; return {}; },
        async signOut() { listener('SIGNED_OUT', null); return {}; }
      },
      from() { return {select() { return {eq(field, id) { return {maybeSingle() {
        api.reads.push({field, id, authorization});
        if (options.deferReads) return new Promise(resolve => pending.set(id, resolve));
        if(api.activeByUser[id])return Promise.resolve({data:api.activeByUser[id]});
        const name = options.existingByUser?.[id] || options.existing;
        return Promise.resolve({data: name ? {user_id: id, payload: {...brain(name), workspaceId: 'workspace-' + id, accountOwnerId: 'payloadOwner' in options ? options.payloadOwner : id}, revision: 2} : null});
      }}; } }; }}; },
      async rpc(name, args) { if(name==='get_active_gtm_brain_state')return {data:options.quarantined ? 'ownership_review' : 'empty'}; api.writes.push({...args, authorization}); if(!options.failFreshCreate)api.activeByUser[args.p_payload.accountOwnerId]={user_id:args.p_payload.accountOwnerId,payload:JSON.parse(JSON.stringify(args.p_payload)),revision:args.p_expected_revision+1}; return options.failFreshCreate?{error:{message:'Offline'}}:{data: args.p_expected_revision + 1}; }
    };
  }};
}

if (require.main === module) test('account DOM flows in Chrome', {timeout: 45000}, async t => {
  const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  assert.ok(fs.existsSync(chrome), 'Set CHROME_PATH to the installed Chrome executable.');
  const original = fs.readFileSync('dist/index.html', 'utf8');
  const fixture = original.replace(/<link[^>]*>/g, '').replace(/<script[\s\S]*?<\/script>/g, '')
    .replace('</body>', '<script src="/app.js"></script><script>/* TEST_OPTIONS */\n(' + mockClient.toString() + ')();</script><script src="/cloud-sync.js"></script><script src="/cloud-account.js"></script></body>');
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', req.url?.endsWith('.js') ? 'text/javascript' : 'text/html');
    const request = new URL(req.url, 'http://localhost');
    if (request.searchParams.has('fixture')) {
      const options = JSON.stringify(JSON.parse(request.searchParams.get('fixture'))).replace(/</g, '\\u003c');
      return res.end(fixture.replace('/* TEST_OPTIONS */', 'window.testOptions=' + options + ';'));
    }
    if (['/app.js', '/cloud-sync.js', '/cloud-account.js'].includes(req.url)) return res.end(fs.readFileSync('dist' + req.url));
    res.end('<!doctype html><html><body><script>(' + browserTests.toString() + ')();</script></body></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gtm-auth-chrome-'));
  let child;
  t.after(() => { child?.kill(); server.close(); });
  const {stdout, code, stderr} = await new Promise((resolve, reject) => {
    child = spawn(chrome, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + profile, '--virtual-time-budget=10000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], {windowsHide: true});
    let stdout = '', stderr = '';
    child.stdout.on('data', s => stdout += s); child.stderr.on('data', s => stderr += s);
    child.on('error', reject); child.on('exit', code => resolve({stdout, stderr, code}));
  });
  assert.equal(code, 0, stderr);
  const match = stdout.match(/<pre id="result">([^<]+)<\/pre>/);
  assert.ok(match, 'Browser did not finish DOM checks: ' + stdout + stderr);
  const results = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
  for (const result of results) await t.test(result.name, () => assert.ok(result.pass, result.error));
});
module.exports = {browserTests, mockClient};
