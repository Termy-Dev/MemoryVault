import type { DatabaseSync } from 'node:sqlite';
import { lstat, readdir, realpath, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

export async function cleanStaging(root: string, db: DatabaseSync, now = Date.now()) {
  const parent = join(await realpath(root), 'staging');
  try { if (await realpath(parent) !== parent) throw new Error('Unexpected staging link'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0; throw error; }
  let cleaned = 0;
  const owner = db.prepare('SELECT status,attempts,ready_at FROM import_jobs WHERE id=?');
  for (const entry of await readdir(parent, { withFileTypes: true })) {
    const match = /^job-(\d+)-(\d+)-[a-zA-Z0-9]{6}$/.exec(entry.name);
    if (!match || !entry.isDirectory()) continue;
    const directory = join(parent, entry.name);
    if (await realpath(directory) !== directory || now - (await lstat(directory)).mtimeMs < 86_400_000) continue;
    const job = owner.get(Number(match[1]));
    if (!job || (job.status === 'running' && job.attempts === Number(match[2]) && Number(job.ready_at) > now)) continue;
    const files = await readdir(directory, { withFileTypes: true });
    if (files.some(f => !f.isFile() || !['original','thumb.webp'].includes(f.name))) continue;
    for (const file of files) await unlink(join(directory, file.name));
    await rmdir(directory);
    cleaned++;
  }
  return cleaned;
}
