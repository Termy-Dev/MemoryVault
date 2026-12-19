import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { openCatalog, previewKey } from '../lib/catalog.ts';
import { importPhoto, inputFiles } from '../lib/importer.ts';

test('preserves bytes, makes an oriented WebP, deduplicates paths across restarts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memoryvault-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'vault');
  const bytes = await sharp({ create: { width: 900, height: 450, channels: 3, background: '#2c6054' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const hash = createHash('sha256').update(bytes).digest('hex');
  const source = join(dir, 'fixture.jpg'), alias = join(dir, 'copy.jpg');
  await writeFile(source, bytes);
  await writeFile(alias, bytes);
  let db = openCatalog(root);
  try {
    assert.equal(await importPhoto(db, root, source), 'imported');
    db.close();
    db = openCatalog(root);
    assert.equal(await importPhoto(db, root, alias), 'duplicate');
    assert.equal(await importPhoto(db, root, source), 'duplicate');
    const rows = db.prepare('SELECT * FROM assets').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sha256, hash);
    assert.equal(rows[0].mime, 'image/jpeg');
    assert.equal(rows[0].bytes, bytes.length);
    assert.deepEqual(await readFile(join(root, String(rows[0].original_key))), bytes);
    const preview = await sharp(await readFile(join(root, previewKey(hash)))).metadata();
    assert.deepEqual([preview.format, preview.width, preview.height, preview.exif], ['webp', 320, 640, undefined]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sources').get()?.n, 2);
    const found = [];
    for await (const path of inputFiles(dir, root)) found.push(path);
    assert.deepEqual(found.sort(), [alias, source].sort());
  } finally { db.close(); }
});

test('preview failure leaves the source intact and the catalog empty', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memoryvault-error-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'vault'), source = join(dir, 'broken.jpg');
  await writeFile(source, 'invalid');
  const db = openCatalog(root);
  try {
    await assert.rejects(importPhoto(db, root, source));
    assert.equal(await readFile(source, 'utf8'), 'invalid');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assets').get()?.n, 0);
    assert.deepEqual(await readdir(join(root, 'staging')), []);
  } finally { db.close(); }
});

test('retry after partial object publication completes the same asset', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memoryvault-retry-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'vault'), source = join(dir, 'fixture.png');
  await sharp({ create: { width: 3, height: 2, channels: 3, background: 'white' } }).png().toFile(source);
  const db = openCatalog(root);
  try {
    const blocker = join(root, 'previews');
    await writeFile(blocker, 'fixture blocks the preview directory');
    await assert.rejects(importPhoto(db, root, source));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assets').get()?.n, 0);
    await rm(blocker);
    await mkdir(blocker);
    assert.equal(await importPhoto(db, root, source), 'imported');
    assert.equal(await importPhoto(db, root, source), 'duplicate');
  } finally { db.close(); }
});
