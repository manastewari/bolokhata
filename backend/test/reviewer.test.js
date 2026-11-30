import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { config } from '../src/config.js';
import { initDb, getDb, closeDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let root;
before(() => {
  initDb(':memory:');
  config.ai.provider = 'rules';
  config.openai.apiKey = '';
  config.voiceProvider = 'openai';
  config.demoMode = true;
  getDb().prepare('INSERT INTO shops (owner_name,shop_name,phone,password_hash) VALUES (?,?,?,?)').run('Sample', 'Sample shop', '9999999999', 'unused');
  root = mkdtempSync(path.join(tmpdir(), 'bk-reviewer-'));
  writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>BoloKhata</title><div id="root"></div>');
});
after(() => { closeDb(); rmSync(root, { recursive: true, force: true }); });

test('reviewer serves app, logs into sample shop, creates and saves a bill without any API key', async () => {
  const app = createApp({ webRoot: root });
  assert.match((await request(app).get('/')).text, /<title>BoloKhata/);
  assert.match((await request(app).get('/bolo')).text, /<title>BoloKhata/);
  assert.equal((await request(app).get('/api/no-such-route')).status, 401);
  assert.equal((await request(app).get('/missing.js')).status, 404);
  const login = await request(app).post('/api/auth/demo').send({});
  assert.equal(login.status, 200);
  const auth = { Authorization: 'Bearer ' + login.body.token };
  assert.equal((await request(app).get('/api/dashboard').set(auth)).status, 200);
  const bill = await request(app).post('/api/voice/turn').set(auth).send({ transcript: '1 kg rice 50 rupees and 1 packet Maggi 40 rupees', session: {} });
  assert.equal(bill.status, 200);
  assert.equal(bill.body.bill.total_paise, 9000);
  assert.equal(bill.body.bill.items.length, 2);
  const saved = await request(app).post('/api/voice/turn').set(auth).send({ transcript: 'confirm', session: bill.body.session });
  assert.equal(saved.body.stage, 'saved');
  const voice = await request(app).post('/api/voice/transcribe').set(auth).attach('audio', Buffer.from('test'), 'clip.wav');
  assert.equal(voice.status, 503);
  assert.equal(voice.body.code, 'OPENAI_NOT_CONFIGURED');
});

test('sample login is unavailable when demo mode is disabled', async () => {
  config.demoMode = false;
  assert.equal((await request(createApp()).post('/api/auth/demo').send({})).status, 404);
});
