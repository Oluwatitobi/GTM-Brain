# Iconic GTM Brain

Serve `dist/` over HTTP to use the account experience. The owner's central Supabase public configuration is set in `dist/auth-config.js`: see SUPABASE-SETUP.md for database and redirect setup.

Features: separate company workspaces; structured positioning and customer context; source-labelled notes and text imports; editable prospects with stages; context-based email templates; saved drafts; activity history; JSON backup and restore; AI context/prompt export; Supabase email/password authentication, account-scoped cloud storage, and conflict detection.

Workspace content stays hidden while signed out. Supabase stores the signed-in user's workspace with an account-specific cache for recovery. Older browser backups are retained on the device but are never offered for import into another account. Export backups as needed. No treg, email sending, or AI model is connected on main. Drafts use templates; brand voice and knowledge notes are included in the AI prompt export for use with a separate assistant.

Verification: `npm ci`, `npm test`, and `node verify.cjs`. Optional installed-Chrome checks: `npm run test:browser`. See `docs/LOGIN-PROGRESS.md` for current results and blockers. Live Supabase verification awaits project access; visual browser QA is not completed.

Reuse the existing project_id in .openai/hosting.json for Sites deployment.
