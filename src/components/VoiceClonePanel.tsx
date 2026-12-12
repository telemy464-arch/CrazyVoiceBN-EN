import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Mic,
  Square,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useAutoUpdateBusy } from '../contexts/AutoUpdateContext';
import type { CloneVoiceInput } from '../hooks/useGeminiTts';
import {
  isFreeDesignVoiceId,
  MANDATORY_CONSENT_PHRASE,
  type ClonedVoice,
  type LanguageId,
  type SpeakerVoiceId,
  type VoiceCloneMode,
  type VoiceMode,
} from '../types/tts';
import {
  encodePcmChannelsTo24kMonoWav,
  convertAudioBlobTo24kMonoWav,
  formatTimecode,
} from '../utils/audioExport';

interface PreparedAudioSlot {
  label: string;
  wavUrl: string;
  base64: string;
  durationSec: number;
}

interface VoiceClonePanelProps {
  language: LanguageId;
  voiceMode: VoiceMode;
  clonedVoices: ClonedVoice[];
  speaker1Voice: SpeakerVoiceId;
  speaker2Voice: SpeakerVoiceId;
  isCloning: boolean;
  cloneError: string | null;
  onClearCloneError: () => void;
  onCreateClone: (input: CloneVoiceInput) => Promise<ClonedVoice | null>;
  onDeleteClone: (voiceId: string) => Promise<void>;
  onAssignSpeaker1: (voiceId: string) => void;
  onAssignSpeaker2: (voiceId: string) => void;
  onClose?: () => void;
}

type RecordingSlot = 'sample' | 'consent';

