import type { DatabaseSync } from 'node:sqlite';
import { realpath, lstat } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { importPhoto } from './importer.ts';

const leaseMs = 30_000;
const maxAttempts = 3;
const transientErrors = new Set(['EBUSY', 'EAGAIN', 'EMFILE', 'ENFILE', 'ETIMEDOUT']);

export function claimJob(db: DatabaseSync, batch: string | null, now = Date.now()) {
  // A single UPDATE claims a row. Its attempt number fences stale workers.
  db.prepare(`UPDATE import_jobs SET status='failed', error='Worker stopped during final attempt'
    WHERE status='running' AND attempts >= ? AND ready_at <= ? AND (? IS NULL OR batch=?)`)
    .run(maxAttempts, now, batch, batch);
  const row = db.prepare(`UPDATE import_jobs SET status='running', attempts=attempts+1, ready_at=?
    WHERE id=(SELECT id FROM import_jobs WHERE status IN ('queued','running') AND ready_at<=?
      AND NOT EXISTS (SELECT 1 FROM import_jobs WHERE status='running' AND ready_at>?)
      AND attempts < ? AND (? IS NULL OR batch=?) ORDER BY ready_at,id LIMIT 1)
    RETURNING id,path,attempts`).get(now + leaseMs, now, now, maxAttempts, batch, batch);
  return row && { id: Number(row.id), path: String(row.path), attempt: Number(row.attempts) };
}

export async function drainJobs(db: DatabaseSync, root: string, batch: string | null) {
  const summary = { imported: 0, duplicates: 0, failed: 0 };
  const failedCount = () => Number(db.prepare("SELECT count(*) AS n FROM import_jobs WHERE status='failed'").get()?.n);
  const initialFailures = batch === null ? failedCount() : 0;
  const finish = db.prepare(`UPDATE import_jobs SET status=?, error=?, ready_at=?
    WHERE id=? AND attempts=? AND status='running'`);
  const renew = db.prepare(`UPDATE import_jobs SET ready_at=? WHERE id=? AND attempts=? AND status='running'`);
  while (true) {
    const job = claimJob(db, batch);
    if (!job) {
      const wake = db.prepare(`SELECT min(ready_at) AS time FROM import_jobs
        WHERE status IN ('queued','running') AND (? IS NULL OR batch=?)`).get(batch, batch)?.time;
      if (wake == null) break;
      await sleep(Math.max(250, Math.min(1000, Number(wake) - Date.now())));
      continue;
    }
    const heartbeat = setInterval(() => renew.run(Date.now() + leaseMs, job.id, job.attempt), leaseMs / 3);
    try {
      if (await realpath(job.path) !== job.path || !(await lstat(job.path)).isFile()) {
        throw new Error('Queued source changed location or type');
      }
      const result = await importPhoto(db, root, job.path, 'job-' + job.id + '-' + job.attempt + '-');
      if (finish.run(result, null, 0, job.id, job.attempt).changes) {
        if (result === 'imported') summary.imported++;
        else summary.duplicates++;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const retry = job.attempt < maxAttempts && transientErrors.has((error as NodeJS.ErrnoException)?.code || '');
      finish.run(retry ? 'queued' : 'failed', message, retry ? Date.now() + 1000 * 2 ** (job.attempt - 1) : 0,
        job.id, job.attempt);
      console.error(job.path, message);
    } finally { clearInterval(heartbeat); }
  }
  if (batch !== null) {
    // Another resume process may have helped finish this batch.
    const counts = db.prepare(`SELECT count(*) FILTER (WHERE status='imported') AS imported,
      count(*) FILTER (WHERE status='duplicate') AS duplicates,
      count(*) FILTER (WHERE status='failed') AS failed FROM import_jobs WHERE batch=?`).get(batch)!;
    return { imported: Number(counts.imported), duplicates: Number(counts.duplicates), failed: Number(counts.failed) };
  }
  summary.failed = failedCount() - initialFailures;
  return summary;
}
