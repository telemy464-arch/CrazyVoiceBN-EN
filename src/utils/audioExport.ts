import { Mp3Encoder } from '@breezystack/lamejs';
import {
  clampPlaybackSpeed,
  formatPlaybackSpeed,
  isDefaultPlaybackSpeed,
  type LanguageId,
} from '../types/tts';

export interface ParsedWavAudio {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcmSamples: Int16Array;
  durationSec: number;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function hasRiffWavHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}

/**
 * Wraps raw 16-bit PCM bytes in a standard 44-byte RIFF WAV header.
 * Used only as a defensive fallback if a response ever omits a RIFF header.
 */
function wrapRawPcmAsWav(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Uint8Array {
  const headerSize = 44;
  const wavBytes = new Uint8Array(headerSize + pcmBytes.byteLength);
  const view = new DataView(wavBytes.buffer);

  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.byteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, pcmBytes.byteLength, true);

  wavBytes.set(pcmBytes, headerSize);
  return wavBytes;
}

/**
 * Converts a base64 audio string returned by Gemini 3.8 TTS into a valid WAV Blob
 * and ArrayBuffer. Gemini 3.8 unary TTS already outputs a complete RIFF WAV file,
 * so existing RIFF headers are preserved untouched.
 */
export function base64ToWavAudio(
  base64Audio: string,
  mimeType = ''
): {
  wavBlob: Blob;
  wavBuffer: ArrayBuffer;
} {
  const normalizedBase64 = base64Audio.replace(/\s+/g, '');
  const binary = atob(normalizedBase64);
  const rawBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    rawBytes[i] = binary.charCodeAt(i);
  }

  const rateMatch = mimeType.match(/rate=(\d+)/i);
  const parsedRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const fallbackSampleRate =
    Number.isFinite(parsedRate) && parsedRate >= 8000 && parsedRate <= 96000 ? parsedRate : 24000;

  const finalBytes = hasRiffWavHeader(rawBytes)
    ? rawBytes
    : wrapRawPcmAsWav(rawBytes, fallbackSampleRate, 1, 16);

  const wavBuffer = new ArrayBuffer(finalBytes.byteLength);
  new Uint8Array(wavBuffer).set(finalBytes);
  const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
  return { wavBlob, wavBuffer };
}

/**
 * Walks RIFF subchunks to safely extract format metadata and 16-bit PCM samples.
 */
export function parseWavBuffer(wavBuffer: ArrayBuffer): ParsedWavAudio {
  const view = new DataView(wavBuffer);
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataSize = Math.max(0, wavBuffer.byteLength - 44);

  if (wavBuffer.byteLength >= 12) {
    let offset = 12;
    while (offset + 8 <= wavBuffer.byteLength) {
      const chunkId =
        String.fromCharCode(view.getUint8(offset)) +
        String.fromCharCode(view.getUint8(offset + 1)) +
        String.fromCharCode(view.getUint8(offset + 2)) +
        String.fromCharCode(view.getUint8(offset + 3));
      const chunkSize = view.getUint32(offset + 4, true);
      const bodyStart = offset + 8;

      if (chunkId === 'fmt ' && bodyStart + 16 <= wavBuffer.byteLength) {
        numChannels = view.getUint16(bodyStart + 2, true) || 1;
        sampleRate = view.getUint32(bodyStart + 4, true) || 24000;
        bitsPerSample = view.getUint16(bodyStart + 14, true) || 16;
      } else if (chunkId === 'data') {
        dataOffset = bodyStart;
        dataSize = Math.max(0, Math.min(chunkSize, wavBuffer.byteLength - bodyStart));
        break;
      }

      // RIFF chunks are word-aligned (padded to even byte boundary)
      offset = bodyStart + chunkSize + (chunkSize % 2);
    }
  }

  const sampleCount = Math.floor(dataSize / 2);
  const pcmSamples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    pcmSamples[i] = view.getInt16(dataOffset + i * 2, true);
  }

  const frames = numChannels > 0 ? sampleCount / numChannels : sampleCount;
  const durationSec = sampleRate > 0 ? frames / sampleRate : 0;

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    pcmSamples,
    durationSec,
  };
}

/**
 * Extracts normalized waveform amplitude bars directly from the WAV PCM data.
 */
