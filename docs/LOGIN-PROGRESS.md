
## Account-isolation correction — 2026-11-09

User reported seeing their workspace after switching accounts. Removed the shared-browser import path, stopped account-mode startup from reading or overwriting unowned browser data, pinned each data client to its user session token, added returned-row ownership validation and cache owner tags, and made the active GTM Brain email visible. Token refresh updates only the current account client. Asset query versions force loading the corrected scripts. Existing cloud records and legacy backups are preserved; already-copied records are not automatically erased.

All 22 automated tests pass, including actual sign-out/sign-in UI flows, wrong-owner responses, blank new accounts, pinned write tokens, refresh and untouched legacy storage. The precise cause of the reported incident and live two-user RLS remain unconfirmed without reproducing the user’s account flow. Hosting is public at the user’s request; workspace access requires Supabase sign-in.
# Login continuation — 2026-11-07

## 2026-11-09 continuation

Recovered the newer GitHub main commit `fbc47f028d712290c71da4951878829e19753fa2` through the GitHub connector; the HP checkout had been behind it. Set the owner's public Supabase URL and publishable key in `dist/auth-config.js`. Google remains disabled. Added guards that discard file imports after an account/workspace switch and clear stale editor callbacks when locking the workspace.

Validation: all 18 tests pass (11 DOM scenarios, their parent test, and six cloud-sync tests), syntax checks pass, and `node verify.cjs` passes. DOM tests used the already installed jsdom dependency from the hosted checkout through NODE_PATH. Browser UI verification could not run: neither browser access nor the native helper is available. Direct Supabase requests fail with network EACCES; real auth, email delivery, redirects, the database migration and RLS cannot be confirmed here.

Sites source helper cannot reach `git.chatgpt-team.site:443`, so publication is blocked. The existing live site and owner-only custom audience have not changed. GitHub connector access works; use it to save the changes without overwriting the separate brain-layers branch. Resume Sites source synchronization and deployment when network access is available. Before calling login verified, exercise signup/confirmation, password recovery and cross-user RLS against the configured project. The older notes below describe the previous session.

Checkout: `C:\Users\LENOVO\GTM-Brain-New`, branch `main`. Changes are local and unpublished.

Implemented standard sign-in/create-account screens, confirmation messaging, password-reset email and password update, conditional Google OAuth, account menu, central public configuration, and hidden/inert workspace while signed out, loading, or recovering a password. The original local workspace and project/user caches are retained. Empty cloud accounts must explicitly choose a new workspace or import old browser data. Account transitions invalidate pending reads, close and clear edit dialogs, and discard stale file imports.

Set `dist/auth-config.js` once using the owner's Supabase project URL and public publishable/anon key. Both values are still missing. Invalid/secret/service_role keys fail closed; existing browser project configuration is a compatibility fallback only when central values are blank. Google is disabled until its provider is configured. Nothing has changed in the database or hosting access.

`origin/feat/brain-layers` contains separate brain-layer and research work. Its auth files match main; the branch was inspected but not merged or reset.

Validation: final syntax checks, `git diff --check`, `node verify.cjs`, and all six cloud-sync tests passed after the edits. New jsdom and installed-Chrome DOM tests cover signed-out access, config validation and migration, auth errors, redirects, account isolation, stale reads, conflicts, explicit imports, recovery, and expired callbacks. jsdom installation failed because this session cannot reach npm; offline installation also lacks required packages. Installed Chrome exits before tests start with a GPU process error. Neither new DOM tests nor visual QA nor live Supabase/RLS verification has passed yet.

Sites source helper was attempted using the existing project ID and freshly issued source credential; the host cannot reach `git.chatgpt-team.site:443`. No hosted source was opened, no GitHub push was attempted, and no deployment was made. Finish config, run `npm ci` and `npm test`, compare with current hosted source through the Sites helper, verify live auth/RLS, then synchronize and publish. Preserve the current URL and owner-only custom audience. Do not publish blank configuration as a working login.
