# Free-tier deployment: Cloudflare Workers + D1

This is the preferred hosted deployment for the no-subscription requirement. D1 is persistent SQLite; Workers serves the existing app and account-authenticated research API from the same origin. Keep the Cloudflare account on Workers Free. No paid plan or Render service is required or provisioned by these files.

## Current deployment

Published on 2026-12-01 at https://iconic-gtm-brain.iconic-gtm-cloudflare.workers.dev using D1 `iconic-gtm-research` in WEUR. The owner's verified seven-company workspace was seeded into only that account/workspace's records. No other account receives that research. Public HTTPS checks passed: app and parser assets return 200, anonymous/invalid research sessions return 401, foreign origins return 403, and private database paths return 404. The owner reports adding the new Supabase redirect URL. Production signed-in browser behavior and a real second-account login still need verification.

## Current free limits

As checked on 2026-12-01: Workers Free has 100,000 requests/day and 10 ms CPU per invocation. D1 Free includes 5 million rows read/day, 100,000 written/day, 5 GB total storage across up to 10 databases, and a 500 MB cap per database. This app uses one shared database with account/workspace scoping on every private query. Free-tier exhaustion can interrupt requests; this is not unlimited free hosting.

Official limits: https://developers.cloudflare.com/d1/platform/pricing/ and https://developers.cloudflare.com/d1/platform/limits/ and https://developers.cloudflare.com/workers/platform/pricing/

## Deploy

1. Run `npm ci` in `knowledge-graph/` for the pinned document parser, then `npm ci` in this directory for the pinned Wrangler CLI.
2. Run `npx wrangler login` and authorize your Cloudflare account in the browser.
3. Run `npx wrangler d1 create iconic-gtm-research`.
4. Put its returned database UUID in `wrangler.jsonc` as `database_id`.
5. Run `npx wrangler d1 execute iconic-gtm-research --remote --file=schema.sql`. Apply this schema only to the new empty database; later schema changes need migrations.
6. Run `npm run deploy`. The build copies the pinned parser, PDF worker and licenses into static assets. No research data is bundled.
7. Add the resulting workers.dev URL (or custom domain) to Supabase's authorized Site/redirect URLs, following the existing SUPABASE-SETUP.md. Use the same existing Supabase project and publishable key. No service-role key is used.
8. Sign in. Your own verified workspace initializes automatically. Create a second/new account and check that research does not cross accounts. Upload a searchable PDF, retrieve it and restart/redeploy to confirm persistence.

Each user imports their own current Supabase workspace on first use. For an optional initial seed, `export-sql.mjs workspace.json OWNER_UUID private-output.sql` produces escaped, chunked SQL for a verified account; never commit the private SQL. The current owner's seven-company seed has already been applied. Old unowned cloud rows remain excluded.

## Document and RAG behavior

Documents are parsed locally in the user's browser with the pinned OfficeParser bundle and PDF worker, with remote assets and OCR disabled. Original bytes upload in 128 KiB authenticated parts into account/company-scoped D1 rows; extracted text is chunked for full-text retrieval. Limits: 25 MB original file and 250,000 extracted characters per document on the free hosted backend. Larger text documents need splitting. Empty/scanned PDFs require OCR first. Formats match the local service; unsupported binaries need conversion.

Imported workspace snapshots, graph entities, recorded links and source references are preserved by revision. A monotonic current-revision pointer prevents an older concurrent request from replacing new research. Search uses only current workspace records plus independent uploaded documents/findings. Every query includes the verified account/workspace; request parameters cannot select another account. Switching accounts clears the research panel and prevents later files in a bulk upload from reaching the new account.

Full-text cited evidence packs and graph retrieval work without a model API. Generated answers and semantic embeddings are not configured in the free hosted backend. The separate local SQLite library includes the optional embedding adapter. There is no assumption that an external AI provider is free.

Original upload parts are retained in `uploads` and linked through `documents.upload_id`; a failed/abandoned upload can leave incomplete parts. Administrators can remove old unreferenced parts using a scoped maintenance query. D1 snapshots accumulate and count toward storage, so monitor usage and define a retention policy before high-volume production use. Browser extraction avoids spending Workers CPU on document parsing, but large workspace syncs still need live free-tier CPU/usage monitoring.

## Validation status

Automated tests run graph/import/search SQL against real SQLite through a D1-shaped adapter, including two-account isolation, current/history selection, uploaded originals, monotonic revisions and Worker auth routing. Wrangler dry-run, local D1 schema execution, live deployment, live seed import, live full-text query and unauthenticated HTTPS checks passed. Real browser document parsing, sustained free-tier CPU performance and a real two-account production sign-in test remain to be verified.