export function extractWaveformAndDuration(
  wavBuffer: ArrayBuffer,
  barCount = 68
): { peaks: number[]; durationSec: number } {
  const { pcmSamples, durationSec } = parseWavBuffer(wavBuffer);
  if (pcmSamples.length === 0) {
    return {
      peaks: Array.from({ length: barCount }, () => 0.16),
      durationSec,
    };
  }

  const blockSize = Math.max(1, Math.floor(pcmSamples.length / barCount));
  const rawPeaks: number[] = [];
  let globalMax = 0.001;

  for (let b = 0; b < barCount; b++) {
    const start = b * blockSize;
    const end = Math.min(pcmSamples.length, start + blockSize);
    let sumSq = 0;
    let peak = 0;
    const count = Math.max(1, end - start);

    // Subsample large blocks for fast UI responsiveness
    const step = count > 240 ? Math.floor(count / 240) : 1;
    let sampled = 0;
    for (let i = start; i < end; i += step) {
      const norm = Math.abs(pcmSamples[i]) / 32768;
      sumSq += norm * norm;
      if (norm > peak) peak = norm;
      sampled++;
    }

    const rms = Math.sqrt(sumSq / Math.max(1, sampled));
    const blended = rms * 0.65 + peak * 0.35;
    rawPeaks.push(blended);
    if (blended > globalMax) globalMax = blended;
  }

  const peaks = rawPeaks.map((value) => {
    const normalized = value / globalMax;
    // Apply subtle curve so speech dynamics read clearly on the dark deck
    return Math.max(0.1, Math.min(1, Math.pow(normalized, 0.78)));
  });

  return { peaks, durationSec };
}

/**
 * Single-stage Waveform Similarity Overlap-Add (WSOLA) time-stretching for speech.
 * Preserves original vocal pitch while keeping consonants crisp (safe for 0.55x - 1.85x).
 */
