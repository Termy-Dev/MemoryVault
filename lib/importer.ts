import { mkdir, mkdtemp, rm, realpath, lstat, opendir, statfs } from 'node:fs/promises';
import { basename, join, relative, isAbsolute, sep, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { previewKey } from './catalog.ts';
import { captureDate } from './capture-date.ts';
import { localStorage, stageOriginal } from './storage.ts';

// Release staging files promptly on Windows after decoding.
sharp.cache({ files: 0 });

const extensions = new Map([['jpeg', 'jpg'], ['png', 'png'], ['webp', 'webp']]);

export async function importPhoto(db: DatabaseSync, root: string, source: string, stagingPrefix = 'photo-') {
  const staging = join(root, 'staging');
  await mkdir(staging, { recursive: true });
  const disk = await statfs(staging);
  const available = disk.bavail * disk.bsize - 64 * 1024 * 1024;
  if ((await lstat(source)).size > available) throw new Error('Insufficient vault space for staging and 64 MiB reserve');
  const work = await mkdtemp(join(staging, stagingPrefix));
  try {
    const staged = join(work, 'original');
    const { hash, bytes } = await stageOriginal(source, staged, available);
    const addSource = db.prepare('INSERT OR IGNORE INTO sources VALUES (?, ?)');
    if (db.prepare('SELECT 1 FROM assets WHERE sha256=?').get(hash)) {
      addSource.run(hash, resolve(source));
      return 'duplicate';
    }
    const metadata = await sharp(staged).metadata();
    const extension = extensions.get(metadata.format);
    if (!extension) throw new Error('Unsupported photo format');
    const date = await captureDate(metadata.exif);
    const thumbnail = join(work, 'thumb.webp');
    await sharp(staged).rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 }).toFile(thumbnail);
    const storage = localStorage(root);
    const key = 'originals/' + hash.slice(0, 2) + '/' + hash + '.' + extension;
    await storage.putFile(key, staged);
    await storage.putFile(previewKey(hash), thumbnail);
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(`INSERT OR IGNORE INTO assets
        (sha256, filename, mime, bytes, width, height, imported_at, original_key, preview_key,
         captured_at, capture_offset, capture_checked)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`).run(hash, basename(source), 'image/' + metadata.format,
          bytes, metadata.width, metadata.height, new Date().toISOString(), key, previewKey(hash), date.capturedAt, date.offset);
      addSource.run(hash, resolve(source));
      db.exec('COMMIT');
      return row.changes ? 'imported' : 'duplicate';
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function* inputFiles(input: string, root: string): AsyncGenerator<string> {
  const info = await lstat(input);
  if (info.isSymbolicLink()) return;
  const path = await realpath(input);
  const rel = relative(await realpath(root), path);
  if (!(rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel))) return;
  if (info.isFile()) yield path;
  if (info.isDirectory()) {
    for await (const entry of await opendir(path)) {
      if (entry.isFile() || entry.isDirectory()) yield* inputFiles(join(path, entry.name), root);
    }
  }
}
