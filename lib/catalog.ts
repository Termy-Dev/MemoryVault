import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function vaultRoot() {
  return resolve(/* turbopackIgnore: true */ process.env.VAULT_DIR || '.vault');
}

const migrations = [`
  CREATE TABLE assets (
    sha256 TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL,
    bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
    imported_at TEXT NOT NULL, original_key TEXT NOT NULL, preview_key TEXT NOT NULL
  );
  CREATE INDEX assets_recent ON assets(imported_at DESC, sha256);
  CREATE TABLE sources (
    sha256 TEXT NOT NULL REFERENCES assets(sha256), path TEXT NOT NULL,
    PRIMARY KEY (sha256, path)
  );
`, `
  CREATE TABLE import_jobs (
    id INTEGER PRIMARY KEY, batch TEXT NOT NULL, path TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','imported','duplicate','failed')),
    attempts INTEGER NOT NULL DEFAULT 0, ready_at INTEGER NOT NULL DEFAULT 0,
    error TEXT
  );
  CREATE INDEX import_ready ON import_jobs(status, ready_at, id);
  CREATE INDEX import_batch ON import_jobs(batch, status, ready_at);
`, `
  ALTER TABLE assets ADD COLUMN captured_at TEXT;
  ALTER TABLE assets ADD COLUMN capture_offset TEXT;
  ALTER TABLE assets ADD COLUMN capture_checked INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE assets ADD COLUMN timeline_at TEXT GENERATED ALWAYS AS (
    coalesce(strftime('%Y-%m-%dT%H:%M:%fZ', captured_at || coalesce(capture_offset, '')), imported_at)
  ) VIRTUAL;
  CREATE INDEX assets_timeline ON assets(timeline_at DESC, sha256);
`];

export function openCatalog(root = vaultRoot()) {
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(root, 'catalog.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON');
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) === migrations.length) return db;
    db.exec('BEGIN IMMEDIATE');
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (version > migrations.length) throw new Error('Catalog requires a newer MemoryVault');
    for (let i = version; i < migrations.length; i++) {
      db.exec(migrations[i]);
      db.exec('PRAGMA user_version=' + (i + 1));
    }
    db.exec('COMMIT');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function previewKey(hash: string) {
  return 'previews/' + hash + '/thumb.webp';
}
