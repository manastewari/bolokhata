/**
 * Voice capture for Wispr Flow.
 * Records AAC/m4a with expo-audio (Android + iOS), auto-stops after the speaker goes quiet,
 * uploads the clip to the BoloKhata server, which transcodes to 16 kHz WAV and calls the
 * Wispr Flow API with the shop's languages + customer/item dictionary. The Wispr API key
 * stays on the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import { api, uploadAudio, ApiError, IS_DEMO } from './api';
import { LANGS, Lang } from './i18n';

export type VoiceState = 'idle' | 'recording' | 'processing';

const SPEECH_DB = -38;   // louder than this = someone is talking
const SILENCE_DB = -48;  // quieter than this = silence
const SILENCE_MS = 1700; // stop after this much silence following speech
const MAX_MS = 60000;

export function useVoiceCapture(onText: (text: string) => void | Promise<void>, opts: { languages?: string[] } = {}) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, isMeteringEnabled: true });
  const rec = useAudioRecorderState(recorder, 150);
  const [state, setState] = useState<VoiceState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState('');
  const onTextRef = useRef(onText);
  onTextRef.current = onText; // always call the latest handler (it closes over the current bill)
  const heard = useRef(false);
  const quietSince = useRef<number | null>(null);
  const stopping = useRef(false);

  const stop = useCallback(async () => {
    if (IS_DEMO) { (globalThis as any).__bkDictation?.stop(); return; }
    if (stopping.current) return;
    stopping.current = true;
    try {
      await recorder.stop();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      const uri = recorder.uri;
      if (!uri) throw new Error('No recording');
      setState('processing');
      const r = await uploadAudio('/voice/transcribe', uri, opts.languages?.length ? { languages: opts.languages.join(',') } : {});
      const text = String(r?.text || '').trim();
      if (text) await onTextRef.current(text);
      else setError('Could not hear anything. Please try again.');
    } catch (e: any) {
      setError(e instanceof ApiError ? e.message : e?.message || 'Voice error');
    } finally {
      setState('idle');
      stopping.current = false;
    }
  }, [recorder, onText, opts.languages]);

  const start = useCallback(async () => {
    setError(null);
    if (IS_DEMO) {
      // Web demo: the browser's dictation stands in for Wispr Flow (called straight from the tap)
      const bridge = (globalThis as any).__bkDictation;
      if (!bridge?.available()) {
        setError('Voice works in the web demo only in Chrome/Edge on a computer or the Claude desktop app. On a phone, type instead — or use the BoloKhata phone app, which uses Wispr Flow.');
        return;
      }
      setPartial('');
      setState('recording');
      bridge.start({
        onPartial: (t: string) => setPartial(t),
        onError: (m: string) => { setError(m); setState('idle'); },
        onDone: async (text: string) => {
          setPartial('');
          if (!text) { setState('idle'); setError('Did not hear anything. Tap the mic and speak again.'); return; }
          setState('processing');
          try { await onTextRef.current(text); } catch (e: any) { setError(e?.message || 'Error'); } finally { setState('idle'); }
        },
      });
      return;
    }
    await Speech.stop().catch(() => {});
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) { setError('MIC_DENIED'); return; }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
    heard.current = false;
    quietSince.current = null;
    await recorder.prepareToRecordAsync();
    recorder.record();
    setState('recording');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, [recorder]);

  const toggle = useCallback(() => (state === 'recording' ? stop() : state === 'idle' ? start() : undefined), [state, start, stop]);

  // Auto-stop on silence (hands stay free for the customer)
  useEffect(() => {
    if (state !== 'recording' || !rec.isRecording) return;
    const level = rec.metering ?? -160;
    const now = Date.now();
    if (level > SPEECH_DB) { heard.current = true; quietSince.current = null; }
    else if (heard.current && level < SILENCE_DB) {
      quietSince.current = quietSince.current ?? now;
      if (now - quietSince.current > SILENCE_MS) stop();
    }
    if (rec.durationMillis > MAX_MS) stop();
  }, [rec.metering, rec.durationMillis, rec.isRecording, state, stop]);

  // Normalised 0..1 level for the mic animation
  const level = state === 'recording' ? (IS_DEMO ? (partial ? 0.6 : 0.2) : Math.max(0, Math.min(1, ((rec.metering ?? -60) + 60) / 50))) : 0;
  return { state, start, stop, toggle, error, setError, level, partial, durationMs: rec.durationMillis };
}

export function speak(text: string, lang: Lang, onDone?: () => void) {
  const l = LANGS.find((x) => x.code === lang)?.speech || 'en-IN';
  Speech.stop().catch(() => {});
  Speech.speak(text.replace(/₹/g, Platform.OS === 'ios' ? '₹' : 'Rs '), { language: l, rate: 1.0, onDone, onStopped: undefined, onError: () => onDone?.() });
}

export type TurnResponse = {
  intent: string;
  stage?: 'clarify' | 'confirm' | 'saved' | 'confirm_action' | 'done';
  reply: string;
  questions?: string[];
  bill?: { items: any[]; subtotal_paise: number; discount_paise: number; total_paise: number; complete: boolean };
  session: any;
  saved_bill?: any;
  pay_url?: string | null;
  upi_intent?: string | null;
  upi_qr_svg?: string | null;
  action?: any;
  customer_id?: number;
  navigate?: string;
  transcript?: string;
  interpretation?: { intent: string; source: string; ai_error?: string };
};

export function voiceTurn(transcript: string, session: any, lang: string, walkinConsent?: boolean) {
  return api<TurnResponse>('/voice/turn', { body: { transcript, session, lang, walkin_consent: walkinConsent } });
}