function runSingleWsolaStage(
  inputChannels: Float32Array[],
  sampleRate: number,
  tempo: number
): Float32Array[] {
  const numChannels = inputChannels.length;
  const totalFrames = inputChannels[0]?.length ?? 0;
  if (totalFrames === 0 || numChannels === 0) {
    return inputChannels;
  }

  const targetFrames = Math.max(1, Math.round(totalFrames / tempo));
  if (Math.abs(tempo - 1) < 0.001) {
    return inputChannels;
  }

  const winSizeRaw = Math.max(64, Math.round(sampleRate * 0.032));
  const winSize = winSizeRaw % 2 === 0 ? winSizeRaw : winSizeRaw + 1;
  const overlapSize = Math.floor(winSize / 2);
  const searchRadius = Math.max(16, Math.round(sampleRate * 0.011));

  // Very short audio fallback: linear interpolation so we never crash or return empty output
  if (totalFrames < winSize * 2 || targetFrames < winSize) {
    return inputChannels.map((ch) => resampleToTargetRate(ch, totalFrames, targetFrames));
  }

  // Mono reference guide so stereo channels stay strictly phase-locked
  const guide =
    numChannels === 1
      ? inputChannels[0]
      : (() => {
          const mono = new Float32Array(totalFrames);
          const scale = 1 / numChannels;
          for (let i = 0; i < totalFrames; i++) {
            let sum = 0;
            for (let c = 0; c < numChannels; c++) sum += inputChannels[c][i];
            mono[i] = sum * scale;
          }
          return mono;
        })();

  // Precompute complementary Hanning crossfade ramps (fadeOut + fadeIn === 1.0)
  const fadeOut = new Float32Array(overlapSize);
  const fadeIn = new Float32Array(overlapSize);
  for (let i = 0; i < overlapSize; i++) {
    const theta = (Math.PI * i) / overlapSize;
    fadeOut[i] = 0.5 * (1 + Math.cos(theta));
    fadeIn[i] = 0.5 * (1 - Math.cos(theta));
  }

  const outputs = Array.from({ length: numChannels }, () => new Float32Array(targetFrames));

  // Copy initial attack segment cleanly
  const initialCopy = Math.min(overlapSize, totalFrames, targetFrames);
  for (let c = 0; c < numChannels; c++) {
    outputs[c].set(inputChannels[c].subarray(0, initialCopy), 0);
  }

  let outPos = overlapSize;
  let refPos = overlapSize;
  const maxCandStart = totalFrames - overlapSize * 2;
  const corrStep = sampleRate >= 20000 ? 2 : 1;

  while (outPos + overlapSize <= targetFrames) {
    const nomPos = Math.round(outPos * tempo);
    const searchStart = Math.max(0, Math.min(maxCandStart, nomPos - searchRadius));
    const searchEnd = Math.max(0, Math.min(maxCandStart, nomPos + searchRadius));

    let bestPos = Math.max(0, Math.min(maxCandStart, nomPos));

    // Only run normalized cross-correlation when we have a valid natural continuation tail
    if (refPos >= 0 && refPos + overlapSize <= totalFrames && searchEnd > searchStart) {
      let refEnergy = 0;
      for (let i = 0; i < overlapSize; i += corrStep) {
        const r = guide[refPos + i];
        refEnergy += r * r;
      }

      if (refEnergy > 1e-7) {
        let bestScore = -1;
        for (let cand = searchStart; cand <= searchEnd; cand++) {
          let dot = 0;
          let candEnergy = 0;
          for (let i = 0; i < overlapSize; i += corrStep) {
            const a = guide[refPos + i];
            const b = guide[cand + i];
            dot += a * b;
            candEnergy += b * b;
          }
          if (candEnergy <= 1e-7) continue;
          const score = dot / Math.sqrt(refEnergy * candEnergy);
          if (score > bestScore) {
            bestScore = score;
            bestPos = cand;
          }
        }
      }
    }

    const hasValidRef = refPos >= 0 && refPos + overlapSize <= totalFrames;
    for (let c = 0; c < numChannels; c++) {
      const src = inputChannels[c];
      const dst = outputs[c];
      if (hasValidRef) {
        for (let i = 0; i < overlapSize; i++) {
          dst[outPos + i] =
            src[refPos + i] * fadeOut[i] + src[bestPos + i] * fadeIn[i];
        }
      } else {
        for (let i = 0; i < overlapSize; i++) {
          dst[outPos + i] = src[bestPos + i];
        }
      }
    }

    refPos = bestPos + overlapSize;
    outPos += overlapSize;
  }

  // Smoothly fill any final partial hop (< overlapSize)
  const remainingOut = targetFrames - outPos;
  if (remainingOut > 0) {
    const safeRefStart = Math.max(0, Math.min(totalFrames - remainingOut, refPos));
    for (let c = 0; c < numChannels; c++) {
      const src = inputChannels[c];
      const dst = outputs[c];
      for (let i = 0; i < remainingOut; i++) {
        const s = src[safeRefStart + i] ?? 0;
        const tailFade = remainingOut > 16 ? 1 - (i / remainingOut) * 0.15 : 1;
        dst[outPos + i] = s * tailFade;
      }
    }
  }

  return outputs;
}

/**
 * Pitch-preserved time-stretching for 16-bit interleaved PCM audio (0.5x to 3.0x).
 * Uses a two-stage cascade for extreme tempos (>= 1.8x or <= 0.55x) like FFmpeg atempo.
 */
