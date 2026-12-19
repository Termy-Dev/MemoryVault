import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { openCatalog } from '../lib/catalog.ts';
import { claimJob } from '../lib/jobs.ts';

test('resume reclaims an interrupted import, leaves completed jobs alone and persists failures', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memoryvault-jobs-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(dir, 'vault'), photo = join(dir, 'photo.png'), bad = join(dir, 'bad.png');
  await sharp({ create: { channels: 3, background: 'white', width: 4, height: 3 } }).png().toFile(photo);
  await writeFile(bad, 'invalid');
  const db = openCatalog(root);
  try {
    const enqueue = db.prepare("INSERT INTO import_jobs (batch,path) VALUES ('first',?)");
    enqueue.run(await realpath(photo));
    const job = claimJob(db, 'first', 100);
    assert.ok(job);
    assert.equal(claimJob(db, null, 101), undefined);
    // Drop the database connection while the simulated worker owns an expired lease.
    enqueue.run(await realpath(bad));
  } finally { db.close(); }
  const run = (flag: string) => execFileSync(process.execPath, ['scripts/import.ts', flag],
    { env: { ...process.env, VAULT_DIR: root }, encoding: 'utf8', stdio: 'pipe' });
  assert.throws(() => run('--resume'), (e: { status?: number }) => e.status === 1);
  assert.match(run('--errors'), /bad\.png/);
  assert.match(run('--resume'), /imported: 0/);
  const reopened = openCatalog(root);
  try {
    const rows = reopened.prepare('SELECT status,attempts FROM import_jobs ORDER BY id').all();
    assert.deepEqual(rows.map(r => [r.status, r.attempts]), [['imported', 2], ['failed', 1]]);
    assert.equal(reopened.prepare('SELECT count(*) AS n FROM assets').get()?.n, 1);
  } finally { reopened.close(); }
});
