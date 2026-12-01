# Iconic GTM research graph

Persistent SQLite companion to the browser/Supabase app. Requires Node 24+. Install dependencies in this directory with `npm ci`, then run `npm test`. The original app deploys independently.

**Free hosted deployment:** [Cloudflare Workers + D1](cloudflare/README.md) runs at https://iconic-gtm-brain.iconic-gtm-cloudflare.workers.dev with persistent managed SQLite. The Node/Docker hosting instructions below are an alternative; the Node service has not been deployed.

## Shared app mode: every signed-in account

Use `serve-accounts` for the real application. It serves the existing `dist/` app and `/knowledge-api/*` from the same origin. The Research graph button uses the user's existing Supabase session. No shared service token, email allowlist, owner UUID or manual per-user setup is required. New accounts initialize on their first verified cloud workspace save.

Every request verifies the token with Supabase, reads only that user's active workspace through RLS, and opens a separate SQLite file under a SHA-256 account directory and workspace filename. Request parameters cannot select another owner/database. Account switches clear the panel and discard late results. Bulk uploads stop if the account changes. Cloud save/login events trigger a debounced sync; each research request also refreshes the graph if the cloud snapshot changed. Failed sync is retried by the next research request/save, without blocking normal cloud saves.

```powershell
$env:KG_SUPABASE_URL = 'https://YOUR_PROJECT.supabase.co'
$env:KG_SUPABASE_KEY = 'YOUR_PUBLISHABLE_KEY'
$env:KG_DATA_DIR = 'C:/persistent/iconic-research'
node knowledge-graph/cli.mjs serve-accounts
```

Open http://127.0.0.1:4781 and sign in normally. The shared mode never uses `KG_OWNER` or the manual database described below. To import a pre-existing local graph, use the seeding command in DEPLOYMENT.md; it verifies the stored owner/workspace and uses the same per-account path.

For network hosting, set `KG_HOST=0.0.0.0`, `KG_PUBLIC_ORIGIN=https://YOUR_APP_HOST`, and `PORT`. Terminate HTTPS at a reverse proxy that preserves the public Host header. Persist `KG_DATA_DIR`, run one Node instance per volume, and use a same-origin proxy if the static frontend is hosted separately. See [DEPLOYMENT.md](DEPLOYMENT.md). Until this persistent service is deployed, the new panel reports that the research service is unavailable; adding static files alone does not enable it for live users.

The API routes listed below have the prefix `/knowledge-api` in shared mode, and require the user's Supabase access token. Shared mode also provides `POST /knowledge-api/sync` and intentionally excludes the manual `/import` route: authoritative workspace data always comes from Supabase.

## Manual local database mode

From the repository root, in PowerShell:

```powershell
node knowledge-graph/cli.mjs import private-data/supabase-export.json YOUR_ACCOUNT_UUID
node knowledge-graph/cli.mjs companies
$env:KG_TOKEN = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node knowledge-graph/cli.mjs serve
```

Open http://127.0.0.1:4781 and enter `KG_TOKEN`. The local interface searches research, shows connections, uploads documents, records findings and imports later workspace backups. Tokens remain in memory. Set `KG_DB` to select another SQLite file; default `private-data/knowledge.sqlite` is relative to your working directory. Run commands from the repository root consistently. This is a single-account local service, bound to loopback with foreign origins and hostnames rejected.

## Model and retrieval

| SQLite table | Purpose |
| --- | --- |
| `nodes` | Companies, ten brain layers, sources, notes, prospects, motions, suggestions, revisions, activity, drafts, documents and findings |
| `edges` | Membership, recorded entity links, evidence sources and document/finding links |
| `snapshots`, `node_versions` | Immutable workspace snapshots and entity history |
| `documents` | Text, original uploaded bytes, deduplication, provenance, timestamps and entity/version metadata |
| `chunks`, `chunk_fts` | Overlapping passages, exact character offsets, FTS5/BM25 retrieval |
| `embeddings` | Optional provider-neutral semantic vectors |

All original company JSON is retained, including fields not yet mapped to entities. Relationships come from recorded links; the importer does not invent connections from prose. Source URLs are references, not automatically downloaded web archives. Imports atomically refresh the current workspace graph and preserve snapshots, entity versions and earlier evidence. Manual findings and document uploads survive later imports. Different content at the same source becomes a new version.

Current retrieval excludes removed/inactive workspace records and older versions. Uploaded documents and manual findings are append-only and remain searchable; consider their dates and confidence. Contradictions are preserved rather than automatically resolved.