export function timeStretchPcmWsola(
  pcmSamples: Int16Array,
  sampleRate: number,
  numChannels: number,
  rawSpeed: number
): Int16Array {
  const speed = clampPlaybackSpeed(rawSpeed);
  const channels = numChannels === 2 ? 2 : 1;
  if (isDefaultPlaybackSpeed(speed) || pcmSamples.length === 0) {
    return pcmSamples;
  }

  const totalFrames = Math.floor(pcmSamples.length / channels);
  if (totalFrames === 0) return pcmSamples;

  let channelBuffers: Float32Array[] = Array.from(
    { length: channels },
    () => new Float32Array(totalFrames)
  );
  if (channels === 1) {
    for (let i = 0; i < totalFrames; i++) {
      channelBuffers[0][i] = pcmSamples[i] / 32768;
    }
  } else {
    for (let i = 0; i < totalFrames; i++) {
      channelBuffers[0][i] = pcmSamples[i * 2] / 32768;
      channelBuffers[1][i] = pcmSamples[i * 2 + 1] / 32768;
    }
  }

  // Cascade two gentle stages at extreme ratios so speech stays natural and crisp
  const stages: number[] =
    speed > 1.8 || speed < 0.55 ? [Math.sqrt(speed), Math.sqrt(speed)] : [speed];

  for (const stageTempo of stages) {
    channelBuffers = runSingleWsolaStage(channelBuffers, sampleRate, stageTempo);
  }

  const outFrames = channelBuffers[0]?.length ?? 0;
  const output = new Int16Array(outFrames * channels);
  if (channels === 1) {
    const ch0 = channelBuffers[0];
    for (let i = 0; i < outFrames; i++) {
      const clamped = Math.max(-1, Math.min(1, ch0[i]));
      output[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
  } else {
    const left = channelBuffers[0];
    const right = channelBuffers[1];
    for (let i = 0; i < outFrames; i++) {
      const cl = Math.max(-1, Math.min(1, left[i]));
      const cr = Math.max(-1, Math.min(1, right[i]));
      output[i * 2] = cl < 0 ? Math.round(cl * 32768) : Math.round(cl * 32767);
      output[i * 2 + 1] = cr < 0 ? Math.round(cr * 32768) : Math.round(cr * 32767);
    }
  }

  return output;
}

/**
 * Returns a pitch-preserved speed-adjusted WAV Blob (instant pass-through at 1x).
 */
export async function buildSpeedAdjustedWavBlob(
  wavBlob: Blob,
  rawSpeed = 1
): Promise<Blob> {
  const speed = clampPlaybackSpeed(rawSpeed);
  if (isDefaultPlaybackSpeed(speed)) {
    return wavBlob;
  }

  const wavBuffer = await wavBlob.arrayBuffer();
  const { sampleRate, numChannels, pcmSamples } = parseWavBuffer(wavBuffer);
  const channels = numChannels === 2 ? 2 : 1;
  const stretchedPcm = timeStretchPcmWsola(pcmSamples, sampleRate, channels, speed);

  const pcmBytes = new Uint8Array(stretchedPcm.length * 2);
  const view = new DataView(pcmBytes.buffer);
  for (let i = 0; i < stretchedPcm.length; i++) {
    view.setInt16(i * 2, stretchedPcm[i], true);
  }

  const wavBytes = wrapRawPcmAsWav(pcmBytes, sampleRate, channels, 16);
  const outBuffer = new ArrayBuffer(wavBytes.byteLength);
  new Uint8Array(outBuffer).set(wavBytes);
  return new Blob([outBuffer], { type: 'audio/wav' });
}

/**
 * Encodes a WAV Blob into a standard MP3 Blob using pure-JS @breezystack/lamejs,
 * optionally applying pitch-preserved WSOLA speed adjustment.
 */
export async function encodeWavBlobToMp3(
  wavBlob: Blob,
  kbps = 128,
  rawSpeed = 1
): Promise<Blob> {
  const speed = clampPlaybackSpeed(rawSpeed);
  const wavBuffer = await wavBlob.arrayBuffer();
  const { sampleRate, numChannels, pcmSamples: sourcePcm } = parseWavBuffer(wavBuffer);

  const channels = numChannels === 2 ? 2 : 1;
  const pcmSamples = isDefaultPlaybackSpeed(speed)
    ? sourcePcm
    : timeStretchPcmWsola(sourcePcm, sampleRate, channels, speed);

  const encoder = new Mp3Encoder(channels, sampleRate, kbps);
  const mp3Chunks: BlobPart[] = [];
  const frameBlock = 1152;

  if (channels === 1) {
    for (let i = 0; i < pcmSamples.length; i += frameBlock) {
      const slice = pcmSamples.subarray(i, Math.min(i + frameBlock, pcmSamples.length));
      const encoded = encoder.encodeBuffer(slice);
      if (encoded.length > 0) {
        mp3Chunks.push(new Uint8Array(encoded));
      }
    }
  } else {
    const totalFrames = Math.floor(pcmSamples.length / 2);
    const left = new Int16Array(totalFrames);
    const right = new Int16Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) {
      left[i] = pcmSamples[i * 2];
      right[i] = pcmSamples[i * 2 + 1];
    }
    for (let i = 0; i < totalFrames; i += frameBlock) {
      const end = Math.min(i + frameBlock, totalFrames);
      const encoded = encoder.encodeBuffer(left.subarray(i, end), right.subarray(i, end));
      if (encoded.length > 0) {
        mp3Chunks.push(new Uint8Array(encoded));
      }
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Chunks.push(new Uint8Array(flushed));
  }

  return new Blob(mp3Chunks, { type: 'audio/mpeg' });
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30000);
}

export function buildClipFilename(
  takeNumber: number,
  language: LanguageId,
  ext: 'mp3' | 'wav',
  speed = 1
): string {
  const padded = String(takeNumber).padStart(2, '0');
  const speedSuffix = isDefaultPlaybackSpeed(speed)
    ? ''
    : `-${formatPlaybackSpeed(speed)}`;
  return `voiceover-take-${padded}-${language}${speedSuffix}.${ext}`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatClockTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

function downmixChannelsSafely(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0].slice();

  const ch0 = channels[0];
  const ch1 = channels[1];
  const length = Math.min(ch0.length, ch1.length);
  const out = new Float32Array(length);

  let sumSq0 = 0;
  let sumSq1 = 0;
  let dot = 0;
  const step = length > 24000 ? Math.floor(length / 24000) : 1;

  for (let i = 0; i < length; i += step) {
    const a = ch0[i];
    const b = ch1[i];
    sumSq0 += a * a;
    sumSq1 += b * b;
    dot += a * b;
  }

  const rms0 = Math.sqrt(sumSq0);
  const rms1 = Math.sqrt(sumSq1);

  // If one channel carries virtually all signal (common on mono interfaces/headsets), use it directly
  if (rms0 > rms1 * 4 && rms0 > 0) {
    for (let i = 0; i < length; i++) out[i] = ch0[i];
    return out;
  }
  if (rms1 > rms0 * 4 && rms1 > 0) {
    for (let i = 0; i < length; i++) out[i] = ch1[i];
    return out;
  }

  // If stereo channels are out-of-phase, summing (L+R)/2 cancels out the voice and leaves buzz
  const denom = rms0 * rms1;
  const correlation = denom > 1e-9 ? dot / denom : 1;
  if (correlation < -0.25) {
    if (rms0 >= rms1) {
      for (let i = 0; i < length; i++) out[i] = ch0[i];
    } else {
      for (let i = 0; i < length; i++) out[i] = ch1[i];
    }
    return out;
  }

  const scale = 1 / channels.length;
  for (let c = 0; c < channels.length; c++) {
    const src = channels[c];
    for (let i = 0; i < length; i++) {
      out[i] += src[i] * scale;
    }
  }
  return out;
}

function removeDcAndSubsonicHum(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length === 0) return samples;

  let mean = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    mean += Number.isFinite(v) ? v : 0;
  }
  mean /= samples.length;

  // 1-pole high-pass filter (~75 Hz) strips electrical 50/60 Hz hum & mic rumble without affecting voice
  const rc = 1 / (2 * Math.PI * 75);
  const dt = 1 / Math.max(8000, sampleRate);
  const alpha = rc / (rc + dt);

  const out = new Float32Array(samples.length);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    const x = (Number.isFinite(raw) ? raw : 0) - mean;
    const y = alpha * (prevY + x - prevX);
    prevX = x;
    prevY = y;
    out[i] = y;
  }
  return out;
}

