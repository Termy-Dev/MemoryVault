import { requireSession } from '../../lib/session';
import Link from 'next/link';
import { basename } from 'node:path';
import { openCatalog } from '../../lib/catalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function Imports() {
  await requireSession();
  const db = openCatalog();
  try {
    const counts = db.prepare('SELECT status, count(*) AS n FROM import_jobs GROUP BY status').all();
    const failures = db.prepare("SELECT id,path,attempts FROM import_jobs WHERE status='failed' ORDER BY id DESC LIMIT 20").all();
    return <main><Link href="/">Photo library</Link><div className="heading"><h1>Import status</h1></div>
      {counts.length === 0 ? <p>No import jobs recorded yet.</p> : <dl className="grid gap-3 sm:grid-cols-3">
        {counts.map(row => <div key={String(row.status)}><dt className="capitalize">{String(row.status)}</dt>
          <dd className="text-2xl">{String(row.n)}</dd></div>)}</dl>}
      {failures.length > 0 && <section className="mt-8"><h2>Recent failures</h2>
        <p>Run <code>npm run import -- --errors</code> for details. Import the file again after correcting the issue.</p>
        <ul>{failures.map(row => <li key={String(row.id)}>{basename(String(row.path))} · Attempts: {String(row.attempts)}</li>)}</ul>
      </section>}
    </main>;
  } finally { db.close(); }
}
