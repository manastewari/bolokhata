import { config } from '../config.js';
import { transcribe as wisprTranscribe, wisprConfigured } from './wispr.js';

export function voiceStatus() {
  if (config.voiceProvider === 'openai') {
    return config.openai.apiKey ? 'openai' : 'openai_not_configured';
  }
  if (config.voiceProvider === 'wispr') {
    return wisprConfigured() ? 'wispr_flow' : 'wispr_flow_not_configured';
  }
  return 'voice_provider_invalid';
}

function voiceError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

const AUDIO_TYPES = {
  m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', mpeg: 'audio/mpeg',
  mpga: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', flac: 'audio/flac',
};

/** Keep the existing mobile response contract; only the server calls the provider. */
export async function transcribe(audio, opts = {}) {
  if (config.voiceProvider === 'wispr') return wisprTranscribe(audio, opts);
  if (config.voiceProvider !== 'openai') {
    throw voiceError(503, 'VOICE_PROVIDER_INVALID', 'Set VOICE_PROVIDER to openai or wispr on the server.');
  }
  if (!config.openai.apiKey) {
    throw voiceError(503, 'OPENAI_NOT_CONFIGURED', 'OpenAI voice is not configured. Set OPENAI_API_KEY on the server or use Type instead.');
  }
  if (!audio?.length) throw voiceError(400, 'EMPTY_AUDIO', 'The recording is empty. Please record again.');
  if (audio.length > 25 * 1024 * 1024) throw voiceError(413, 'AUDIO_TOO_LARGE', 'Recording must be no larger than 25 MB.');
  const extension = String(opts.filename || 'clip.m4a').split('.').pop().toLowerCase();
  if (!AUDIO_TYPES[extension]) {
    throw voiceError(415, 'UNSUPPORTED_AUDIO', 'Unsupported recording format. Please record again.');
  }

  const form = new FormData();
  // Forward the original recording: OpenAI accepts Android/iOS m4a and browser webm directly.
  form.append('file', new Blob([audio], { type: AUDIO_TYPES[extension] }), 'clip.' + extension);
  form.append('model', config.openai.transcriptionModel);
  form.append('prompt', 'An Indian shopkeeper dictating a bill, customer payment, expense or account question. Speech may mix Hindi and English (Hinglish), or other Indian languages. Preserve the spoken words, quantities and prices; do not calculate totals or add unspoken items.');
  const languages = [...new Set((opts.languages || []).filter((v) => typeof v === 'string' && /^[a-z]{2}$/.test(v)))].slice(0, 5);
  for (const lang of languages) form.append('languages[]', lang);
  const keywords = [...new Set((opts.dictionary || [])
    .filter((v) => typeof v === 'string')
    .map((v) => v.replace(/[<>\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter(Boolean))].slice(0, 100);
  for (const keyword of keywords) form.append('keywords[]', keyword);

  let res, data;
  try {
    res = await fetch(config.openai.transcriptionUrl, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + config.openai.apiKey },
      body: form,
      signal: AbortSignal.timeout(config.openai.timeoutMs),
    });
    data = await res.json().catch((err) => {
      if (err instanceof SyntaxError) return null;
      throw err;
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw voiceError(504, 'TRANSCRIPTION_TIMEOUT', 'Voice transcription timed out. Please try again.');
    }
    throw voiceError(502, 'TRANSCRIPTION_UNAVAILABLE', 'Cannot reach OpenAI voice transcription. Please try again.');
  }
  // Never return provider error bodies: they can include credentials or request details.
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw voiceError(502, 'OPENAI_AUTH_ERROR', 'OpenAI rejected the server API key or model access. Check the server configuration.');
    }
    if (res.status === 429) {
      throw voiceError(429, 'OPENAI_LIMIT', 'OpenAI voice limit reached. Check API credits or try again shortly.');
    }
    if (res.status === 400 || res.status === 413 || res.status === 415) {
      throw voiceError(res.status, 'OPENAI_AUDIO_REJECTED', 'OpenAI could not process this recording or its language hints. Please try another recording or check speech languages.');
    }
    throw voiceError(502, 'TRANSCRIPTION_UNAVAILABLE', 'OpenAI voice transcription is unavailable. Please try again.');
  }
  if (typeof data?.text !== 'string') {
    throw voiceError(502, 'TRANSCRIPTION_INVALID_RESPONSE', 'OpenAI returned an invalid transcript. Please try again.');
  }
  return {
    text: data.text.trim(),
    detected_language: data.languages?.[0]?.code || null,
  };
}
