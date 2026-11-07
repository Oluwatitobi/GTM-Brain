# Supabase setup

The integration code is ready. No Supabase project is connected or schema applied yet.

1. Create or select your Supabase project.
2. Run `supabase/migrations/202611070001_gtm_brains.sql` once in the project's SQL Editor (or apply it as a migration).
3. Enable email/password authentication under Authentication. Set the Site URL and allowed confirmation redirects to the deployed app URL. If using local development, serve the app over localhost HTTP instead of file:// for a stable origin. New accounts may need email confirmation, depending on your project settings.
4. In the app, open **Cloud account**. Enter the project's HTTPS URL and **publishable key** (or legacy **anon** key). Do not use a secret/service_role key. These public values are saved in this browser, not committed to source.
5. Create an account or sign in. Your Supabase Auth account is separate from the account used to open a private Sites app.
6. If no cloud record exists, explicitly choose **Upload current workspace** or **Start empty**.
7. To use another device, enter the same project connection details and sign in to the same account.

## Storage behavior

One `gtm_brains` row holds each authenticated user's company workspaces, knowledge, prospects, drafts, and activity as JSON. This preserves the current app model; it is not a normalized CRM or multi-user team-sharing implementation.

Row Level Security restricts reads/writes to `auth.uid() = user_id`; anonymous database access has no table grants. No admin credentials are needed in the browser. The save RPC uses an expected revision to prevent silent stale-device overwrites.

Changes are also cached in this browser per project and user. Network failures retain pending changes; use **Sync now** to retry. When conflicts occur, export the current workspace, then load the cloud version and manually reapply wanted edits. The app does not merge concurrent edits automatically. Other devices load the latest data on sign-in or **Reload cloud version**; live Realtime push is not configured.

Signing out returns to the original local browser workspace. It does not copy the signed-in user's cloud data into the shared local workspace. Account-specific pending caches remain on the device for recovery after that account signs in again.

## Validation

`node verify.cjs` checks existing app behavior. `node --test cloud-sync.test.cjs` checks serialized writes, latest-edit retention, retry after network failure, revision conflicts, session stops, user-scoped reads, and invalid server responses.

A live authentication/database test and row-level-policy test require the user's project and migration. Browser visual QA is not yet completed. AI generation remains separate and is not added by this database integration.

Official references:
- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/reference/javascript/auth-signinwithpassword
