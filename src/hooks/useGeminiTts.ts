import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useAutoUpdateBusy } from '../contexts/AutoUpdateContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  clampPlaybackSpeed,
  DEFAULT_SRT_SETTINGS,
  DEFAULT_VOICE_PARAMETERS,
  findVoicePreset,
  formatPlaybackSpeed,
  isDefaultPlaybackSpeed,
  isCustomGpuVoiceId,
  isFreeDesignVoiceId,
  LANGUAGE_OPTIONS,
  SAMPLE_SCRIPTS,
  TONE_PRESETS,
  type AnalyzeEmotionsResponse,
  type ClonedVoice,
  type DemoStatus,
  type EmotionBeat,
  type GenerateTtsResponse,
  type GpuTestResponse,
  type LanguageId,
  type SpeakerVoiceId,
  type SrtCue,
  type SrtSettings,
  type TagScriptResponse,
  type TonePresetId,
  type VoiceAcousticMetrics,
  type VoiceClip,
  type VoiceCloneMode,
  type VoiceMode,
  type VoiceParameters,
} from '../types/tts';
import {
  base64ToWavAudio,
  buildClipFilename,
  buildSpeedAdjustedWavBlob,
  encodeWavBlobToMp3,
  extractWaveformAndDuration,
  parseWavBuffer,
  triggerFileDownload,
} from '../utils/audioExport';
import {
  buildSrtCuesFromAudio,
  buildSrtFilename,
  buildTimestampJsonData,
  buildTimestampJsonFilename,
  parseSrtText,
  scaleCuesForSpeed,
  serializeSrt,
  serializeTimestampJson,
  stripInlineEmotionTags,
} from '../utils/srtGenerator';

const CLONED_VOICES_STORAGE_KEY = 'voiceover_studio_cloned_voices_v1';
const CUSTOM_API_KEY_STORAGE_PREFIX = 'voiceover_custom_gemini_key_v1';

function sanitizeApiKey(raw: string): string {
  return raw.replace(/\s+/g, '').replace(/[^\x21-\x7E]/g, '');
}

async function parseResponsePayload(response: Response): Promise<Record<string, unknown>> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text().catch(() => '');
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {};
  }
  if (
    contentType.includes('application/json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[')
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {
        error: `Server returned an invalid response (status ${response.status}). Please try again.`,
      };
    }
  }
  if (contentType.includes('text/html') || /^<!doctype html|^<html/i.test(trimmed)) {
    return {
      error: `The voice server returned an unexpected gateway response (status ${response.status}). Please try again in a moment.`,
    };
  }
  return { error: trimmed.slice(0, 400) };
}

function getCustomApiKeyStorageKey(uid?: string | null): string {
  return uid ? `${CUSTOM_API_KEY_STORAGE_PREFIX}_${uid}` : CUSTOM_API_KEY_STORAGE_PREFIX;
}

function readStoredCustomApiKey(uid?: string | null): string {
  if (typeof window === 'undefined') return '';
  try {
    const val = window.localStorage.getItem(getCustomApiKeyStorageKey(uid));
    return typeof val === 'string' ? sanitizeApiKey(val) : '';
  } catch {
    return '';
  }
}

function persistCustomApiKey(uid: string | null | undefined, apiKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const storageKey = getCustomApiKeyStorageKey(uid);
    const cleaned = sanitizeApiKey(apiKey);
    if (cleaned) {
      window.localStorage.setItem(storageKey, cleaned);
    } else {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore storage access errors gracefully
  }
}

export interface CloneVoiceInput {
  name: string;
  language: LanguageId;
  mode: VoiceCloneMode;
  sourceAudioBase64: string;
  consentAudioBase64?: string;
  acousticMetrics?: VoiceAcousticMetrics;
  gpuEndpointUrl?: string;
  gpuAuthToken?: string;
  referenceTranscript?: string;
}

export interface UseGeminiTtsReturn {
  language: LanguageId;
  setLanguage: (lang: LanguageId) => void;
  tonePreset: TonePresetId;
  setTonePreset: (tone: TonePresetId) => void;
  customTone: string;
  setCustomTone: (value: string) => void;
  voiceMode: VoiceMode;
  setVoiceMode: (mode: VoiceMode) => void;
  speaker1Voice: SpeakerVoiceId;
  setSpeaker1Voice: (voice: SpeakerVoiceId) => void;
  speaker2Voice: SpeakerVoiceId;
  setSpeaker2Voice: (voice: SpeakerVoiceId) => void;
  swapSpeakers: () => void;
  clonedVoices: ClonedVoice[];
  isCloning: boolean;
  cloneError: string | null;
  clearCloneError: () => void;
  createClonedVoice: (input: CloneVoiceInput) => Promise<ClonedVoice | null>;
  deleteClonedVoice: (voiceId: string) => Promise<void>;
  testGpuConnection: (endpointUrl: string, authToken?: string) => Promise<GpuTestResponse>;
  srtSettings: SrtSettings;
  setSrtSettings: React.Dispatch<React.SetStateAction<SrtSettings>>;
  voiceParams: VoiceParameters;
  setVoiceParams: React.Dispatch<React.SetStateAction<VoiceParameters>>;
  resetVoiceParams: () => void;
  emotionBeats: EmotionBeat[];
  isAnalyzingEmotions: boolean;
  isTaggingScript: boolean;
  emotionAnalysisError: string | null;
  isEmotionOutdated: boolean;
  analyzeScriptEmotions: () => Promise<EmotionBeat[] | null>;
  autoTagScriptEmotions: () => Promise<boolean>;
  stripScriptEmotionTags: () => void;
  updateEmotionBeat: (beatId: string, patch: Partial<EmotionBeat>) => void;
  clearEmotionBeats: () => void;
  clearEmotionAnalysisError: () => void;
  script: string;
  setScript: (value: string) => void;
  loadSampleScript: (overrideLang?: LanguageId, overrideMode?: VoiceMode) => void;
  isGenerating: boolean;
  error: string | null;
  clearError: () => void;
  history: VoiceClip[];
  activeClip: VoiceClip | null;
  activeClipId: string | null;
  autoPlayNonce: number;
  playbackSpeed: number;
  setPlaybackSpeed: (speed: number) => void;
  resetPlaybackSpeed: () => void;
  encodingMp3Id: string | null;
  encodingWavId: string | null;
  generateVoice: () => Promise<void>;
  selectClip: (clipId: string, shouldAutoPlay?: boolean) => void;
  downloadClipWav: (clipId: string) => Promise<void>;
  downloadClipMp3: (clipId: string) => Promise<void>;
  downloadClipSrt: (clipId: string) => void;
  downloadClipTimestampJson: (clipId: string) => void;
  regenerateClipSrt: (clipId: string, nextSettings?: SrtSettings) => Promise<void>;
  updateClipCues: (clipId: string, nextCues: SrtCue[]) => void;
  updateClipSrtText: (clipId: string, nextRawSrt: string) => void;
  removeClip: (clipId: string) => void;
  clearHistory: () => void;
  customApiKey: string;
  hasCustomApiKey: boolean;
  demoStatus: DemoStatus | null;
  requiresOwnApiKey: boolean;
  apiKeyPromptNonce: number;
  refreshDemoStatus: () => Promise<void>;
  saveCustomApiKey: (nextKey: string) => void;
  clearCustomApiKey: () => void;
}

