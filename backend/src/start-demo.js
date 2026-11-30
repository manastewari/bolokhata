// Seed only a brand-new reviewer database. Restarts must preserve existing bills.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { initDb, getDb, closeDb } from './db.js';

if (config.demoMode) {
  initDb(config.dbPath);
  const empty = getDb().prepare('SELECT COUNT(*) count FROM shops').get().count === 0;
  closeDb();
  if (empty) {
    const seed = spawnSync(process.execPath, [fileURLToPath(new URL('./seed.js', import.meta.url))], { stdio: 'inherit', env: process.env });
    if (seed.status !== 0) process.exit(seed.status || 1);
  }
}
await import('./server.js');
