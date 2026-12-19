import { join } from 'node:path';
import sharp from 'sharp';
import { captureDate } from '../lib/capture-date.ts';
import { openCatalog, vaultRoot } from '../lib/catalog.ts';

const root = vaultRoot();
const db = openCatalog(root);
let cursor = '', checked = 0, dated = 0, failed = 0;
try {
  const pending = db.prepare(`SELECT sha256,original_key FROM assets
    WHERE capture_checked=0 AND sha256>? ORDER BY sha256 LIMIT 128`);
  const update = db.prepare(`UPDATE assets SET captured_at=?,capture_offset=?,capture_checked=1
    WHERE sha256=? AND capture_checked=0`);
  while (true) {
    const rows = pending.all(cursor);
    if (!rows.length) break;
    for (const row of rows) {
      cursor = String(row.sha256);
      try {
        const metadata = await sharp(join(root, String(row.original_key))).metadata();
        const date = await captureDate(metadata.exif);
        if (update.run(date.capturedAt, date.offset, cursor).changes) {
          checked++;
          if (date.capturedAt) dated++;
        }
      } catch (error) {
        failed++;
        console.error(cursor, error instanceof Error ? error.message : String(error));
      }
    }
  }
  console.log({ checked, dated, failed });
  if (failed) process.exitCode = 1;
} finally { db.close(); }
