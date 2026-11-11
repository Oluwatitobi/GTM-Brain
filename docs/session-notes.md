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
