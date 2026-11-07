# Resume: standard sign-in for Iconic GTM Context

Saved: 2026-11-07. User requested an immediate checkpoint because their computer may shut down.

## Current app

- Live site: https://iconic-gtm-context.ovalwhale8.chatgpt.site
- Sites project ID: appgprj_6aef07cc6bd081918de6421ce233503b
- GitHub: https://github.com/Oluwatitobi/GTM-Brain (private), main.
- GitHub checkout: C:\Users\HP\sites\gtm-brain-github
- Hosted source checkout: C:\Users\HP\sites\vatam-gtm-studio
- Current published source commit: 8dc87e977031bd25e3e7b2f60331f20b8620f4f2.
- Website URL was renamed successfully from vatam-gtm-studio to iconic-gtm-context. Its hosting metadata still says Vatam GTM Studio; the user does not own Vatam and intends a generic product.

## User-approved next work

Replace visitor-facing Supabase project configuration with a normal account experience. Visitors should create an account or sign in using the owner's centrally configured Supabase project, with separate private data per user. They should not need their own Supabase project or enter connection settings. Add Google sign-in only when its provider is configured; email/password is the baseline. Preserve existing company context, drafts, accounts and cloud data.

## What is implemented already

Company workspaces, knowledge notes, prospect profiles, template-based email drafts, backup/restore, activity, Supabase SDK 2.119.0, email/password auth, owner-scoped cloud sync, migration of local data and revision-conflict handling. SQL: supabase/migrations/202611070001_gtm_brains.sql. Existing tests: verify.cjs and cloud-sync.test.cjs. AI generation is not connected.

Cloud-account.js currently shows a project URL/public-key form to every signed-out visitor. It saves configuration under context-supabase-config-v1 in localStorage. Workspace data is cached per project and user. Existing auth initialization uses detectSessionInUrl:false, so proper callback/recovery handling needs implementation.

## Preparation completed in this session

- Inspected current login code and latest hosted source using the Sites source helper. No login UI replacement has been written or published.
- Installed jsdom as a development dependency in the hosted source checkout for DOM-level auth tests. Package files are included with this checkpoint. node_modules is not committed.
- Requested the owner's Supabase project URL and public publishable key (or legacy anon key). No values have been supplied in this conversation. Never ask for a database password, secret key or service_role key.
- No Supabase connector tools are currently available. The user is using a ChatGPT Chrome extension to configure their project; live database setup and auth verification remain unconfirmed.
- Hosting access was checked: custom access with only the owner explicitly allowed. Adding an app login does not automatically let outside visitors through this hosting gate. Preserve access until the intended sharing is explicitly resolved.
- GitHub fetch also found a feat/brain-layers branch. Do not overwrite or reset it; inspect for relevant newer user work when resuming.

## Implementation plan

1. Confirm current GitHub and hosted source states before editing; preserve other work.
2. Add a central browser-safe project configuration file using the owner's project URL and public key. Validate keys and reject secret/service-role keys. Keep a transition path for the owner's existing browser configuration; do not expose configuration fields to ordinary visitors.
3. Build a standard sign-in/create-account screen, account menu, confirmation messaging and complete password-recovery flow. Add Google OAuth with proper redirects only if enabled. Use current official Supabase docs.
4. Ensure OAuth/confirmation/recovery callbacks work with the static app. Protect against duplicate auth-state initialization and stale requests when switching accounts.
5. Preserve user-scoped caches and conflict handling. New accounts must start empty, not automatically receive another user's local workspace. Make importing legacy browser data explicit. Hide workspace content while signed out or loading.
6. Add DOM-level tests with jsdom for signed-out screens, auth errors, account isolation, callback/recovery behavior, and existing-user migration; run existing tests too. Live auth and RLS testing still requires the configured project.
7. Update setup docs and session notes. Synchronize finished source to GitHub and publish through the Sites workflow using the same project ID and current access audience. Do not rename the URL again or publish an incomplete login configuration as a working integration.

## Required external setup

The owner must provide the public project URL/key or enable a suitable Supabase connection. Confirm email sign-ups and project RLS migration. Configure the Site URL and allowed redirects for the new iconic-gtm-context address. Google OAuth additionally requires provider configuration in Supabase/Google. No such provider setup has been verified.

## Resume prompt

Continue the standard sign-in work for Iconic GTM Context. Read docs/LOGIN-HANDOFF.md in Oluwatitobi/GTM-Brain first. Keep Supabase behind the scenes using one centrally configured project, preserve existing data and account isolation, finish tests, and publish when configuration is available.
