/**
 * Wispr Flow speech-to-text integration (https://api-docs.wisprflow.ai).
 * The mobile app records audio (AAC/m4a on Android & iOS) and uploads it here; we transcode to the
 * 16 kHz mono WAV that Flow requires, then call the Flow REST API with the server-side API key
 * (the key never ships inside the app). Customer names and frequent item names are passed as
 * dictionary_context so Flow spells them correctly.
 */
import { spawn } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';
import { config } from '../config.js';

const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';

export function transcodeTo16kWav(inputBuffer) {
  return new Promise((resolve, reject) => {
    const ff = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-sample_fmt', 's16', '-f', 'wav', 'pipe:1']);
    const chunks = [];
    let err = '';
    ff.stdout.on('data', (c) => chunks.push(c));
    ff.stderr.on('data', (c) => { err += c; });
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('ffmpeg failed: ' + err.slice(0, 300)))));
    ff.stdin.on('error', () => {});
    ff.stdin.end(inputBuffer);
  });
}

export const wisprConfigured = () => !!config.wispr.apiKey;

/**
 * @param {Buffer} audio  any ffmpeg-readable audio
 * @param {{ languages?: string[], dictionary?: string[], shopkeeperName?: string, userId?: string }} opts
 */
export async function transcribe(audio, opts = {}) {
  if (!wisprConfigured()) {
    const e = new Error('Wispr Flow API key not configured on the server (WISPR_API_KEY). Use the keyboard fallback or set the key.');
    e.status = 503; e.code = 'WISPR_NOT_CONFIGURED';
    throw e;
  }
  const wav = await transcodeTo16kWav(audio);
  if (wav.length > 25 * 1024 * 1024) { const e = new Error('Recording too long (max 6 minutes).'); e.status = 413; throw e; }

  const [first, ...rest] = String(opts.shopkeeperName || '').trim().split(/\s+/);
  const body = {
    audio: wav.toString('base64'),
    // Mixed-language shops pass several codes, e.g. ["hi","en"]. Omit to auto-detect.
    ...(opts.languages?.length ? { language: opts.languages } : {}),
    context: {
      app: { name: 'BoloKhata', type: 'other' },
      dictionary_context: (opts.dictionary || []).slice(0, 300),
      ...(opts.userId ? { user_identifier: String(opts.userId) } : {}),
      ...(first ? { user_first_name: first } : {}),
      ...(rest.length ? { user_last_name: rest.join(' ') } : {}),
    },
  };

  const res = await fetch(config.wispr.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.wispr.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { detail: text }; }
  if (!res.ok) {
    const e = new Error(`Wispr Flow error ${res.status}: ${data.detail || text}`.slice(0, 400));
    e.status = res.status === 401 ? 502 : res.status >= 500 ? 502 : res.status;
    throw e;
  }
  return { text: data.text || '', detected_language: data.detected_language || null, id: data.id, total_time: data.total_time };
}
