import { exportBackup, rebuild } from '../lib/recovery.ts';
import { cleanStaging } from '../lib/staging.ts';
import { openCatalog, vaultRoot } from '../lib/catalog.ts';

const [command, first, second] = process.argv.slice(2);
if (command === 'backup' && first && !second) console.log('Assets exported:', await exportBackup(vaultRoot(), first));
else if (command === 'rebuild' && first && second) console.log('Assets restored:', await rebuild(first, second));
else if (command === 'clean-staging' && !first) {
  const db = openCatalog();
  try { console.log('Staging directories cleaned:', await cleanStaging(vaultRoot(), db)); }
  finally { db.close(); }
}
else throw new Error('Usage: vault backup NEW_DIRECTORY | vault rebuild SNAPSHOT NEW_VAULT | vault clean-staging');
