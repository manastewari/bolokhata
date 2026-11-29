import { config } from './config.js';
import { initDb } from './db.js';
import { createApp } from './app.js';
import { startScheduler } from './services/scheduler.js';
import { wisprConfigured } from './services/wispr.js';

initDb(config.dbPath);
const app = createApp();
app.listen(config.port, '0.0.0.0', () => {
  console.log(`BoloKhata API on :${config.port}  (public: ${config.publicBaseUrl})`);
  console.log(`  voice: ${wisprConfigured() ? 'Wispr Flow' : 'Wispr Flow NOT configured (set WISPR_API_KEY)'} | ai: ${config.ai.anthropicKey ? 'Claude ' + config.ai.model : 'rule parser'} | payments: ${config.payments.provider} | messaging: ${config.messaging.provider}`);
  if (config.jwtSecret.startsWith('dev-only')) console.warn('  ⚠ Using a dev JWT secret — set JWT_SECRET in production');
});
startScheduler();
