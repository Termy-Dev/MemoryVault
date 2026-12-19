import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { vaultRoot } from './catalog.ts';

export const sessionSeconds = 12 * 60 * 60;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

function authDb() {
  const root = vaultRoot();
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, 'auth.sqlite'));
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, reset_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);`);
  return db;
}

export function initializeOwner(rotate = false) {
  // The generated credential has 256 bits of entropy. Only its digest is stored.
  const password = randomBytes(32).toString('base64url');
  const db = authDb();
  try {
    db.exec('BEGIN IMMEDIATE');
    if (!rotate && db.prepare('SELECT 1 FROM owner').get()) throw new Error('Already initialized. Use --rotate to replace the password.');
    db.prepare('INSERT OR REPLACE INTO owner (id,digest) VALUES (1,?)').run(hash(password));
    db.exec('DELETE FROM sessions; COMMIT');
    return password;
  } finally { db.close(); }
}

export function signIn(password: string, now = Date.now()) {
  const db = authDb();
  try {
    db.exec('BEGIN IMMEDIATE');
    const owner = db.prepare('SELECT * FROM owner').get();
    if (!owner) return { status: 503 } as const;
    const active = Number(owner.reset_at) > now;
    if (active && Number(owner.attempts) >= 5) return { status: 429 } as const;
    if (!timingSafeEqual(Buffer.from(String(owner.digest), 'hex'), Buffer.from(hash(password), 'hex'))) {
      db.prepare('UPDATE owner SET attempts=?,reset_at=?').run(active ? Number(owner.attempts)+1 : 1,
        active ? Number(owner.reset_at) : now + 60_000);
      db.exec('COMMIT');
      return { status: 401 } as const;
    }
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
    db.prepare('INSERT INTO sessions VALUES (?,?)').run(hash(token), now + sessionSeconds * 1000);
    db.exec('UPDATE owner SET attempts=0,reset_at=0; COMMIT');
    return { status: 200, token } as const;
  } finally { db.close(); }
}

export function authorized(token?: string) {
  if (!token || !/^[\w-]{43}$/.test(token)) return false;
  const db = authDb();
  try { return !!db.prepare('SELECT 1 FROM sessions WHERE digest=? AND expires>?').get(hash(token), Date.now()); }
  finally { db.close(); }
}

export function signOut(token: string) {
  const db = authDb();
  try { db.prepare('DELETE FROM sessions WHERE digest=?').run(hash(token)); }
  finally { db.close(); }
}
