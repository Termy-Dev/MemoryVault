import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, access, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeOwner, signIn, authorized } from '../lib/auth.ts';
import { claimJob } from '../lib/jobs.ts';
import { openCatalog } from '../lib/catalog.ts';
import { cleanStaging } from '../lib/staging.ts';

test('single-user throttle survives connections and rotation revokes active sessions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mv-auth-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const previous = process.env.VAULT_DIR;
  process.env.VAULT_DIR = root;
  t.after(() => { if (previous === undefined) delete process.env.VAULT_DIR; else process.env.VAULT_DIR = previous; });
  assert.equal(signIn('bad').status,503);
  const password = initializeOwner();
  const now = Date.now();
  for(let i=0;i<5;i++) assert.equal(signIn('wrong',now).status,401);
  assert.equal(signIn(password,now).status,429);
  const valid = signIn(password,now+60001);
  assert.equal(valid.status,200);
  assert.ok(authorized(valid.token));
  initializeOwner(true);
  assert.ok(!authorized(valid.token));
});

test('one active lease across batches; cleanup skips active and unrelated directories', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mv-staging-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const db = openCatalog(root);
  try {
    db.exec("INSERT INTO import_jobs(batch,path) VALUES ('a','first'),('b','second')");
    const now = Date.now();
    const job = claimJob(db,'a',now)!;
    assert.equal(claimJob(db,'b',now),undefined);
    const dir = join(root,'staging','job-' + job.id + '-1-aBc123');
    const unrelated = join(root,'staging','personal');
    await mkdir(dir,{recursive:true});
    await mkdir(unrelated);
    await writeFile(join(dir,'original'),'staged');
    await utimes(dir,new Date(0),new Date(0));
    assert.equal(await cleanStaging(root,db,now),0);
    assert.equal(await cleanStaging(root,db,now+60000),1);
    await access(unrelated);
  } finally {db.close();}
});
