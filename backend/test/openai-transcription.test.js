import http from 'node:http';
import express from 'express';
import multer from 'multer';
import request from 'supertest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

let mock, app, auth, config, db, transcribe, closeDb, temp, m4a, webm;
let calls = [], reply;
before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.AI_PROVIDER = 'rules';
  process.env.VOICE_PROVIDER = 'openai';
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.ANTHROPIC_API_KEY = '';
  // A failed OpenAI request must not silently send the recording to another provider.
  process.env.WISPR_API_KEY = 'unused-wispr-key';
  const provider = express();
  provider.post('/v1/audio/transcriptions', multer().single('file'), (req, res) => {
    calls.push({ auth: req.headers.authorization, file: req.file, body: req.body });
    res.status(reply.status).json(reply.body);
  });
  mock = http.createServer(provider);
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  ({ config } = await import('../src/config.js'));
  config.openai.transcriptionUrl = `http://127.0.0.1:${mock.address().port}/v1/audio/transcriptions`;
  ({ transcribe } = await import('../src/services/transcription.js'));
  const database = await import('../src/db.js');
  db = database.initDb(':memory:');
  closeDb = database.closeDb;
  app = (await import('../src/app.js')).createApp();
  const reg = await request(app).post('/api/auth/register').send({
    owner_name: 'Lakshmi R', shop_name: 'Lakshmi Stores', phone: '9000000001', password: 'secret123',
  });
  assert.equal(reg.status, 201);
  auth = { Authorization: 'Bearer ' + reg.body.token };
  await request(app).post('/api/customers').set(auth).send({ name: 'Ramesh', phone: '9876500000' });
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-openai-'));
  for (const [extension, codec] of [['m4a', 'aac'], ['webm', 'libopus']]) {
    const filename = path.join(temp, 'clip.' + extension);
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.1', '-c:a', codec, filename]);
  }
  m4a = fs.readFileSync(path.join(temp, 'clip.m4a'));
  webm = fs.readFileSync(path.join(temp, 'clip.webm'));
});
beforeEach(() => {
  calls = [];
  reply = { status: 200, body: { text: '2 kg chawal 50 rupaye kilo cash', languages: [{ code: 'hi' }, { code: 'en' }] } };
});
after(async () => {
  if (mock) { mock.closeAllConnections(); await new Promise((resolve) => mock.close(resolve)); }
  closeDb?.();
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
});

test('OpenAI receives original mobile audio, Hinglish hints and shop context without phone numbers', async () => {
  const health = await request(app).get('/api/health');
  assert.equal(health.body.integrations.voice, 'openai');
  assert.ok(!JSON.stringify(health.body).includes('test-openai-key'));
  const res = await request(app).post('/api/voice/transcribe').set(auth)
    .attach('audio', m4a, 'clip.m4a');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.text, reply.body.text);
  assert.equal(res.body.detected_language, 'hi');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].auth, 'Bearer test-openai-key');
  assert.equal(calls[0].body.model, 'gpt-transcribe');
  assert.deepEqual(calls[0].body.languages, ['hi', 'en']);
  assert.equal(calls[0].body.language, undefined);
  assert.ok(calls[0].body.keywords.includes('Ramesh'));
  assert.ok(calls[0].body.keywords.includes('udhaar'));
  assert.ok(!JSON.stringify(calls[0].body).includes('9876500000'));
  assert.deepEqual(calls[0].file.buffer, m4a);
  assert.equal(calls[0].file.originalname, 'clip.m4a');
});

test('browser audio reaches the same bill clarification/confirmation pipeline without saving', async () => {
  const res = await request(app).post('/api/voice/turn-audio').set(auth)
    .attach('audio', webm, 'clip.webm').field('session', '{}').field('languages', 'hi,en');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.stage, 'confirm');
  assert.equal(res.body.bill.total_paise, 10000);
  assert.equal(res.body.transcript, reply.body.text);
  assert.deepEqual(calls[0].file.buffer, webm);
  assert.equal(calls[0].file.originalname, 'clip.webm');
  assert.ok(calls[0].body.keywords.includes('Ramesh'));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bills').get().n, 0);
});

test('missing API key gives an actionable error and does not call a provider', async (t) => {
  const original = config.openai.apiKey;
  t.after(() => { config.openai.apiKey = original; });
  config.openai.apiKey = '';
  assert.equal((await request(app).get('/api/health')).body.integrations.voice, 'openai_not_configured');
  await assert.rejects(transcribe(m4a), { status: 503, code: 'OPENAI_NOT_CONFIGURED' });
  assert.equal(calls.length, 0);
});

test('provider auth/limit/server errors are sanitized and never masquerade as expired app login', async () => {
  for (const [upstream, status, code] of [[401, 502, 'OPENAI_AUTH_ERROR'], [403, 502, 'OPENAI_AUTH_ERROR'], [429, 429, 'OPENAI_LIMIT'], [500, 502, 'TRANSCRIPTION_UNAVAILABLE']]) {
    reply = { status: upstream, body: { error: { message: 'test-openai-key private upstream detail' } } };
    await assert.rejects(transcribe(m4a), (err) => {
      assert.equal(err.status, status);
      assert.equal(err.code, code);
      assert.ok(!err.message.includes('test-openai-key'));
      return true;
    });
  }
  assert.equal(calls.length, 4);
});

test('keywords are sanitized; empty language selection uses automatic language detection', async () => {
  await transcribe(m4a, { languages: [], dictionary: ['Ramesh', 'Ramesh', 'rice<\r\n>dal', '', null] });
  assert.equal(calls[0].body.languages, undefined);
  assert.deepEqual(calls[0].body.keywords, ['Ramesh', 'rice dal']);
});

test('blank transcripts stay blank and malformed responses are rejected', async () => {
  reply.body = { text: '   ', languages: [] };
  assert.deepEqual(await transcribe(m4a), { text: '', detected_language: null });
  reply.body = { unexpected: 'not a transcript' };
  await assert.rejects(transcribe(m4a), { status: 502, code: 'TRANSCRIPTION_INVALID_RESPONSE' });
});

test('empty, oversized and unsupported recordings are rejected before provider calls', async () => {
  await assert.rejects(transcribe(Buffer.alloc(0)), { status: 400, code: 'EMPTY_AUDIO' });
  await assert.rejects(transcribe(Buffer.alloc(25 * 1024 * 1024 + 1)), { status: 413 });
  await assert.rejects(transcribe(m4a, { filename: 'clip.exe' }), { status: 415 });
  assert.equal(calls.length, 0);
});

test('network failure and timeout have explicit retryable errors', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => { throw new TypeError('network down'); };
  await assert.rejects(transcribe(m4a), { status: 502, code: 'TRANSCRIPTION_UNAVAILABLE' });
  globalThis.fetch = async () => { throw new DOMException('timeout', 'TimeoutError'); };
  await assert.rejects(transcribe(m4a), { status: 504, code: 'TRANSCRIPTION_TIMEOUT' });
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => { throw new DOMException('body timeout', 'AbortError'); },
  });
  await assert.rejects(transcribe(m4a), { status: 504, code: 'TRANSCRIPTION_TIMEOUT' });
});

test('unauthenticated and missing-file uploads never reach OpenAI', async () => {
  assert.equal((await request(app).post('/api/voice/transcribe').attach('audio', m4a, 'clip.m4a')).status, 401);
  assert.equal((await request(app).post('/api/voice/transcribe').set(auth)).status, 400);
  assert.equal(calls.length, 0);
});
