import React, { useEffect, useMemo, useState } from 'react';
import {
  Captions,
  Check,
  Copy,
  Download,
  FileJson,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  formatPlaybackSpeed,
  isDefaultPlaybackSpeed,
  type SrtCue,
  type SrtSettings,
  type VoiceClip,
} from '../types/tts';
import {
  buildTimestampJsonData,
  formatSrtTimestamp,
  scaleCuesForSpeed,
  serializeSrt,
  serializeTimestampJson,
} from '../utils/srtGenerator';

interface SrtStudioPanelProps {
  clip: VoiceClip | null;
  currentTime: number;
  playbackSpeed: number;
  globalSrtSettings: SrtSettings;
  onUpdateGlobalSettings: React.Dispatch<React.SetStateAction<SrtSettings>>;
  onRegenerateSrt: (clipId: string, nextSettings?: SrtSettings) => Promise<void>;
  onUpdateCues: (clipId: string, nextCues: SrtCue[]) => void;
  onUpdateRawSrt: (clipId: string, nextRawSrt: string) => void;
  onDownloadSrt: (clipId: string) => void;
  onDownloadTimestampJson: (clipId: string) => void;
  onSeekTo: (timeSec: number) => void;
}

export const SrtStudioPanel: React.FC<SrtStudioPanelProps> = ({
  clip,
  currentTime,
  playbackSpeed,
  globalSrtSettings,
  onUpdateGlobalSettings,
  onRegenerateSrt,
  onUpdateCues,
  onUpdateRawSrt,
  onDownloadSrt,
  onDownloadTimestampJson,
  onSeekTo,
}) => {
  const [viewMode, setViewMode] = useState<'cues' | 'raw' | 'json'>('cues');
  const [copied, setCopied] = useState<boolean>(false);
  const [localWordsPerLine, setLocalWordsPerLine] = useState<number>(
    globalSrtSettings.wordsPerLine
  );
  const [localLinesPerCue, setLocalLinesPerCue] = useState<number>(
    globalSrtSettings.linesPerCue
  );

  useEffect(() => {
    if (clip) {
      setLocalWordsPerLine(clip.srtSettings.wordsPerLine);
      setLocalLinesPerCue(clip.srtSettings.linesPerCue);
    } else {
      setLocalWordsPerLine(globalSrtSettings.wordsPerLine);
      setLocalLinesPerCue(globalSrtSettings.linesPerCue);
    }
  }, [clip?.id, clip?.srtSettings.wordsPerLine, clip?.srtSettings.linesPerCue, globalSrtSettings.wordsPerLine, globalSrtSettings.linesPerCue]);

  const isDefaultSpeed = isDefaultPlaybackSpeed(playbackSpeed);
  const speedDisplay = formatPlaybackSpeed(playbackSpeed);

  const scaledCues = useMemo(() => {
    if (!clip || clip.srtCues.length === 0) return [];
    return scaleCuesForSpeed(clip.srtCues, playbackSpeed);
  }, [clip, playbackSpeed]);

  const scaledSrtText = useMemo(() => {
    if (!clip) return '';
    if (isDefaultSpeed) return clip.srtText;
    return scaledCues.length > 0 ? serializeSrt(scaledCues) : '';
  }, [clip, isDefaultSpeed, scaledCues]);

  const timestampJsonText = useMemo(() => {
    if (!clip || scaledCues.length === 0) return '';
    return serializeTimestampJson(
      buildTimestampJsonData({
        takeNumber: clip.takeNumber,
        language: clip.language,
        voiceMode: clip.voiceMode,
        speakersSummary: clip.speakersSummary,
        durationSec: clip.durationSec / playbackSpeed,
        script: clip.script,
        srtCues: scaledCues,
      })
    );
  }, [clip, scaledCues, playbackSpeed]);

  const handleCopySrt = async () => {
    if (!clip) return;
    const textToCopy = viewMode === 'json' ? timestampJsonText : scaledSrtText;
    if (!textToCopy.trim()) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setViewMode(viewMode === 'json' ? 'json' : 'raw');
    }
  };

  const handleApplyResplit = async () => {
    const safeWords = Math.max(1, Math.min(30, Math.round(localWordsPerLine || 10)));
    const safeLines = Math.max(1, Math.min(6, Math.round(localLinesPerCue || 1)));
    setLocalWordsPerLine(safeWords);
    setLocalLinesPerCue(safeLines);

    const nextSettings: SrtSettings = {
      ...globalSrtSettings,
      enabled: true,
      wordsPerLine: safeWords,
      linesPerCue: safeLines,
    };
    onUpdateGlobalSettings(nextSettings);

    if (clip) {
      await onRegenerateSrt(clip.id, nextSettings);
    }
  };

  const handleCueTextChange = (cueIndex: number, nextValue: string) => {
    if (!clip) return;
    const nextLines = nextValue.split('\n');
    const nextCues = clip.srtCues.map((cue, idx) =>
      idx === cueIndex ? { ...cue, lines: nextLines } : cue
    );
    onUpdateCues(clip.id, nextCues);
  };

  if (!clip) {
    return null;
  }

  const hasCues = clip.srtCues.length > 0;

  return (
    <section
      id="srt-studio"
      aria-label="Subtitle SRT Studio"
      className="rounded-2xl bg-[#13161D] border border-[#262C3A] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#222836] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Captions className="w-4 h-4 text-amber-400 shrink-0" />
          <h2 className="text-sm font-semibold text-[#F3F5F8] tracking-tight whitespace-nowrap">
            Subtitle (.SRT)
          </h2>
          <span className="font-mono text-xs tabular-nums text-[#94A3B8] whitespace-nowrap">
            {clip.srtCues.length} {clip.srtCues.length === 1 ? 'cue' : 'cues'}
            {!isDefaultSpeed && (
              <>
                <span aria-hidden="true" className="mx-1.5 text-[#475569]">
                  ·
                </span>
                <span className="text-amber-400">{speedDisplay}</span>
              </>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!hasCues}
            onClick={handleCopySrt}
            className="min-h-[36px] px-2.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] disabled:opacity-40 border border-[#262C3A] text-xs font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
                <span>Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!hasCues}
            onClick={() => onDownloadSrt(clip.id)}
            className="min-h-[36px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.SRT</span>
          </button>

          <button
            type="button"
            disabled={!hasCues}
            onClick={() => onDownloadTimestampJson(clip.id)}
            title="Download synced timestamp.json file"
            className="min-h-[36px] px-2.5 rounded-lg bg-[#1A1E28] hover:bg-[#232938] disabled:opacity-40 border border-amber-500/45 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <FileJson className="w-3.5 h-3.5 shrink-0" />
            <span>timestamp.json</span>
          </button>
        </div>
      </div>

      {/* Live Re-split & Customize Toolbar */}
      <div className="px-4 sm:px-5 py-3 bg-[#0F1218] border-b border-[#222836] flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label
              htmlFor="srt-resplit-lines"
              className="block text-[11px] font-medium text-[#94A3B8] mb-1"
            >
              Lines / Cue
            </label>
            <input
              id="srt-resplit-lines"
              type="number"
              min={1}
              max={6}
              value={localLinesPerCue}
              onChange={(e) => setLocalLinesPerCue(Number(e.target.value))}
              className="w-16 min-h-[38px] px-2.5 rounded-lg bg-[#0D1016] border border-[#262C3A] font-mono text-xs tabular-nums text-[#F3F5F8] focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label
              htmlFor="srt-resplit-words"
              className="block text-[11px] font-medium text-[#94A3B8] mb-1"
            >
              Words / Line
            </label>
            <input
              id="srt-resplit-words"
              type="number"
              min={1}
              max={30}
              value={localWordsPerLine}
              onChange={(e) => setLocalWordsPerLine(Number(e.target.value))}
              className="w-16 min-h-[38px] px-2.5 rounded-lg bg-[#0D1016] border border-[#262C3A] font-mono text-xs tabular-nums text-[#F3F5F8] focus:outline-none focus:border-amber-500"
            />
          </div>

          <button
            type="button"
            onClick={handleApplyResplit}
            className="min-h-[38px] px-3 rounded-lg bg-[#1A1E28] hover:bg-[#232938] border border-[#2B3345] text-xs font-medium text-amber-400 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{hasCues ? 'Re-split SRT' : 'Generate SRT'}</span>
          </button>
        </div>

        {/* Cue Editor vs Raw SRT Segmented Tabs */}
        {hasCues && (
          <div
            role="tablist"
            aria-label="Subtitle Editor View"
            className="inline-flex items-center p-1 rounded-lg bg-[#0D1016] border border-[#222836]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'cues'}
              onClick={() => setViewMode('cues')}
              className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'cues'
                  ? 'bg-[#1E2432] text-amber-400'
                  : 'text-[#94A3B8] hover:text-[#F3F5F8]'
              }`}
            >
              Cue Editor
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'raw'}
              onClick={() => setViewMode('raw')}
              className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'raw'
                  ? 'bg-[#1E2432] text-amber-400'
                  : 'text-[#94A3B8] hover:text-[#F3F5F8]'
              }`}
            >
              Raw .SRT
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'json'}
              onClick={() => setViewMode('json')}
              className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'json'
                  ? 'bg-[#1E2432] text-amber-400'
                  : 'text-[#94A3B8] hover:text-[#F3F5F8]'
              }`}
            >
              JSON
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      {!hasCues ? (
        <div className="px-4 sm:px-5 py-6 text-center">
          <p className="text-xs text-[#94A3B8]">
            Auto-SRT was paused for this take. Click{' '}
            <span className="text-[#F3F5F8] font-medium">Generate SRT</span> above to build
            synced subtitles from its audio.
          </p>
        </div>
      ) : viewMode === 'cues' ? (
        <ul className="divide-y divide-[#222836] max-h-[340px] overflow-y-auto">
          {clip.srtCues.map((cue, idx) => {
            const isActiveCue =
              currentTime >= cue.startSec && currentTime <= cue.endSec;
            const displayCue = scaledCues[idx] ?? cue;

            return (
              <li
                key={`${clip.id}-cue-${cue.index}`}
                className={`px-4 sm:px-5 py-3 transition-colors ${
                  isActiveCue ? 'bg-[#1A1E28]' : 'hover:bg-[#161A23]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <button
                    type="button"
                    onClick={() => onSeekTo(cue.startSec)}
                    title="Jump audio to this subtitle cue"
                    className="inline-flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#94A3B8] hover:text-amber-400 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 rounded"
                  >
                    <Play className="w-3 h-3 fill-current text-amber-400 shrink-0" />
                    <span className={isActiveCue ? 'text-amber-400 font-semibold' : 'text-[#CBD5E1]'}>
                      #{cue.index}
                    </span>
                    <span className="text-[#475569]">·</span>
                    <span>
                      {formatSrtTimestamp(displayCue.startSec)} →{' '}
                      {formatSrtTimestamp(displayCue.endSec)}
                    </span>
                  </button>

                  <span className="font-mono text-[11px] tabular-nums text-[#64748B] whitespace-nowrap">
                    {cue.lines.join(' ').trim().split(/\s+/).filter(Boolean).length}w
                  </span>
                </div>

                <textarea
                  aria-label={`Subtitle cue ${cue.index}`}
                  value={cue.lines.join('\n')}
                  onChange={(e) => handleCueTextChange(idx, e.target.value)}
                  rows={Math.max(1, cue.lines.length)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0D1016] border border-[#222836] focus:border-amber-500 text-sm text-[#F3F5F8] leading-snug resize-y focus:outline-none transition-colors"
                  style={{ fontFamily: 'var(--font-bangla)' }}
                />
              </li>
            );
          })}
        </ul>
      ) : viewMode === 'raw' ? (
        <div className="p-4 sm:p-5">
          <textarea
            aria-label="Raw SRT subtitle file editor"
            value={scaledSrtText}
            onChange={(e) => onUpdateRawSrt(clip.id, e.target.value)}
            rows={12}
            spellCheck={false}
            className="w-full min-h-[240px] p-3.5 rounded-xl bg-[#0D1016] border border-[#262C3A] focus:border-amber-500 font-mono text-xs leading-relaxed text-[#E2E8F0] resize-y focus:outline-none transition-colors"
          />
        </div>
      ) : (
        <div className="p-4 sm:p-5">
          <textarea
            aria-label="timestamp.json preview"
            value={timestampJsonText}
            readOnly
            rows={12}
            spellCheck={false}
            className="w-full min-h-[240px] p-3.5 rounded-xl bg-[#0D1016] border border-[#262C3A] focus:border-amber-500 font-mono text-xs leading-relaxed text-[#E2E8F0] resize-y focus:outline-none transition-colors"
          />
        </div>
      )}
    </section>
  );
};
