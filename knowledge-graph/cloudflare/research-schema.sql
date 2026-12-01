CREATE TABLE IF NOT EXISTS research_jobs(
 tenant TEXT NOT NULL,company_id TEXT NOT NULL,website TEXT NOT NULL,name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued',queue TEXT NOT NULL DEFAULT '[]',visited TEXT NOT NULL DEFAULT '[]',
 pages INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',next_due TEXT NOT NULL,
 lease_until TEXT,updated_at TEXT NOT NULL,PRIMARY KEY(tenant,company_id));
CREATE INDEX IF NOT EXISTS research_due ON research_jobs(status,next_due,lease_until);
CREATE TABLE IF NOT EXISTS auto_sources(tenant TEXT NOT NULL,company_id TEXT NOT NULL,url TEXT NOT NULL,document_id TEXT NOT NULL,hash TEXT NOT NULL,fetched_at TEXT NOT NULL,PRIMARY KEY(tenant,company_id,url));
CREATE TABLE IF NOT EXISTS identities(tenant TEXT NOT NULL,kind TEXT NOT NULL,identity TEXT NOT NULL,node_id TEXT NOT NULL,PRIMARY KEY(tenant,kind,identity));
CREATE TABLE IF NOT EXISTS claims(id TEXT NOT NULL,tenant TEXT NOT NULL,company_id TEXT NOT NULL,node_id TEXT NOT NULL,relation TEXT NOT NULL,quote TEXT NOT NULL,source TEXT NOT NULL,observed_at TEXT NOT NULL,confidence TEXT NOT NULL,document_id TEXT NOT NULL,PRIMARY KEY(tenant,id));
CREATE INDEX IF NOT EXISTS claim_company ON claims(tenant,company_id,observed_at);
CREATE TABLE IF NOT EXISTS analysis_runs(tenant TEXT NOT NULL,document_id TEXT NOT NULL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL,PRIMARY KEY(tenant,document_id));
