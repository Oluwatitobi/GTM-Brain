# Account privacy incident continuation

The user reported another person's work appearing after the previous isolation deployment. The exact account flow and origin of the content have not been reproduced. Do not call the incident resolved based on local tests alone.

## Containment

Verify the session token with Supabase getUser(token) before reading workspace data. Cloud rows and payload accountOwnerId must match the authenticated user. Unmarked or foreign payloads lock the UI for ownership review. Records are preserved, never automatically stamped with the current account ID. This intentionally hides legitimate older unmarked work too.

Dirty caches must match the project, user, and payload owner exactly. Untrusted caches are not uploaded. Backup restoration rejects missing or foreign ownership markers in account mode. Browser history snapshots are cleared and locked on pagehide. The signed-in header uses the server-verified identity.

These frontend checks do not replace database RLS. Already-open older app versions and direct API clients need server protections. An ownership marker is not forensic evidence and must not automatically certify previously copied content.

## Required server investigation

Connect the owner's Supabase project. Inspect RLS, grants, all policies, the deployed save_gtm_brain definition, and relevant auth logs. After checking the actual schema, apply supabase/migrations/202611090001_account_boundary.sql. It adds a restrictive account boundary even when permissive policies exist and requires matching payload ownership for future writes. It has NOT been applied in this session.

Review affected records privately with the owner. Establish where the work originated. Preserve a restricted backup before corrective changes. Do not automatically mark every legacy row as owned by its current row user, disclose another person's records to the reporting user, or delete records. The current signed-in email does not establish ownership of historical copies.

Restore only verified owners' contents after review, with explicit ownership markers and revision handling. Unreviewed content stays hidden. Direct API access to unmarked payloads under the same row owner still needs investigation; the migration does not classify historical content.

Use two separately authenticated disposable test accounts to confirm A cannot read/update B, including unfiltered SELECT and forged RPC payloads, and B starts blank. Check logout, account/tab switches, refresh, browser history, caches, and backup import. Never print real customer content.

## Evidence and limits

Live HTML served the previous isolation-2 assets. Anonymous SELECT returned HTTP 401. Local DOM tests and a real pinned-SDK transport test verify frontend behavior and per-account headers. Browser QA and authenticated two-user/RLS tests remain unverified: browser access is unavailable and the Supabase plugin is not connected.

## Live review — 2026-11-09

The existing project was inspected through its owner SQL dashboard. Before hardening:

- `gtm_brains` had the expected four columns, primary/foreign keys and JSON/revision checks. RLS was enabled but not forced. No non-internal triggers existed.
- Exactly three permissive policies limited SELECT, INSERT and UPDATE to `auth.uid() = user_id`. No broader row policy was found.
- `authenticated` nevertheless had ALL table privileges, including TRUNCATE, DELETE, REFERENCES and TRIGGER. RLS does not protect TRUNCATE. This was a real excessive grant, not proof of the reported mixing.
- The only save RPC overload was `save_gtm_brain(jsonb,bigint)`, SECURITY INVOKER, empty search path, auth.uid-based target and compare-and-swap revision handling. It did not validate payload ownership.
- The restrictive account boundary was absent; no `supabase_migrations.schema_migrations` relation existed, so there was no migration-ledger evidence of application.

Preservation: an exact copy of all three records and the security configuration was created in owner-controlled `privacy_incident.gtm_brains_snapshot_20261109` and `privacy_incident.security_snapshot_20261109`. These remain in the existing database, owned by postgres, RLS-enabled, with schema/table access revoked from PUBLIC, anon, authenticated and service_role. No customer payload was downloaded or printed. Snapshot count/restriction checks passed, and a server-side bidirectional comparison showed all payloads, user IDs, revisions and timestamps unchanged.

All three live payloads lacked accountOwnerId. Aggregate comparisons found no identical whole payloads (ignoring that marker) and no shared company IDs across rows. These comparisons neither establish content ownership nor rule out copied text or older mixing. No row has been relabelled, deleted or restored.

Historical source at `1fd76bda8d2fa3b7379d0b5705bfd4555a67c854` offered import of the shared legacy browser workspace into a newly signed-in account. Later source removed that path and pinned session data clients. This is a plausible mixing route, not a reproduced cause. Current row user_id/email is not sufficient recovery evidence; the schema provides only the latest payload/revision/timestamp, not content provenance.

Applied the prepared boundary's intended protection with the reviewed extension in `202611090002_privacy_quarantine.sql`: forced RLS; minimum authenticated SELECT/INSERT/UPDATE grants; ownership checks on both read eligibility and future writes; save RPC validates marker and revision; compare-and-swap retained. Unmarked/foreign payloads are also hidden from direct API queries. Service_role remains a trusted administrative bypass and must never be used in the client.

A narrowly scoped SECURITY DEFINER RPC, `get_gtm_brain_state()`, returns only the caller's state (no payload or supplied user ID). The app uses it when RLS returns no row, keeping a quarantined workspace in ownership review rather than offering to start over. It has an empty search path and no PUBLIC/anon execution grant.

