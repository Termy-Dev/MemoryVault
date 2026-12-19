import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import sharp from 'sharp';
import { exportBackup, rebuild } from '../lib/recovery.ts';

test('production gallery serves an imported preview and keeps originals private', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'memoryvault-http-'));
  const env = { ...process.env, VAULT_DIR: join(dir, 'vault'), NEXT_TELEMETRY_DISABLED: '1' };
  const port = process.env.SMOKE_PORT || '3187';
  const base = 'http://127.0.0.1:' + port;
  let server;
  try {
    const source = join(dir, 'demo.jpg');
    await sharp({ create: { width: 30, height: 20, channels: 3, background: 'orange' } }).jpeg().toFile(source);
    execFileSync(process.execPath, ['scripts/import.ts', source], { env });
    const old = join(dir, 'old.jpg');
    await sharp({ create: { width: 4, height: 4, channels: 3, background: 'blue' } })
      .withExif({ IFD2: { DateTimeOriginal: '2002:03:04 15:06:07' } }).jpeg().toFile(old);
    execFileSync(process.execPath, ['scripts/import.ts', old], { env });
    const snapshot = join(dir, 'snapshot'), restored = join(dir, 'restored');
    await exportBackup(env.VAULT_DIR, snapshot);
    await rebuild(snapshot, restored);
    env.VAULT_DIR = restored;
    const password = execFileSync(process.execPath, ['scripts/auth.ts'], { env, encoding: 'utf8' }).trim();
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port],
      { env: { ...env, VAULT_ORIGIN: '' }, stdio: 'inherit' });
    let home;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error('Gallery exited during startup');
      try { home = await fetch(base); break; } catch { await setTimeout(100); }
    }
    assert.equal(home?.status, 200);
    assert.ok(home!.url.endsWith('/login'));
    assert.equal((await fetch(base + '/preview/' + 'a'.repeat(64))).status, 401);
    const credentials = new URLSearchParams({ password });
    const csrf = await fetch(base + '/session', { method: 'POST', headers: { Origin: 'https://other.invalid' }, body: credentials });
    assert.equal(csrf.status, 403);
    const login = await fetch(base + '/session', { method: 'POST', headers: { Origin: base }, body: credentials, redirect: 'manual' });
    assert.equal(login.status, 303);
    const cookie = login.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly/i);
    const headers = { Cookie: cookie.split(';')[0] };
    const html = await (await fetch(base, { headers })).text();
    assert.match(html, /demo\.jpg/);
    assert.match(html, /href="\/imports"/);
    assert.match(html, /Taken 2002-03-04 15:06:07 \(offset unknown\)/);
    assert.match(html, /Imported \d{4}-\d{2}-\d{2}/);
    assert.ok(html.indexOf('demo.jpg') < html.indexOf('old.jpg'));
    const status = await fetch(base + '/imports', { headers });
    assert.equal(status.status, 200);
    assert.match(await status.text(), /No import jobs/i);
    const match = html.match(/src="(\/preview\/([a-f0-9]{64}))"/);
    assert.ok(match);
    const preview = await fetch(base + match[1], { headers });
    assert.equal(preview.headers.get('content-type'), 'image/webp');
    assert.equal((await sharp(Buffer.from(await preview.arrayBuffer())).metadata()).format, 'webp');
    const hash = match[2];
    assert.equal((await fetch(base + '/originals/' + hash.slice(0, 2) + '/' + hash + '.jpg')).status, 404);
    assert.equal((await fetch(base + '/preview/invalid', { headers })).status, 404);
    const logout = await fetch(base + '/session', { method: 'POST', headers: { ...headers, Origin: base },
      body: new URLSearchParams({ action: 'logout' }), redirect: 'manual' });
    assert.equal(logout.status, 303);
    assert.equal((await fetch(base + match[1], { headers })).status, 401);
  } finally {
    if (server && server.exitCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
