# Context — GTM Brain

Serve `dist/` over HTTP to use the account experience. The owner must configure one central Supabase project in `dist/auth-config.js`: see SUPABASE-SETUP.md. Login remains unavailable until that configuration is supplied.

Features: separate company workspaces; structured positioning and customer context; source-labelled notes and text imports; editable prospects with stages; context-based email templates; saved drafts; activity history; JSON backup and restore; AI context/prompt export; Supabase email/password authentication, account-scoped cloud storage, and conflict detection.

Workspace content stays hidden while signed out. Supabase stores the signed-in user's workspace with an account-specific cache for recovery. Older browser workspaces are retained and can be explicitly imported into an empty account. Export backups as needed. No treg, email sending, or AI model is connected on main. Drafts use templates; brand voice and knowledge notes are included in the AI prompt export for use with a separate assistant.

Verification: `npm ci`, `npm test`, and `node verify.cjs`. Optional installed-Chrome checks: `npm run test:browser`. See `docs/LOGIN-PROGRESS.md` for current results and blockers. Live Supabase verification awaits project access; visual browser QA is not completed.

Reuse the existing project_id in .openai/hosting.json for Sites deployment.