Validation completed:

- Live SQL transaction using two synthetic authenticated-role identities: unfiltered and targeted read isolation, cross-account update/reassignment rejection, forged/missing-owner RPC rejection, missing-marker direct-write rejection, successful own CAS save and stale-revision rejection. A third synthetic legacy identity verified quarantine. All synthetic identities/rows were rolled back. See `supabase/tests/privacy_isolation.sql`.
- 34 local automated auth/sync tests passed, including account switches, pinned tokens, dirty caches, refresh, history clearing, foreign/unmarked backup rejection, and the new RLS-hidden quarantine path. Syntax, existing app verification and whitespace checks passed.

Still required: two genuinely authenticated disposable test accounts over HTTP and live browser switching/import/refresh checks; authorization-safe historical evidence for each affected item; verified recovery and subsequent live load. SQL role simulation is not an end-to-end authentication test. Auth access logs have not been correlated with a reproduction. Do not call this incident fixed or the workspace restored.

Recovery evidence needed: a pre-incident owner-held export or version history, original source documents/drafts with dates, or other independently attributable creation history. Compare within the restricted owner environment. Record the evidence and exact subset approved for restoration; do not infer ownership from a marker or row association. Keep unverified material quarantined and preserve the snapshot.

## Separate active workspace — 2026-11-09

The reporting owner stated there is no attributable historical backup and explicitly requested a fresh empty workspace. Historical recovery remains UNRESOLVED. No old payload was certified, relabelled, moved or overwritten.

`202611090003_separate_active_workspace.sql` creates `gtm_active_brains` and separate state/save RPCs. The signed-in owner's identity was observed from the app's server-verified identity display. One new empty active record was provisioned for that account, with independently generated company/workspace IDs. The old `gtm_brains` rows and restricted snapshots remain untouched.

The active table has forced RLS, own-account permissive and restrictive policies, minimum SELECT/INSERT/UPDATE grants, owner/workspace metadata constraints, and a SECURITY INVOKER compare-and-swap save RPC. The state RPC exposes only the caller's state. Other existing quarantined accounts remain in ownership review until separately provisioned; no historical data is migrated automatically.

The frontend now reads/writes only active storage. A new cache namespace includes project, account and workspace generation. Previous browser caches are preserved but never loaded into the active workspace. Backup imports require both the same account and active workspace generation; an older same-account backup cannot silently reintroduce quarantined work.

Validation before deployment: 35 automated tests pass; syntax checks, existing app verification and whitespace checks pass. The live SQL rollback suite in `supabase/tests/active_workspace_isolation.sql` passes for two synthetic authenticated-role identities, including cross-account queries/updates/forged RPCs, stale revision rejection, and old-generation save rejection. This remains SQL role simulation, not an HTTP login test.

`/privacy-check.html` is a manual live-API test harness for a separately signed-in test account. It uses only public configuration, keeps its session in memory, clears password inputs, displays pass/fail results rather than workspace contents, and signs out at completion. It cannot run privileged operations. Do not enter credentials in chat or log them. Live owner save/reload, fresh sign-in and second-account HTTP verification must be recorded after observation; do not infer them from this preparation.

Live follow-up for the fresh workspace: Site version 8 was deployed successfully. The owner's existing signed-in session was server-verified and loaded the separate empty workspace. A synthetic offer value was entered through the normal company-knowledge form, saved until the UI reported all changes saved, and survived a full page reload. The test value was then cleared through the same form and saved. This verifies real owner-session UI save/reload, not a fresh credential sign-in. Fresh owner sign-in and the second-account live-API harness are still awaiting user-entered credentials. Historical recovery remains UNRESOLVED.

## Self-service correction — 2026-11-09

Failure found: existing quarantined users were authenticated successfully but blocked by both the ownership-review gate and the active creation RPC's empty-only guard. Only the reporting owner's manually provisioned workspace could open.

Migration `202611090004_self_service_fresh_workspace.sql` permits a first active insert for both `empty` and `ownership_review` states. It does not read or change legacy payloads. The account UI now offers an explicit “Create a separate empty workspace” action, re-verifies the current account, saves only newly generated empty content with a new workspace ID, and reloads it from active storage. Existing active workspaces still cannot be overwritten through the creation path. Failed creation stays locked and retryable. The historical ownership review remains unresolved.

The manual verification page now tests the second signed-in account's own creation (if needed), synthetic save, independent API read and cleanup, followed by cross-account direct reads/updates, forged inserts/RPCs and sign-out denial. It does not display or log any workspace payload. Credentials must be entered by the account holder in the page.

37 automated tests pass. Live SQL self-service and account-boundary checks and final browser verification are recorded separately after observation. The verification tab was inspected and remained at its empty sign-in form; no second-account browser login has occurred or been claimed. The assistant has no independently controlled email/password account.
