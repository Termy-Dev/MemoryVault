import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { captureDate } from '../lib/capture-date.ts';
import { openCatalog } from '../lib/catalog.ts';
import { importPhoto } from '../lib/importer.ts';

function photo(date: string, offset?: string) {
  const tags: Record<string, string> = { DateTimeOriginal: date };
  if (offset) tags.OffsetTimeOriginal = offset;
  return sharp({ create: { width: 5, height: 5, channels: 3, background: 'white' } }).withExif({ IFD2: tags });
}

test('reads camera wall time and treats invalid or absent metadata as unknown', async () => {
  for (const [date, offset, expectedDate, expectedOffset] of [
    ['2024:02:29 00:01:02', undefined, '2024-02-29T00:01:02', null],
    ['2018:01:02 03:04:05', '+02:99', '2018-01-02T03:04:05', null],
    ['2019:02:29 00:01:02', '+00:00', null, null],
  ] as const) {
    const bytes = await photo(date, offset).jpeg().toBuffer();
    assert.deepEqual(await captureDate((await sharp(bytes).metadata()).exif), { capturedAt: expectedDate, offset: expectedOffset });
  }
  assert.deepEqual(await captureDate(Buffer.from('invalid')), { capturedAt: null, offset: null });
});

test('orders known offsets across midnight and backfills old rows only once', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'memoryvault-dates-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(dir, 'vault'), db = openCatalog(root);
  try {
    for (const [name, date, offset] of [
      ['a', '2010:01:02 00:01:00', '+05:30'],
      ['b', '2010:01:01 23:59:00', '-01:00'],
    ]) {
      const file = join(dir, name + '.jpg');
      await photo(date, offset).jpeg().toFile(file);
      await importPhoto(db, root, file);
    }
    const rows = db.prepare('SELECT filename,timeline_at FROM assets ORDER BY timeline_at DESC').all();
    assert.deepEqual(rows.map(r => [r.filename, r.timeline_at]), [
      ['b.jpg', '2010-01-02T00:59:00.000Z'], ['a.jpg', '2010-01-01T18:31:00.000Z'],
    ]);
    db.exec("UPDATE assets SET captured_at=NULL,capture_offset=NULL,capture_checked=0 WHERE filename='a.jpg'");
    const run = () => execFileSync(process.execPath, ['scripts/backfill-dates.ts'],
      { env: { ...process.env, VAULT_DIR: root }, encoding: 'utf8' });
    assert.match(run(), /checked: 1, dated: 1, failed: 0/);
    assert.match(run(), /checked: 0, dated: 0, failed: 0/);
    assert.equal(db.prepare("SELECT capture_offset FROM assets WHERE filename='a.jpg'").get()?.capture_offset, '+05:30');
  } finally { db.close(); }
});
