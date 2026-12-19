import { hasSession } from '../../../lib/session';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openCatalog, previewKey, vaultRoot } from '../../../lib/catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(_: Request, { params }: { params: Promise<{ hash: string }> }) {
  if (!await hasSession()) return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const { hash } = await params;
  if (!/^[a-f0-9]{64}$/.test(hash)) return new Response(null, { status: 404 });
  const db = openCatalog();
  try {
    if (!db.prepare('SELECT 1 FROM assets WHERE sha256=?').get(hash)) return new Response(null, { status: 404 });
  } finally { db.close(); }
  const bytes = await readFile(join(vaultRoot(), previewKey(hash)));
  return new Response(new Uint8Array(bytes), { headers: {
    'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'
  } });
}
