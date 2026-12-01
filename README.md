# Iconic GTM Brain

SQLite research graph, automatic public company research, sourced AI entity extraction, document ingestion and cited retrieval: see [knowledge-graph/README.md](knowledge-graph/README.md). The hosted free-tier app runs on Cloudflare Workers/D1; local SQLite tooling is also included.

Serve `dist/` over HTTP to use the account experience. The owner's central Supabase public configuration is set in `dist/auth-config.js`: see SUPABASE-SETUP.md for database and redirect setup.

Features: separate company workspaces; brain layers (offerings, segments, personas, use cases, competitors, proof, buying triggers) with sources, confidence and active/inactive toggles; structured positioning and customer context; source-labelled notes and text imports; editable prospects with stages; context-based email templates; saved drafts; activity history; JSON backup and restore; AI context/prompt export; a read-only MCP server so Claude Code, Cursor, Codex and other tools can read your brain with revocable access tokens; Supabase email/password authentication, account-scoped cloud storage, and conflict detection.

Workspace content stays hidden while signed out. Supabase stores the signed-in user's workspace with an account-specific cache for recovery. Older browser backups are retained on the device but are never offered for import into another account. Export backups as needed. Company research (Brain layers > Research company) calls the `research-company` Edge Function, which uses Firecrawl, optional treg data and Claude, and works only after the function is deployed (see SUPABASE-SETUP.md). Email sending is not connected. Drafts use templates; brand voice and knowledge notes are included in the AI prompt export for use with a separate assistant.

Verification: `npm ci`, `npm test` (includes the brain-layer and company-research tests), and `node verify.cjs`. Optional installed-Chrome checks: `npm run test:browser`. See `docs/LOGIN-PROGRESS.md` for current results and blockers. Live Supabase verification awaits project access; visual browser QA is not completed.

Reuse the existing project_id in .openai/hosting.json for Sites deployment.

## 2026-11-09 privacy containment

The app now hides historical cloud workspaces lacking matching accountOwnerId until ownership is reviewed. This may hide legitimate older work; records are preserved. New verified-account workspaces continue to work. Session identity is verified with Supabase before workspace reads. Caches use the new v2 namespace so earlier device caches remain untouched. See docs/PRIVACY-REVIEW.md for review/recovery and the unapplied database migration. Server RLS and real two-account behavior still require verification through the owner's Supabase connection.
