# Context — GTM Brain

Open `dist/index.html` to use browser storage. Supabase cloud storage is implemented but requires project configuration: see SUPABASE-SETUP.md.

Features: separate company workspaces; brain layers (offerings, segments, personas, use cases, competitors, proof, buying triggers) with sources, confidence and active/inactive toggles; structured positioning and customer context; source-labelled notes and text imports; editable prospects with stages; context-based email templates; saved drafts; activity history; JSON backup and restore; AI context/prompt export; Supabase email/password authentication, account-scoped cloud storage, and conflict detection.

Before cloud sign-in data stays in this browser. After connection, Supabase stores the signed-in user's workspace with a local cache for recovery. Export backups as needed. No treg, email sending, or AI model is connected. Drafts use templates; arbitrary brand voice and knowledge notes are included in the AI prompt export for use with a separate assistant.

Verification: node --check dist/app.js; node --check dist/cloud-account.js; node --check dist/cloud-sync.js; node verify.cjs; node --test cloud-sync.test.cjs layers.test.cjs research.test.mjs. Live Supabase verification awaits project access; visual browser QA is not completed.

Reuse the existing project_id in .openai/hosting.json for Sites deployment.
