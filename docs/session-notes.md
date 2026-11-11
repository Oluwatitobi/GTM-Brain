# Session notes

## 2026-11-07 - Save GTM Brain to GitHub

Request: push the GTM Brain app to the user's existing private GitHub repository.

Added the current app source, pinned Supabase browser SDK, SQL migration, setup guide, functional checks, and cloud-sync tests. Preserved the repository's existing history. Included the existing Sites hosting identity; the live URL and cloud configuration were not changed. Supabase project connection and live database validation are being handled separately by the user through a browser extension. No project keys, passwords, browser data, or user records are included. AI generation remains unconnected.

Validation: source syntax checks, existing functional checks, and six cloud-sync tests; reviewed staged paths and credential scan matches before committing. Browser visual QA and live database checks remain outstanding.

## 2026-11-07 - Standard login checkpoint

User requested normal visitor sign-in using the owner's Supabase project, then asked for an immediate save before a possible computer shutdown. Saved the current implementation state, missing public configuration, account-isolation requirements, and next steps in docs/LOGIN-HANDOFF.md. Added jsdom development dependency preparation for upcoming authentication tests. No replacement login code or live deployment was made. Existing hosted source remains unchanged; live Supabase setup is still unverified. Checkpoint validation: package installation completed with no reported vulnerabilities; existing cloud sync tests remain the active npm test target.

## 2026-11-09 - Contain recurring account privacy report

Request: investigate another person's work still appearing. Confirmed live HTML contains the prior isolation assets and anonymous database SELECT returns HTTP 401. Added server identity verification before reads, exact cache and payload ownership checks, backup import protection, and browser-history locking. Unmarked historical records now require ownership review; no records were deleted, reassigned, or automatically certified. Prepared a restrictive RLS migration and review procedure; the migration has NOT been applied. Local validation includes mocked account transitions and real SDK transport. Authenticated two-user checks and historical review require Supabase access; visual QA is unavailable. Deployment uses the existing Sites project and audience.

## 2026-11-11 - Publish Brain layers and company-research frontend

Published frontend from GitHub main `6a8c4f61490ec0a9cada559f73f19f6c40d27e68` to the existing Sites project `appgprj_6aef07cc6bd081918de6421ce233503b`. Hosted source commit: `5f21e45b4ca60c5aa592ce2469e36a6dfd6c546c`. Site version: 12. Deployment: `appgdep_6af47fbca77c819182b851ddaefedaa9` (succeeded). URL remains https://iconic-gtm-context.ovalwhale8.chatgpt.site; public access and access-policy revision 4 are unchanged.

Opened source in a fresh TEMP checkout after earlier connectivity/checkout failures. Compared all tracked files with the pinned GitHub tree. User authorized continuing after unexpected differences were reported. Copied the 16 approved frontend, documentation, test and research files, including auth-config.js exactly from main; their blob hashes match the pinned commit. Preserved unrelated hosted privacy-review notes, database tests and history. Existing unchanged dist assets already matched main. No database migrations or backend functions were deployed.

Validation: npm ci passed (0 vulnerabilities); npm test passed all 81 tests, 0 failed/skipped; node verify.cjs passed; git diff --check passed. After publishing, no-cache HTTP requests returned 200 and confirmed app.js?v=20261111-research-1, layers.js?v=20261111-research-1 and research.js?v=20261111-research-2 in the live HTML. All three live scripts matched the pinned local source byte-for-byte. Served HTML places Brain layers between Context library and Prospects.

Not checked: browser hard refresh, visual sidebar rendering, and signed-in test-account add/reload/delete persistence; browser controls and a test-account session were unavailable. Research company was not clicked, and live research/backend behavior was not verified.

## 2026-11-11 - Restore Google sign-in

User reported missing Google sign-in after version 12. Previous hosted configuration had googleEnabled:true; pinned GitHub configuration had false. Restored true in GitHub and hosted source, and changed the auth-config.js cache tag to 20261111-google-1. Email/password and Brain layers retained. GitHub fix commits: 360fea2b133e11c7a1cf1400eb5beed2991d01c2 and ce2b20902aa37acd5bce4e71921bb677602dab35. All 81 tests and node verify.cjs passed. Supabase public auth settings returned HTTP 200 with Google and email providers enabled. Published Site version 13, source 07e6f3eb3f554cad680ce667910c971d57030f25, deployment appgdep_6af4818586d0819196586d52038fa0f0 (succeeded), at the existing URL with public audience unchanged. No-cache live HTTP checks confirmed the new auth-config tag, googleEnabled:true, Google button code and Brain layers. Interactive Google account sign-in and visual browser checks were not performed; no user data was accessed.

## 2026-11-11 - Authorized fresh workspace recovery

An existing user authenticated successfully but was blocked by privacy_incident.account_quarantine (reported content overlap, ownership unresolved). Owner explicitly selected a fresh empty workspace with disputed content preserved separately. In one database transaction, preserved exact copies of the affected active and historical records in the existing restricted affected_records_20261109b archive (source fresh_reset_20261111_active/historical), verified active-copy equality before replacement, created a new empty active workspace with independent workspace/company IDs, and removed only that account's quarantine entry. Historical row remains unmodified and inaccessible under ownership RLS; disputed content ownership remains unresolved. No other account's hold or data changed. Two reset snapshots confirmed. Authenticated-role SQL checks passed: state ready, one visible empty active row, no historical rows, no other users' active rows, archive schema inaccessible. This was role simulation, not a real browser login or HTTP session check; account holder must reload and confirm. No frontend deployment required. New signup email delivery remains unverified.

## 2026-11-11 - Direct company rename control

Added Rename company beneath the sidebar company selector, usable from every tab. Opens a prefilled name dialog, trims names, rejects whitespace-only names without closing the dialog, and saves through the existing persistence path. Guards against saving after a company/workspace switch. Existing Context library company-name field remains available. Updated app.js cache tag to 20261111-company-name-1. Google sign-in remains enabled. GitHub implementation/test commits end at 229c2e8e715cef249ba0ef2d8b5a7f460732f154. All 82 tests and node verify.cjs passed; DOM regression checks naming new companies, independent renames, blank validation, stale company selection and reload persistence. Published Site version 14, hosted source 78aea61eeee483cdea7a71571af84e5bffc872c6, deployment appgdep_6af48aa9864481919e7163b7a492dcf4, succeeded at the unchanged live URL and public audience. Fresh live HTTP checks confirmed the rename button, handler, new script tag and retained Google config tag. No interactive browser/cloud rename check performed and no user data edited.
