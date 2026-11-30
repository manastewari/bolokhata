// Verifies the Wispr Flow integration contract against a local mock of the Flow REST API:
// m4a upload → ffmpeg → 16 kHz mono WAV (base64) + language + dictionary context → transcript → voice turn.
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ffmpeg from 'ffmpeg-static';

let mock, received;
before(async () => {
  mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received = { auth: req.headers.authorization, json: JSON.parse(body) };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: '00000000-0000-0000-0000-000000000000', text: '2 kg chawal 50 rupaye kilo cash', detected_language: 'hi', total_time: 120, generated_tokens: 9 }));
    });
  });
  await new Promise((r) => mock.listen(0, r));
  process.env.NODE_ENV = 'test';
  process.env.AI_PROVIDER = 'rules';
  process.env.WISPR_API_KEY = 'test-key';
  process.env.VOICE_PROVIDER = 'wispr';
  process.env.WISPR_API_URL = `http://127.0.0.1:${mock.address().port}/api`;
  process.env.ANTHROPIC_API_KEY = '';
});
after(() => mock.close());

test('audio upload is transcoded and sent to Wispr Flow with context', async () => {
  const { initDb } = await import('../src/db.js');
  const { createApp } = await import('../src/app.js');
  const request = (await import('supertest')).default;
  initDb(':memory:');
  const app = createApp();
  const reg = await request(app).post('/api/auth/register').send({ owner_name: 'Lakshmi R', shop_name: 'Lakshmi Stores', phone: '9000000001', password: 'secret123' });
  const auth = { Authorization: 'Bearer ' + reg.body.token };
  await request(app).post('/api/customers').set(auth).send({ name: 'Ramesh', phone: '9876500000', notify_consent: true });

  const tmp = path.join(os.tmpdir(), 'bk-test.m4a');
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-ar', '44100', '-c:a', 'aac', tmp]);

  const res = await request(app).post('/api/voice/turn-audio').set(auth).attach('audio', fs.readFileSync(tmp), { filename: 'clip.m4a', contentType: 'audio/m4a' }).field('session', '{}');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.transcript, '2 kg chawal 50 rupaye kilo cash');
  assert.equal(res.body.stage, 'confirm');
  assert.equal(res.body.bill.total_paise, 10000);

  assert.equal(received.auth, 'Bearer test-key');
  const wav = Buffer.from(received.json.audio, 'base64');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt16LE(22), 1);          // mono
  assert.equal(wav.readUInt32LE(24), 16000);      // 16 kHz
  assert.deepEqual(received.json.language, ['hi', 'en']);
  assert.ok(received.json.context.dictionary_context.includes('Ramesh'));
  assert.equal(received.json.context.app.name, 'BoloKhata');
  assert.equal(received.json.context.user_first_name, 'Lakshmi');
});
