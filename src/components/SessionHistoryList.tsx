import React from 'react';
import { Captions, Download, FileJson, History, Loader2, Play, Trash2, Volume2 } from 'lucide-react';
import {
  formatPlaybackSpeed,
  isDefaultPlaybackSpeed,
  type VoiceClip,
} from '../types/tts';
import { formatClockTime, formatTimecode } from '../utils/audioExport';

interface SessionHistoryListProps {
  clips: VoiceClip[];
  activeClipId: string | null;
  isActiveClipPlaying: boolean;
  playbackSpeed: number;
  encodingMp3Id: string | null;
  encodingWavId: string | null;
  onSelectClip: (clipId: string) => void;
  onDownloadMp3: (clipId: string) => void;
  onDownloadWav: (clipId: string) => void;
  onDownloadSrt: (clipId: string) => void;
  onDownloadTimestampJson: (clipId: string) => void;
  onRemoveClip: (clipId: string) => void;
  onClearHistory: () => void;
}

export const SessionHistoryList: React.FC<SessionHistoryListProps> = ({
  clips,
  activeClipId,
  isActiveClipPlaying,
  playbackSpeed,
  encodingMp3Id,
  encodingWavId,
  onSelectClip,
  onDownloadMp3,
  onDownloadWav,
  onDownloadSrt,
  onDownloadTimestampJson,
  onRemoveClip,
  onClearHistory,
}) => {
  const isDefaultSpeed = isDefaultPlaybackSpeed(playbackSpeed);
  const speedDisplay = formatPlaybackSpeed(playbackSpeed);
  return (
    <section
      id="session-history"
      aria-label="Session History"
      className="rounded-2xl bg-[#13161D] border border-[#262C3A] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#222836]">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-[#F3F5F8] tracking-tight whitespace-nowrap">
            Session History
          </h2>
          <span className="font-mono text-xs tabular-nums text-[#94A3B8] whitespace-nowrap">
            {clips.length} {clips.length === 1 ? 'take' : 'takes'}
          </span>
        </div>

        {clips.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-red-400 hover:bg-[#1A1E28] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Clear All
          </button>
        )}
      </div>

      {clips.length === 0 ? (
        <div className="px-4 sm:px-5 py-8 text-center">
          <History className="w-5 h-5 text-[#475569] mx-auto mb-2" />
          <p className="text-sm font-medium text-[#CBD5E1]">No takes recorded yet</p>
          <p className="mt-1 text-xs text-[#64748B] max-w-xs mx-auto leading-relaxed">
            Every voiceover you generate appears here automatically so you can replay or download
            each clip as MP3, WAV, SRT, or timestamp.json.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[#222836] max-h-[540px] overflow-y-auto">
          {clips.map((clip) => {
            const isActive = clip.id === activeClipId;
            const isEncoding = encodingMp3Id === clip.id;
            const isEncodingWav = encodingWavId === clip.id;

            return (
              <li
                key={clip.id}
                className={`px-4 sm:px-5 py-3.5 transition-colors duration-150 ${
                  isActive ? 'bg-[#1A1E28]' : 'hover:bg-[#161A23]'
                }`}
              >
                <div className="flex items-start gap-3">
                  {/* Play / Select Button (>= 44px touch hitbox) */}
                  <button
                    type="button"
                    onClick={() => onSelectClip(clip.id)}
                    aria-label={`Play Take ${clip.takeNumber}`}
                    className={`min-h-[44px] min-w-[44px] rounded-xl inline-flex items-center justify-center shrink-0 transition-[background-color,transform] duration-150 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      isActive
                        ? 'bg-amber-500 text-[#0B0D11]'
                        : 'bg-[#1E2432] text-[#CBD5E1] hover:bg-[#272F40] hover:text-[#F3F5F8]'
                    }`}
                  >
                    {isActive && isActiveClipPlaying ? (
                      <Volume2 className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>

                  {/* Take Script Excerpt & Unboxed Metadata */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectClip(clip.id)}
                        className="text-left min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-amber-400 rounded"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <span
                            className={`font-mono font-semibold tabular-nums whitespace-nowrap ${
                              isActive ? 'text-amber-400' : 'text-[#F3F5F8]'
                            }`}
                          >
                            Take #{clip.takeNumber}
                          </span>
                          <span aria-hidden="true" className="text-[#475569]">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                            {formatTimecode(clip.durationSec / playbackSpeed)}
                            {!isDefaultSpeed && (
                              <span className="text-amber-400"> ({speedDisplay})</span>
                            )}
                          </span>
                          <span aria-hidden="true" className="text-[#475569]">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatClockTime(clip.createdAt)}
                          </span>
                        </div>

                        <p
                          className="mt-1 text-sm text-[#E2E8F0] leading-snug line-clamp-2 break-words"
                          style={{ fontFamily: 'var(--font-bangla)' }}
                        >
                          {clip.excerpt}
                        </p>

                        <p className="mt-1 text-xs text-[#94A3B8] truncate">
                          <span>{clip.languageLabel}</span>
                          <span aria-hidden="true" className="mx-1.5 text-[#475569]">
                            ·
                          </span>
                          <span>
                            {clip.voiceMode === 'dual' ? 'Dual Dialogue' : 'Single Voice'}
                          </span>
                          <span aria-hidden="true" className="mx-1.5 text-[#475569]">
                            ·
                          </span>
                          <span>{clip.speakersSummary}</span>
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveClip(clip.id)}
                        aria-label={`Delete Take ${clip.takeNumber}`}
                        title="Delete take"
                        className="min-h-[40px] min-w-[40px] rounded-lg text-[#64748B] hover:text-red-400 hover:bg-[#13161D] inline-flex items-center justify-center shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Per-Clip Direct MP3 & WAV Download Row */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isEncoding || isEncodingWav}
                        onClick={() => onDownloadMp3(clip.id)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#0D1016] hover:bg-[#222836] active:scale-[0.98] disabled:opacity-50 border border-[#262C3A] text-xs font-medium text-[#F3F5F8] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        {isEncoding ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                            <span>Encoding…</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5 text-amber-400" />
                            <span>.MP3</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isEncodingWav || isEncoding}
                        onClick={() => onDownloadWav(clip.id)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#0D1016] hover:bg-[#222836] active:scale-[0.98] disabled:opacity-50 border border-[#262C3A] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        {isEncodingWav ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                            <span>WAV…</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5 text-[#94A3B8]" />
                            <span>.WAV</span>
                          </>
                        )}
                      </button>

                      {clip.srtText.trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() => onDownloadSrt(clip.id)}
                          className="min-h-[38px] px-3 rounded-lg bg-[#0D1016] hover:bg-[#222836] active:scale-[0.98] border border-[#262C3A] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                        >
                          <Captions className="w-3.5 h-3.5 text-amber-400" />
                          <span>.SRT</span>
                        </button>
                      )}

                      {(clip.srtCues.length > 0 || clip.srtText.trim().length > 0) && (
                        <button
                          type="button"
                          onClick={() => onDownloadTimestampJson(clip.id)}
                          title="Download synced timestamp.json file"
                          className="min-h-[38px] px-3 rounded-lg bg-[#0D1016] hover:bg-[#222836] active:scale-[0.98] border border-[#262C3A] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                        >
                          <FileJson className="w-3.5 h-3.5 text-amber-400" />
                          <span>timestamp.json</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
