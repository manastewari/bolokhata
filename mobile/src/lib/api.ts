import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const CONFIGURED_URL: string =
  process.env.EXPO_PUBLIC_API_URL || (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl || 'http://localhost:4000';
const DEFAULT_URL = CONFIGURED_URL === 'same-origin'
  ? (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000')
  : CONFIGURED_URL;

let baseUrl = DEFAULT_URL;
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

function webStore<T>(fn: () => T): T | null {
  try { return fn(); } catch { return null; } // storage can be blocked in sandboxed frames
}

export const IS_DEMO = process.env.EXPO_PUBLIC_DEMO === '1';

const store = {
  get: (k: string) => (Platform.OS === 'web' ? Promise.resolve(webStore(() => globalThis.localStorage?.getItem(k) ?? null)) : SecureStore.getItemAsync(k)),
  set: (k: string, v: string) => (Platform.OS === 'web' ? Promise.resolve(webStore(() => globalThis.localStorage?.setItem(k, v))) : SecureStore.setItemAsync(k, v)),
  del: (k: string) => (Platform.OS === 'web' ? Promise.resolve(webStore(() => globalThis.localStorage?.removeItem(k))) : SecureStore.deleteItemAsync(k)),
};

export async function loadStoredSession() {
  const [t, u] = await Promise.all([store.get('bk_token'), store.get('bk_server')]);
  token = t;
  if (u && CONFIGURED_URL !== 'same-origin') baseUrl = u;
  return { token: t, server: baseUrl };
}
export async function setToken(t: string | null) {
  token = t;
  if (t) await store.set('bk_token', t);
  else await store.del('bk_token');
}
export async function setServer(u: string) {
  baseUrl = u.trim().replace(/\/$/, '');
  await store.set('bk_server', baseUrl);
}
export const getServer = () => baseUrl;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, message: string, data: any) { super(message); this.status = status; this.data = data; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; form?: FormData; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30000);
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api${path}`, {
      method: opts.method || (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: ctrl.signal,
    });
  } catch (e: any) {
    throw new ApiError(0, `Cannot reach server at ${baseUrl}. Check the server address and your internet.`, null);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (res.status === 401 && token && !path.startsWith('/auth')) onUnauthorized?.();
  if (!res.ok && !(res.status === 422 && data?.stage)) throw new ApiError(res.status, data?.error || `Error ${res.status}`, data);
  return data as T;
}

/** Upload a recorded clip (file URI) for server-side transcription. */
export async function uploadAudio(path: string, uri: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  const name = uri.split('/').pop() || 'clip.m4a';
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    // Browser blob URLs contain a UUID, not an audio filename/extension.
    const mime = blob.type.split(';')[0].toLowerCase();
    const extension = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
    form.append('audio', blob, `clip.${extension}`);
  } else {
    // React Native FormData file part
    form.append('audio', { uri, name, type: name.endsWith('.webm') ? 'audio/webm' : 'audio/m4a' } as any);
  }
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return api(path, { form, timeoutMs: 60000 });
}
