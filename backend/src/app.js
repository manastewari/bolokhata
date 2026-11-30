import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import api from './routes/api.js';
import pub from './routes/public.js';

export function createApp({ webRoot = process.env.WEB_ROOT } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'form-action': ["'self'", 'https://*.razorpay.com'], 'script-src': ["'self'", "'unsafe-inline'"], 'upgrade-insecure-requests': null } } }));
  // Webhook needs the raw body, so mount public routes before the JSON parser
  app.use(pub);
  // CORS for the web build of the app (auth is a bearer token, no cookies)
  app.use('/api', (req, res, next) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use('/api', express.json({ limit: '1mb' }), api);
  if (webRoot) {
    const root = path.resolve(webRoot);
    app.use(express.static(root));
    app.get('*', (req, res, next) => {
      if (/^\/(api|r|pay|webhooks)(\/|$)/.test(req.path) || path.extname(req.path)) return next();
      res.sendFile(path.join(root, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => res.json({ name: 'BoloKhata API', docs: '/api/health' }));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) console.error(err);
    const body = { error: status >= 500 && !err.expose ? (err.message || 'Server error') : err.message };
    for (const k of ['questions', 'balance_paise', 'customer_id', 'code']) if (err[k] !== undefined) body[k] = err[k];
    if (req.accepts(['json', 'html']) === 'html' && !req.path.startsWith('/api')) return res.status(status).type('html').send(`<h2 style="font-family:sans-serif">${body.error}</h2>`);
    res.status(status).json(body);
  });
  return app;
}
