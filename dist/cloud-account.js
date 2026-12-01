'use strict';
(function () {
  const CONFIG = 'context-supabase-config-v1', CACHE = 'context-supabase-active-v3:';
  let client, dataClient, config, engine, user = null, mode = 'loading', screen = 'signin';
  let message = '', epoch = 0, busy = false, recovery = false, sessionKnown = false, activeSession = null;
  const gate = document.getElementById('accountGate');
  const account = document.createElement('dialog');
  account.id = 'cloudDialog'; document.body.append(account);
  const button = document.createElement('button');
  button.id = 'cloudAccount'; button.textContent = 'Account';
  document.querySelector('aside nav').after(button);
  button.onclick = showAccount;
  account.addEventListener('cancel', e => { if (mode === 'migration' || busy) e.preventDefault(); });
  const errorText = e => e?.message || 'Something went wrong. Please try again.';
  function emptyBrain() { const c = company('My company'); return {version: 1, accountOwnerId: user?.id || null, workspaceId: crypto.randomUUID(), selected: c.id, companies: [c]}; }
  const identity = document.createElement('span');
  identity.id = 'accountIdentity'; identity.className = 'small muted';
  document.querySelector('main header').prepend(identity);
  function sessionDataClient(session) {
    if (!session?.access_token) throw Error('Your session could not be verified. Sign out and sign in again.');
    // Pin every data request to this session. A delayed request must never adopt
    // the shared auth client's newer account token while switching accounts.
    return window.supabase.createClient(config.url, config.key, {
      auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
      global: {headers: {Authorization: 'Bearer ' + session.access_token}}
    });
  }
  function apply(data) {
    if (!valid(data)) throw Error('This workspace is not a compatible GTM brain.');
    if (user && data.accountOwnerId !== user.id) throw Error('This workspace needs an ownership review. Its contents are hidden and have not been changed.');
    db = JSON.parse(JSON.stringify(data));
    if (!db.companies.some(c => c.id === db.selected)) db.selected = db.companies[0].id;
    view = 'overview'; filter = ''; statusFilter = 'All statuses'; editDraft = null; render();
  }
  function lock(yes) {
    if (yes) window.dispatchEvent(new Event('gtm-account-locked'));
    document.body.classList.toggle('auth-locked', yes);
    document.querySelector('main').inert = yes;
    document.querySelector('aside').inert = yes;
    gate.hidden = !yes;
    if (yes) {
      account.close(); $('#modal').close(); $('#modalContent').replaceChildren();
      $('#modalForm').onsubmit = null;
      $('#restoreFile').value = '';
      $('#toast').style.display = 'none';
    }
  }
  function status(text) {
    $('#saveState').textContent = text;
    document.querySelector('.local-dot').textContent = 'Private account storage';
    document.querySelector('.sidebar-bottom p').textContent = 'Your workspace belongs to your account. Export a backup for an extra copy.';
  }
  function cacheKey() { return CACHE + config.url + ':' + user.id + ':' + engine.workspaceId; }
  function writeCache(data, dirty) {
    try { localStorage.setItem(cacheKey(), JSON.stringify({data, revision: engine.revision, dirty, userId: user.id, projectUrl: config.url})); }
    catch { toast('Local cache is full. Keep this tab open until cloud sync succeeds.'); }
  }
  function syncEvent(source, event, detail) {
    if (source !== engine || !user) return;
    if (event === 'saving') status('Saving…');
    else if (event === 'saved') { writeCache(source.pending || db, !!source.pending); status(source.pending ? 'Saving changes…' : 'All changes saved'); window.dispatchEvent(new Event('gtm-workspace-saved')); }
    else if (event === 'conflict') {
      mode = 'conflict'; message = 'Another device has newer changes. Export your work before loading the cloud version.';
      writeCache(db, true); status('Sync paused — open Account');
    } else { message = 'Cloud save failed: ' + errorText(detail); writeCache(db, true); status('Saved on this device; sync pending'); }
    if (account.open) showAccount();
  }
  persist = function () {
    if (!user || !['ready', 'conflict'].includes(mode) || recovery) return false;
    writeCache(db, true);
    if (mode === 'ready') engine.enqueue(db);
    else status('Sync paused — changes kept on this device');
    return true;
  };
  // Invalidate the old session synchronously. Defer SDK work outside its callback.
  function acceptSession(session, event = '') {
    if (event === 'PASSWORD_RECOVERY') recovery = true;
    const next = session?.user || null;
    if (sessionKnown && next?.id === user?.id && event !== 'PASSWORD_RECOVERY') {
      activeSession = session;
      if (next && event === 'TOKEN_REFRESHED') {
        dataClient = sessionDataClient(session);
        if (engine) engine.client = dataClient;
      }
      return;
    }
    sessionKnown = true;
    const ticket = ++epoch;
    engine?.stop(); engine = null; dataClient = null; activeSession = session; user = next; busy = false; message = '';
    identity.textContent = '';
    button.textContent = user ? 'My account' : 'Account';
    mode = user ? 'loading' : 'signedout';
    if (!user) recovery = false;
    lock(true); apply(emptyBrain()); showGate();
    if (user) {
      try { dataClient = sessionDataClient(session); }
      catch (error) { mode = 'load-error'; message = errorText(error); showGate(); return; }
      setTimeout(() => loadWorkspace(ticket), 0);
    }
  }
  async function loadWorkspace(ticket) {
    if (ticket !== epoch || !user) return;
    try {
      // getSession reads browser storage. Verify the token with the auth server
      // before trusting the cached user identity or reading any workspace.
      const session = activeSession, expectedUser = user.id;
      const {data: verified, error: verificationError} = await client.auth.getUser(session.access_token);
      if (ticket !== epoch) return;
      if (verificationError || !verified?.user || verified.user.id !== expectedUser) throw Error('Your account could not be verified. Sign out and sign in again.');
      user = verified.user;
      identity.textContent = 'Signed in as ' + (user.email || user.id);
      if (recovery) { mode = 'recovery'; showGate(); return; }
      const source = new BrainSync(dataClient, user.id, (event, detail) => syncEvent(source, event, detail));
      engine = source;
      const row = await source.read();
      if (ticket !== epoch) return;
      let cached;
      try { cached = JSON.parse(localStorage.getItem(cacheKey())); } catch {}
      const cacheBelongsToUser = cached && cached.userId === user.id && cached.projectUrl === config.url && cached.data?.accountOwnerId === user.id && cached.data?.workspaceId === engine.workspaceId;
      if (cacheBelongsToUser && cached.dirty && valid(cached.data)) {
        apply(cached.data);
        if (cached.revision !== source.revision) {
          source.blocked = true; mode = 'conflict';
          message = 'This device has unsynced changes and the cloud has a newer version. Export your work before loading the cloud version.';
          status('Sync paused — open Account');
        } else { mode = 'ready'; source.enqueue(db); }
      } else if (row) { apply(row.payload); mode = 'ready'; writeCache(db, false); status('All changes saved'); }
      else {
        // Never offer the unowned legacy browser workspace to another account.
        apply(emptyBrain()); mode = 'migration';
        message = 'This account has no workspace yet. Start a new private workspace.';
        status('Choose how to start — open Account');
      }
      lock(false);
      if (mode === 'ready') window.dispatchEvent(new Event('gtm-workspace-ready'));
      if (mode === 'migration' || mode === 'conflict') showAccount();
    } catch (error) {
      if (ticket !== epoch) return;
      engine?.stop(); engine = null;
      apply(emptyBrain());
      mode = error.code === 'OWNERSHIP_REVIEW' ? 'ownership-review' : 'load-error'; message = 'Could not load your workspace: ' + errorText(error);
      lock(true); showGate();
    }
  }
  function redirectUrl(reset = false) {
    const url = new URL(location.pathname, location.origin);
    if (reset) url.searchParams.set('flow', 'recovery');
    return url.href;
  }
  function notice() { return message ? `<p class="hint" role="status">${esc(message)}</p>` : ''; }
  function showGate() {
    if (gate.hidden) return;
    let body;
    if (mode === 'loading') body = '<h1>Opening your workspace…</h1><p role="status">Checking your account.</p>';
    else if (mode === 'unconfigured') body = '<h1>Sign-in is not available yet</h1><p>The workspace owner needs to finish account setup. Your saved browser data has been kept.</p>' + notice();
    else if (mode === 'ownership-review') body = '<h1>Start a separate workspace</h1><p>Your earlier workspace is preserved and remains under ownership review. You can create an empty, private workspace for this account. This does not restore or change the earlier content.</p>' + notice() + '<button id="createFreshWorkspace" class="primary">Create a separate empty workspace</button><button id="gateSignout">Sign out</button>';
    else if (mode === 'load-error') body = '<h1>Your workspace could not load</h1>' + notice() + '<button id="retryLoad" class="primary">Try again</button><button id="gateSignout">Sign out</button>';
    else if (mode === 'recovery') body = '<h1>Choose a new password</h1><p>Update the password for your account.</p>' + notice() + '<form id="passwordForm"><label for="newPassword">New password</label><input id="newPassword" name="password" type="password" autocomplete="new-password" minlength="8" required><label for="confirmPassword">Confirm new password</label><input id="confirmPassword" name="confirm" type="password" autocomplete="new-password" minlength="8" required><button class="primary full" type="submit">Update password</button></form><button id="gateSignout" class="text-button">Sign out</button>';
    else {
      const signup = screen === 'signup', reset = screen === 'reset';
      body = `<h1>${reset ? 'Reset your password' : signup ? 'Create your account' : 'Welcome back'}</h1><p>${reset ? 'We’ll email you a link to choose a new password.' : 'Keep your company context, prospects, and drafts together in your private workspace.'}</p>${notice()}<form id="cloudAuthForm"><label for="cloudEmail">Email</label><input id="cloudEmail" name="email" type="email" autocomplete="username" required>${reset ? '' : `<label for="cloudPassword">Password</label><input id="cloudPassword" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8"' : ''} required>`}<button class="primary full" type="submit">${reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button></form>${!reset && config.googleEnabled ? '<button id="googleSignIn" class="full">Continue with Google</button>' : ''}<div class="auth-links"><button class="text-button" id="switchAuth">${signup || reset ? 'Back to sign in' : 'Create an account'}</button>${!reset && !signup ? '<button class="text-button" id="forgotPassword">Forgot password?</button>' : ''}</div>`;
    }
    gate.innerHTML = `<section class="auth-card card" aria-labelledby="accountTitle"><div id="accountTitle" class="eyebrow">ICONIC GTM BRAIN</div>${body}</section>`;
    if ($('#switchAuth')) $('#switchAuth').onclick = () => { screen = screen === 'signin' ? 'signup' : 'signin'; message = ''; showGate(); };
    if ($('#forgotPassword')) $('#forgotPassword').onclick = () => { screen = 'reset'; message = ''; showGate(); };
    if ($('#cloudAuthForm')) $('#cloudAuthForm').onsubmit = e => {
      e.preventDefault();
      const form = new FormData(e.target), intent = screen;
      request(async ticket => {
        const email = form.get('email').trim(), password = form.get('password');
        let result;
        if (intent === 'reset') result = await client.auth.resetPasswordForEmail(email, {redirectTo: redirectUrl(true)});
        else if (intent === 'signup') result = await client.auth.signUp({email, password, options: {emailRedirectTo: redirectUrl()}});
        else result = await client.auth.signInWithPassword({email, password});
        if (ticket !== epoch) return;
        if (result.error) throw result.error;
        if (intent === 'reset') message = 'If an account exists for this email, a reset link will arrive shortly. Open it in this browser.';
        else if (result.data.session) acceptSession(result.data.session);
        else message = 'Check your email to confirm your account, then return to sign in. Open the confirmation link in this browser.';
      });
    };
    if ($('#googleSignIn')) $('#googleSignIn').onclick = () => request(async () => {
      const {error} = await client.auth.signInWithOAuth({provider: 'google', options: {redirectTo: redirectUrl()}});
      if (error) throw error;
    });
    if ($('#passwordForm')) $('#passwordForm').onsubmit = e => {
      e.preventDefault(); const form = new FormData(e.target);
      request(async ticket => {
        if (form.get('password') !== form.get('confirm')) throw Error('The passwords do not match.');
        const {error} = await client.auth.updateUser({password: form.get('password')});
        if (ticket !== epoch) return;
        if (error) throw error;
        recovery = false; history.replaceState(null, '', location.pathname);
        mode = 'loading'; message = ''; showGate();
        await loadWorkspace(ticket);
      });
    };
    if ($('#createFreshWorkspace')) $('#createFreshWorkspace').onclick = () => request(async ticket => {
      const expectedUser = user?.id;
      const {data: verified, error} = await client.auth.getUser(activeSession?.access_token);
      if (ticket !== epoch) return;
      if (error || !expectedUser || verified?.user?.id !== expectedUser) throw Error('Your account could not be verified. Sign out and sign in again.');
      const source = new BrainSync(dataClient, expectedUser);
      engine = source;
      const fresh = emptyBrain();
      await source.enqueue(fresh);
      if (ticket !== epoch) return;
      if (source.pending || source.revision !== 1) throw Error('The separate workspace was not created. Try again or reload if another tab created it.');
      mode = 'loading'; message = ''; showGate();
      await loadWorkspace(ticket);
    });
    if ($('#retryLoad')) $('#retryLoad').onclick = () => request(async ticket => { mode = 'loading'; showGate(); engine?.stop(); await loadWorkspace(ticket); });
    if ($('#gateSignout')) $('#gateSignout').onclick = signout;
    disableBusy();
  }
  function disableBusy() {
    for (const root of [gate, account]) {
      root.setAttribute('aria-busy', String(busy));
      root.querySelectorAll('button,input').forEach(el => el.disabled = busy);
    }
  }
  async function request(action) {
    if (busy) return;
    const ticket = epoch; busy = true; message = ''; disableBusy();
    try { await action(ticket); } catch (error) { if (ticket === epoch) message = errorText(error); }
    finally { if (ticket === epoch) { busy = false; showGate(); if (account.open) showAccount(); } }
  }
  async function signout() {
    if (!confirm('Pending changes stay in this device’s account cache. Sign out?')) return;
    await request(async ticket => {
      const {error} = await client.auth.signOut({scope: 'local'});
      if (ticket !== epoch) return;
      if (error) throw error;
      history.replaceState(null, '', location.pathname); acceptSession(null);
    });
  }
  function showAccount() {
    if (!user || !gate.hidden) return;
    account.innerHTML = `<div class="card-head"><h2>Your account</h2><button id="closeCloud" aria-label="Close account menu">✕</button></div><p class="small">Signed in as ${esc(user.email || user.id)}</p>${notice()}<div class="actions">${mode === 'migration' ? '<button class="primary" id="startEmpty">Start a new workspace</button>' : ''}${mode === 'conflict' ? '<button id="cloudBackup">Export current work</button><button id="loadCloud">Load cloud version</button>' : ''}${mode === 'ready' ? '<button id="retrySync">Sync now</button><button id="loadCloud">Reload cloud version</button>' : ''}<button id="cloudSignout">Sign out</button></div><p class="source">Your workspace is private to this account. Your GTM Brain sign-in is separate from your ChatGPT sign-in. Export a backup before replacing any work.</p>`;
    $('#closeCloud').onclick = () => { if (mode !== 'migration' && !busy) account.close(); };
    if (!account.open) account.showModal();
    $('#cloudSignout').onclick = signout;
    const initialize = () => request(async ticket => {
      const data = emptyBrain();
      apply(data); mode = 'ready'; message = ''; engine.workspaceId = data.workspaceId; writeCache(db, true);
      await engine.enqueue(db);
      if (ticket === epoch && account.open) showAccount();
    });
    if ($('#startEmpty')) $('#startEmpty').onclick = initialize;
    if ($('#cloudBackup')) $('#cloudBackup').onclick = () => download('gtm-brain-unsynced-backup.json', JSON.stringify(db, null, 2), 'application/json');
    if ($('#retrySync')) $('#retrySync').onclick = () => request(() => engine.enqueue(db));
    if ($('#loadCloud')) $('#loadCloud').onclick = () => request(async ticket => {
      if (!confirm('Loading the cloud version replaces this device’s workspace. Export a backup first if needed. Continue?')) return;
      const source = engine;
      if (source.inflight) await source.inflight;
      if (ticket !== epoch) return;
      const row = await source.read();
      if (ticket !== epoch) return;
      if (!row) throw Error('No cloud workspace found.');
      apply(row.payload); source.pending = null; source.blocked = false; mode = 'ready';
      message = 'Loaded the latest cloud version.'; writeCache(db, false); status('All changes saved');
    });
    disableBusy();
  }
  function validateConfig(value) {
    const url = new URL(value?.url), key = value?.key?.trim();
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error('Invalid account configuration. Contact the workspace owner.');
    let role;
    if (key?.startsWith('eyJ')) {
      try { role = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch {}
    }
    if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || '') && role !== 'anon') throw Error('Account setup requires a public publishable key. Contact the workspace owner.');
    return {url: url.origin, key, googleEnabled: value.googleEnabled === true};
  }
  async function start() {
    lock(true); apply(emptyBrain()); showGate();
    try {
      let saved;
      try { saved = JSON.parse(localStorage.getItem(CONFIG)); } catch {}
      // Central configuration takes precedence. Keep legacy values untouched.
      const central = window.GTM_AUTH_CONFIG;
      config = validateConfig(central?.url || central?.key ? central : saved);
      if (!window.supabase?.createClient) throw Error('Account services did not load. Please reload the page.');
      const callback = new URL(location.href), hash = new URLSearchParams(location.hash.slice(1));
      recovery = callback.searchParams.get('flow') === 'recovery' || hash.get('type') === 'recovery';
      const callbackError = hash.get('error_description') || callback.searchParams.get('error_description');
      client = window.supabase.createClient(config.url, config.key, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce'}});
      client.auth.onAuthStateChange((event, session) => {
        if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'PASSWORD_RECOVERY', 'TOKEN_REFRESHED'].includes(event)) acceptSession(session, event);
      });
      const initialEpoch = epoch;
      const {data, error} = await client.auth.getSession();
      if (error) throw error;
      if (epoch === initialEpoch || !sessionKnown) acceptSession(data.session);
      if (callbackError) { message = 'This account link is invalid or expired. Request a new link and try again.'; showGate(); }
      if (callback.searchParams.has('code') || hash.has('access_token') || callbackError) history.replaceState(null, '', location.pathname + (recovery && user ? '?flow=recovery' : ''));
    } catch (error) {
      mode = 'unconfigured'; message = config ? errorText(error) : ''; lock(true); showGate();
    }
  }
  window.addEventListener('online', () => { if (mode === 'ready') engine?.flush(); });
  // A restored back/forward-cache page must never reveal the previous account.
  window.addEventListener('pagehide', () => { ++epoch; engine?.stop(); engine = null; lock(true); apply(emptyBrain()); });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  window.addEventListener('beforeunload', e => { if (user && (engine?.pending || engine?.inflight)) { e.preventDefault(); e.returnValue = ''; } });
  // Read-only hook for other scripts (company research) to call the owner's functions as the signed-in user.
  // It exposes neither the client nor the session, and returns null unless the workspace is ready for this user.
  window.GTM_ACCOUNT = Object.freeze({
    projectUrl: () => (config && config.url) || null,
    async accessToken() {
      if (mode !== 'ready' || !user || !client) return null;
      const {data} = await client.auth.getSession(), session = data && data.session;
      return session && session.user && session.user.id === user.id ? session.access_token : null;
    }
  });
  start();
})();
