import React from 'react';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  EMOTION_OPTIONS,
  VOCAL_REACTION_OPTIONS,
  type EmotionBeat,
  type EmotionId,
  type ReactionPosition,
  type VocalReactionCue,
  type VoiceMode,
} from '../types/tts';

interface EmotionDirectorPanelProps {
  beats: EmotionBeat[];
  voiceMode: VoiceMode;
  scriptEmpty: boolean;
  isAnalyzing: boolean;
  isGenerating: boolean;
  isOutdated: boolean;
  error: string | null;
  onAnalyze: () => void;
  onUpdateBeat: (beatId: string, patch: Partial<EmotionBeat>) => void;
  onResetBeats: () => void;
  onClearError: () => void;
}

export const EmotionDirectorPanel: React.FC<EmotionDirectorPanelProps> = ({
  beats,
  voiceMode,
  scriptEmpty,
  isAnalyzing,
  isGenerating,
  isOutdated,
  error,
  onAnalyze,
  onUpdateBeat,
  onResetBeats,
  onClearError,
}) => {
  const hasBeats = beats.length > 0;

  return (
    <div className="mt-3 rounded-xl bg-[#0D1016] border border-[#262C3A] p-3.5 sm:p-4 space-y-3.5">
      {/* Header & Analyze CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="text-xs sm:text-sm font-semibold text-[#F3F5F8]">
              Emotion Director (Pre-Generation Review)
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            {hasBeats ? (
              <>
                <span className="font-mono tabular-nums text-[#CBD5E1]">
                  {beats.length} {beats.length === 1 ? 'beat' : 'beats'}
                </span>
                <span aria-hidden="true" className="mx-1.5 text-[#475569]">
                  ·
                </span>
                {isOutdated ? (
                  <span className="text-amber-400">
                    Script edited — click Re-Analyze to refresh cues
                  </span>
                ) : (
                  <span>Review or adjust expression &amp; reactions before generating</span>
                )}
              </>
            ) : (
              'Reads your script and detects line-by-line emotion, pacing, and natural reactions'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasBeats && !isAnalyzing && (
            <button
              type="button"
              onClick={onResetBeats}
              disabled={isGenerating}
              title="Clear detected beats"
              className="min-h-[40px] px-2.5 rounded-lg bg-[#13161D] hover:bg-[#1E2432] disabled:opacity-40 border border-[#262C3A] text-xs font-medium text-[#94A3B8] hover:text-[#F3F5F8] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAnalyze}
            disabled={isAnalyzing || isGenerating || scriptEmpty}
            className="min-h-[40px] px-3.5 rounded-lg bg-[#1E2432] hover:bg-[#273044] disabled:opacity-45 disabled:cursor-not-allowed border border-amber-500/50 text-xs sm:text-sm font-semibold text-amber-400 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Analyzing Script…</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>{hasBeats ? 'Re-Analyze' : 'Analyze Script'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-950/40 border border-red-500/40 p-3 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <p className="flex-1 min-w-0 text-xs text-red-200 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {error}
          </p>
          <button
            type="button"
            onClick={onClearError}
            aria-label="Dismiss emotion analysis error"
            className="min-h-[28px] min-w-[28px] rounded text-red-300 hover:text-red-100 inline-flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Pending Hint before first scan */}
      {!hasBeats && !isAnalyzing && (
        <div className="rounded-lg bg-[#13161D] border border-dashed border-[#2A3244] px-3.5 py-3 text-xs text-[#94A3B8] leading-relaxed">
          Tap <span className="text-[#F3F5F8] font-medium">Analyze Script</span> to inspect
          detected emotions and edit any line before recording — or tap{' '}
          <span className="text-amber-400 font-medium">Generate</span> directly to auto-detect and
          generate in one step. Subtitles (.SRT) remain clean spoken words only.
        </div>
      )}

      {/* Editable Emotion Beat List */}
      {hasBeats && (
        <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
          {beats.map((beat, idx) => {
            const reactionMeta = VOCAL_REACTION_OPTIONS.find((r) => r.id === beat.reaction);
            const hasReaction = beat.reaction !== 'none' && Boolean(reactionMeta?.tag);

            return (
              <div
                key={beat.id}
                className="rounded-xl bg-[#13161D] border border-[#222836] p-3 space-y-2.5"
              >
                {/* Controls Row */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs tabular-nums font-semibold text-amber-400 min-w-[22px]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>

                  {voiceMode === 'dual' && beat.speaker && (
                    <span className="text-xs font-semibold text-[#E2E8F0] pr-1 border-r border-[#262C3A]">
                      {beat.speaker}
                    </span>
                  )}

                  {/* Emotion Picker */}
                  <label className="sr-only" htmlFor={`beat-emotion-${beat.id}`}>
                    Emotion for beat {idx + 1}
                  </label>
                  <select
                    id={`beat-emotion-${beat.id}`}
                    value={beat.emotion}
                    disabled={isGenerating}
                    onChange={(e) =>
                      onUpdateBeat(beat.id, { emotion: e.target.value as EmotionId })
                    }
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1016] border border-[#2B3345] text-xs font-medium text-[#F3F5F8] focus:outline-none focus:border-amber-500"
                    style={{ fontFamily: 'var(--font-bangla)' }}
                  >
                    {EMOTION_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label} ({opt.banglaLabel})
                      </option>
                    ))}
                  </select>

                  {/* Reaction Cue Picker */}
                  <label className="sr-only" htmlFor={`beat-reaction-${beat.id}`}>
                    Vocal reaction for beat {idx + 1}
                  </label>
                  <select
                    id={`beat-reaction-${beat.id}`}
                    value={beat.reaction}
                    disabled={isGenerating}
                    onChange={(e) =>
                      onUpdateBeat(beat.id, { reaction: e.target.value as VocalReactionCue })
                    }
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1016] border border-[#2B3345] text-xs font-medium text-[#CBD5E1] focus:outline-none focus:border-amber-500"
                  >
                    {VOCAL_REACTION_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.tag ? `${opt.label} ${opt.tag}` : opt.label}
                      </option>
                    ))}
                  </select>

                  {/* Reaction Position Toggle */}
                  {hasReaction && (
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() =>
                        onUpdateBeat(beat.id, {
                          reactionPosition: (beat.reactionPosition === 'before'
                            ? 'after'
                            : 'before') as ReactionPosition,
                        })
                      }
                      title="Toggle whether vocal reaction happens before or after this line"
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1016] hover:bg-[#1A1E28] border border-amber-500/40 text-[11px] font-mono text-amber-400 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {beat.reactionPosition === 'before' ? 'Cue: Before' : 'Cue: After'}
                    </button>
                  )}
                </div>

                {/* Spoken Text Line (Clean Spoken Words Preview) */}
                <p
                  className="text-xs sm:text-sm text-[#F3F5F8] leading-relaxed"
                  style={{ fontFamily: 'var(--font-bangla)' }}
                >
                  {hasReaction && beat.reactionPosition === 'before' && (
                    <span className="font-mono text-[11px] text-amber-400 mr-1.5">
                      {reactionMeta?.tag}
                    </span>
                  )}
                  {beat.text}
                  {hasReaction && beat.reactionPosition === 'after' && (
                    <span className="font-mono text-[11px] text-amber-400 ml-1.5">
                      {reactionMeta?.tag}
                    </span>
                  )}
                </p>

                {/* Editable Style Note */}
                <input
                  type="text"
                  value={beat.styleNote}
                  disabled={isGenerating}
                  maxLength={220}
                  onChange={(e) => onUpdateBeat(beat.id, { styleNote: e.target.value })}
                  placeholder="Optional vocal delivery note (e.g., slow down slightly before reveal)"
                  aria-label={`Delivery note for beat ${idx + 1}`}
                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0D1016] border border-[#222836] text-xs text-[#CBD5E1] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
