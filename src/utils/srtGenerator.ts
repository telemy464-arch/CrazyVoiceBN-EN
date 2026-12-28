import {
  clampPlaybackSpeed,
  formatPlaybackSpeed,
  isDefaultPlaybackSpeed,
  type FlatTimestampWord,
  type LanguageId,
  type SrtCue,
  type SrtSettings,
  type TimestampJsonPayload,
  type TimestampSegment,
  type TimestampWord,
  type VoiceMode,
} from '../types/tts';

const SPEAKER_PREFIX_REGEX =
  /^(?:speaker\s*[12]|s[12]|host|guest|co-host|বক্তা\s*[১২12])\s*[:\-–]\s*/i;

const INLINE_AUDIO_TAG_REGEX =
  /\[[a-zA-Z][a-zA-Z0-9\s_-]{0,36}\]|<(?:breath|laugh|gasp|sigh|chuckle)>/gi;

export function stripInlineEmotionTags(text: string): string {
  return text
    .replace(INLINE_AUDIO_TAG_REGEX, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\r?\n */g, '\n')
    .trim();
}

/**
 * Formats seconds into standard SubRip timestamp: HH:MM:SS,mmm
 */
export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hours = Math.floor(totalMin / 60);

  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(
    secs
  ).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseSrtTimestamp(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  const ms = Number(match[4].padEnd(3, '0'));
  return hours * 3600 + mins * 60 + secs + ms / 1000;
}

/**
 * Computes active speech bounds and 20ms RMS energy frames from 16-bit PCM samples
 * so SRT cue boundaries align with real voice start/end and natural breath pauses.
 */
function analyzeSpeechEnvelope(
  pcmSamples: Int16Array,
  sampleRate: number,
  durationSec: number
): {
  speechStartSec: number;
  speechEndSec: number;
  frameDurationSec: number;
  frameRms: Float32Array;
} {
  const safeRate = sampleRate > 0 ? sampleRate : 24000;
  const safeDuration =
    durationSec > 0 ? durationSec : pcmSamples.length / Math.max(1, safeRate);

  if (pcmSamples.length === 0 || safeDuration <= 0) {
    return {
      speechStartSec: 0,
      speechEndSec: Math.max(0.5, safeDuration),
      frameDurationSec: 0.02,
      frameRms: new Float32Array(0),
    };
  }

  const frameDurationSec = 0.02; // 20ms frames
  const frameSize = Math.max(1, Math.floor(safeRate * frameDurationSec));
  const frameCount = Math.max(1, Math.ceil(pcmSamples.length / frameSize));
  const frameRms = new Float32Array(frameCount);
  let maxRms = 0;

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    const end = Math.min(pcmSamples.length, start + frameSize);
    let sumSq = 0;
    const len = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const sample = pcmSamples[i] / 32768;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / len);
    frameRms[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  const threshold = Math.max(0.008, maxRms * 0.06);
  let firstActive = 0;
  let lastActive = frameCount - 1;

  for (let f = 0; f < frameCount; f++) {
    if (frameRms[f] >= threshold) {
      firstActive = f;
      break;
    }
  }
  for (let f = frameCount - 1; f >= 0; f--) {
    if (frameRms[f] >= threshold) {
      lastActive = f;
      break;
    }
  }

  const speechStartSec = Math.max(0, firstActive * frameDurationSec - 0.04);
  const speechEndSec = Math.min(
    safeDuration,
    Math.max(speechStartSec + 0.4, (lastActive + 1) * frameDurationSec + 0.08)
  );

  return {
    speechStartSec,
    speechEndSec,
    frameDurationSec,
    frameRms,
  };
}

/**
 * Finds the quietest 20ms energy dip within +/- searchWindowSec of a target timestamp
 * so subtitle transitions land naturally between spoken phrases instead of mid-word.
 */
function snapToLocalPause(
  targetSec: number,
  minSec: number,
  maxSec: number,
  frameRms: Float32Array,
  frameDurationSec: number,
  searchWindowSec = 0.24
): number {
  if (frameRms.length === 0 || maxSec <= minSec) {
    return Math.min(maxSec, Math.max(minSec, targetSec));
  }

  const windowStart = Math.max(minSec, targetSec - searchWindowSec);
  const windowEnd = Math.min(maxSec, targetSec + searchWindowSec);
  const startFrame = Math.max(0, Math.floor(windowStart / frameDurationSec));
  const endFrame = Math.min(frameRms.length - 1, Math.ceil(windowEnd / frameDurationSec));

  if (endFrame <= startFrame) {
    return Math.min(maxSec, Math.max(minSec, targetSec));
  }

  let bestFrame = Math.round(targetSec / frameDurationSec);
  let bestScore = Number.POSITIVE_INFINITY;

  for (let f = startFrame; f <= endFrame; f++) {
    const frameTime = f * frameDurationSec;
    const distancePenalty = Math.abs(frameTime - targetSec) * 0.04;
    const score = frameRms[f] + distancePenalty;
    if (score < bestScore) {
      bestScore = score;
      bestFrame = f;
    }
  }

  return Math.min(maxSec, Math.max(minSec, bestFrame * frameDurationSec));
}

