import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { openCatalog } from '../lib/catalog.ts';
import { importPhoto } from '../lib/importer.ts';
import { exportBackup, rebuild } from '../lib/recovery.ts';

test('snapshot preserves jobs and manifest-only recovery verifies bytes, dates and source aliases', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mv-recovery-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(dir,'live'), snapshot = join(dir,'snapshot'), restored = join(dir,'restored');
  const db = openCatalog(root);
  const input = join(dir, 'first.jpg'), alias = join(dir, 'copy.jpg');
  const bytes = await sharp({create:{width:12,height:10,channels:3,background:'orange'}})
    .withExif({IFD2:{DateTimeOriginal:'2018:12:31 21:00:00'}}).jpeg().toBuffer();
  try {
    await writeFile(input, bytes);
    await copyFile(input, alias);
    await importPhoto(db, root, input);
    await importPhoto(db, root, alias);
    db.prepare("INSERT INTO import_jobs(batch,path) VALUES ('pending',?)").run(input);
    assert.equal(await exportBackup(root,snapshot),1);
  } finally { db.close(); }
  const saved = openCatalog(snapshot);
  try {
    assert.equal(saved.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.equal(saved.prepare('SELECT status FROM import_jobs').get()?.status,'queued');
  } finally { saved.close(); }
  await rm(join(snapshot,'catalog.sqlite'));
  assert.equal(await rebuild(snapshot,restored),1);
  const rebuilt = openCatalog(restored);
  let key;
  try {
    const row = rebuilt.prepare('SELECT original_key,captured_at FROM assets').get()!;
    key = String(row.original_key);
    assert.equal(row.captured_at,'2018-12-31T21:00:00');
    assert.deepEqual(await readFile(join(restored,key)),bytes);
    assert.deepEqual(rebuilt.prepare('SELECT path FROM sources ORDER BY path').all().map(r=>r.path),[alias,input].sort());
  } finally { rebuilt.close(); }
  await assert.rejects(rebuild(snapshot,restored), {code:'EEXIST'});
  await writeFile(join(snapshot,key),'broken');
  const failed = join(dir,'failed');
  await assert.rejects(rebuild(snapshot,failed), /Checksum mismatch/);
  await assert.rejects(access(join(failed,'catalog.sqlite')), {code:'ENOENT'});
});
