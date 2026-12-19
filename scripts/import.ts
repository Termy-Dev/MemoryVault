import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { openCatalog, vaultRoot } from '../lib/catalog.ts';
import { inputFiles } from '../lib/importer.ts';
import { drainJobs } from '../lib/jobs.ts';

const input = process.argv[2];
if (!input) throw new Error('Usage: npm run import -- <file-or-directory|--resume|--errors>');
const root = vaultRoot();
const db = openCatalog(root);
try {
  if (input === '--errors') {
    for (const row of db.prepare("SELECT path,error FROM import_jobs WHERE status='failed' ORDER BY id DESC LIMIT 50").iterate()) {
      console.log(row.path, row.error);
    }
  } else {
    const resume = input === '--resume';
    const batch = resume ? null : randomUUID();
    const isInbox = !resume && resolve(input) === resolve('inbox');
    if (isInbox) await mkdir(input, { recursive: true });
    if (!resume) {
      const enqueue = db.prepare('INSERT INTO import_jobs (batch, path) VALUES (?, ?)');
      for await (const path of inputFiles(input, root)) enqueue.run(batch, path);
    }
    const summary = await drainJobs(db, root, batch);
    console.log(summary);
    if (isInbox && summary.imported + summary.duplicates + summary.failed === 0) {
      console.log('Add photos to ./inbox or run node scripts/demo.ts, then run the import again.');
    }
    if (summary.failed) process.exitCode = 1;
  }
} catch (error) {
  console.error('Import failed:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally { db.close(); }