function splitIntoSubtitleLineGroups(
  script: string,
  voiceMode: VoiceMode,
  settings: SrtSettings
): string[][] {
  const wordsPerLine = Math.max(1, Math.min(30, Math.round(settings.wordsPerLine || 10)));
  const linesPerCue = Math.max(1, Math.min(6, Math.round(settings.linesPerCue || 1)));

  const rawParagraphs = script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const cleanedParagraphs = rawParagraphs
    .map((line) => {
      const withoutTags = line
        .replace(INLINE_AUDIO_TAG_REGEX, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (voiceMode === 'dual' && settings.stripSpeakerLabels) {
        return withoutTags.replace(SPEAKER_PREFIX_REGEX, '').trim();
      }
      return withoutTags;
    })
    .filter((line) => line.length > 0);

  if (cleanedParagraphs.length === 0) {
    return [];
  }

  // Group words into lines of up to `wordsPerLine` words, keeping dialogue turns separate
  const allLines: string[] = [];

  if (voiceMode === 'dual') {
    for (const turn of cleanedParagraphs) {
      const words = turn.split(/\s+/).filter(Boolean);
      for (let i = 0; i < words.length; i += wordsPerLine) {
        allLines.push(words.slice(i, i + wordsPerLine).join(' '));
      }
    }
  } else {
    const mergedText = cleanedParagraphs.join(' ');
    const words = mergedText.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += wordsPerLine) {
      allLines.push(words.slice(i, i + wordsPerLine).join(' '));
    }
  }

  const cueLineGroups: string[][] = [];
  for (let i = 0; i < allLines.length; i += linesPerCue) {
    cueLineGroups.push(allLines.slice(i, i + linesPerCue));
  }

  return cueLineGroups;
}

function estimateTextWeight(text: string): number {
  const clean = text.trim();
  if (!clean) return 1;
  // Strip combining marks for fair Bangla/English visual-spoken weight
  const baseChars = clean.replace(/[\u0981-\u0983\u09BC-\u09CD\u09D7\s]/g, '').length;
  const sentenceStops = (clean.match(/[।.!?]/g) ?? []).length;
  const clauseStops = (clean.match(/[,;:—–-]/g) ?? []).length;
  return Math.max(2, baseChars + sentenceStops * 4.5 + clauseStops * 2);
}

/**
 * Generates SRT cues synced to the real generated WAV audio PCM envelope and duration.
 */
export function buildSrtCuesFromAudio(
  script: string,
  voiceMode: VoiceMode,
  pcmSamples: Int16Array,
  sampleRate: number,
  durationSec: number,
  settings: SrtSettings
): SrtCue[] {
  const groups = splitIntoSubtitleLineGroups(script, voiceMode, settings);
  if (groups.length === 0) {
    return [];
  }

  const { speechStartSec, speechEndSec, frameDurationSec, frameRms } =
    analyzeSpeechEnvelope(pcmSamples, sampleRate, durationSec);

  const totalActiveDuration = Math.max(0.4, speechEndSec - speechStartSec);
  const weights = groups.map((lines) => estimateTextWeight(lines.join(' ')));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || groups.length;

  const cues: SrtCue[] = [];
  let cursorSec = speechStartSec;
  let accumulatedWeight = 0;
  const minCueDur = Math.min(0.35, totalActiveDuration / Math.max(1, groups.length * 1.4));

  for (let i = 0; i < groups.length; i++) {
    accumulatedWeight += weights[i];
    const isLast = i === groups.length - 1;

    let endSec: number;
    if (isLast) {
      endSec = speechEndSec;
    } else {
      const proportionalEnd =
        speechStartSec + (accumulatedWeight / totalWeight) * totalActiveDuration;
      const remainingCues = groups.length - 1 - i;
      const maxAllowedEnd = Math.max(
        cursorSec + minCueDur,
        speechEndSec - remainingCues * minCueDur
      );
      const minAllowedEnd = Math.min(maxAllowedEnd, cursorSec + minCueDur);
      endSec = snapToLocalPause(
        proportionalEnd,
        minAllowedEnd,
        maxAllowedEnd,
        frameRms,
        frameDurationSec
      );
    }

    cues.push({
      index: i + 1,
      startSec: Number(cursorSec.toFixed(3)),
      endSec: Number(Math.max(cursorSec + 0.1, endSec).toFixed(3)),
      lines: groups[i],
    });

    cursorSec = endSec;
  }

  return cues;
}

export function serializeSrt(cues: SrtCue[]): string {
  if (cues.length === 0) return '';
  return (
    cues
      .map((cue, idx) => {
        const number = idx + 1;
        const start = formatSrtTimestamp(cue.startSec);
        const end = formatSrtTimestamp(Math.max(cue.startSec + 0.05, cue.endSec));
        const body = cue.lines.join('\n');
        return `${number}\n${start} --> ${end}\n${body}`;
      })
      .join('\n\n') + '\n'
  );
}