function makeScriptSignature(script: string, voiceMode: VoiceMode, language: LanguageId): string {
  return `${language}|${voiceMode}|${script.trim()}`;
}

function makeScriptExcerpt(raw: string): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 92) return normalized;
  return `${normalized.slice(0, 92).trimEnd()}…`;
}

function readStoredClonedVoices(): ClonedVoice[] {
  try {
    const raw = window.localStorage.getItem(CLONED_VOICES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ClonedVoice =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        (item.language === 'bn' || item.language === 'en')
    );
  } catch {
    return [];
  }
}

function persistClonedVoices(voices: ClonedVoice[]): void {
  try {
    window.localStorage.setItem(CLONED_VOICES_STORAGE_KEY, JSON.stringify(voices));
  } catch {
    // Fallback: persist metadata without large base64 GPU reference clips when quota is tight
    try {
      const compact = voices.map((v) =>
        v.referenceAudioBase64 && v.referenceAudioBase64.length > 200000
          ? { ...v, referenceAudioBase64: undefined }
          : v
      );
      window.localStorage.setItem(CLONED_VOICES_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }
}

export function useGeminiTts(): UseGeminiTtsReturn {
  const { user, getIdToken } = useAuth();
  const [language, setLanguageState] = useState<LanguageId>('bn');
  const [tonePreset, setTonePreset] = useState<TonePresetId>('viral');
  const [customTone, setCustomTone] = useState<string>('');
  const [voiceMode, setVoiceModeState] = useState<VoiceMode>('single');
  const [speaker1Voice, setSpeaker1Voice] = useState<SpeakerVoiceId>('bn-nabanita');
  const [speaker2Voice, setSpeaker2Voice] = useState<SpeakerVoiceId>('bn-pradeep');
  const [srtSettings, setSrtSettings] = useState<SrtSettings>(DEFAULT_SRT_SETTINGS);
  const [voiceParams, setVoiceParams] = useState<VoiceParameters>(
    DEFAULT_VOICE_PARAMETERS
  );
  const [script, setScript] = useState<string>(SAMPLE_SCRIPTS.bn.single);

  const [clonedVoices, setClonedVoices] = useState<ClonedVoice[]>(() =>
    readStoredClonedVoices()
  );
  const [isCloning, setIsCloning] = useState<boolean>(false);
  const [cloneError, setCloneError] = useState<string | null>(null);

  const [emotionBeats, setEmotionBeats] = useState<EmotionBeat[]>([]);
  const [analyzedSignature, setAnalyzedSignature] = useState<string | null>(null);
  const [isAnalyzingEmotions, setIsAnalyzingEmotions] = useState<boolean>(false);
  const [isTaggingScript, setIsTaggingScript] = useState<boolean>(false);
  const [emotionAnalysisError, setEmotionAnalysisError] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<VoiceClip[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [autoPlayNonce, setAutoPlayNonce] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeedState] = useState<number>(1);
  const [encodingMp3Id, setEncodingMp3Id] = useState<string | null>(null);
  const [encodingWavId, setEncodingWavId] = useState<string | null>(null);
  const [customApiKey, setCustomApiKeyState] = useState<string>(() =>
    readStoredCustomApiKey(user?.uid)
  );
  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [apiKeyPromptNonce, setApiKeyPromptNonce] = useState<number>(0);

  useAutoUpdateBusy(
    'tts-busy',
    isGenerating || isCloning || isAnalyzingEmotions || isTaggingScript
  );

  const takeCounterRef = useRef<number>(0);
  const createdUrlsRef = useRef<Set<string>>(new Set());
  const prevUidRef = useRef<string | null>(user?.uid ?? null);
  const lastEmotionErrorRef = useRef<{ message: string; status?: number; code?: string } | null>(
    null
  );
  // Keep optional external GPU tokens & large reference audio strictly in session memory
  const gpuTokensRef = useRef<Record<string, string>>({});
  const gpuAudioRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    const nextUid = user?.uid ?? null;
    if (prevUidRef.current !== nextUid) {
      prevUidRef.current = nextUid;
      setHistory((prev) => {
        prev.forEach((clip) => {
          URL.revokeObjectURL(clip.wavUrl);
          createdUrlsRef.current.delete(clip.wavUrl);
        });
        return [];
      });
      setActiveClipId(null);
      setError(null);
      setCloneError(null);
      setEmotionBeats([]);
      setAnalyzedSignature(null);
      setEmotionAnalysisError(null);
      takeCounterRef.current = 0;
      setCustomApiKeyState(readStoredCustomApiKey(nextUid));
    }
  }, [user?.uid]);

  const saveCustomApiKey = useCallback(
    (nextKey: string) => {
      const cleaned = sanitizeApiKey(nextKey);
      persistCustomApiKey(user?.uid, cleaned);
      setCustomApiKeyState(cleaned);
      setError(null);
      setCloneError(null);
      setEmotionAnalysisError(null);
    },
    [user?.uid]
  );

  const clearCustomApiKey = useCallback(() => {
    persistCustomApiKey(user?.uid, '');
    setCustomApiKeyState('');
    setError(null);
    setCloneError(null);
    setEmotionAnalysisError(null);
  }, [user?.uid]);

  const refreshDemoStatus = useCallback(async () => {
    if (!user?.uid) {
      setDemoStatus(null);
      return;
    }
    try {
      const token = await getIdToken();
      if (!token) return;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (customApiKey) {
        headers['X-Custom-Gemini-Key'] = customApiKey;
      }
      const res = await fetch('/api/demo-status', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as DemoStatus;
      if (data && typeof data.demoLimitSec === 'number') {
        setDemoStatus(data);
      }
    } catch {
      // Non-blocking sync
    }
  }, [user?.uid, getIdToken, customApiKey]);

  useEffect(() => {
    void refreshDemoStatus();
  }, [refreshDemoStatus]);

  useEffect(() => {
    if (!user?.uid || !customApiKey) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;

        const res = await fetch('/api/voices', {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Custom-Gemini-Key': customApiKey,
          },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data || !Array.isArray(data.voices)) return;
        const remoteVoices = data.voices as ClonedVoice[];
        if (remoteVoices.length === 0) return;

        setClonedVoices((prev) => {
          const map = new Map<string, ClonedVoice>();
          prev.forEach((v) => {
            if (!v.stored || v.cloneMode === 'free_design' || isFreeDesignVoiceId(v.id)) {
              map.set(v.id, v);
            }
          });
          remoteVoices.forEach((v) => map.set(v.id, v));
          const merged = Array.from(map.values()).sort(
            (a, b) => b.createdAt - a.createdAt
          );
          persistClonedVoices(merged);
          return merged;
        });
      } catch {
        // Non-blocking sync
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid, getIdToken, customApiKey]);

  const isUntouchedSample = useCallback((text: string): boolean => {
    const trimmed = text.trim();
    return (
      trimmed === SAMPLE_SCRIPTS.bn.single.trim() ||
      trimmed === SAMPLE_SCRIPTS.bn.dual.trim() ||
      trimmed === SAMPLE_SCRIPTS.en.single.trim() ||
      trimmed === SAMPLE_SCRIPTS.en.dual.trim()
    );
  }, []);

  const setLanguage = useCallback(
    (nextLang: LanguageId) => {
      setLanguageState(nextLang);
      setError(null);
      setScript((prev) =>
        isUntouchedSample(prev) ? SAMPLE_SCRIPTS[nextLang][voiceMode] : prev
      );
    },
    [isUntouchedSample, voiceMode]
  );

  const setVoiceMode = useCallback(
    (nextMode: VoiceMode) => {
      setVoiceModeState(nextMode);
      setError(null);
      setScript((prev) =>
        isUntouchedSample(prev) ? SAMPLE_SCRIPTS[language][nextMode] : prev
      );
    },
    [isUntouchedSample, language]
  );

  const loadSampleScript = useCallback(
    (overrideLang?: LanguageId, overrideMode?: VoiceMode) => {
      const targetLang = overrideLang ?? language;
      const targetMode = overrideMode ?? voiceMode;
      setScript(SAMPLE_SCRIPTS[targetLang][targetMode]);
      setError(null);
    },
    [language, voiceMode]
  );

  const swapSpeakers = useCallback(() => {
    setSpeaker1Voice(speaker2Voice);
    setSpeaker2Voice(speaker1Voice);
  }, [speaker1Voice, speaker2Voice]);

  const clearError = useCallback(() => setError(null), []);
  const clearCloneError = useCallback(() => setCloneError(null), []);
  const clearEmotionAnalysisError = useCallback(() => setEmotionAnalysisError(null), []);
  const resetVoiceParams = useCallback(() => {
    setVoiceParams(DEFAULT_VOICE_PARAMETERS);
  }, []);

  const currentScriptSignature = makeScriptSignature(script, voiceMode, language);
  const isEmotionOutdated =
    emotionBeats.length > 0 &&
    analyzedSignature !== null &&
    analyzedSignature !== currentScriptSignature;

  const updateEmotionBeat = useCallback((beatId: string, patch: Partial<EmotionBeat>) => {
    setEmotionBeats((prev) =>
      prev.map((beat) => (beat.id === beatId ? { ...beat, ...patch } : beat))
    );
  }, []);

  const clearEmotionBeats = useCallback(() => {
    setEmotionBeats([]);
    setAnalyzedSignature(null);
    setEmotionAnalysisError(null);
  }, []);

  const resolveSpeakerDisplayName = useCallback(
    (voiceId: SpeakerVoiceId): string => {
      const cloned = clonedVoices.find((v) => v.id === voiceId);
      if (cloned) return `${cloned.name} (Clone)`;
      const preset = findVoicePreset(voiceId);
      if (preset) return preset.shortName;
      return voiceId;
    },
    [clonedVoices]
  );

  const syncDemoAndPromptFromPayload = useCallback((payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const obj = payload as { demoStatus?: unknown; code?: unknown };
    if (obj.demoStatus && typeof obj.demoStatus === 'object') {
      setDemoStatus(obj.demoStatus as DemoStatus);
    }
    if (obj.code === 'API_KEY_REQUIRED' || obj.code === 'API_KEY_INVALID') {
      setApiKeyPromptNonce((n) => n + 1);
    }
  }, []);

  const fetchWithGoogleAuth = useCallback(
    async (
      url: string,
      init: RequestInit,
      timeoutMs = 30000
    ): Promise<Response> => {
      const token = await getIdToken();
      if (!token) {
        throw new Error(
          'Please sign in with your Gmail / Google account before generating or cloning voices.'
        );
      }

      const executeAttempt = async (authToken: string): Promise<Response> => {
        const controller = new AbortController();
        const timerId = window.setTimeout(() => controller.abort(), timeoutMs);
        const extraHeaders: Record<string, string> = {
          Authorization: `Bearer ${authToken}`,
        };
        if (customApiKey) {
          extraHeaders['X-Custom-Gemini-Key'] = customApiKey;
        }
        try {
          return await fetch(url, {
            ...init,
            signal: controller.signal,
            headers: {
              ...(init.headers ?? {}),
              ...extraHeaders,
            },
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw new Error(
              'The request took too long and was stopped automatically. Please try again.'
            );
          }
          throw err;
        } finally {
          window.clearTimeout(timerId);
        }
      };

      const response = await executeAttempt(token);
      if (response.status === 401) {
        const refreshed = await getIdToken(true);
        if (refreshed && refreshed !== token) {
          return executeAttempt(refreshed);
        }
      }
      return response;
    },
    [getIdToken, customApiKey]
  );

  const saveTakeMetadataToFirestore = useCallback(
    async (clip: VoiceClip) => {
      if (!user || !user.email || !user.emailVerified) {
        return;
      }

      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      const takePath = `users/${user.uid}/takes/${clip.id}`;
      const takeRef = doc(db, 'users', user.uid, 'takes', clip.id);

      try {
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            email: user.email.slice(0, 254),
            displayName: (user.displayName ?? '').slice(0, 120),
            photoURL: (user.photoURL ?? '').slice(0, 500),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastLoginAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }

      try {
        await setDoc(takeRef, {
          id: clip.id,
          ownerUid: user.uid,
          script: clip.script.slice(0, 6000),
          language: clip.language,
          tonePreset: clip.tonePreset,
          voiceMode: clip.voiceMode,
          speakersSummary: clip.speakersSummary.slice(0, 160),
          srtText: clip.srtText.slice(0, 24000),
          durationSec: Math.max(
            0,
            Math.min(3600, Math.round(clip.durationSec * 100) / 100)
          ),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, takePath);
      }
    },
    [user]
  );

  const syncTakeSrtToFirestore = useCallback(
    async (clipId: string, nextSrtText: string) => {
      if (!user || !user.email || !user.emailVerified) {
        return;
      }

      const takePath = `users/${user.uid}/takes/${clipId}`;
      const takeRef = doc(db, 'users', user.uid, 'takes', clipId);
      try {
        const snap = await getDoc(takeRef);
        if (!snap.exists()) return;
        await updateDoc(takeRef, {
          srtText: nextSrtText.slice(0, 24000),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, takePath);
      }
    },
    [user]
  );

  const deleteTakeFromFirestore = useCallback(
    async (clipId: string) => {
      if (!user || !user.email || !user.emailVerified) {
        return;
      }

      const takePath = `users/${user.uid}/takes/${clipId}`;
      const takeRef = doc(db, 'users', user.uid, 'takes', clipId);
      try {
        await deleteDoc(takeRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, takePath);
      }
    },
    [user]
  );

  const testGpuConnection = useCallback(
    async (endpointUrl: string, authToken?: string): Promise<GpuTestResponse> => {
      try {
        const response = await fetchWithGoogleAuth(
          '/api/gpu/test',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              endpointUrl: endpointUrl.trim(),
              authToken: authToken?.trim() || undefined,
            }),
          },
          16000
        );
        const payload = await parseResponsePayload(response);
        if (!response.ok || payload.ok === false) {
          return {
            ok: false,
            error:
              typeof payload.error === 'string' && payload.error.trim().length > 0
                ? payload.error
                : `GPU health check failed (status ${response.status}).`,
          };
        }
        return {
          ok: true,
          latencyMs: typeof payload.latencyMs === 'number' ? payload.latencyMs : undefined,
          info: typeof payload.info === 'string' ? payload.info : 'Connected and ready',
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Could not reach custom GPU server.',
        };
      }
    },
    [fetchWithGoogleAuth]
  );

  const createClonedVoice = useCallback(
    async (input: CloneVoiceInput): Promise<ClonedVoice | null> => {
      setIsCloning(true);
      setCloneError(null);

      try {
        if (input.mode === 'custom_gpu') {
          const endpointUrl = (input.gpuEndpointUrl ?? '').trim().replace(/\/+$/, '');
          if (!endpointUrl) {
            throw new Error('Enter your custom GPU server HTTPS URL before saving.');
          }
          const check = await testGpuConnection(endpointUrl, input.gpuAuthToken);
          if (!check.ok) {
            throw new Error(check.error || 'Could not reach your custom GPU server.');
          }

          const gpuVoiceId = `gpuv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const trimmedToken = (input.gpuAuthToken ?? '').trim();
          if (trimmedToken) {
            gpuTokensRef.current[gpuVoiceId] = trimmedToken;
          }
          gpuAudioRef.current[gpuVoiceId] = input.sourceAudioBase64;

          const createdGpu: ClonedVoice = {
            id: gpuVoiceId,
            name: input.name.trim().slice(0, 60),
            language: input.language,
            createdAt: Date.now(),
            stored: true,
            cloneMode: 'custom_gpu',
            gpuEndpointUrl: endpointUrl,
            referenceTranscript: (input.referenceTranscript ?? '').trim().slice(0, 1200) || undefined,
            referenceAudioBase64: input.sourceAudioBase64,
            acousticMetrics: input.acousticMetrics,
          };

          setClonedVoices((prev) => {
            const next = [createdGpu, ...prev.filter((v) => v.id !== createdGpu.id)];
            persistClonedVoices(next);
            return next;
          });

          setSpeaker1Voice(createdGpu.id);
          return createdGpu;
        }

        const response = await fetchWithGoogleAuth(
          '/api/voices/clone',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: input.name,
              language: input.language,
              mode: input.mode,
              sourceAudioBase64: input.sourceAudioBase64,
              consentAudioBase64: input.consentAudioBase64,
              acousticMetrics: input.acousticMetrics,
            }),
          },
          45000
        );

        const payload = await parseResponsePayload(response);

        syncDemoAndPromptFromPayload(payload);

        if (!response.ok) {
          const message =
            typeof payload?.error === 'string' && payload.error.trim().length > 0
              ? payload.error
              : `Voice cloning failed with status ${response.status}.`;
          throw new Error(message);
        }

        const rawCreated = payload?.voice as ClonedVoice | undefined;
        if (!rawCreated || !rawCreated.id) {
          throw new Error('Server did not return a cloned voice profile.');
        }

        const created: ClonedVoice = {
          ...rawCreated,
          acousticMetrics: input.acousticMetrics ?? rawCreated.acousticMetrics,
        };

        setClonedVoices((prev) => {
          const next = [created, ...prev.filter((v) => v.id !== created.id)];
          persistClonedVoices(next);
          return next;
        });

        setSpeaker1Voice(created.id);
        if (created.cloneMode === 'free_design') {
          setVoiceParams((prev) => ({
            pitch:
              typeof created.recommendedPitchOffset === 'number'
                ? created.recommendedPitchOffset
                : prev.pitch,
            stability:
              typeof created.recommendedStability === 'number'
                ? created.recommendedStability
                : prev.stability,
          }));
        }
        return created;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unexpected error while cloning voice. Please try again.';
        setCloneError(message);
        return null;
      } finally {
        setIsCloning(false);
      }
    },
    [fetchWithGoogleAuth, syncDemoAndPromptFromPayload, testGpuConnection]
  );

  const deleteClonedVoice = useCallback(
    async (voiceId: string) => {
      delete gpuTokensRef.current[voiceId];
      delete gpuAudioRef.current[voiceId];

      setClonedVoices((prev) => {
        const next = prev.filter((v) => v.id !== voiceId);
        persistClonedVoices(next);
        return next;
      });

      setSpeaker1Voice((curr) => (curr === voiceId ? 'bn-nabanita' : curr));
      setSpeaker2Voice((curr) => (curr === voiceId ? 'bn-pradeep' : curr));

      if (isCustomGpuVoiceId(voiceId) || isFreeDesignVoiceId(voiceId)) {
        return;
      }

      try {
        await fetchWithGoogleAuth(`/api/voices/${encodeURIComponent(voiceId)}`, {
          method: 'DELETE',
        });
      } catch {
        // Local removal already succeeded
      }
    },
    [fetchWithGoogleAuth]
  );

  const analyzeScriptEmotions = useCallback(async (): Promise<EmotionBeat[] | null> => {
    lastEmotionErrorRef.current = null;

    if (!user) {
      const msg = 'Please sign in with your Gmail / Google account before analyzing emotions.';
      lastEmotionErrorRef.current = { message: msg, status: 401 };
      setEmotionAnalysisError(msg);
      return null;
    }

    const trimmed = script.trim();
    if (!trimmed) {
      const msg = 'Enter or paste a script before analyzing emotions.';
      lastEmotionErrorRef.current = { message: msg, status: 400 };
      setEmotionAnalysisError(msg);
      return null;
    }

    const signature = makeScriptSignature(trimmed, voiceMode, language);
    setIsAnalyzingEmotions(true);
    setEmotionAnalysisError(null);

    try {
      const response = await fetchWithGoogleAuth(
        '/api/emotions/analyze',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            script: trimmed,
            language,
            voiceMode,
            speaker1Label: 'Speaker 1',
            speaker2Label: 'Speaker 2',
          }),
        },
        28000
      );

      const payload = await parseResponsePayload(response);

      syncDemoAndPromptFromPayload(payload);

      if (!response.ok) {
        const message =
          typeof payload.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : `Emotion detection failed with status ${response.status}.`;
        lastEmotionErrorRef.current = {
          message,
          status: response.status,
          code: typeof payload.code === 'string' ? payload.code : undefined,
        };
        throw new Error(message);
      }

      const data = payload as unknown as AnalyzeEmotionsResponse;
      const beats = Array.isArray(data.beats) ? data.beats : [];
      if (beats.length === 0) {
        throw new Error('Could not detect any spoken lines in your script.');
      }

      setEmotionBeats(beats);
      setAnalyzedSignature(signature);
      return beats;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unexpected error while analyzing script emotions.';
      if (!lastEmotionErrorRef.current) {
        lastEmotionErrorRef.current = { message };
      }
      setEmotionAnalysisError(message);
      return null;
    } finally {
      setIsAnalyzingEmotions(false);
    }
  }, [user, script, voiceMode, language, fetchWithGoogleAuth, syncDemoAndPromptFromPayload]);

  const autoTagScriptEmotions = useCallback(async (): Promise<boolean> => {
    if (!user) {
      setError('Please sign in with your Gmail / Google account before adding auto-emotions.');
      return false;
    }

    const trimmed = script.trim();
    if (!trimmed) {
      setError('Enter or paste a script in the box before adding auto-emotions.');
      return false;
    }

    setIsTaggingScript(true);
    setError(null);

    try {
      const response = await fetchWithGoogleAuth(
        '/api/emotions/tag-script',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            script: trimmed,
            language,
            voiceMode,
          }),
        },
        24000
      );

      const payload = await parseResponsePayload(response);

      syncDemoAndPromptFromPayload(payload);

      if (!response.ok) {
        const message =
          typeof payload.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : `Auto-emotion tagging failed with status ${response.status}.`;
        throw new Error(message);
      }

      const data = payload as unknown as TagScriptResponse;
      if (!data.taggedScript || !data.taggedScript.trim()) {
        throw new Error('Could not generate emotion tags for this script.');
      }

      setScript(data.taggedScript);
      return true;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unexpected error while adding auto-emotions to your script.';
      setError(message);
      return false;
    } finally {
      setIsTaggingScript(false);
    }
  }, [user, script, language, voiceMode, fetchWithGoogleAuth, syncDemoAndPromptFromPayload]);

  const stripScriptEmotionTags = useCallback(() => {
    setScript((prev) => stripInlineEmotionTags(prev));
    setError(null);
  }, []);

  const generateVoice = useCallback(async () => {
    if (!user) {
      setError('Please sign in with your Gmail / Google account to generate voiceovers.');
      return;
    }

    const trimmed = script.trim();
    if (!trimmed) {
      setError('Enter or paste a script before generating a voiceover.');
      return;
    }

    if (tonePreset === 'custom' && !customTone.trim()) {
      setError(
        'Enter your custom tone direction in the Custom Tone field, or pick one of the preset tones.'
      );
      return;
    }

    setError(null);
    const hasInlineTags = /\[[a-zA-Z][a-zA-Z0-9\s_-]{0,36}\]/.test(trimmed);
    let beatsForGeneration: EmotionBeat[] | undefined;

    if (tonePreset === 'auto' && !hasInlineTags) {
      const signature = makeScriptSignature(trimmed, voiceMode, language);
      if (emotionBeats.length === 0 || analyzedSignature !== signature) {
        const detected = await analyzeScriptEmotions();
        if (!detected || detected.length === 0) {
          const errInfo = lastEmotionErrorRef.current;
          const isBlockingAuthOrQuota = Boolean(
            errInfo &&
              (errInfo.status === 401 ||
                errInfo.status === 402 ||
                errInfo.status === 403 ||
                errInfo.status === 429 ||
                errInfo.code === 'API_KEY_REQUIRED' ||
                errInfo.code === 'API_KEY_INVALID' ||
                (errInfo.status === 400 && /api key/i.test(errInfo.message)))
          );
          if (isBlockingAuthOrQuota && errInfo) {
            setError(errInfo.message);
            return;
          }
          // Transient emotion-analysis hiccup: proceed smoothly with dynamic auto-tone direction
          console.warn(
            'Auto-emotion analysis skipped; generating directly with auto tone:',
            errInfo?.message
          );
        } else {
          beatsForGeneration = detected;
        }
      } else {
        beatsForGeneration = emotionBeats;
      }
    }

    setIsGenerating(true);

    try {
      const cloned1 = clonedVoices.find((v) => v.id === speaker1Voice);
      const cloned2 =
        voiceMode === 'dual' ? clonedVoices.find((v) => v.id === speaker2Voice) : undefined;

      const isGpuSpeaker1 = Boolean(cloned1 && (cloned1.cloneMode === 'custom_gpu' || isCustomGpuVoiceId(cloned1.id)));
      const isGpuSpeaker2 = Boolean(cloned2 && (cloned2.cloneMode === 'custom_gpu' || isCustomGpuVoiceId(cloned2.id)));

      if (voiceMode === 'dual' && (isGpuSpeaker1 || isGpuSpeaker2)) {
        throw new Error(
          'Custom GPU cloned voices work in Single Speaker mode. Switch Voice Mode to Single Speaker to generate with this clone.'
        );
      }

      let response: Response;

      if (isGpuSpeaker1 && cloned1) {
        const refAudio = gpuAudioRef.current[cloned1.id] || cloned1.referenceAudioBase64;
        if (!cloned1.gpuEndpointUrl) {
          throw new Error('This Custom GPU voice is missing its server URL. Please re-create it.');
        }
        if (!refAudio) {
          throw new Error(
            'Reference audio for this Custom GPU voice was cleared by browser storage limits. Please re-add it in Voice Clone Studio.'
          );
        }

        response = await fetchWithGoogleAuth(
          '/api/tts/custom-gpu',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              endpointUrl: cloned1.gpuEndpointUrl,
              authToken: gpuTokensRef.current[cloned1.id] || undefined,
              text: trimmed,
              language,
              referenceAudioBase64: refAudio,
              referenceText: cloned1.referenceTranscript || '',
              speed: 1,
              pitch: voiceParams.pitch,
              voiceName: cloned1.name,
            }),
          },
          130000
        );
      } else {
        const speaker1Design =
          cloned1?.baseVoiceName && cloned1.personaDirection
            ? {
                baseVoiceName: cloned1.baseVoiceName,
                personaDirection: cloned1.personaDirection,
              }
            : undefined;
        const speaker2Design =
          cloned2?.baseVoiceName && cloned2.personaDirection
            ? {
                baseVoiceName: cloned2.baseVoiceName,
                personaDirection: cloned2.personaDirection,
              }
            : undefined;

        response = await fetchWithGoogleAuth(
          '/api/tts',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              script: trimmed,
              language,
              tonePreset,
              customTone: tonePreset === 'custom' ? customTone.trim() : undefined,
              voiceMode,
              speaker1Voice,
              speaker2Voice: voiceMode === 'dual' ? speaker2Voice : undefined,
              speaker1Label: 'Speaker 1',
              speaker2Label: 'Speaker 2',
              speaker1Design,
              speaker2Design,
              pitch: voiceParams.pitch,
              stability: voiceParams.stability,
              emotionBeats: tonePreset === 'auto' ? beatsForGeneration : undefined,
            }),
          },
          130000
        );
      }

      const payload = await parseResponsePayload(response);

      syncDemoAndPromptFromPayload(payload);

      if (!response.ok) {
        const message =
          typeof payload.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : `Voice generation failed with status ${response.status}.`;
        throw new Error(message);
      }

      const data = payload as unknown as GenerateTtsResponse;
      if (!data.audioBase64) {
        throw new Error('The voice server returned an empty audio response. Please try again.');
      }

      const { wavBlob, wavBuffer } = base64ToWavAudio(data.audioBase64, data.mimeType);
      const { peaks, durationSec } = extractWaveformAndDuration(wavBuffer, 68);
      const { pcmSamples, sampleRate } = parseWavBuffer(wavBuffer);
      const wavUrl = URL.createObjectURL(wavBlob);
      createdUrlsRef.current.add(wavUrl);

      const effectiveSrtSettings: SrtSettings = { ...srtSettings };
      const srtCues = effectiveSrtSettings.enabled
        ? buildSrtCuesFromAudio(
            trimmed,
            voiceMode,
            pcmSamples,
            sampleRate,
            durationSec,
            effectiveSrtSettings
          )
        : [];
      const srtText = serializeSrt(srtCues);

      takeCounterRef.current += 1;
      const takeNumber = takeCounterRef.current;

      const langMeta =
        LANGUAGE_OPTIONS.find((item) => item.id === language)?.shortLabel ?? language;
      const toneMeta =
        tonePreset === 'custom'
          ? `Custom: ${customTone.trim().slice(0, 32)}${customTone.trim().length > 32 ? '…' : ''}`
          : TONE_PRESETS.find((item) => item.id === tonePreset)?.label ?? 'Viral High-Energetic';

      const speaker1Display = resolveSpeakerDisplayName(speaker1Voice);
      const speaker2Display = resolveSpeakerDisplayName(speaker2Voice);

      const cleanSpokenScript = stripInlineEmotionTags(trimmed) || trimmed;

      const newClip: VoiceClip = {
        id: `take-${takeNumber}-${Date.now()}`,
        takeNumber,
        createdAt: Date.now(),
        script: cleanSpokenScript,
        excerpt: makeScriptExcerpt(cleanSpokenScript),
        language,
        languageLabel: langMeta,
        tonePreset,
        toneLabel: toneMeta,
        voiceMode,
        speakersSummary:
          voiceMode === 'dual'
            ? `${speaker1Display} & ${speaker2Display}`
            : speaker1Display,
        wavBlob,
        wavUrl,
        durationSec,
        waveformPeaks: peaks,
        srtText,
        srtCues,
        srtSettings: effectiveSrtSettings,
      };

      setHistory((prev) => [newClip, ...prev]);
      setActiveClipId(newClip.id);
      setAutoPlayNonce((n) => n + 1);

      void saveTakeMetadataToFirestore(newClip).catch((syncErr) => {
        console.warn('Take metadata sync skipped:', syncErr);
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unexpected network error while generating voiceover. Please check your connection and try again.';
      setError(message);
    } finally {
      setIsGenerating(false);
    }
  }, [
    user,
    script,
    language,
    tonePreset,
    customTone,
    voiceMode,
    speaker1Voice,
    speaker2Voice,
    clonedVoices,
    srtSettings,
    voiceParams,
    emotionBeats,
    analyzedSignature,
    analyzeScriptEmotions,
    resolveSpeakerDisplayName,
    fetchWithGoogleAuth,
    syncDemoAndPromptFromPayload,
    saveTakeMetadataToFirestore,
  ]);

  const setPlaybackSpeed = useCallback((nextSpeed: number) => {
    setPlaybackSpeedState(clampPlaybackSpeed(nextSpeed));
  }, []);

  const resetPlaybackSpeed = useCallback(() => {
    setPlaybackSpeedState(1);
  }, []);

  const selectClip = useCallback((clipId: string, shouldAutoPlay = true) => {
    setActiveClipId(clipId);
    if (shouldAutoPlay) {
      setAutoPlayNonce((n) => n + 1);
    }
  }, []);

  const downloadClipWav = useCallback(
    async (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;

      const speed = clampPlaybackSpeed(playbackSpeed);
      if (isDefaultPlaybackSpeed(speed)) {
        triggerFileDownload(
          target.wavBlob,
          buildClipFilename(target.takeNumber, target.language, 'wav', 1)
        );
        return;
      }

      setEncodingWavId(clipId);
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 20));
        const stretchedWav = await buildSpeedAdjustedWavBlob(target.wavBlob, speed);
        triggerFileDownload(
          stretchedWav,
          buildClipFilename(target.takeNumber, target.language, 'wav', speed)
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? `WAV speed processing failed: ${err.message}`
            : 'WAV speed processing failed. Try resetting speed to 1x.';
        setError(message);
      } finally {
        setEncodingWavId((current) => (current === clipId ? null : current));
      }
    },
    [history, playbackSpeed]
  );

  const downloadClipMp3 = useCallback(
    async (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;

      const speed = clampPlaybackSpeed(playbackSpeed);
      const speedKey = formatPlaybackSpeed(speed);
      const cached =
        target.mp3Cache?.[speedKey] ?? (isDefaultPlaybackSpeed(speed) ? target.mp3Blob : undefined);

      if (cached) {
        triggerFileDownload(
          cached,
          buildClipFilename(target.takeNumber, target.language, 'mp3', speed)
        );
        return;
      }

      setEncodingMp3Id(clipId);
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 20));
        const mp3Blob = await encodeWavBlobToMp3(target.wavBlob, 128, speed);
        setHistory((prev) =>
          prev.map((clip) =>
            clip.id === clipId
              ? {
                  ...clip,
                  mp3Blob: isDefaultPlaybackSpeed(speed) ? mp3Blob : clip.mp3Blob,
                  mp3Cache: {
                    ...(clip.mp3Cache ?? {}),
                    [speedKey]: mp3Blob,
                  },
                }
              : clip
          )
        );
        triggerFileDownload(
          mp3Blob,
          buildClipFilename(target.takeNumber, target.language, 'mp3', speed)
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? `MP3 encoding failed: ${err.message}`
            : 'MP3 encoding failed. You can still download the lossless WAV file directly.';
        setError(message);
      } finally {
        setEncodingMp3Id((current) => (current === clipId ? null : current));
      }
    },
    [history, playbackSpeed]
  );

  const downloadClipSrt = useCallback(
    (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;
      const effectiveCues =
        target.srtCues.length > 0
          ? target.srtCues
          : target.srtText.trim().length > 0
            ? parseSrtText(target.srtText)
            : [];
      if (effectiveCues.length === 0) return;

      const speed = clampPlaybackSpeed(playbackSpeed);
      const scaledText = isDefaultPlaybackSpeed(speed) && target.srtText.trim()
        ? target.srtText
        : serializeSrt(scaleCuesForSpeed(effectiveCues, speed));

      const srtBlob = new Blob([scaledText], {
        type: 'text/plain;charset=utf-8',
      });
      triggerFileDownload(
        srtBlob,
        buildSrtFilename(target.takeNumber, target.language, speed)
      );
    },
    [history, playbackSpeed]
  );

  const downloadClipTimestampJson = useCallback(
    (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;
      const effectiveCues =
        target.srtCues.length > 0
          ? target.srtCues
          : target.srtText.trim().length > 0
            ? parseSrtText(target.srtText)
            : [];
      if (effectiveCues.length === 0) return;

      const speed = clampPlaybackSpeed(playbackSpeed);
      const scaledCues = scaleCuesForSpeed(effectiveCues, speed);
      const scaledDuration = target.durationSec / speed;

      const jsonText = serializeTimestampJson(
        buildTimestampJsonData({
          takeNumber: target.takeNumber,
          language: target.language,
          voiceMode: target.voiceMode,
          speakersSummary: target.speakersSummary,
          durationSec: scaledDuration,
          script: target.script,
          srtCues: scaledCues,
        })
      );
      const jsonBlob = new Blob([jsonText], {
        type: 'application/json;charset=utf-8',
      });
      triggerFileDownload(jsonBlob, buildTimestampJsonFilename());
    },
    [history, playbackSpeed]
  );

  const regenerateClipSrt = useCallback(
    async (clipId: string, nextSettings?: SrtSettings) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;

      const settingsToUse = nextSettings
        ? { ...nextSettings, enabled: true }
        : { ...srtSettings, enabled: true };

      const wavBuffer = await target.wavBlob.arrayBuffer();
      const { pcmSamples, sampleRate, durationSec } = parseWavBuffer(wavBuffer);
      const effectiveDuration = target.durationSec || durationSec;
      const cues = buildSrtCuesFromAudio(
        target.script,
        target.voiceMode,
        pcmSamples,
        sampleRate,
        effectiveDuration,
        settingsToUse
      );
      const srtText = serializeSrt(cues);

      setHistory((prev) =>
        prev.map((clip) =>
          clip.id === clipId
            ? {
                ...clip,
                srtCues: cues,
                srtText,
                srtSettings: settingsToUse,
              }
            : clip
        )
      );
      void syncTakeSrtToFirestore(clipId, srtText).catch(() => {});
    },
    [history, srtSettings, syncTakeSrtToFirestore]
  );

  const updateClipCues = useCallback(
    (clipId: string, nextCues: SrtCue[]) => {
      const normalized = nextCues.map((cue, idx) => ({
        ...cue,
        index: idx + 1,
        endSec: Math.max(cue.startSec + 0.05, cue.endSec),
      }));
      const srtText = serializeSrt(normalized);
      setHistory((prev) =>
        prev.map((clip) =>
          clip.id === clipId
            ? {
                ...clip,
                srtCues: normalized,
                srtText,
              }
            : clip
        )
      );
      void syncTakeSrtToFirestore(clipId, srtText).catch(() => {});
    },
    [syncTakeSrtToFirestore]
  );

  const updateClipSrtText = useCallback(
    (clipId: string, nextRawSrt: string) => {
      const speed = clampPlaybackSpeed(playbackSpeed);
      const parsedCues = parseSrtText(nextRawSrt);
      const isDefault = isDefaultPlaybackSpeed(speed);

      // Map edited timestamps from scaled view back to the lossless 1x master timeline
      let prevEnd = 0;
      const masterCues: SrtCue[] = isDefault
        ? parsedCues
        : parsedCues.map((cue, idx) => {
            const rawStart = Math.round(Math.max(0, cue.startSec * speed) * 1000) / 1000;
            const startSec = idx === 0 ? rawStart : Math.max(prevEnd, rawStart);
            const rawEnd = Math.round(Math.max(0, cue.endSec * speed) * 1000) / 1000;
            const endSec = Math.round(Math.max(startSec + 0.05, rawEnd) * 1000) / 1000;
            prevEnd = endSec;
            return {
              ...cue,
              index: idx + 1,
              startSec,
              endSec,
            };
          });
      const masterSrtText = isDefault ? nextRawSrt : serializeSrt(masterCues);

      setHistory((prev) =>
        prev.map((clip) =>
          clip.id === clipId
            ? {
                ...clip,
                srtText: masterSrtText,
                srtCues: masterCues,
              }
            : clip
        )
      );
      void syncTakeSrtToFirestore(clipId, masterSrtText).catch(() => {});
    },
    [playbackSpeed, syncTakeSrtToFirestore]
  );

  const removeClip = useCallback(
    (clipId: string) => {
      setHistory((prev) => {
        const clipToRemove = prev.find((c) => c.id === clipId);
        if (clipToRemove) {
          URL.revokeObjectURL(clipToRemove.wavUrl);
          createdUrlsRef.current.delete(clipToRemove.wavUrl);
        }
        const next = prev.filter((c) => c.id !== clipId);
        setActiveClipId((currentActive) =>
          currentActive === clipId ? (next[0]?.id ?? null) : currentActive
        );
        return next;
      });
      void deleteTakeFromFirestore(clipId).catch(() => {});
    },
    [deleteTakeFromFirestore]
  );

  const clearHistory = useCallback(() => {
    setHistory((prev) => {
      prev.forEach((clip) => {
        URL.revokeObjectURL(clip.wavUrl);
        createdUrlsRef.current.delete(clip.wavUrl);
      });
      return [];
    });
    setActiveClipId(null);
  }, []);

  const activeClip = history.find((clip) => clip.id === activeClipId) ?? null;

  return {
    language,
    setLanguage,
    tonePreset,
    setTonePreset,
    customTone,
    setCustomTone,
    voiceMode,
    setVoiceMode,
    speaker1Voice,
    setSpeaker1Voice,
    speaker2Voice,
    setSpeaker2Voice,
    swapSpeakers,
    clonedVoices,
    isCloning,
    cloneError,
    clearCloneError,
    createClonedVoice,
    deleteClonedVoice,
    testGpuConnection,
    srtSettings,
    setSrtSettings,
    voiceParams,
    setVoiceParams,
    resetVoiceParams,
    emotionBeats,
    isAnalyzingEmotions,
    isTaggingScript,
    emotionAnalysisError,
    isEmotionOutdated,
    analyzeScriptEmotions,
    autoTagScriptEmotions,
    stripScriptEmotionTags,
    updateEmotionBeat,
    clearEmotionBeats,
    clearEmotionAnalysisError,
    script,
    setScript,
    loadSampleScript,
    isGenerating,
    error,
    clearError,
    history,
    activeClip,
    activeClipId,
    autoPlayNonce,
    playbackSpeed,
    setPlaybackSpeed,
    resetPlaybackSpeed,
    encodingMp3Id,
    encodingWavId,
    generateVoice,
    selectClip,
    downloadClipWav,
    downloadClipMp3,
    downloadClipSrt,
    downloadClipTimestampJson,
    regenerateClipSrt,
    updateClipCues,
    updateClipSrtText,
    removeClip,
    clearHistory,
    customApiKey,
    hasCustomApiKey: customApiKey.length > 0,
    demoStatus,
    requiresOwnApiKey: Boolean(
      demoStatus &&
        customApiKey.length === 0 &&
        (!demoStatus.ownerDemoAvailable || demoStatus.demoRemainingSec <= 0)
    ),
    apiKeyPromptNonce,
    refreshDemoStatus,
    saveCustomApiKey,
    clearCustomApiKey,
  };
}