`Graph.context` produces an evidence pack with related graph entities, source titles and `[document-id#chunk-N]` citations. It instructs a downstream assistant to cite evidence, distinguish inference and treat document text as untrusted data. No generative model is connected by default: the UI retrieves evidence rather than generating an answer. Full-text retrieval works without an API key.

`semantic.mjs` exports `indexEmbeddings(graph, modelIdentity, embed)` and `semanticSearch(graph, companyId, query, modelIdentity, embed)`. Supply an async function that maps an array of texts to an array of vectors. Pass semantic results to `graph.context(companyId, query, limit, results)` for reciprocal-rank hybrid retrieval. Model identity must include model/version/dimensions; change it when those change. No text leaves the machine unless your embedding function sends it elsewhere. Indexing is explicitly invoked; vector search currently scans in memory and suits small/medium research collections.

## Documents and new findings

```powershell
node knowledge-graph/cli.mjs ingest COMPANY_ID 'C:/research/report.pdf' 'C:/research/interview.docx'
node knowledge-graph/cli.mjs finding COMPANY_ID finding.json
node knowledge-graph/cli.mjs search COMPANY_ID 'pricing and alternatives'
node knowledge-graph/cli.mjs context COMPANY_ID 'What supports the ICP?'
node knowledge-graph/cli.mjs graph COMPANY_ID
```

Finding JSON: `{"title":"Customer interview","body":"Observed finding with context","source":"Interview 2026-12-01","confidence":"medium","links":[]}`. Links accept graph entity IDs from the same company.

Supported: searchable PDF; DOCX/PPTX/XLSX; ODT/ODP/ODS; RTF; HTML; EPUB; UTF-8 text, Markdown, CSV, TSV, JSON, JSONL, XML, YAML and logs. Parser versions are pinned by the lockfile. Original bytes remain in SQLite. Citations use extracted text offsets, not guaranteed original page numbers. Limits: 25 MB per file, 5 million extracted characters. Scans and images require OCR first; OCR is disabled. Decrypt encrypted documents first. Legacy DOC/XLS/PPT, audio/video and other binary formats need conversion. Universal format support is not claimed.

Future research can be appended with the CLI, UI, local API or `Graph.finding`/`Graph.document`. Shared mode syncs after cloud saves and on research requests. Manual local mode updates through backup import or explicit sync. No scheduled background watcher is installed.

## Supabase sync

SQLite is stored on disk separately from Supabase Postgres. Supabase remains the existing app's cloud store. Sync reads `gtm_active_brains` using a signed-in user's access token and existing RLS. It verifies identity at `/auth/v1/user`, filters to the configured owner, and checks account and workspace markers. It does not change Supabase data or schema.

```powershell
$env:KG_SUPABASE_URL = 'https://YOUR_PROJECT.supabase.co'
$env:KG_SUPABASE_KEY = 'YOUR_PUBLISHABLE_KEY'
$env:KG_SUPABASE_TOKEN = 'YOUR_SIGNED_IN_USER_ACCESS_TOKEN'
$env:KG_OWNER = 'YOUR_ACCOUNT_UUID'
node knowledge-graph/cli.mjs sync
```

Access tokens expire: obtain a fresh signed-in session token when needed. Never commit credentials, exports or SQLite databases. Old `gtm_brains` records lacking ownership markers are excluded, matching the app's privacy containment. See [Supabase API access controls](https://supabase.com/docs/guides/api/securing-your-api).

## Local API

All API routes require `Authorization: Bearer <KG_TOKEN>`.

| Method | Route | Use |
| --- | --- | --- |
| GET | `/api/companies` | Company IDs/labels |
| GET | `/api/stats` | Counts |
| GET | `/api/context?company=ID&q=QUESTION` | RAG evidence pack |
| GET | `/api/graph?company=ID&node=ENTITY_ID&depth=1` | Graph neighborhood (depth 0–3) |
| POST | `/api/documents?company=ID&name=report.pdf` | Raw file bytes; optional `source` query |
| POST | `/api/findings?company=ID` | Finding JSON |
| POST | `/api/import` | Same-account/workspace JSON |

Internet hosting requires a persistent Node service/volume and deployment-specific account authorization. The existing static/Supabase Edge deployment does not persist this SQLite file. Do not expose this local service directly to the internet.

## Backup and verification

```powershell
node knowledge-graph/cli.mjs backup 'C:/backups/iconic.sqlite'
node --test knowledge-graph/test/*.test.mjs
```

Backup uses SQLite's consistent backup API, including while WAL is active. Files contain private research and are not encrypted by this application; use device access controls. Tests cover imports, rollback, ownership, company isolation, current/history retrieval, sources, links, original files, extraction, embeddings, Supabase identity verification and local API boundaries.