function resampleToTargetRate(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (samples.length === 0 || sourceRate <= 0) return new Float32Array(0);
  if (sourceRate === targetRate) return samples;

  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outputLength);

  if (ratio > 1) {
    // Downsampling: average window around source position for simple anti-aliasing + linear blend
    const halfWin = Math.max(1, Math.floor(ratio * 0.5));
    for (let i = 0; i < outputLength; i++) {
      const center = i * ratio;
      const start = Math.max(0, Math.floor(center) - halfWin);
      const end = Math.min(samples.length - 1, Math.ceil(center) + halfWin);
      let acc = 0;
      let count = 0;
      for (let j = start; j <= end; j++) {
        acc += samples[j];
        count++;
      }
      out[i] = count > 0 ? acc / count : 0;
    }
    return out;
  }

  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[Math.min(idx, samples.length - 1)];
    const s1 = samples[Math.min(idx + 1, samples.length - 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function normalizeSpeechLevel(samples: Float32Array): {
  normalized: Float32Array;
  peak: number;
  rms: number;
} {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));

  if (peak <= 1e-6) {
    return { normalized: samples, peak, rms };
  }

  // Boost quiet microphone recordings safely up to ~-1.4 dBFS (0.85 peak), capping gain at 16x
  const targetPeak = 0.85;
  const gain = peak < targetPeak ? Math.min(16, targetPeak / peak) : Math.min(1, targetPeak / peak);

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const boosted = samples[i] * gain;
    out[i] = Math.max(-0.98, Math.min(0.98, boosted));
  }
  return { normalized: out, peak, rms };
}

