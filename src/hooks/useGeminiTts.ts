import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SRT_SETTINGS,
  findVoicePreset,
  LANGUAGE_OPTIONS,
  SAMPLE_SCRIPTS,
  TONE_PRESETS,
  type ClonedVoice,
  type GenerateTtsResponse,
  type LanguageId,
  type SpeakerVoiceId,
  type SrtCue,
  type SrtSettings,
  type TonePresetId,
  type VoiceClip,
  type VoiceMode,
} from '../types/tts';
import {
  base64ToWavAudio,
  buildClipFilename,
  encodeWavBlobToMp3,
  extractWaveformAndDuration,
  parseWavBuffer,
  triggerFileDownload,
} from '../utils/audioExport';
import {
  buildSrtCuesFromAudio,
  buildSrtFilename,
  parseSrtText,
  serializeSrt,
} from '../utils/srtGenerator';

const CLONED_VOICES_STORAGE_KEY = 'voiceover_studio_cloned_voices_v1';

export interface CloneVoiceInput {
  name: string;
  language: LanguageId;
  sourceAudioBase64: string;
  consentAudioBase64: string;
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
  srtSettings: SrtSettings;
  setSrtSettings: React.Dispatch<React.SetStateAction<SrtSettings>>;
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
  encodingMp3Id: string | null;
  generateVoice: () => Promise<void>;
  selectClip: (clipId: string, shouldAutoPlay?: boolean) => void;
  downloadClipWav: (clipId: string) => void;
  downloadClipMp3: (clipId: string) => Promise<void>;
  downloadClipSrt: (clipId: string) => void;
  regenerateClipSrt: (clipId: string, nextSettings?: SrtSettings) => Promise<void>;
  updateClipCues: (clipId: string, nextCues: SrtCue[]) => void;
  updateClipSrtText: (clipId: string, nextRawSrt: string) => void;
  removeClip: (clipId: string) => void;
  clearHistory: () => void;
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
    // Ignore storage quota errors gracefully
  }
}

