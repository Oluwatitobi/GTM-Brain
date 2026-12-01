-- One shared SQLite/D1 database; every private row is scoped by verified account/workspace.
CREATE TABLE tenants(tenant TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE snapshots(tenant TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(tenant,revision));
CREATE TABLE nodes(tenant TEXT NOT NULL,revision INTEGER NOT NULL,id TEXT NOT NULL,company_id TEXT NOT NULL,kind TEXT NOT NULL,label TEXT NOT NULL,data TEXT NOT NULL,active INTEGER NOT NULL,PRIMARY KEY(tenant,revision,id));
CREATE INDEX node_company ON nodes(tenant,revision,company_id,kind,active);
CREATE TABLE edges(tenant TEXT NOT NULL,revision INTEGER NOT NULL,source TEXT NOT NULL,relation TEXT NOT NULL,target TEXT NOT NULL,PRIMARY KEY(tenant,revision,source,relation,target));
CREATE INDEX edge_target ON edges(tenant,revision,target);
CREATE TABLE documents(id TEXT NOT NULL,tenant TEXT NOT NULL,revision INTEGER NOT NULL,company_id TEXT NOT NULL,title TEXT NOT NULL,source TEXT NOT NULL,metadata TEXT NOT NULL,upload_id TEXT,created_at TEXT NOT NULL,PRIMARY KEY(tenant,id));
CREATE INDEX document_company ON documents(tenant,company_id,revision);
CREATE TABLE chunks(id INTEGER PRIMARY KEY,tenant TEXT NOT NULL,document_id TEXT NOT NULL,ordinal INTEGER NOT NULL,body TEXT NOT NULL,start_offset INTEGER NOT NULL,end_offset INTEGER NOT NULL,UNIQUE(tenant,document_id,ordinal));
CREATE INDEX chunk_document ON chunks(tenant,document_id);
CREATE VIRTUAL TABLE chunk_fts USING fts5(body,content='chunks',content_rowid='id');
CREATE TRIGGER chunks_ai AFTER INSERT ON chunks BEGIN INSERT INTO chunk_fts(rowid,body) VALUES(new.id,new.body); END;
CREATE TABLE uploads(tenant TEXT NOT NULL,company_id TEXT NOT NULL,upload_id TEXT NOT NULL,part INTEGER NOT NULL,bytes BLOB NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(tenant,upload_id,part));