export function parseSrtText(rawSrt: string): SrtCue[] {
  const blocks = rawSrt
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n\s*\n/);

  const cues: SrtCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (lines.length < 2) continue;

    const timingLineIdx = lines[0].includes('-->') ? 0 : 1;
    const timingLine = lines[timingLineIdx];
    if (!timingLine || !timingLine.includes('-->')) continue;

    const [rawStart, rawEnd] = timingLine.split('-->');
    const startSec = parseSrtTimestamp(rawStart ?? '');
    const endSec = parseSrtTimestamp(rawEnd ?? '');
    if (startSec === null || endSec === null) continue;

    const textLines = lines.slice(timingLineIdx + 1);
    cues.push({
      index: cues.length + 1,
      startSec,
      endSec: Math.max(startSec + 0.05, endSec),
      lines: textLines.length > 0 ? textLines : [''],
    });
  }

  return cues;
}

export function scaleCuesForSpeed(cues: SrtCue[], rawSpeed = 1): SrtCue[] {
  const speed = clampPlaybackSpeed(rawSpeed);
  if (cues.length === 0 || isDefaultPlaybackSpeed(speed)) {
    return cues;
  }

  let prevEnd = 0;
  return cues.map((cue, idx) => {
    const rawStart = roundSec3(Math.max(0, cue.startSec / speed));
    const startSec = idx === 0 ? rawStart : Math.max(prevEnd, rawStart);
    const rawEnd = roundSec3(Math.max(0, cue.endSec / speed));
    const endSec = roundSec3(Math.max(startSec + 0.05, rawEnd));
    prevEnd = endSec;
    return {
      ...cue,
      index: idx + 1,
      startSec,
      endSec,
    };
  });
}

export function buildSrtFilename(
  takeNumber: number,
  language: LanguageId,
  speed = 1
): string {
  const padded = String(takeNumber).padStart(2, '0');
  const speedSuffix = isDefaultPlaybackSpeed(speed)
    ? ''
    : `-${formatPlaybackSpeed(speed)}`;
  return `voiceover-take-${padded}-${language}${speedSuffix}.srt`;
}

function roundSec3(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 1000) / 1000;
}

export function buildTimestampJsonData(clip: {
  takeNumber: number;
  language: LanguageId;
  voiceMode: VoiceMode;
  speakersSummary: string;
  durationSec: number;
  script: string;
  srtCues: SrtCue[];
}): TimestampJsonPayload {
  const segments: TimestampSegment[] = [];
  const flatWords: FlatTimestampWord[] = [];

  for (let i = 0; i < clip.srtCues.length; i++) {
    const cue = clip.srtCues[i];
    const segmentIndex = i + 1;
    const start = roundSec3(cue.startSec);
    const end = roundSec3(Math.max(start + 0.05, cue.endSec));
    const duration = roundSec3(Math.max(0.05, end - start));

    const cleanLines = cue.lines
      .map((line) => stripInlineEmotionTags(line))
      .filter((line) => line.length > 0);
    const text = cleanLines.join(' ').replace(/\s+/g, ' ').trim();
    const rawWords = text ? text.split(/\s+/).filter(Boolean) : [];

    const segmentWords: TimestampWord[] = [];
    if (rawWords.length > 0) {
      const weights = rawWords.map((word) => estimateTextWeight(word));
      const totalWeight = weights.reduce((sum, w) => sum + w, 0) || rawWords.length;
      let cursor = start;
      let accWeight = 0;

      for (let w = 0; w < rawWords.length; w++) {
        accWeight += weights[w];
        const isLast = w === rawWords.length - 1;
        const wordStart = roundSec3(cursor);
        const wordEnd = isLast
          ? end
          : roundSec3(
              Math.min(end, Math.max(wordStart, start + (accWeight / totalWeight) * duration))
            );

        segmentWords.push({
          word: rawWords[w],
          start: wordStart,
          end: wordEnd,
        });
        flatWords.push({
          index: flatWords.length + 1,
          segmentIndex,
          word: rawWords[w],
          start: wordStart,
          end: wordEnd,
        });
        cursor = wordEnd;
      }
    }

    segments.push({
      index: segmentIndex,
      start,
      end,
      duration,
      startSrt: formatSrtTimestamp(start),
      endSrt: formatSrtTimestamp(end),
      text,
      lines: cleanLines,
      words: segmentWords,
    });
  }

  const lastSegmentEnd = segments.length > 0 ? segments[segments.length - 1].end : 0;
  const fullText =
    segments
      .map((seg) => seg.text)
      .filter(Boolean)
      .join(' ') || stripInlineEmotionTags(clip.script);

  return {
    file: 'timestamp.json',
    takeNumber: clip.takeNumber,
    language: clip.language,
    voiceMode: clip.voiceMode,
    speaker: clip.speakersSummary,
    duration: roundSec3(Math.max(clip.durationSec || 0, lastSegmentEnd)),
    cueCount: segments.length,
    wordCount: flatWords.length,
    text: fullText,
    segments,
    words: flatWords,
  };
}

export function serializeTimestampJson(payload: TimestampJsonPayload): string {
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function buildTimestampJsonFilename(): string {
  return 'timestamp.json';
}
