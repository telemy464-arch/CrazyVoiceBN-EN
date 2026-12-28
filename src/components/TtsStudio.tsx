import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  AudioLines,
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  LogOut,
  Mic,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useGeminiTts } from '../hooks/useGeminiTts';
import {
  BANGLA_VOICE_PRESETS,
  DEFAULT_VOICE_PARAMETERS,
  findVoicePreset,
  GEMINI_VOICE_PRESETS,
  INLINE_AUDIO_TAGS,
  LANGUAGE_OPTIONS,
  TONE_PRESETS,
  type SpeakerVoiceId,
} from '../types/tts';
import { stripInlineEmotionTags } from '../utils/srtGenerator';
import { EmotionDirectorPanel } from './EmotionDirectorPanel';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';
import { SessionHistoryList } from './SessionHistoryList';
import { SrtStudioPanel } from './SrtStudioPanel';
import { VoiceClonePanel } from './VoiceClonePanel';
import { WaveformPlayer } from './WaveformPlayer';

const GEMINI_MALE_VOICES = GEMINI_VOICE_PRESETS.filter((v) => v.gender === 'Male');
const GEMINI_FEMALE_VOICES = GEMINI_VOICE_PRESETS.filter((v) => v.gender === 'Female');

export const TtsStudio: React.FC = () => {
  const { user, signOutUser } = useAuth();
  const {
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
    hasCustomApiKey,
    demoStatus,
    requiresOwnApiKey,
    apiKeyPromptNonce,
    saveCustomApiKey,
    clearCustomApiKey,
  } = useGeminiTts();

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const apiPopoverRef = useRef<HTMLDivElement | null>(null);
  const apiInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [isActiveClipPlaying, setIsActiveClipPlaying] = useState<boolean>(false);
  const [isClonePanelOpen, setIsClonePanelOpen] = useState<boolean>(false);
  const [playbackTimeSec, setPlaybackTimeSec] = useState<number>(0);
  const [seekRequest, setSeekRequest] = useState<{ timeSec: number; nonce: number } | null>(
    null
  );
  const [isApiPopoverOpen, setIsApiPopoverOpen] = useState<boolean>(false);
  const [apiKeyDraft, setApiKeyDraft] = useState<string>(customApiKey);
  const [showApiKeyText, setShowApiKeyText] = useState<boolean>(false);
  const [apiKeyFeedback, setApiKeyFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setApiKeyDraft(customApiKey);
  }, [customApiKey]);

  useEffect(() => {
    if (apiKeyPromptNonce <= 0) return;
    setIsApiPopoverOpen(true);
    setApiKeyFeedback(null);
    window.setTimeout(() => apiInputRef.current?.focus(), 80);
  }, [apiKeyPromptNonce]);

  useEffect(() => {
    if (!isApiPopoverOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        apiPopoverRef.current &&
        event.target instanceof Node &&
        !apiPopoverRef.current.contains(event.target)
      ) {
        setIsApiPopoverOpen(false);
        setApiKeyFeedback(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsApiPopoverOpen(false);
        setApiKeyFeedback(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isApiPopoverOpen]);

  const handleToggleApiPopover = () => {
    setIsApiPopoverOpen((prev) => {
      const next = !prev;
      if (next) {
        setApiKeyDraft(customApiKey);
        setApiKeyFeedback(null);
        window.setTimeout(() => apiInputRef.current?.focus(), 60);
      }
      return next;
    });
  };

  const handleSaveCustomApiKey = () => {
    const trimmed = apiKeyDraft.replace(/\s+/g, '').replace(/[^\x21-\x7E]/g, '');
    if (!trimmed) {
      clearCustomApiKey();
      setApiKeyDraft('');
      setApiKeyFeedback({ type: 'ok', text: 'Key removed (free demo mode).' });
      window.setTimeout(() => {
        setIsApiPopoverOpen(false);
        setApiKeyFeedback(null);
      }, 900);
      return;
    }
    if (trimmed.length < 20) {
      setApiKeyFeedback({
        type: 'err',
        text: 'Please paste a valid Gemini API key (starts with AIza...).',
      });
      return;
    }
    setApiKeyDraft(trimmed);
    saveCustomApiKey(trimmed);
    setApiKeyFeedback({ type: 'ok', text: 'Your Gemini API key is saved & active!' });
    window.setTimeout(() => {
      setIsApiPopoverOpen(false);
      setApiKeyFeedback(null);
    }, 900);
  };

  const handleClearCustomApiKey = () => {
    clearCustomApiKey();
    setApiKeyDraft('');
    setApiKeyFeedback({ type: 'ok', text: 'Key removed.' });
  };

  const handlePasteApiKey = async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      apiInputRef.current?.focus();
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setApiKeyDraft(text);
        setApiKeyFeedback(null);
      }
    } catch {
      apiInputRef.current?.focus();
    }
  };

  const scriptStats = useMemo(() => {
    const chars = script.length;
    const inlineTags =
      script.match(/\[[a-zA-Z][a-zA-Z0-9\s_-]{0,36}\]/g) ?? [];
    const cleanSpoken = stripInlineEmotionTags(script);
    const words = cleanSpoken ? cleanSpoken.split(/\s+/).length : 0;
    const estSeconds = words > 0 ? Math.max(2, Math.round((words / 145) * 60)) : 0;
    return { chars, words, estSeconds, tagCount: inlineTags.length };
  }, [script]);

  const formatDemoCountdown = (rawSec: number): string => {
    const total = Math.max(0, Math.round(rawSec));
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    if (mins > 0 && secs > 0) return `${mins}m ${secs}s`;
    if (mins > 0) return `${mins}m`;
    return `${secs}s`;
  };

  const openApiKeyModal = () => {
    setApiKeyDraft(customApiKey);
    setApiKeyFeedback(null);
    setIsApiPopoverOpen(true);
    window.setTimeout(() => apiInputRef.current?.focus(), 60);
  };

  const showTransientNotice = (msg: string) => {
    setPasteNotice(msg);
    window.setTimeout(() => {
      setPasteNotice((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const handlePaste = async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      textareaRef.current?.focus();
      showTransientNotice('Tap inside the script box and press Paste (Ctrl/Cmd+V).');
      return;
    }

    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        showTransientNotice('Clipboard is empty.');
        return;
      }
      setScript(clipText);
      clearError();
      textareaRef.current?.focus();
      showTransientNotice('Script pasted from clipboard.');
    } catch {
      textareaRef.current?.focus();
      showTransientNotice('Clipboard blocked — long-press or press Ctrl/Cmd+V inside the box.');
    }
  };

  const handleClearScript = () => {
    setScript('');
    clearError();
    textareaRef.current?.focus();
  };

  const handleNewScript = () => {
    setScript('');
    clearError();
    const editorEl = document.getElementById('script-workspace');
    editorEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 180);
  };

  const insertSpeakerTag = (speakerTag: 'Speaker 1' | 'Speaker 2') => {
    const el = textareaRef.current;
    const prefix = `${speakerTag}: `;

    if (!el) {
      setScript(script.trim() ? `${script.trimEnd()}\n${prefix}` : prefix);
      return;
    }

    const start = el.selectionStart ?? script.length;
    const end = el.selectionEnd ?? script.length;
    const before = script.slice(0, start);
    const after = script.slice(end);
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    const insertion = `${needsLeadingNewline ? '\n' : ''}${prefix}`;
    const nextValue = `${before}${insertion}${after}`;
    const nextCursor = before.length + insertion.length;

    setScript(nextValue);
    clearError();

    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const insertInlineTag = (tagText: string) => {
    if (!tagText) return;
    const el = textareaRef.current;
    if (!el) {
      setScript(script.trim() ? `${script.trimEnd()} ${tagText} ` : `${tagText} `);
      return;
    }

    const start = el.selectionStart ?? script.length;
    const end = el.selectionEnd ?? script.length;
    const before = script.slice(0, start);
    const after = script.slice(end);
    const needsLeadSpace = before.length > 0 && !/[\s\n]$/.test(before);
    const needsTrailSpace = after.length === 0 || !/^[\s\n]/.test(after);
    const insertion = `${needsLeadSpace ? ' ' : ''}${tagText}${needsTrailSpace ? ' ' : ''}`;
    const nextValue = `${before}${insertion}${after}`;
    const nextCursor = before.length + insertion.length;

    setScript(nextValue);
    clearError();

    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleGenerateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGenerating || isTaggingScript) return;
    await generateVoice();
  };

  const selectedVoice1Info = findVoicePreset(speaker1Voice);
  const selectedVoice2Info = findVoicePreset(speaker2Voice);
  const selectedClone1 = clonedVoices.find((v) => v.id === speaker1Voice);
  const selectedClone2 = clonedVoices.find((v) => v.id === speaker2Voice);
  const speaker1TagName = selectedClone1
    ? selectedClone1.name
    : (selectedVoice1Info?.shortName ?? speaker1Voice);
  const speaker2TagName = selectedClone2
    ? selectedClone2.name
    : (selectedVoice2Info?.shortName ?? speaker2Voice);

  return (
    <div className="min-h-dvh bg-[#0B0D11] text-[#F3F5F8] flex flex-col">
      {/* Compact Sticky Top Bar (56px, strict 3-zone contract, <= 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-14 bg-[#0B0D11]/90 backdrop-blur-md border-b border-[#222836]">
        <div className="max-w-7xl h-full mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
          <a
            href="#script-workspace"
            className="text-sm sm:text-lg font-bold tracking-tight text-[#F3F5F8] whitespace-nowrap shrink-0"
          >
            Voiceover Studio
          </a>

          <nav
            aria-label="Studio sections"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#94A3B8]"
          >
            <a
              href="#voice-controls"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Voice Setup
            </a>
            <a
              href="#script-workspace"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Script
            </a>
            <a
              href="#player-deck"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Monitor Deck
            </a>
            <a
              href="#session-history"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              History
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleNewScript}
              className="min-h-[38px] px-2.5 sm:px-3.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] border border-[#2B3345] text-xs sm:text-sm font-medium text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              New Script
            </button>
            {user && (
              <div className="flex items-center gap-1.5 pl-1 border-l border-[#222836] shrink-0">
                <div ref={apiPopoverRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleApiPopover}
                    aria-expanded={isApiPopoverOpen}
                    aria-haspopup="dialog"
                    className={`min-h-[38px] flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#13161D] hover:bg-[#1A1E28] border transition-colors max-w-[172px] cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      hasCustomApiKey
                        ? 'border-emerald-500/45'
                        : 'border-[#222836] hover:border-[#2B3345]'
                    }`}
                    title={
                      hasCustomApiKey
                        ? `${user.displayName || user.email} — Your Gemini API Key Active (Unlimited)`
                        : requiresOwnApiKey
                          ? `${user.displayName || user.email} — 2m Free Demo Finished (Add Your API Key)`
                          : `${user.displayName || user.email} — Free Demo (${formatDemoCountdown(demoStatus?.demoRemainingSec ?? 120)} left) · Click to add your own API key`
                    }
                  >
                    <span className="relative shrink-0 inline-flex">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-5 h-5 rounded-full shrink-0 object-cover"
                        />
                      ) : (
                        <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold inline-flex items-center justify-center shrink-0">
                          {(user.displayName || user.email || 'G').slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      {hasCustomApiKey && (
                        <span
                          className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#13161D]"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="hidden sm:inline text-xs text-[#CBD5E1] truncate max-w-[110px]">
                      {user.displayName || user.email}
                    </span>
                    <KeyRound
                      className={`w-3 h-3 shrink-0 ${
                        hasCustomApiKey
                          ? 'text-emerald-400'
                          : requiresOwnApiKey
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    />
                  </button>

                  {isApiPopoverOpen && (
                    <div
                      role="dialog"
                      aria-label="Custom Gemini API Key settings"
                      className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-[calc(100%+8px)] w-[min(92vw,348px)] rounded-xl bg-[#13161D] border border-[#2B3345] shadow-2xl p-3.5 z-50 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="text-xs font-semibold text-[#F3F5F8] truncate">
                            Your Gemini API Key
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                              hasCustomApiKey
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : requiresOwnApiKey
                                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {hasCustomApiKey
                              ? 'Your Key · Unlimited'
                              : demoStatus && demoStatus.demoRemainingSec > 0
                                ? `Demo: ${formatDemoCountdown(demoStatus.demoRemainingSec)} left`
                                : 'Key Required'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsApiPopoverOpen(false);
                            setApiKeyFeedback(null);
                          }}
                          aria-label="Close API key box"
                          className="p-1 rounded-md text-[#94A3B8] hover:text-[#F3F5F8] hover:bg-[#1A1E28] transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                        {hasCustomApiKey
                          ? 'Your own Gemini API key is active for unlimited voiceovers of any length.'
                          : demoStatus && demoStatus.demoRemainingSec > 0
                            ? `You have ${formatDemoCountdown(demoStatus.demoRemainingSec)} left in your 2-minute free demo. Paste your own free Gemini API key below for unlimited voiceovers.`
                            : 'Your 2-minute free demo is complete. Create a free Gemini API key and paste it below for unlimited voiceovers.'}{' '}
                        <a
                          href="https://aistudio.google.com/apikey"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-amber-400 hover:text-amber-300 font-medium inline-flex items-center gap-0.5 underline underline-offset-2"
                        >
                          Get Free Key
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </p>

                      <div className="relative flex items-center">
                        <input
                          ref={apiInputRef}
                          type={showApiKeyText ? 'text' : 'password'}
                          value={apiKeyDraft}
                          onChange={(e) => {
                            setApiKeyDraft(e.target.value);
                            if (apiKeyFeedback) setApiKeyFeedback(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveCustomApiKey();
                            }
                          }}
                          placeholder="AIzaSy..."
                          autoComplete="off"
                          spellCheck={false}
                          className="w-full min-h-[38px] pl-3 pr-16 rounded-lg bg-[#0B0D11] border border-[#262C3A] focus:border-amber-500 text-xs text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none transition-colors"
                        />
                        <div className="absolute right-1.5 flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void handlePasteApiKey()}
                            title="Paste from clipboard"
                            aria-label="Paste API key"
                            className="p-1.5 rounded text-[#94A3B8] hover:text-[#F3F5F8] hover:bg-[#1A1E28] transition-colors"
                          >
                            <ClipboardPaste className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowApiKeyText((v) => !v)}
                            title={showApiKeyText ? 'Hide key' : 'Show key'}
                            aria-label={showApiKeyText ? 'Hide API key' : 'Show API key'}
                            className="p-1.5 rounded text-[#94A3B8] hover:text-[#F3F5F8] hover:bg-[#1A1E28] transition-colors"
                          >
                            {showApiKeyText ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {apiKeyFeedback && (
                        <div
                          className={`text-[11px] flex items-center gap-1.5 ${
                            apiKeyFeedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {apiKeyFeedback.type === 'ok' ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{apiKeyFeedback.text}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        {hasCustomApiKey ? (
                          <button
                            type="button"
                            onClick={handleClearCustomApiKey}
                            className="min-h-[34px] px-2.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] border border-[#2B3345] text-xs font-medium text-[#CBD5E1] transition-colors"
                          >
                            Remove Key
                          </button>
                        ) : (
                          <span className="text-[10px] text-[#64748B]">Saved on this device</span>
                        )}
                        <button
                          type="button"
                          onClick={handleSaveCustomApiKey}
                          className="min-h-[34px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-[#0B0D11] transition-colors ml-auto"
                        >
                          Save Key
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  aria-label="Sign out"
                  title={`Sign out (${user.email ?? 'Google'})`}
                  className="min-h-[38px] min-w-[38px] px-2 sm:px-2.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] border border-[#2B3345] text-xs font-medium text-[#CBD5E1] hover:text-amber-400 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden lg:inline">Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Broadcast Console Grid */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 lg:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-start">
          {/* LEFT COLUMN: Voice Configuration + Continuous Script Workspace */}
          <form
            onSubmit={handleGenerateSubmit}
            className="lg:col-span-7 flex flex-col gap-5"
          >
            {/* Panel 1: Language, Mode, Speakers & Tone */}
            <section
              id="voice-controls"
              aria-label="Voice and Delivery Configuration"
              className="rounded-2xl bg-[#13161D] border border-[#262C3A] p-4 sm:p-5 space-y-5"
            >
              {/* Language Selector */}
              <div>
                <label className="block text-xs font-semibold text-[#94A3B8] mb-2">
                  Language Profile
                </label>
                <div
                  role="radiogroup"
                  aria-label="Language Selector"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 rounded-xl bg-[#0D1016] border border-[#222836]"
                >
                  {LANGUAGE_OPTIONS.map((option) => {
                    const active = language === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setLanguage(option.id)}
                        className={`min-h-[44px] px-3.5 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-amber-400 ${
                          active
                            ? 'bg-[#1E2432] text-amber-400 shadow-sm'
                            : 'text-[#94A3B8] hover:text-[#F3F5F8]'
                        }`}
                        style={{ fontFamily: 'var(--font-bangla)' }}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#222836]" />

              {/* Voice Mode & Speaker Pickers */}
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#94A3B8] mb-2">
                    Voice Mode
                  </label>
                  <div
                    role="radiogroup"
                    aria-label="Voice Mode"
                    className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0D1016] border border-[#222836]"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={voiceMode === 'single'}
                      onClick={() => setVoiceMode('single')}
                      className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150 whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        voiceMode === 'single'
                          ? 'bg-[#1E2432] text-amber-400 shadow-sm'
                          : 'text-[#94A3B8] hover:text-[#F3F5F8]'
                      }`}
                      style={{ fontFamily: 'var(--font-bangla)' }}
                    >
                      <Mic className="w-4 h-4 shrink-0" />
                      <span className="truncate">Single Voice (একক ভয়েস)</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={voiceMode === 'dual'}
                      onClick={() => setVoiceMode('dual')}
                      className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150 whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        voiceMode === 'dual'
                          ? 'bg-[#1E2432] text-amber-400 shadow-sm'
                          : 'text-[#94A3B8] hover:text-[#F3F5F8]'
                      }`}
                      style={{ fontFamily: 'var(--font-bangla)' }}
                    >
                      <Users className="w-4 h-4 shrink-0" />
                      <span className="truncate">Dual Dialogue (দ্বৈত সংলাপ)</span>
                    </button>
                  </div>
                </div>

                {/* Speaker Selectors */}
                {voiceMode === 'single' ? (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label
                        htmlFor="speaker-1-select"
                        className="text-xs font-semibold text-[#94A3B8]"
                      >
                        Speaker Voice Model
                      </label>
                      {selectedClone1 ? (
                        <span className="text-xs text-amber-400 truncate">
                          Cloned Voice · {selectedClone1.name}
                        </span>
                      ) : selectedVoice1Info ? (
                        <span className="text-xs text-[#64748B] truncate">
                          {selectedVoice1Info.gender}
                          {selectedVoice1Info.region ? ` · ${selectedVoice1Info.region}` : ''} ·{' '}
                          {selectedVoice1Info.profile}
                        </span>
                      ) : null}
                    </div>
                    <select
                      id="speaker-1-select"
                      value={speaker1Voice}
                      onChange={(e) => setSpeaker1Voice(e.target.value as SpeakerVoiceId)}
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0D1016] border border-[#262C3A] hover:border-[#364054] text-sm text-[#F3F5F8] focus:outline-none focus:border-amber-500 transition-colors"
                      style={{ fontFamily: 'var(--font-bangla)' }}
                    >
                      {clonedVoices.length > 0 && (
                        <optgroup label="Cloned Voices">
                          {clonedVoices.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} (Cloned) — {voice.language === 'bn' ? 'বাংলা' : 'English'}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Bangla Voice Models (বাংলা — Dhaka & Kolkata)">
                        {BANGLA_VOICE_PRESETS.map((voice) => (
                          <option key={voice.id} value={voice.id}>
                            {voice.name} · {voice.gender} ({voice.region}) — {voice.profile}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Gemini Female Voices (Bangla & English)">
                        {GEMINI_FEMALE_VOICES.map((voice) => (
                          <option key={voice.id} value={voice.id}>
                            {voice.name} (Female) — {voice.profile} · {voice.bestFor}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Gemini Male Voices (Bangla & English)">
                        {GEMINI_MALE_VOICES.map((voice) => (
                          <option key={voice.id} value={voice.id}>
                            {voice.name} (Male) — {voice.profile} · {voice.bestFor}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-3 items-end">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="speaker-1-select"
                          className="text-xs font-semibold text-[#94A3B8]"
                        >
                          Speaker 1 Voice
                        </label>
                        {selectedClone1 ? (
                          <span className="text-[11px] text-amber-400">Cloned</span>
                        ) : selectedVoice1Info ? (
                          <span className="text-[11px] text-[#64748B] truncate">
                            {selectedVoice1Info.gender}
                            {selectedVoice1Info.region ? ` · ${selectedVoice1Info.region}` : ''}
                          </span>
                        ) : null}
                      </div>
                      <select
                        id="speaker-1-select"
                        value={speaker1Voice}
                        onChange={(e) => setSpeaker1Voice(e.target.value as SpeakerVoiceId)}
                        className="w-full min-h-[46px] px-3 rounded-xl bg-[#0D1016] border border-[#262C3A] hover:border-[#364054] text-sm text-[#F3F5F8] focus:outline-none focus:border-amber-500 transition-colors"
                        style={{ fontFamily: 'var(--font-bangla)' }}
                      >
                        {clonedVoices.length > 0 && (
                          <optgroup label="Cloned Voices">
                            {clonedVoices.map((voice) => (
                              <option key={voice.id} value={voice.id}>
                                {voice.name} (Cloned)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Bangla Voice Models (বাংলা)">
                          {BANGLA_VOICE_PRESETS.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} · {voice.gender}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Gemini Female Voices">
                          {GEMINI_FEMALE_VOICES.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} (Female) — {voice.profile}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Gemini Male Voices">
                          {GEMINI_MALE_VOICES.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} (Male) — {voice.profile}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={swapSpeakers}
                      aria-label="Swap Speaker 1 and Speaker 2 voices"
                      title="Swap voices"
                      className="min-h-[46px] min-w-[46px] rounded-xl bg-[#1A1E28] hover:bg-[#232938] border border-[#262C3A] text-[#94A3B8] hover:text-[#F3F5F8] inline-flex items-center justify-center transition-colors self-stretch sm:self-end focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                    </button>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="speaker-2-select"
                          className="text-xs font-semibold text-[#94A3B8]"
                        >
                          Speaker 2 Voice
                        </label>
                        {selectedClone2 ? (
                          <span className="text-[11px] text-amber-400">Cloned</span>
                        ) : selectedVoice2Info ? (
                          <span className="text-[11px] text-[#64748B] truncate">
                            {selectedVoice2Info.gender}
                            {selectedVoice2Info.region ? ` · ${selectedVoice2Info.region}` : ''}
                          </span>
                        ) : null}
                      </div>
                      <select
                        id="speaker-2-select"
                        value={speaker2Voice}
                        onChange={(e) => setSpeaker2Voice(e.target.value as SpeakerVoiceId)}
                        className="w-full min-h-[46px] px-3 rounded-xl bg-[#0D1016] border border-[#262C3A] hover:border-[#364054] text-sm text-[#F3F5F8] focus:outline-none focus:border-amber-500 transition-colors"
                        style={{ fontFamily: 'var(--font-bangla)' }}
                      >
                        {clonedVoices.length > 0 && (
                          <optgroup label="Cloned Voices">
                            {clonedVoices.map((voice) => (
                              <option key={voice.id} value={voice.id}>
                                {voice.name} (Cloned)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Bangla Voice Models (বাংলা)">
                          {BANGLA_VOICE_PRESETS.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} · {voice.gender}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Gemini Male Voices">
                          {GEMINI_MALE_VOICES.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} (Male) — {voice.profile}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Gemini Female Voices">
                          {GEMINI_FEMALE_VOICES.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voice.name} (Female) — {voice.profile}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  </div>
                )}

                {/* Voice Clone Option Trigger & Inline Studio */}
                <div className="pt-1 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={isClonePanelOpen}
                      onClick={() => setIsClonePanelOpen((open) => !open)}
                      className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        isClonePanelOpen
                          ? 'bg-[#1E2432] border-amber-500/70 text-amber-400'
                          : 'bg-[#0D1016] hover:bg-[#1A1E28] border-[#262C3A] text-[#E2E8F0]'
                      }`}
                    >
                      <AudioLines className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        Voice Clone
                        {clonedVoices.length > 0 ? ` (${clonedVoices.length})` : ''}
                      </span>
                      {isClonePanelOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#94A3B8]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#94A3B8]" />
                      )}
                    </button>

                    <span className="text-xs text-[#64748B]">
                      {clonedVoices.length > 0
                        ? 'Select a cloned voice above or create another'
                        : 'Clone your own voice from a 10–30s clip'}
                    </span>
                  </div>

                  {isClonePanelOpen && (
                    <VoiceClonePanel
                      language={language}
                      voiceMode={voiceMode}
                      clonedVoices={clonedVoices}
                      speaker1Voice={speaker1Voice}
                      speaker2Voice={speaker2Voice}
                      isCloning={isCloning}
                      cloneError={cloneError}
                      onClearCloneError={clearCloneError}
                      onCreateClone={createClonedVoice}
                      onDeleteClone={deleteClonedVoice}
                      onTestGpuConnection={testGpuConnection}
                      onAssignSpeaker1={(id) => setSpeaker1Voice(id)}
                      onAssignSpeaker2={(id) => setSpeaker2Voice(id)}
                      onClose={() => setIsClonePanelOpen(false)}
                    />
                  )}
                </div>
              </div>

              <div className="border-t border-[#222836]" />

              {/* Voice Tone & Delivery Presets */}
              <div>
                <label className="block text-xs font-semibold text-[#94A3B8] mb-2">
                  Voice Tone &amp; Delivery Preset
                </label>
                <div
                  role="radiogroup"
                  aria-label="Voice Tone Presets"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                >
                  {TONE_PRESETS.map((preset) => {
                    const active = tonePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setTonePreset(preset.id);
                          clearError();
                        }}
                        className={`min-h-[56px] px-3.5 py-2.5 rounded-xl text-left border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                          preset.id === 'auto' ? 'sm:col-span-2' : ''
                        } ${
                          active
                            ? 'bg-[#1A1E28] border-amber-500/70 text-[#F3F5F8]'
                            : 'bg-[#0D1016] border-[#222836] text-[#CBD5E1] hover:border-[#343E52]'
                        }`}
                      >
                        <div
                          className={`text-sm font-semibold leading-snug ${
                            active ? 'text-amber-400' : 'text-[#F3F5F8]'
                          }`}
                        >
                          {preset.label}
                        </div>
                        <div className="mt-0.5 text-xs text-[#94A3B8] leading-snug">
                          {preset.shortDescription}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Auto-Detect Emotion Director & Pre-Generation Review */}
                {tonePreset === 'auto' && (
                  <EmotionDirectorPanel
                    beats={emotionBeats}
                    voiceMode={voiceMode}
                    scriptEmpty={script.trim().length === 0}
                    isAnalyzing={isAnalyzingEmotions}
                    isGenerating={isGenerating}
                    isOutdated={isEmotionOutdated}
                    error={emotionAnalysisError}
                    onAnalyze={() => void analyzeScriptEmotions()}
                    onUpdateBeat={updateEmotionBeat}
                    onResetBeats={clearEmotionBeats}
                    onClearError={clearEmotionAnalysisError}
                  />
                )}

                {/* Custom Tone Inline Direction Input */}
                {tonePreset === 'custom' && (
                  <div className="mt-3">
                    <label
                      htmlFor="custom-tone-input"
                      className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                    >
                      Custom Voice Direction
                    </label>
                    <input
                      id="custom-tone-input"
                      type="text"
                      value={customTone}
                      onChange={(e) => {
                        setCustomTone(e.target.value);
                        if (error) clearError();
                      }}
                      placeholder="e.g., Ultra-excited breaking news host, crisp pauses before punchlines, upbeat energetic tone"
                      maxLength={500}
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0D1016] border border-[#2B3345] text-sm text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500 transition-colors"
                    />
                  </div>
                )}
              </div>

              <div className="border-t border-[#222836]" />

              {/* Fine-Tuned Gemini TTS Pitch & Stability Parameters */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <SlidersHorizontal className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-[#94A3B8]">
                      Voice Tuning (Pitch &amp; Stability)
                    </span>
                  </div>

                  {(voiceParams.pitch !== DEFAULT_VOICE_PARAMETERS.pitch ||
                    voiceParams.stability !== DEFAULT_VOICE_PARAMETERS.stability) && (
                    <button
                      type="button"
                      onClick={resetVoiceParams}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#0D1016] hover:bg-[#1A1E28] border border-[#262C3A] text-xs font-medium text-[#CBD5E1] hover:text-amber-400 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Fine-tuned Pitch Slider (-10 to +10) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="voice-pitch-slider"
                        className="text-xs font-medium text-[#CBD5E1]"
                      >
                        Pitch Shift
                      </label>
                      <span className="font-mono text-xs tabular-nums text-amber-400">
                        {voiceParams.pitch > 0
                          ? `+${voiceParams.pitch} (Higher)`
                          : voiceParams.pitch < 0
                            ? `${voiceParams.pitch} (Deeper)`
                            : '0 (Natural)'}
                      </span>
                    </div>
                    <input
                      id="voice-pitch-slider"
                      type="range"
                      min={-10}
                      max={10}
                      step={1}
                      value={voiceParams.pitch}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setVoiceParams((prev) => ({
                          ...prev,
                          pitch: Number.isFinite(next) ? next : 0,
                        }));
                      }}
                      className="w-full h-2 rounded-lg bg-[#1A1E28] accent-amber-500 cursor-pointer"
                    />
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B]">
                      <span>Deeper (-10)</span>
                      <span>0</span>
                      <span>Higher (+10)</span>
                    </div>
                  </div>

                  {/* Fine-tuned Stability Slider (0% to 100%) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="voice-stability-slider"
                        className="text-xs font-medium text-[#CBD5E1]"
                      >
                        Stability
                      </label>
                      <span className="font-mono text-xs tabular-nums text-amber-400">
                        {voiceParams.stability}% ·{' '}
                        {voiceParams.stability >= 80
                          ? 'Steady'
                          : voiceParams.stability <= 40
                            ? 'Expressive'
                            : 'Balanced'}
                      </span>
                    </div>
                    <input
                      id="voice-stability-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={voiceParams.stability}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setVoiceParams((prev) => ({
                          ...prev,
                          stability: Number.isFinite(next) ? next : 65,
                        }));
                      }}
                      className="w-full h-2 rounded-lg bg-[#1A1E28] accent-amber-500 cursor-pointer"
                    />
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B]">
                      <span>Expressive (0%)</span>
                      <span>65%</span>
                      <span>Steady (100%)</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-[#222836]" />

              {/* Subtitle (.SRT) All-in-One Output Settings */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Captions className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-[#94A3B8]">
                      Subtitle (.SRT &amp; timestamp.json) Output
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={srtSettings.enabled}
                    onClick={() =>
                      setSrtSettings((prev) => ({ ...prev, enabled: !prev.enabled }))
                    }
                    className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      srtSettings.enabled
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-400'
                        : 'bg-[#0D1016] border-[#262C3A] text-[#94A3B8]'
                    }`}
                  >
                    {srtSettings.enabled ? 'Auto-SRT On' : 'Auto-SRT Off'}
                  </button>
                </div>

                {srtSettings.enabled && (
                  <div className="rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Lines per Cue (Default 1) */}
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label
                            htmlFor="srt-lines-per-cue"
                            className="text-xs font-medium text-[#CBD5E1]"
                          >
                            Lines per Cue
                          </label>
                          <span className="text-[11px] text-[#64748B]">Default: 1</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3].map((presetVal) => {
                            const active = srtSettings.linesPerCue === presetVal;
                            return (
                              <button
                                key={presetVal}
                                type="button"
                                onClick={() =>
                                  setSrtSettings((prev) => ({
                                    ...prev,
                                    linesPerCue: presetVal,
                                  }))
                                }
                                className={`min-h-[38px] min-w-[38px] px-2.5 rounded-lg font-mono text-xs tabular-nums border transition-colors whitespace-nowrap shrink-0 ${
                                  active
                                    ? 'bg-[#1E2432] border-amber-500/70 text-amber-400 font-semibold'
                                    : 'bg-[#13161D] border-[#262C3A] text-[#94A3B8] hover:text-[#F3F5F8]'
                                }`}
                              >
                                {presetVal}
                              </button>
                            );
                          })}
                          <input
                            id="srt-lines-per-cue"
                            type="number"
                            min={1}
                            max={6}
                            value={srtSettings.linesPerCue}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setSrtSettings((prev) => ({
                                ...prev,
                                linesPerCue: Number.isFinite(val)
                                  ? Math.max(1, Math.min(6, Math.round(val)))
                                  : 1,
                              }));
                            }}
                            aria-label="Custom lines per subtitle cue"
                            className="w-full min-w-[54px] min-h-[38px] px-2.5 rounded-lg bg-[#13161D] border border-[#262C3A] font-mono text-xs tabular-nums text-[#F3F5F8] focus:outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>

                      {/* Words per Line (Default 10) */}
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label
                            htmlFor="srt-words-per-line"
                            className="text-xs font-medium text-[#CBD5E1]"
                          >
                            Words per Line
                          </label>
                          <span className="text-[11px] text-[#64748B]">Default: 10</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {[5, 8, 10, 12].map((presetVal) => {
                            const active = srtSettings.wordsPerLine === presetVal;
                            return (
                              <button
                                key={presetVal}
                                type="button"
                                onClick={() =>
                                  setSrtSettings((prev) => ({
                                    ...prev,
                                    wordsPerLine: presetVal,
                                  }))
                                }
                                className={`min-h-[38px] min-w-[38px] px-2 rounded-lg font-mono text-xs tabular-nums border transition-colors whitespace-nowrap shrink-0 ${
                                  active
                                    ? 'bg-[#1E2432] border-amber-500/70 text-amber-400 font-semibold'
                                    : 'bg-[#13161D] border-[#262C3A] text-[#94A3B8] hover:text-[#F3F5F8]'
                                }`}
                              >
                                {presetVal}
                              </button>
                            );
                          })}
                          <input
                            id="srt-words-per-line"
                            type="number"
                            min={1}
                            max={30}
                            value={srtSettings.wordsPerLine}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setSrtSettings((prev) => ({
                                ...prev,
                                wordsPerLine: Number.isFinite(val)
                                  ? Math.max(1, Math.min(30, Math.round(val)))
                                  : 10,
                              }));
                            }}
                            aria-label="Custom words per subtitle line"
                            className="w-full min-w-[54px] min-h-[38px] px-2.5 rounded-lg bg-[#13161D] border border-[#262C3A] font-mono text-xs tabular-nums text-[#F3F5F8] focus:outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>
                    </div>

                    {voiceMode === 'dual' && (
                      <label className="inline-flex items-center gap-2 text-xs text-[#94A3B8] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={srtSettings.stripSpeakerLabels}
                          onChange={(e) =>
                            setSrtSettings((prev) => ({
                              ...prev,
                              stripSpeakerLabels: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded accent-amber-500"
                        />
                        <span>Hide Speaker 1 / Speaker 2 tags inside .SRT captions</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Panel 2: Continuous Script Editor & Generate CTA */}
            <section
              id="script-workspace"
              aria-label="Script Editor"
              className="rounded-2xl bg-[#13161D] border border-[#262C3A] p-4 sm:p-5"
            >
              {/* Script Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <label
                  htmlFor="script-textarea"
                  className="text-sm font-semibold text-[#F3F5F8]"
                >
                  Script Workspace
                </label>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePaste}
                    className="min-h-[40px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] border border-[#262C3A] text-xs font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-amber-400" />
                    <span>Paste</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => loadSampleScript()}
                    className="min-h-[40px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] border border-[#262C3A] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>Sample</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearScript}
                    disabled={script.length === 0}
                    className="min-h-[40px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed border border-[#262C3A] text-xs font-medium text-[#CBD5E1] hover:text-red-300 inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              {/* Dual Dialogue Quick Speaker-Tag Insertion Bar */}
              {voiceMode === 'dual' && (
                <div className="mb-3 pb-3 border-b border-[#222836] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => insertSpeakerTag('Speaker 1')}
                      className="min-h-[40px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#242B3A] active:scale-[0.98] border border-[#2E374A] text-xs font-medium text-[#F3F5F8] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-400" />
                      <span>Speaker 1:</span>
                      <span className="text-[#94A3B8] font-normal max-w-[120px] truncate">
                        ({speaker1TagName})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => insertSpeakerTag('Speaker 2')}
                      className="min-h-[40px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#242B3A] active:scale-[0.98] border border-[#2E374A] text-xs font-medium text-[#F3F5F8] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-400" />
                      <span>Speaker 2:</span>
                      <span className="text-[#94A3B8] font-normal max-w-[120px] truncate">
                        ({speaker2TagName})
                      </span>
                    </button>
                  </div>

                  <span className="text-xs text-[#64748B]">
                    Tap to insert speaker tags per line
                  </span>
                </div>
              )}

              {/* Bangla Unicode / English Textarea */}
              <textarea
                ref={textareaRef}
                id="script-textarea"
                value={script}
                onChange={(e) => {
                  setScript(e.target.value);
                  if (error) clearError();
                }}
                rows={7}
                maxLength={6000}
                placeholder={
                  voiceMode === 'dual'
                    ? 'Speaker 1: আপনার প্রথম লাইন লিখুন...\nSpeaker 2: দ্বিতীয় বক্তার উত্তর লিখুন...'
                    : language === 'bn'
                      ? 'এখানে আপনার বাংলা বা ইংরেজি ভয়েসওভার স্ক্রিপ্ট লিখুন বা পেস্ট করুন...'
                      : 'Write or paste your English or Bangla voiceover script here...'
                }
                className="w-full min-h-[190px] sm:min-h-[216px] p-3.5 sm:p-4 rounded-xl bg-[#0D1016] border border-[#262C3A] text-base leading-[1.65] text-[#F3F5F8] placeholder:text-[#64748B] resize-y focus:outline-none focus:border-amber-500 transition-colors"
                style={{ fontFamily: 'var(--font-bangla)' }}
              />

              {/* Script Box Bottom Action Bar: Add Auto Emotion (ElevenLabs-style Inline Tags) */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0D1016] border border-[#222836] p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void autoTagScriptEmotions()}
                    disabled={
                      isTaggingScript ||
                      isGenerating ||
                      isAnalyzingEmotions ||
                      script.trim().length === 0
                    }
                    className="min-h-[40px] px-3.5 rounded-lg bg-[#1E2432] hover:bg-[#273044] active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed border border-amber-500/60 text-xs sm:text-sm font-semibold text-amber-400 inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                  >
                    {isTaggingScript ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>Adding Auto Emotions…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {scriptStats.tagCount > 0 ? 'Re-Auto Emotion' : 'Add Auto Emotion'}
                        </span>
                      </>
                    )}
                  </button>

                  <label htmlFor="insert-inline-tag" className="sr-only">
                    Insert manual emotion tag at cursor
                  </label>
                  <select
                    id="insert-inline-tag"
                    value=""
                    disabled={isTaggingScript || isGenerating}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) insertInlineTag(val);
                    }}
                    className="min-h-[40px] px-2.5 rounded-lg bg-[#13161D] hover:bg-[#1A1E28] border border-[#2B3345] text-xs font-medium text-[#CBD5E1] focus:outline-none focus:border-amber-500"
                  >
                    <option value="">+ Insert Tag…</option>
                    <optgroup label="Emotions & Delivery">
                      {INLINE_AUDIO_TAGS.filter((t) => t.category !== 'reaction').map((item) => (
                        <option key={item.tag} value={item.tag}>
                          {item.tag} — {item.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Vocal Reactions (Laugh, Gasp, Sigh)">
                      {INLINE_AUDIO_TAGS.filter((t) => t.category === 'reaction').map((item) => (
                        <option key={item.tag} value={item.tag}>
                          {item.tag} — {item.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>

                  {scriptStats.tagCount > 0 && (
                    <button
                      type="button"
                      onClick={stripScriptEmotionTags}
                      disabled={isTaggingScript || isGenerating}
                      title="Remove all [emotion] tags from the script box"
                      className="min-h-[40px] px-3 rounded-lg bg-[#13161D] hover:bg-[#1E2432] disabled:opacity-45 border border-[#262C3A] text-xs font-medium text-[#94A3B8] hover:text-red-300 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span>Clean Tags</span>
                    </button>
                  )}
                </div>

                <span className="text-[11px] text-[#94A3B8] leading-snug">
                  {scriptStats.tagCount > 0
                    ? `${scriptStats.tagCount} emotion ${scriptStats.tagCount === 1 ? 'tag' : 'tags'} active · Performed silently (clean .SRT & JSON)`
                    : 'Auto-inserts [angry], [laugh], [whisper], [sad] tags — never spoken aloud'}
                </span>
              </div>

              {/* Script Telemetry + Clipboard Notice */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                <div className="font-mono tabular-nums flex items-center gap-2">
                  <span>{scriptStats.words} words</span>
                  <span aria-hidden="true" className="text-[#475569]">
                    ·
                  </span>
                  <span>{scriptStats.chars.toLocaleString()} / 6,000 chars</span>
                  {scriptStats.estSeconds > 0 && (
                    <>
                      <span aria-hidden="true" className="text-[#475569]">
                        ·
                      </span>
                      <span>~{scriptStats.estSeconds}s</span>
                    </>
                  )}
                </div>

                {pasteNotice && (
                  <span role="status" className="text-amber-400 font-medium">
                    {pasteNotice}
                  </span>
                )}
              </div>

              {/* Mobile-Safe Error Banner (strict word wrap for arbitrarily long API errors) */}
              {error && (
                <div
                  role="alert"
                  className="mt-3.5 rounded-xl bg-red-950/40 border border-red-500/40 p-3.5 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <p className="text-xs font-semibold text-red-300">
                        Voice Generation Notice
                      </p>
                      <p className="mt-0.5 text-xs text-red-200/90 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {error}
                      </p>
                    </div>
                    {!hasCustomApiKey ? (
                      <button
                        type="button"
                        onClick={openApiKeyModal}
                        className="min-h-[34px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Add Your Free Gemini API Key</span>
                      </button>
                    ) : /api key|quota|permission/i.test(error) ? (
                      <button
                        type="button"
                        onClick={openApiKeyModal}
                        className="min-h-[34px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Update / Remove API Key</span>
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={clearError}
                    aria-label="Dismiss error"
                    className="min-h-[32px] min-w-[32px] rounded-lg text-red-300 hover:text-red-100 hover:bg-red-900/40 inline-flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* API Key & Free 2-Minute Demo Allowance Bar */}
              <div className="mt-3.5 rounded-xl bg-[#0D1016] border border-[#222836] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound
                    className={`w-4 h-4 shrink-0 ${
                      hasCustomApiKey
                        ? 'text-emerald-400'
                        : requiresOwnApiKey
                          ? 'text-rose-400'
                          : 'text-amber-400'
                    }`}
                  />
                  <span className="text-xs text-[#CBD5E1] leading-snug">
                    {hasCustomApiKey ? (
                      <>
                        <span className="font-semibold text-emerald-300">Your Gemini API Key</span>{' '}
                        active · Unlimited voice length
                      </>
                    ) : requiresOwnApiKey ? (
                      <>
                        <span className="font-semibold text-rose-300">Free 2m demo finished</span> ·
                        Add your own free Gemini API key to continue
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-amber-300">
                          Free Demo: {formatDemoCountdown(demoStatus?.demoRemainingSec ?? 120)} left
                        </span>{' '}
                        of 2m · Use your own key for unlimited voiceovers
                      </>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={openApiKeyModal}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    hasCustomApiKey
                      ? 'bg-[#1A1E28] hover:bg-[#232938] border border-[#2B3345] text-[#CBD5E1]'
                      : requiresOwnApiKey
                        ? 'bg-amber-500 hover:bg-amber-400 text-[#0B0D11]'
                        : 'bg-[#1A1E28] hover:bg-[#232938] border border-amber-500/45 text-amber-300'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{hasCustomApiKey ? 'Change Key' : 'Add Your API Key'}</span>
                </button>
              </div>

              {/* Primary Generate Voice Action CTA */}
              <div className="mt-3">
                <button
                  type="submit"
                  disabled={
                    isGenerating ||
                    isAnalyzingEmotions ||
                    isTaggingScript ||
                    script.trim().length === 0
                  }
                  className="w-full min-h-[52px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-[#0B0D11] font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 transition-[background-color,transform] duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                >
                  {isAnalyzingEmotions || isGenerating ? (
                    <>
                      <span className="flex items-end gap-1 h-4" aria-hidden="true">
                        <span className="w-1 h-full rounded-full bg-[#0B0D11] origin-bottom animate-eq-1" />
                        <span className="w-1 h-full rounded-full bg-[#0B0D11] origin-bottom animate-eq-2" />
                        <span className="w-1 h-full rounded-full bg-[#0B0D11] origin-bottom animate-eq-3" />
                      </span>
                      <span>
                        {isAnalyzingEmotions
                          ? 'Detecting Script Emotions…'
                          : srtSettings.enabled
                            ? 'Generating Voice & SRT…'
                            : 'Generating Voice…'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4 shrink-0" />
                      <span>
                        {srtSettings.enabled
                          ? 'Generate Voice & SRT'
                          : 'Generate Voice'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </section>
          </form>

          {/* RIGHT COLUMN: Active Waveform Player + SRT Studio + Session History */}
          <div className="lg:col-span-5 flex flex-col gap-5 lg:sticky lg:top-20">
            <WaveformPlayer
              clip={activeClip}
              autoPlayNonce={autoPlayNonce}
              seekRequest={seekRequest}
              isGenerating={isGenerating}
              playbackSpeed={playbackSpeed}
              onChangePlaybackSpeed={setPlaybackSpeed}
              onResetPlaybackSpeed={resetPlaybackSpeed}
              encodingMp3Id={encodingMp3Id}
              encodingWavId={encodingWavId}
              onDownloadMp3={downloadClipMp3}
              onDownloadWav={downloadClipWav}
              onDownloadSrt={downloadClipSrt}
              onDownloadTimestampJson={downloadClipTimestampJson}
              onPlayingStateChange={setIsActiveClipPlaying}
              onTimeUpdate={setPlaybackTimeSec}
            />

            <SrtStudioPanel
              clip={activeClip}
              currentTime={playbackTimeSec}
              playbackSpeed={playbackSpeed}
              globalSrtSettings={srtSettings}
              onUpdateGlobalSettings={setSrtSettings}
              onRegenerateSrt={regenerateClipSrt}
              onUpdateCues={updateClipCues}
              onUpdateRawSrt={updateClipSrtText}
              onDownloadSrt={downloadClipSrt}
              onDownloadTimestampJson={downloadClipTimestampJson}
              onSeekTo={(timeSec) =>
                setSeekRequest((prev) => ({
                  timeSec,
                  nonce: (prev?.nonce ?? 0) + 1,
                }))
              }
            />

            <SessionHistoryList
              clips={history}
              activeClipId={activeClipId}
              isActiveClipPlaying={isActiveClipPlaying}
              playbackSpeed={playbackSpeed}
              encodingMp3Id={encodingMp3Id}
              encodingWavId={encodingWavId}
              onSelectClip={(id) => selectClip(id, true)}
              onDownloadMp3={downloadClipMp3}
              onDownloadWav={downloadClipWav}
              onDownloadSrt={downloadClipSrt}
              onDownloadTimestampJson={downloadClipTimestampJson}
              onRemoveClip={removeClip}
              onClearHistory={clearHistory}
            />
          </div>
        </div>
      </main>
      <OfflineIndicator />
    </div>
  );
};
