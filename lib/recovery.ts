import { backup, DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, realpath, rename, readFile, writeFile, rmdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { openCatalog, previewKey } from './catalog.ts';
import { stageOriginal } from './storage.ts';

const fields = ['sha256','filename','mime','bytes','width','height','imported_at','original_key','preview_key',
  'captured_at','capture_offset','capture_checked'] as const;
type Asset = Record<typeof fields[number], string | number | null>;
const digest = /^[0-9a-f]{64}$/;
const extensions = new Map([['image/jpeg','jpg'], ['image/png','png'], ['image/webp','webp']]);

function validate(asset: Asset) {
  const hash = String(asset.sha256);
  const ext = extensions.get(String(asset.mime));
  if (!digest.test(hash) || !ext || asset.original_key !== 'originals/' + hash.slice(0, 2) + '/' + hash + '.' + ext ||
      asset.preview_key !== previewKey(hash)) throw new Error('Invalid manifest object key');
}

async function copyObject(source: string, dest: string, key: string, expected?: string) {
  const path = join(source, key);
  if (await realpath(path) !== path) throw new Error('Unexpected link in object path: ' + key);
  await mkdir(dirname(join(dest, key)), { recursive: true });
  const result = await stageOriginal(path, join(dest, key));
  if (expected && result.hash !== expected) throw new Error('Checksum mismatch: ' + key);
  return result;
}

export async function exportBackup(root: string, destination: string) {
  const source = await realpath(root);
  const target = resolve(destination);
  // Reserve a new output directory. A completion record is written last.
  const live = new DatabaseSync(join(source, 'catalog.sqlite'), { readOnly: true });
  try {
    await mkdir(target, { mode: 0o700 });
    await backup(live, join(target, 'catalog.sqlite'));
  } finally { live.close(); }
  // Migrate the snapshot copy so a backup can include an older catalog.
  const db = openCatalog(target);
  const manifest = await open(join(target, 'catalog.ndjson'), 'wx', 0o600);
  const checksum = createHash('sha256');
  let count = 0;
  try {
    const paths = db.prepare('SELECT path FROM sources WHERE sha256=? ORDER BY path');
    for (const row of db.prepare('SELECT ' + fields.join(',') + ' FROM assets ORDER BY sha256').iterate()) {
      const asset = row as Asset;
      validate(asset);
      const original = await copyObject(source, target, String(asset.original_key), String(asset.sha256));
      if (original.bytes !== asset.bytes) throw new Error('Original size mismatch');
      const preview = await copyObject(source, target, String(asset.preview_key));
      const line = JSON.stringify({ asset, sources: paths.all(asset.sha256).map(r => r.path), previewHash: preview.hash }) + '\n';
      checksum.update(line);
      await manifest.writeFile(line);
      count++;
    }
  } finally { await manifest.close(); db.close(); }
  await writeFile(join(target, 'snapshot.json'), JSON.stringify({ version: 1, count, sha256: checksum.digest('hex') }), { flag: 'wx' });
  return count;
}

export async function rebuild(snapshot: string, destination: string) {
  const source = await realpath(snapshot);
  const index = JSON.parse(await readFile(join(source, 'snapshot.json'), 'utf8'));
  if (index.version !== 1 || !Number.isSafeInteger(index.count) || index.count < 0 || !digest.test(index.sha256))
    throw new Error('Invalid snapshot header');
  const target = resolve(destination);
  await mkdir(target, { mode: 0o700 });
  const temporary = join(target, '.rebuilding');
  const db = openCatalog(temporary);
  let count = 0;
  const checksum = createHash('sha256');
  const stream = createReadStream(join(source, 'catalog.ndjson'));
  try {
    db.exec('BEGIN IMMEDIATE');
    const insert = db.prepare('INSERT INTO assets (' + fields.join(',') + ') VALUES (' + fields.map(() => '?').join(',') + ')');
    const addSource = db.prepare('INSERT INTO sources VALUES (?, ?)');
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      checksum.update(line + '\n');
      const { asset, sources, previewHash } = JSON.parse(line);
      validate(asset);
      if (!Array.isArray(sources) || !sources.every(s => typeof s === 'string') || !digest.test(previewHash))
        throw new Error('Invalid asset manifest');
      const original = await copyObject(source, target, asset.original_key, asset.sha256);
      if (original.bytes !== asset.bytes) throw new Error('Original size mismatch');
      await copyObject(source, target, asset.preview_key, previewHash);
      insert.run(...fields.map(f => asset[f]));
      for (const path of sources) addSource.run(asset.sha256, path);
      count++;
    }
    if (checksum.digest('hex') !== index.sha256 || count !== index.count) throw new Error('Incomplete or damaged manifest');
    db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)');
  } finally { stream.destroy(); db.close(); }
  await rename(join(temporary, 'catalog.sqlite'), join(target, 'catalog.sqlite'));
  await rmdir(temporary);
  return count;
}
