import { config } from './config.js';
import { initDb } from './db.js';
import { createApp } from './app.js';
import { startScheduler } from './services/scheduler.js';
import { voiceStatus } from './services/transcription.js';

initDb(config.dbPath);
const app = createApp();
app.listen(config.port, '0.0.0.0', () => {
  console.log(`BoloKhata API on :${config.port}  (public: ${config.publicBaseUrl})`);
  console.log(`  voice: ${voiceStatus()} | ai: ${config.ai.provider} | payments: ${config.payments.provider} | messaging: ${config.messaging.provider}`);
  if (config.jwtSecret.startsWith('dev-only')) console.warn('  ⚠ Using a dev JWT secret — set JWT_SECRET in production');
});
startScheduler();
