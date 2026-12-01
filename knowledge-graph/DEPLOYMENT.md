# Shared account deployment

This service needs a persistent disk. The repository's existing Vercel configuration publishes only `dist/`; a static-only deployment cannot run SQLite on a persistent server. No live deployment or Supabase Auth configuration has been changed by this implementation.

## Container

Build from the repository root:

```sh
docker build -f knowledge-graph/Dockerfile -t iconic-research .
docker run --name iconic-research --restart unless-stopped \
  -p 127.0.0.1:4781:4781 \
  -v iconic-research-data:/data \
  -e KG_SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  -e KG_SUPABASE_KEY=YOUR_PUBLISHABLE_KEY \
  -e KG_PUBLIC_ORIGIN=https://YOUR_APP_HOST \
  iconic-research
```

Provide HTTPS at the public origin and preserve that hostname in the proxy Host header. Route the entire app to this service, or proxy only `/knowledge-api/*` from the existing app origin to this service while deploying updated `dist/` there. The API deliberately rejects cross-origin access and does not accept an arbitrary project URL from a browser.

Configure Supabase's Site URL and authorized auth/OAuth callback URLs for the chosen public app hostname using the existing SUPABASE-SETUP.md instructions. Reuse the same Supabase project and publishable key as `dist/auth-config.js`. Never use a service-role key. No new Supabase tables or RLS changes are required.

Run a single service instance against each SQLite volume. Multiple processes/replicas require an external per-account lock and coordination to prevent interleaved snapshot refreshes; that is not included. Keep the data volume private and back it up regularly. Do not place it under `dist/` or add it to Git.

## Seed the owner's existing graph

The delivered database includes the owner's already-imported seven-company workspace. After configuring `KG_DATA_DIR`, seed the verified per-account location:

```powershell
node knowledge-graph/seed.mjs 'C:/path/to/iconic-gtm-knowledge.sqlite'
```

The seed command derives account/workspace IDs from database metadata, refuses an existing destination, and uses SQLite's consistent backup API. New accounts never receive this seed; their own databases are created from their own Supabase workspace. Back up and stop the destination service before any manual restoration.

## Release checks

1. Run `npm ci` at the repository root, then `npm test` and `node verify.cjs`.
2. Run `npm ci` and `npm test` in `knowledge-graph/`.
3. Start the service against the production Supabase project and sign in with two distinct test accounts, including a newly created account.
4. Save a company, open Research graph, upload a searchable PDF, save a finding and retrieve it. Switch accounts and confirm the other account sees none of the first account's research, even for matching company IDs.
5. Restart the container and confirm uploads/findings persist.
6. Confirm anonymous requests to `/knowledge-api/companies` return 401 and private SQLite paths return 404.

Account identity, new account initialization and isolation have automated tests with a simulated Supabase transport. Live two-account sign-in, deployment TLS/proxy configuration and container restart persistence require the deployment environment and are not claimed as completed.

## RAG configuration

FTS5 retrieval and graph evidence packs work immediately. Semantic indexing is an optional library adapter and no generative model is configured. Connect an embedding/answering provider separately if generated answers are needed. Scanned documents require OCR before upload.
