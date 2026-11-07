# Session notes

## 2026-11-07 - Save GTM Brain to GitHub

Request: push the GTM Brain app to the user's existing private GitHub repository.

Added the current app source, pinned Supabase browser SDK, SQL migration, setup guide, functional checks, and cloud-sync tests. Preserved the repository's existing history. Included the existing Sites hosting identity; the live URL and cloud configuration were not changed. Supabase project connection and live database validation are being handled separately by the user through a browser extension. No project keys, passwords, browser data, or user records are included. AI generation remains unconnected.

Validation: source syntax checks, existing functional checks, and six cloud-sync tests; reviewed staged paths and credential scan matches before committing. Browser visual QA and live database checks remain outstanding.

## 2026-11-07 - Standard login checkpoint

User requested normal visitor sign-in using the owner's Supabase project, then asked for an immediate save before a possible computer shutdown. Saved the current implementation state, missing public configuration, account-isolation requirements, and next steps in docs/LOGIN-HANDOFF.md. Added jsdom development dependency preparation for upcoming authentication tests. No replacement login code or live deployment was made. Existing hosted source remains unchanged; live Supabase setup is still unverified. Checkpoint validation: package installation completed with no reported vulnerabilities; existing cloud sync tests remain the active npm test target.