export const VoiceClonePanel: React.FC<VoiceClonePanelProps> = ({
  language,
  voiceMode,
  clonedVoices,
  speaker1Voice,
  speaker2Voice,
  isCloning,
  cloneError,
  onClearCloneError,
  onCreateClone,
  onDeleteClone,
  onAssignSpeaker1,
  onAssignSpeaker2,
  onClose,
}) => {
  const [cloneMode, setCloneMode] = useState<VoiceCloneMode>('free_design');
  const [voiceName, setVoiceName] = useState<string>('');
  const [sampleAudio, setSampleAudio] = useState<PreparedAudioSlot | null>(null);
  const [consentAudio, setConsentAudio] = useState<PreparedAudioSlot | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [processingSlot, setProcessingSlot] = useState<RecordingSlot | null>(null);
  const [recordingSlot, setRecordingSlot] = useState<RecordingSlot | null>(null);
  const [recordingSec, setRecordingSec] = useState<number>(0);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  useAutoUpdateBusy('mic-recording', recordingSlot !== null || processingSlot !== null);

  const sampleInputRef = useRef<HTMLInputElement | null>(null);
  const consentInputRef = useRef<HTMLInputElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const pcmChannelsRef = useRef<Float32Array[][]>([]);
  const sampleRateRef = useRef<number>(48000);
  const recordingSlotRef = useRef<RecordingSlot | null>(null);
  const elapsedSecRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const refreshAudioInputs = async () => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId);
      setMicDevices(inputs);
    } catch {
      // Ignore enumeration failure before permissions
    }
  };

  const stopRecordingHardware = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorNodeRef.current) {
      processorNodeRef.current.onaudioprocess = null;
      try {
        processorNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      processorNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      sourceNodeRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      silentGainRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    void refreshAudioInputs();
    const urls = previewUrlsRef.current;
    return () => {
      recordingSlotRef.current = null;
      stopRecordingHardware();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const setPreparedSlot = (slot: RecordingSlot, prepared: PreparedAudioSlot | null) => {
    if (prepared) {
      previewUrlsRef.current.add(prepared.wavUrl);
    }
    if (slot === 'sample') {
      setSampleAudio((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev.wavUrl);
          previewUrlsRef.current.delete(prev.wavUrl);
        }
        return prepared;
      });
    } else {
      setConsentAudio((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev.wavUrl);
          previewUrlsRef.current.delete(prev.wavUrl);
        }
        return prepared;
      });
    }
  };

  const processIncomingBlob = async (
    slot: RecordingSlot,
    blob: Blob,
    label: string
  ) => {
    setProcessingSlot(slot);
    setLocalError(null);
    onClearCloneError();
    try {
      const converted = await convertAudioBlobTo24kMonoWav(blob);
      setPreparedSlot(slot, {
        label,
        wavUrl: converted.wavUrl,
        base64: converted.base64,
        durationSec: converted.durationSec,
      });
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Could not process audio clip. Please try another recording or file.'
      );
    } finally {
      setProcessingSlot(null);
    }
  };

  const handleFilePick = async (
    slot: RecordingSlot,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processIncomingBlob(slot, file, file.name);
  };

  const finalizeCapturedPcm = (slot: RecordingSlot) => {
    const channelBuckets = pcmChannelsRef.current;
    pcmChannelsRef.current = [];
    if (channelBuckets.length === 0 || channelBuckets[0].length === 0) {
      setLocalError('No microphone audio was captured. Please check your microphone and try again.');
      return;
    }

    setProcessingSlot(slot);
    try {
      const mergedChannels = channelBuckets.map((chunks) => {
        const total = chunks.reduce((sum, c) => sum + c.length, 0);
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        return merged;
      });

      const result = encodePcmChannelsTo24kMonoWav(mergedChannels, sampleRateRef.current);
      setPreparedSlot(slot, {
        label: slot === 'sample' ? 'Mic voice sample' : 'Mic consent clip',
        wavUrl: result.wavUrl,
        base64: result.base64,
        durationSec: result.durationSec,
      });
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Could not process microphone audio. Please try again.'
      );
    } finally {
      setProcessingSlot(null);
    }
  };

  const stopRecording = () => {
    const activeSlot = recordingSlotRef.current;
    if (!activeSlot) return;
    recordingSlotRef.current = null;
    stopRecordingHardware();
    setRecordingSlot(null);
    setRecordingSec(0);
    setMicLevel(0);
    finalizeCapturedPcm(activeSlot);
  };

  const startRecording = async (slot: RecordingSlot) => {
    if (recordingSlotRef.current !== null) return;
    setLocalError(null);
    onClearCloneError();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      !AudioCtx
    ) {
      setLocalError(
        'Direct microphone recording is unavailable in this browser. Use Upload Audio to select a WAV/MP3 file instead.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      const baseAudioConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true,
      };
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: selectedMicId
            ? { ...baseAudioConstraints, deviceId: { exact: selectedMicId } }
            : baseAudioConstraints,
        });
      } catch (constraintErr) {
        if (
          selectedMicId &&
          constraintErr instanceof Error &&
          constraintErr.name === 'OverconstrainedError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: baseAudioConstraints,
          });
          setSelectedMicId('');
        } else {
          throw constraintErr;
        }
      }

      mediaStreamRef.current = stream;
      void refreshAudioInputs();

      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      audioCtxRef.current = audioCtx;
      sampleRateRef.current = audioCtx.sampleRate;

      const source = audioCtx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const numInChannels = Math.min(2, Math.max(1, source.channelCount || 1));
      pcmChannelsRef.current = Array.from({ length: numInChannels }, () => []);

      const processor = audioCtx.createScriptProcessor(4096, numInChannels, 1);
      processorNodeRef.current = processor;

      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      silentGainRef.current = silentGain;

      processor.onaudioprocess = (ev) => {
        if (!recordingSlotRef.current) return;
        let maxRms = 0;
        const channelCount = Math.min(numInChannels, ev.inputBuffer.numberOfChannels);
        for (let ch = 0; ch < channelCount; ch++) {
          const inputData = ev.inputBuffer.getChannelData(ch);
          pcmChannelsRef.current[ch].push(new Float32Array(inputData));

          let sumSq = 0;
          for (let i = 0; i < inputData.length; i += 4) {
            sumSq += inputData[i] * inputData[i];
          }
          const rms = Math.sqrt(sumSq / Math.max(1, Math.ceil(inputData.length / 4)));
          if (rms > maxRms) maxRms = rms;
        }
        setMicLevel(Math.min(1, maxRms * 5.5));
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      recordingSlotRef.current = slot;
      elapsedSecRef.current = 0;
      setRecordingSlot(slot);
      setRecordingSec(0);
      setMicLevel(0);

      timerRef.current = window.setInterval(() => {
        const next = elapsedSecRef.current + 1;
        elapsedSecRef.current = next;
        setRecordingSec(next);
        if (next >= 35) {
          stopRecording();
        }
      }, 1000);
    } catch (err) {
      recordingSlotRef.current = null;
      stopRecordingHardware();
      setRecordingSlot(null);
      setMicLevel(0);
      setLocalError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access or upload a pre-recorded WAV/MP3 file.'
          : 'Could not access microphone. Please check device permissions or upload an audio file.'
      );
    }
  };

  const handleCreateClone = async (overrideMode?: VoiceCloneMode) => {
    const activeMode = overrideMode ?? cloneMode;
    setLocalError(null);
    onClearCloneError();
    setSuccessNotice(null);

    const trimmedName = voiceName.trim();
    if (!trimmedName) {
      setLocalError('Enter a name for your cloned voice (e.g., My Studio Voice).');
      return;
    }
    if (!sampleAudio) {
      setLocalError('Record or upload a reference voice sample first.');
      return;
    }
    if (activeMode === 'replicated' && !consentAudio) {
      setLocalError('Record or upload the consent verification clip first.');
      return;
    }

    const created = await onCreateClone({
      name: trimmedName,
      language,
      mode: activeMode,
      sourceAudioBase64: sampleAudio.base64,
      consentAudioBase64: activeMode === 'replicated' ? consentAudio?.base64 : undefined,
    });

    if (created) {
      setVoiceName('');
      setPreparedSlot('sample', null);
      setPreparedSlot('consent', null);
      setSuccessNotice(
        created.cloneMode === 'free_design'
          ? `"${created.name}" created (Free Voice Style Match · Base: ${created.baseVoiceName}) and selected as Speaker 1.`
          : `"${created.name}" cloned and selected as Speaker 1.`
      );
    }
  };

  const activeError = localError || cloneError;

  const renderSlotControls = (
    slot: RecordingSlot,
    title: string,
    hint: string,
    prepared: PreparedAudioSlot | null,
    fileInputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const isRecordingThis = recordingSlot === slot;
    const isProcessingThis = processingSlot === slot;
    const disableOtherRecord = recordingSlot !== null && !isRecordingThis;

    return (
      <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-xs font-semibold text-[#F3F5F8]">{title}</h4>
            <p className="mt-0.5 text-xs text-[#94A3B8] leading-relaxed">{hint}</p>
          </div>
          {prepared && (
            <span className="font-mono text-[11px] tabular-nums text-amber-400 shrink-0 whitespace-nowrap">
              {formatTimecode(prepared.durationSec)}
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
          onChange={(e) => handleFilePick(slot, e)}
          className="hidden"
        />

        {!prepared ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {isRecordingThis ? (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="min-h-[42px] px-3.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="font-mono tabular-nums">
                    Stop ({formatTimecode(recordingSec)})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={disableOtherRecord || isProcessingThis || isCloning}
                  onClick={() => startRecording(slot)}
                  className="min-h-[42px] px-3.5 rounded-lg bg-[#1A1E28] hover:bg-[#242B3A] disabled:opacity-40 border border-[#2B3345] text-xs font-medium text-[#F3F5F8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <Mic className="w-3.5 h-3.5 text-amber-400" />
                  <span>Record Mic</span>
                </button>
              )}

              <button
                type="button"
                disabled={recordingSlot !== null || isProcessingThis || isCloning}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-3.5 rounded-lg bg-[#1A1E28] hover:bg-[#242B3A] disabled:opacity-40 border border-[#2B3345] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                {isProcessingThis ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    <span>Converting to 24kHz WAV…</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>Upload Audio</span>
                  </>
                )}
              </button>
            </div>

            {isRecordingThis && (
              <div className="flex items-center gap-2 text-[11px] text-[#94A3B8]">
                <span className="shrink-0">Mic Level</span>
                <div className="flex-1 h-2 rounded-full bg-[#141923] overflow-hidden border border-[#222836]">
                  <div
                    className="w-full h-full bg-amber-400 origin-left transition-transform duration-75"
                    style={{ transform: `scaleX(${Math.max(0.04, micLevel)})` }}
                  />
                </div>
              </div>
            )}

            {!isRecordingThis && micDevices.length > 1 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor={`mic-select-${slot}`}
                  className="text-[11px] text-[#64748B] shrink-0"
                >
                  Mic:
                </label>
                <select
                  id={`mic-select-${slot}`}
                  value={selectedMicId}
                  onChange={(e) => setSelectedMicId(e.target.value)}
                  disabled={recordingSlot !== null}
                  className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg bg-[#141923] border border-[#222836] text-xs text-[#CBD5E1] focus:outline-none focus:border-amber-500"
                >
                  <option value="">System Default Microphone</option>
                  {micDevices.map((dev, idx) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#CBD5E1] truncate">
                {prepared.label} · 24kHz WAV ready
              </span>
              <button
                type="button"
                disabled={isCloning}
                onClick={() => setPreparedSlot(slot, null)}
                className="min-h-[32px] px-2 rounded-md text-xs text-[#94A3B8] hover:text-red-300 hover:bg-[#1A1E28] transition-colors shrink-0 whitespace-nowrap"
              >
                Replace
              </button>
            </div>
            <audio
              controls
              src={prepared.wavUrl}
              className="w-full h-9 opacity-90"
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl bg-[#0F1218] border border-[#2A3142] p-3.5 sm:p-4 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#F3F5F8]">Voice Clone Studio</h3>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Clone a custom voice with a short speech sample and consent verification.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Voice Clone Studio"
            className="min-h-[36px] min-w-[36px] rounded-lg text-[#94A3B8] hover:text-[#F3F5F8] hover:bg-[#1A1E28] inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Saved Cloned Voices Library */}
      {clonedVoices.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#94A3B8]">
            Saved Cloned Voices ({clonedVoices.length})
          </div>
          <ul className="divide-y divide-[#222836] rounded-xl bg-[#0D1016] border border-[#222836]">
            {clonedVoices.map((voice) => {
              const isS1 = speaker1Voice === voice.id;
              const isS2 = voiceMode === 'dual' && speaker2Voice === voice.id;
              return (
                <li
                  key={voice.id}
                  className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-[#F3F5F8] truncate">
                      {voice.name}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      {voice.language === 'bn' ? 'বাংলা' : 'English'}
                      <span aria-hidden="true" className="mx-1.5">
                        ·
                      </span>
                      <span>
                        {voice.cloneMode === 'free_design' || isFreeDesignVoiceId(voice.id)
                          ? `Free Voice Style${voice.baseVoiceName ? ` (${voice.baseVoiceName})` : ''}`
                          : voice.stored
                            ? 'Google Cloud Clone'
                            : 'Session key'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAssignSpeaker1(voice.id)}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                        isS1
                          ? 'bg-amber-500/15 border-amber-500/70 text-amber-400'
                          : 'bg-[#1A1E28] border-[#262C3A] text-[#CBD5E1] hover:text-[#F3F5F8]'
                      }`}
                    >
                      {voiceMode === 'dual'
                        ? isS1
                          ? 'Speaker 1 Active'
                          : 'Use S1'
                        : isS1
                          ? 'Active Voice'
                          : 'Select'}
                    </button>

                    {voiceMode === 'dual' && (
                      <button
                        type="button"
                        onClick={() => onAssignSpeaker2(voice.id)}
                        className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                          isS2
                            ? 'bg-amber-500/15 border-amber-500/70 text-amber-400'
                            : 'bg-[#1A1E28] border-[#262C3A] text-[#CBD5E1] hover:text-[#F3F5F8]'
                        }`}
                      >
                        {isS2 ? 'Speaker 2 Active' : 'Use S2'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDeleteClone(voice.id)}
                      aria-label={`Delete cloned voice ${voice.name}`}
                      title="Delete cloned voice"
                      className="min-h-[36px] min-w-[36px] rounded-lg text-[#64748B] hover:text-red-400 hover:bg-[#1A1E28] inline-flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* New Voice Clone Form */}
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
            Cloning Mode
          </label>
          <div
            role="radiogroup"
            aria-label="Voice Cloning Mode"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 rounded-xl bg-[#0D1016] border border-[#222836]"
          >
            <button
              type="button"
              role="radio"
              aria-checked={cloneMode === 'free_design'}
              onClick={() => {
                setCloneMode('free_design');
                setLocalError(null);
                onClearCloneError();
              }}
              className={`min-h-[42px] px-3 py-1.5 rounded-lg text-left transition-colors ${
                cloneMode === 'free_design'
                  ? 'bg-[#1E2432] text-amber-400 shadow-sm'
                  : 'text-[#94A3B8] hover:text-[#F3F5F8]'
              }`}
            >
              <div className="text-xs font-semibold">Free Voice Match (Recommended)</div>
              <div className="text-[11px] opacity-80">1 audio clip · No billing needed</div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={cloneMode === 'replicated'}
              onClick={() => {
                setCloneMode('replicated');
                setLocalError(null);
                onClearCloneError();
              }}
              className={`min-h-[42px] px-3 py-1.5 rounded-lg text-left transition-colors ${
                cloneMode === 'replicated'
                  ? 'bg-[#1E2432] text-amber-400 shadow-sm'
                  : 'text-[#94A3B8] hover:text-[#F3F5F8]'
              }`}
            >
              <div className="text-xs font-semibold">Exact Google Replication</div>
              <div className="text-[11px] opacity-80">Consent clip + billing API key</div>
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="clone-voice-name"
            className="block text-xs font-semibold text-[#CBD5E1] mb-1.5"
          >
            Cloned Voice Name
          </label>
          <input
            id="clone-voice-name"
            type="text"
            value={voiceName}
            onChange={(e) => {
              setVoiceName(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder="e.g., My Studio Voice"
            maxLength={60}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0D1016] border border-[#262C3A] text-sm text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500 transition-colors"
          />
        </div>

        {renderSlotControls(
          'sample',
          '1. Reference Voice Sample (10–30s)',
          cloneMode === 'free_design'
            ? 'Record or upload speech in any voice — AI matches its tone, pitch & delivery for free.'
            : 'Record or upload clean speech in the voice you want to clone (Bangla or English).',
          sampleAudio,
          sampleInputRef
        )}

        {cloneMode === 'replicated' && (
          <div className="space-y-2">
            <div className="rounded-xl bg-[#141923] border border-[#262C3A] p-3">
              <div className="text-[11px] font-semibold text-amber-400 mb-1">
                Mandatory Consent Statement (Read Aloud)
              </div>
              <p className="text-xs text-[#E2E8F0] leading-relaxed select-all">
                &ldquo;{MANDATORY_CONSENT_PHRASE}&rdquo;
              </p>
            </div>

            {renderSlotControls(
              'consent',
              '2. Spoken Consent Clip (Same Speaker)',
              'Record or upload the same speaker reading the consent sentence above.',
              consentAudio,
              consentInputRef
            )}
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            className="rounded-xl bg-red-950/40 border border-red-500/40 p-3 space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="min-w-0 flex-1 text-xs text-red-200/90 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {activeError}
              </p>
              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  onClearCloneError();
                }}
                aria-label="Dismiss clone error"
                className="min-h-[28px] min-w-[28px] rounded-md text-red-300 hover:text-red-100 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {cloneMode === 'replicated' && sampleAudio && activeError.toLowerCase().includes('billing') && (
              <button
                type="button"
                onClick={() => {
                  setCloneMode('free_design');
                  void handleCreateClone('free_design');
                }}
                className="min-h-[36px] px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/50 text-xs font-semibold text-amber-300 transition-colors"
              >
                Create with Free Voice Match Instead
              </button>
            )}
          </div>
        )}

        {successNotice && (
          <div
            role="status"
            className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 p-3 flex items-center gap-2 text-xs text-emerald-200"
          >
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="min-w-0 break-words">{successNotice}</span>
          </div>
        )}

        <button
          type="button"
          disabled={
            isCloning ||
            processingSlot !== null ||
            recordingSlot !== null ||
            !voiceName.trim() ||
            !sampleAudio ||
            (cloneMode === 'replicated' && !consentAudio)
          }
          onClick={() => void handleCreateClone()}
          className="w-full min-h-[46px] px-4 rounded-xl bg-[#1E2432] hover:bg-[#273042] disabled:opacity-45 disabled:cursor-not-allowed border border-amber-500/50 text-amber-300 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {isCloning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {cloneMode === 'free_design'
                  ? 'Analyzing & Matching Voice…'
                  : 'Cloning Voice Profile…'}
              </span>
            </>
          ) : (
            <>
              <UserCheck className="w-4 h-4" />
              <span>
                {cloneMode === 'free_design'
                  ? 'Create Free Voice Match'
                  : 'Create Voice Clone'}
              </span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
