import { requireSession } from '../lib/session';
import Link from 'next/link';
import { openCatalog } from '../lib/catalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const pageSize = 48;

export default async function Gallery({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireSession();
  const requested = Number((await searchParams).page);
  const db = openCatalog();
  try {
    const total = Number(db.prepare('SELECT count(*) AS total FROM assets').get()?.total);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1;
    const rows = db.prepare(`SELECT sha256, filename, width, height, captured_at, capture_offset, imported_at FROM assets
      ORDER BY timeline_at DESC, sha256 LIMIT ? OFFSET ?`).all(pageSize, (page - 1) * pageSize);
    return <main><div className="heading"><h1>Photo library</h1><p>{total} {total === 1 ? 'photo' : 'photos'}</p></div>
      <div className="mb-6 flex gap-6"><Link href="/imports">Import status</Link><form method="post" action="/session"><button name="action" value="logout">Sign out</button></form></div>
      {total === 0 ? <section className="empty"><h2>Import your first photo</h2>
        <p>From the project directory, run <code>npm run import -- ./inbox</code>, then refresh the library.</p>
        </section> : <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map(row => <li key={String(row.sha256)}><figure>
            {/* eslint-disable-next-line @next/next/no-img-element -- Serve the private WebP directly. */}
            <img src={'/preview/' + row.sha256} alt={String(row.filename)} loading="lazy" />
            <figcaption><div><strong>{String(row.filename)}</strong>
              <p><small>{row.captured_at
                ? 'Taken ' + String(row.captured_at).replace('T', ' ') + (row.capture_offset ? ' ' + row.capture_offset : ' (offset unknown)')
                : 'Imported ' + String(row.imported_at).slice(0, 10)}</small></p>
            </div><small>{String(row.width)} × {String(row.height)}</small></figcaption>
          </figure></li>)}</ul>}
      {pages > 1 && <nav aria-label="Gallery pages">{page > 1 && <Link href={'/?page=' + (page - 1)}>Previous</Link>}
        <span>Page {page} of {pages}</span>{page < pages && <Link href={'/?page=' + (page + 1)}>Next</Link>}</nav>}
    </main>;
  } finally { db.close(); }
}