export function useGeminiTts(): UseGeminiTtsReturn {
  const [language, setLanguageState] = useState<LanguageId>('bn');
  const [tonePreset, setTonePreset] = useState<TonePresetId>('viral');
  const [customTone, setCustomTone] = useState<string>('');
  const [voiceMode, setVoiceModeState] = useState<VoiceMode>('single');
  const [speaker1Voice, setSpeaker1Voice] = useState<SpeakerVoiceId>('bn-nabanita');
  const [speaker2Voice, setSpeaker2Voice] = useState<SpeakerVoiceId>('bn-pradeep');
  const [srtSettings, setSrtSettings] = useState<SrtSettings>(DEFAULT_SRT_SETTINGS);
  const [script, setScript] = useState<string>(SAMPLE_SCRIPTS.bn.single);

  const [clonedVoices, setClonedVoices] = useState<ClonedVoice[]>(() =>
    readStoredClonedVoices()
  );
  const [isCloning, setIsCloning] = useState<boolean>(false);
  const [cloneError, setCloneError] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<VoiceClip[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [autoPlayNonce, setAutoPlayNonce] = useState<number>(0);
  const [encodingMp3Id, setEncodingMp3Id] = useState<string | null>(null);

  const takeCounterRef = useRef<number>(0);
  const createdUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/voices')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.voices)) return;
        const remoteVoices = data.voices as ClonedVoice[];
        if (remoteVoices.length === 0) return;

        setClonedVoices((prev) => {
          const map = new Map<string, ClonedVoice>();
          prev.forEach((v) => {
            if (!v.stored) map.set(v.id, v);
          });
          remoteVoices.forEach((v) => map.set(v.id, v));
          const merged = Array.from(map.values()).sort(
            (a, b) => b.createdAt - a.createdAt
          );
          persistClonedVoices(merged);
          return merged;
        });
      })
      .catch(() => {
        // Non-blocking sync
      });

    return () => {
      cancelled = true;
    };
  }, []);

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

  const createClonedVoice = useCallback(
    async (input: CloneVoiceInput): Promise<ClonedVoice | null> => {
      setIsCloning(true);
      setCloneError(null);

      try {
        const response = await fetch('/api/voices/clone', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(input),
        });

        const contentType = response.headers.get('content-type') || '';
        const payload = contentType.includes('application/json')
          ? await response.json()
          : { error: await response.text() };

        if (!response.ok) {
          const message =
            typeof payload?.error === 'string' && payload.error.trim().length > 0
              ? payload.error
              : `Voice cloning failed with status ${response.status}.`;
          throw new Error(message);
        }

        const created = payload?.voice as ClonedVoice | undefined;
        if (!created || !created.id) {
          throw new Error('Server did not return a cloned voice profile.');
        }

        setClonedVoices((prev) => {
          const next = [created, ...prev.filter((v) => v.id !== created.id)];
          persistClonedVoices(next);
          return next;
        });

        setSpeaker1Voice(created.id);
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
    []
  );

  const deleteClonedVoice = useCallback(async (voiceId: string) => {
    setClonedVoices((prev) => {
      const next = prev.filter((v) => v.id !== voiceId);
      persistClonedVoices(next);
      return next;
    });

    setSpeaker1Voice((curr) => (curr === voiceId ? 'bn-nabanita' : curr));
    setSpeaker2Voice((curr) => (curr === voiceId ? 'bn-pradeep' : curr));

    try {
      await fetch(`/api/voices/${encodeURIComponent(voiceId)}`, {
        method: 'DELETE',
      });
    } catch {
      // Local removal already succeeded
    }
  }, []);

  const generateVoice = useCallback(async () => {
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

    setIsGenerating(true);
    setError(null);

    try {
      const response = await fetch('/api/tts', {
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
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : { error: await response.text() };

      if (!response.ok) {
        const message =
          typeof payload?.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : `Voice generation failed with status ${response.status}.`;
        throw new Error(message);
      }

      const data = payload as GenerateTtsResponse;
      if (!data.audioBase64) {
        throw new Error('The voice server returned an empty audio response. Please try again.');
      }

      const { wavBlob, wavBuffer } = base64ToWavAudio(data.audioBase64);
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

      const newClip: VoiceClip = {
        id: `take-${takeNumber}-${Date.now()}`,
        takeNumber,
        createdAt: Date.now(),
        script: trimmed,
        excerpt: makeScriptExcerpt(trimmed),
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
    script,
    language,
    tonePreset,
    customTone,
    voiceMode,
    speaker1Voice,
    speaker2Voice,
    srtSettings,
    resolveSpeakerDisplayName,
  ]);

  const selectClip = useCallback((clipId: string, shouldAutoPlay = true) => {
    setActiveClipId(clipId);
    if (shouldAutoPlay) {
      setAutoPlayNonce((n) => n + 1);
    }
  }, []);

  const downloadClipWav = useCallback(
    (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;
      triggerFileDownload(
        target.wavBlob,
        buildClipFilename(target.takeNumber, target.language, 'wav')
      );
    },
    [history]
  );

  const downloadClipMp3 = useCallback(
    async (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target) return;

      if (target.mp3Blob) {
        triggerFileDownload(
          target.mp3Blob,
          buildClipFilename(target.takeNumber, target.language, 'mp3')
        );
        return;
      }

      setEncodingMp3Id(clipId);
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 20));
        const mp3Blob = await encodeWavBlobToMp3(target.wavBlob, 128);
        setHistory((prev) =>
          prev.map((clip) => (clip.id === clipId ? { ...clip, mp3Blob } : clip))
        );
        triggerFileDownload(
          mp3Blob,
          buildClipFilename(target.takeNumber, target.language, 'mp3')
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
    [history]
  );

  const downloadClipSrt = useCallback(
    (clipId: string) => {
      const target = history.find((item) => item.id === clipId);
      if (!target || !target.srtText.trim()) return;
      const srtBlob = new Blob([target.srtText], {
        type: 'text/plain;charset=utf-8',
      });
      triggerFileDownload(
        srtBlob,
        buildSrtFilename(target.takeNumber, target.language)
      );
    },
    [history]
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
    },
    [history, srtSettings]
  );

  const updateClipCues = useCallback((clipId: string, nextCues: SrtCue[]) => {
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
  }, []);

  const updateClipSrtText = useCallback((clipId: string, nextRawSrt: string) => {
    const parsedCues = parseSrtText(nextRawSrt);
    setHistory((prev) =>
      prev.map((clip) =>
        clip.id === clipId
          ? {
              ...clip,
              srtText: nextRawSrt,
              srtCues: parsedCues,
            }
          : clip
      )
    );
  }, []);

  const removeClip = useCallback((clipId: string) => {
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
  }, []);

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
    srtSettings,
    setSrtSettings,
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
    encodingMp3Id,
    generateVoice,
    selectClip,
    downloadClipWav,
    downloadClipMp3,
    downloadClipSrt,
    regenerateClipSrt,
    updateClipCues,
    updateClipSrtText,
    removeClip,
    clearHistory,
  };
}
