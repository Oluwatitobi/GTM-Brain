# Login continuation — 2026-11-07

Checkout: `C:\Users\LENOVO\GTM-Brain-New`, branch `main`. Changes are local and unpublished.

Implemented standard sign-in/create-account screens, confirmation messaging, password-reset email and password update, conditional Google OAuth, account menu, central public configuration, and hidden/inert workspace while signed out, loading, or recovering a password. The original local workspace and project/user caches are retained. Empty cloud accounts must explicitly choose a new workspace or import old browser data. Account transitions invalidate pending reads, close and clear edit dialogs, and discard stale file imports.

Set `dist/auth-config.js` once using the owner's Supabase project URL and public publishable/anon key. Both values are still missing. Invalid/secret/service_role keys fail closed; existing browser project configuration is a compatibility fallback only when central values are blank. Google is disabled until its provider is configured. Nothing has changed in the database or hosting access.

`origin/feat/brain-layers` contains separate brain-layer and research work. Its auth files match main; the branch was inspected but not merged or reset.

Validation: final syntax checks, `git diff --check`, `node verify.cjs`, and all six cloud-sync tests passed after the edits. New jsdom and installed-Chrome DOM tests cover signed-out access, config validation and migration, auth errors, redirects, account isolation, stale reads, conflicts, explicit imports, recovery, and expired callbacks. jsdom installation failed because this session cannot reach npm; offline installation also lacks required packages. Installed Chrome exits before tests start with a GPU process error. Neither new DOM tests nor visual QA nor live Supabase/RLS verification has passed yet.

Sites source helper was attempted using the existing project ID and freshly issued source credential; the host cannot reach `git.chatgpt-team.site:443`. No hosted source was opened, no GitHub push was attempted, and no deployment was made. Finish config, run `npm ci` and `npm test`, compare with current hosted source through the Sites helper, verify live auth/RLS, then synchronize and publish. Preserve the current URL and owner-only custom audience. Do not publish blank configuration as a working login.