/**
 * Cleans, downmixes, filters 50/60Hz hum, normalizes volume, and resamples
 * Float32 PCM channels to 24kHz mono 16-bit signed little-endian RIFF WAV.
 */
export function encodePcmChannelsTo24kMonoWav(
  channels: Float32Array[],
  sourceSampleRate: number
): {
  wavBlob: Blob;
  wavUrl: string;
  base64: string;
  durationSec: number;
  inputPeak: number;
} {
  const mono = downmixChannelsSafely(channels);
  const rawDuration = sourceSampleRate > 0 ? mono.length / sourceSampleRate : 0;

  if (!Number.isFinite(rawDuration) || rawDuration < 1.2) {
    throw new Error(
      'Audio clip is too short (under 1.2 seconds). Please record or upload at least 2 seconds of speech.'
    );
  }

  const maxSourceSamples = Math.min(mono.length, Math.ceil(45 * sourceSampleRate));
  const trimmed = mono.subarray(0, maxSourceSamples);
  const cappedDuration = trimmed.length / sourceSampleRate;

  const cleaned = removeDcAndSubsonicHum(trimmed, sourceSampleRate);
  const targetSampleRate = 24000;
  const resampled = resampleToTargetRate(cleaned, sourceSampleRate, targetSampleRate);
  const { normalized, peak } = normalizeSpeechLevel(resampled);

  if (peak < 0.0005) {
    throw new Error(
      'Microphone captured silence or dead input. Check that the right microphone is selected, unmuted, and allowed in your browser.'
    );
  }

  const pcmBytes = new Uint8Array(normalized.length * 2);
  const pcmView = new DataView(pcmBytes.buffer);
  for (let i = 0; i < normalized.length; i++) {
    const clamped = Math.max(-1, Math.min(1, normalized[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    pcmView.setInt16(i * 2, int16, true);
  }

  const wavBytes = wrapRawPcmAsWav(pcmBytes, targetSampleRate, 1, 16);
  const wavArrayBuffer = new ArrayBuffer(wavBytes.byteLength);
  new Uint8Array(wavArrayBuffer).set(wavBytes);
  const wavBlob = new Blob([wavArrayBuffer], { type: 'audio/wav' });
  const wavUrl = URL.createObjectURL(wavBlob);
  const base64 = uint8ToBase64(wavBytes);

  return {
    wavBlob,
    wavUrl,
    base64,
    durationSec: cappedDuration,
    inputPeak: peak,
  };
}

/**
 * Decodes any browser-supported audio file and converts it cleanly
 * to 24kHz, mono, 16-bit signed little-endian RIFF WAV.
 */
export async function convertAudioBlobTo24kMonoWav(inputBlob: Blob): Promise<{
  wavBlob: Blob;
  wavUrl: string;
  base64: string;
  durationSec: number;
}> {
  const inputBuffer = await inputBlob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('Your browser does not support Web Audio decoding.');
  }

  const audioCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(inputBuffer.slice(0));
  } catch {
    throw new Error(
      'Could not decode this audio clip. Please try a standard WAV, MP3, M4A, or WebM recording.'
    );
  } finally {
    await audioCtx.close().catch(() => undefined);
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    channels.push(decoded.getChannelData(ch));
  }

  const result = encodePcmChannelsTo24kMonoWav(channels, decoded.sampleRate);
  return {
    wavBlob: result.wavBlob,
    wavUrl: result.wavUrl,
    base64: result.base64,
    durationSec: result.durationSec,
  };
}
