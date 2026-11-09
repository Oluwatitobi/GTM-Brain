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
