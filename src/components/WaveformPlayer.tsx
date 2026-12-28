import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Captions,
  Download,
  FileJson,
  Gauge,
  Loader2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  formatPlaybackSpeed,
  getPlaybackSpeedLabel,
  isDefaultPlaybackSpeed,
  MAX_PLAYBACK_SPEED,
  MIN_PLAYBACK_SPEED,
  PLAYBACK_SPEED_PRESETS,
  PLAYBACK_SPEED_STEP,
  type VoiceClip,
} from '../types/tts';
import { formatTimecode } from '../utils/audioExport';

interface SeekRequest {
  timeSec: number;
  nonce: number;
}

type PitchAwareAudioElement = HTMLAudioElement & {
  preservesPitch: boolean;
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
};

function applyNaturalPitchPlayback(audio: HTMLAudioElement, speed: number): void {
  const el = audio as PitchAwareAudioElement;
  if ('preservesPitch' in el) el.preservesPitch = true;
  if ('mozPreservesPitch' in el) el.mozPreservesPitch = true;
  if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = true;
  el.playbackRate = speed;
}

interface WaveformPlayerProps {
  clip: VoiceClip | null;
  autoPlayNonce: number;
  seekRequest?: SeekRequest | null;
  isGenerating: boolean;
  playbackSpeed: number;
  onChangePlaybackSpeed: (speed: number) => void;
  onResetPlaybackSpeed: () => void;
  encodingMp3Id: string | null;
  encodingWavId: string | null;
  onDownloadMp3: (clipId: string) => void;
  onDownloadWav: (clipId: string) => void;
  onDownloadSrt: (clipId: string) => void;
  onDownloadTimestampJson: (clipId: string) => void;
  onPlayingStateChange?: (isPlaying: boolean) => void;
  onTimeUpdate?: (timeSec: number) => void;
}

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  clip,
  autoPlayNonce,
  seekRequest,
  isGenerating,
  playbackSpeed,
  onChangePlaybackSpeed,
  onResetPlaybackSpeed,
  encodingMp3Id,
  encodingWavId,
  onDownloadMp3,
  onDownloadWav,
  onDownloadSrt,
  onDownloadTimestampJson,
  onPlayingStateChange,
  onTimeUpdate,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [hoverProgress, setHoverProgress] = useState<number | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number>(320);

  const effectiveDuration = duration > 0 ? duration : (clip?.durationSec ?? 0);
  const progress =
    effectiveDuration > 0 ? Math.min(1, Math.max(0, currentTime / effectiveDuration)) : 0;

  const activeCue = useMemo(() => {
    if (!clip || clip.srtCues.length === 0) return null;
    const match = clip.srtCues.find(
      (cue) => currentTime >= cue.startSec && currentTime <= cue.endSec
    );
    return match ?? (currentTime === 0 ? clip.srtCues[0] : null);
  }, [clip, currentTime]);

  useEffect(() => {
    onPlayingStateChange?.(isPlaying);
  }, [isPlaying, onPlayingStateChange]);

  useEffect(() => {
    onTimeUpdate?.(currentTime);
  }, [currentTime, onTimeUpdate]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setCanvasWidth(Math.floor(rect.width));
      }
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!clip) {
      audio.pause();
      audio.removeAttribute('src');
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    audio.src = clip.wavUrl;
    applyNaturalPitchPlayback(audio, playbackSpeed);
    setCurrentTime(0);
    setDuration(clip.durationSec);

    if (autoPlayNonce > 0) {
      const playPromise = audio.play();
      if (playPromise) {
        playPromise.catch(() => {
          setIsPlaying(false);
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip?.id, autoPlayNonce]);

  // Handle external seek requests (e.g. clicking a subtitle cue)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !clip || !seekRequest) return;
    const clamped = Math.max(0, Math.min(effectiveDuration || clip.durationSec, seekRequest.timeSec));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
    applyNaturalPitchPlayback(audio, playbackSpeed);
    audio.play().catch(() => {
      setIsPlaying(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest?.nonce]);

  useEffect(() => {
    if (audioRef.current) {
      applyNaturalPitchPlayback(audioRef.current, playbackSpeed);
    }
  }, [playbackSpeed]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = () => {
      const audio = audioRef.current;
      if (audio && !isScrubbingRef.current) {
        setCurrentTime(audio.currentTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const height = 68;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvasWidth * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, height);

    const peaks = clip?.waveformPeaks ?? [];
    if (peaks.length === 0) return;

    const barCount = peaks.length;
    const gap = canvasWidth < 340 ? 2 : 3;
    const barWidth = Math.max(2, (canvasWidth - gap * (barCount - 1)) / barCount);
    const midY = height / 2;
    const maxBarHeight = height - 10;

    for (let i = 0; i < barCount; i++) {
      const ratio = (i + 0.5) / barCount;
      const amplitude = peaks[i];
      const barH = Math.max(4, amplitude * maxBarHeight);
      const x = i * (barWidth + gap);
      const y = midY - barH / 2;

      const isPlayed = ratio <= progress;
      const isHovered = hoverProgress !== null && ratio <= hoverProgress && !isPlayed;

      if (isPlayed) {
        ctx.fillStyle = '#F59E0B';
      } else if (isHovered) {
        ctx.fillStyle = '#64748B';
      } else {
        ctx.fillStyle = '#2B3242';
      }

      const radius = Math.min(2, barWidth / 2);
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, radius);
      ctx.fill();
    }

    if (progress > 0 && progress < 1) {
      const headX = Math.round(progress * canvasWidth);
      ctx.fillStyle = '#FDE68A';
      ctx.fillRect(headX, 2, 1.5, height - 4);
    }
  }, [clip?.waveformPeaks, canvasWidth, progress, hoverProgress]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !clip) return;

    if (audio.paused) {
      if (effectiveDuration > 0 && audio.currentTime >= effectiveDuration - 0.05) {
        audio.currentTime = 0;
      }
      applyNaturalPitchPlayback(audio, playbackSpeed);
      audio.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      audio.pause();
    }
  }, [clip, effectiveDuration, playbackSpeed]);

  const replayFromStart = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !clip) return;
    audio.currentTime = 0;
    setCurrentTime(0);
    applyNaturalPitchPlayback(audio, playbackSpeed);
    audio.play().catch(() => {
      setIsPlaying(false);
    });
  }, [clip, playbackSpeed]);

  const seekByClientX = useCallback(
    (clientX: number) => {
      const el = containerRef.current;
      const audio = audioRef.current;
      if (!el || !audio || !clip || effectiveDuration <= 0) return;

      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const nextTime = ratio * effectiveDuration;
      audio.currentTime = nextTime;
      setCurrentTime(nextTime);
    },
    [clip, effectiveDuration]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clip) return;
    isScrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekByClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clip) return;
    const el = containerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      setHoverProgress(ratio);
    }
    if (isScrubbingRef.current) {
      seekByClientX(e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const isEncodingCurrentMp3 = clip !== null && encodingMp3Id === clip.id;
  const isEncodingCurrentWav = clip !== null && encodingWavId === clip.id;
  const hasSrt = Boolean(clip && clip.srtText.trim().length > 0);
  const hasCues = Boolean(clip && clip.srtCues.length > 0);
  const isDefaultSpeed = isDefaultPlaybackSpeed(playbackSpeed);
  const speedDisplay = formatPlaybackSpeed(playbackSpeed);
  const speedLabel = getPlaybackSpeedLabel(playbackSpeed);
  const scaledCurrentTime = currentTime / playbackSpeed;
  const scaledDuration = effectiveDuration / playbackSpeed;

  return (
    <section
      id="player-deck"
      aria-label="Waveform Audio Player"
      className="rounded-2xl bg-[#13161D] border border-[#262C3A] p-4 sm:p-5"
    >
      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(effectiveDuration);
        }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onTimeUpdate={(e) => {
          if (!isScrubbingRef.current) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
      />

      <div className="flex items-center justify-between gap-3 mb-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#F3F5F8] tracking-tight">
            {clip ? `Take #${clip.takeNumber} · Monitor Deck` : 'Monitor Deck'}
          </h2>
          {clip ? (
            <p className="mt-0.5 text-xs text-[#94A3B8] truncate">
              <span>{clip.languageLabel}</span>
              <span aria-hidden="true" className="mx-1.5 text-[#475569]">
                ·
              </span>
              <span>{clip.speakersSummary}</span>
              <span aria-hidden="true" className="mx-1.5 text-[#475569]">
                ·
              </span>
              <span>{clip.toneLabel}</span>
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Generate a voiceover to audition and export MP3, WAV, SRT &amp; timestamp.json
            </p>
          )}
        </div>

        <div className="font-mono text-xs tabular-nums text-[#CBD5E1] shrink-0 whitespace-nowrap text-right">
          <div>
            {formatTimecode(scaledCurrentTime)}{' '}
            <span className="text-[#475569]">/</span>{' '}
            <span className="text-[#94A3B8]">{formatTimecode(scaledDuration)}</span>
          </div>
          {!isDefaultSpeed && effectiveDuration > 0 && (
            <div className="text-[11px] text-[#64748B]">
              {speedDisplay} · 1x {formatTimecode(effectiveDuration)}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Scrubbable Waveform Area */}
      {clip ? (
        <div
          ref={containerRef}
          role="slider"
          tabIndex={0}
          aria-label="Audio playback position"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(currentTime)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => setHoverProgress(null)}
          onKeyDown={(e) => {
            const audio = audioRef.current;
            if (!audio || effectiveDuration <= 0) return;
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              audio.currentTime = Math.min(effectiveDuration, audio.currentTime + 2);
              setCurrentTime(audio.currentTime);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              audio.currentTime = Math.max(0, audio.currentTime - 2);
              setCurrentTime(audio.currentTime);
            } else if (e.key === ' ') {
              e.preventDefault();
              togglePlay();
            }
          }}
          className="relative w-full h-[68px] rounded-xl bg-[#0D1016] border border-[#222836] px-2.5 flex items-center cursor-pointer touch-none select-none focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          <canvas
            ref={canvasRef}
            className="w-full h-[68px] block pointer-events-none"
          />
        </div>
      ) : (
        <div
          ref={containerRef}
          className="w-full h-[68px] rounded-xl bg-[#0D1016] border border-dashed border-[#262C3A] px-4 flex items-center justify-center gap-2.5 text-[#64748B]"
        >
          {isGenerating ? (
            <>
              <div className="flex items-end gap-1 h-4" aria-hidden="true">
                <span className="w-1 h-full rounded-full bg-amber-500 origin-bottom animate-eq-1" />
                <span className="w-1 h-full rounded-full bg-amber-500 origin-bottom animate-eq-2" />
                <span className="w-1 h-full rounded-full bg-amber-500 origin-bottom animate-eq-3" />
              </div>
              <span className="text-xs font-medium text-[#CBD5E1]">
                Synthesizing broadcast audio &amp; subtitles…
              </span>
            </>
          ) : (
            <>
              <AudioLines className="w-4 h-4 shrink-0 text-[#475569]" />
              <span className="text-xs">No active take yet — press Generate Voice</span>
            </>
          )}
        </div>
      )}

      {/* Live Synced Caption Monitor */}
      {clip && activeCue && (
        <div
          className="mt-3 rounded-xl bg-[#0D1016] border border-[#222836] px-3.5 py-2.5 flex items-start gap-2.5"
          style={{ fontFamily: 'var(--font-bangla)' }}
        >
          <Captions className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm text-[#F3F5F8] leading-relaxed break-words">
              {activeCue.lines.map((line, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <br />}
                  {line}
                </React.Fragment>
              ))}
            </p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[#64748B] shrink-0 whitespace-nowrap">
            #{activeCue.index}
          </span>
        </div>
      )}

      {/* Transport Row */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            disabled={!clip}
            aria-label={isPlaying ? 'Pause playback' : 'Play voiceover'}
            className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0D11] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            {isPlaying ? (
              <>
                <Pause className="w-4 h-4 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={replayFromStart}
            disabled={!clip}
            aria-label="Replay from beginning"
            title="Replay from beginning"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1A1E28] hover:bg-[#222836] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed border border-[#262C3A] text-[#CBD5E1] inline-flex items-center justify-center transition-[background-color,transform] duration-150 shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <div className="text-xs text-[#94A3B8] font-mono tabular-nums text-right">
          <span className={isDefaultSpeed ? 'text-[#CBD5E1]' : 'text-amber-400 font-semibold'}>
            {speedDisplay}
          </span>
          <span aria-hidden="true" className="mx-1.5 text-[#475569]">
            ·
          </span>
          <span>{speedLabel}</span>
          <span aria-hidden="true" className="mx-1.5 text-[#475569]">
            ·
          </span>
          <span className="font-sans">Natural pitch</span>
        </div>
      </div>

      {/* Precision Speed & Tempo Control Deck (0.5x to 3.0x) */}
      <div className="mt-3.5 rounded-xl bg-[#0D1016] border border-[#222836] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="playback-speed-slider"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1]"
          >
            <Gauge className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Speed &amp; Tempo</span>
          </label>

          <div className="flex items-center gap-2">
            <span className="font-mono text-xs tabular-nums text-amber-400 whitespace-nowrap">
              {speedDisplay}
              {effectiveDuration > 0 && !isDefaultSpeed
                ? ` · ${formatTimecode(scaledDuration)}`
                : ''}
            </span>
            {!isDefaultSpeed && (
              <button
                type="button"
                onClick={onResetPlaybackSpeed}
                className="min-h-[30px] px-2 rounded-md bg-[#13161D] hover:bg-[#1E2432] border border-[#262C3A] text-[11px] font-medium text-[#CBD5E1] hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                Reset 1x
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <input
            id="playback-speed-slider"
            type="range"
            min={MIN_PLAYBACK_SPEED}
            max={MAX_PLAYBACK_SPEED}
            step={PLAYBACK_SPEED_STEP}
            value={playbackSpeed}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (Number.isFinite(next)) {
                onChangePlaybackSpeed(next);
              }
            }}
            aria-valuetext={`${speedDisplay} (${speedLabel})`}
            className="w-full h-2 rounded-lg bg-[#1A1E28] accent-amber-500 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B]">
            <span>0.5x Slow</span>
            <span>1x</span>
            <span>1.5x</span>
            <span>3x Turbo</span>
          </div>
        </div>

        {/* 12 Quick Speed Presets (Slow, Normal, Fine Fast, Turbo) */}
        <div
          role="group"
          aria-label="Quick playback speed presets"
          className="grid grid-cols-4 gap-1.5"
        >
          {PLAYBACK_SPEED_PRESETS.map((preset) => {
            const active = Math.abs(playbackSpeed - preset) < 0.001;
            const presetLabel = formatPlaybackSpeed(preset);
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => onChangePlaybackSpeed(preset)}
                className={`min-h-[40px] px-2 rounded-lg font-mono text-xs tabular-nums border transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  active
                    ? 'bg-amber-500/15 border-amber-500/70 text-amber-400 font-semibold'
                    : 'bg-[#13161D] border-[#222836] text-[#94A3B8] hover:text-[#F3F5F8] hover:border-[#323B4F]'
                }`}
              >
                {presetLabel}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-[#64748B] leading-snug">
          Applies to live preview, exported MP3/WAV, SRT &amp; timestamp.json with natural pitch.
        </p>
      </div>

      {/* Direct MP3, WAV, SRT & timestamp.json Export Grid */}
      <div className="mt-4 pt-3.5 border-t border-[#222836] grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!clip || isEncodingCurrentMp3 || isEncodingCurrentWav}
          onClick={() => clip && onDownloadMp3(clip.id)}
          className="min-h-[44px] px-3 rounded-xl bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed border border-[#2B3345] text-[#F3F5F8] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {isEncodingCurrentMp3 ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
              <span>MP3…</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{isDefaultSpeed ? 'Save MP3' : `Save MP3 (${speedDisplay})`}</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={!clip || isEncodingCurrentWav || isEncodingCurrentMp3}
          onClick={() => clip && onDownloadWav(clip.id)}
          className="min-h-[44px] px-3 rounded-xl bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed border border-[#2B3345] text-[#F3F5F8] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {isEncodingCurrentWav ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
              <span>WAV…</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
              <span>{isDefaultSpeed ? 'Save WAV' : `Save WAV (${speedDisplay})`}</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={!hasSrt}
          onClick={() => clip && onDownloadSrt(clip.id)}
          className="min-h-[44px] px-3 rounded-xl bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed border border-[#2B3345] text-[#F3F5F8] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <Captions className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>{isDefaultSpeed ? 'Save SRT' : `Save SRT (${speedDisplay})`}</span>
        </button>

        <button
          type="button"
          disabled={!hasCues && !hasSrt}
          onClick={() => clip && onDownloadTimestampJson(clip.id)}
          title="Download synced timestamp.json file"
          className="min-h-[44px] px-3 rounded-xl bg-[#1A1E28] hover:bg-[#232938] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed border border-[#2B3345] text-[#F3F5F8] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <FileJson className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>timestamp.json</span>
        </button>
      </div>
    </section>
  );
};
