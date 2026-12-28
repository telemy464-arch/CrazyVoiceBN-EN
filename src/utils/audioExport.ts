import { Mp3Encoder } from '@breezystack/lamejs';
import {
  clampPlaybackSpeed,
  formatPlaybackSpeed,
  isDefaultPlaybackSpeed,
  type LanguageId,
  type VoiceAcousticMetrics,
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

function applyHighPassFilter(
  samples: Float32Array,
  sampleRate: number,
  cutoffHz = 80
): Float32Array {
  if (samples.length === 0) return samples;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / Math.max(8000, sampleRate);
  const alpha = rc / (rc + dt);

  const out = new Float32Array(samples.length);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = alpha * (prevY + x - prevX);
    prevX = x;
    prevY = y;
    out[i] = y;
  }
  return out;
}

function applyLowPassHissFilter(
  samples: Float32Array,
  sampleRate: number,
  cutoffHz = 10000
): Float32Array {
  if (samples.length === 0) return samples;
  const nyquist = sampleRate * 0.48;
  const safeCutoff = Math.min(cutoffHz, nyquist);
  if (safeCutoff <= 1000) return samples;

  const rc = 1 / (2 * Math.PI * safeCutoff);
  const dt = 1 / Math.max(8000, sampleRate);
  const alpha = dt / (rc + dt);

  const out = new Float32Array(samples.length);
  let prevY = samples[0] || 0;
  for (let i = 0; i < samples.length; i++) {
    prevY = prevY + alpha * (samples[i] - prevY);
    out[i] = prevY;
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

  const centered = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    centered[i] = (Number.isFinite(raw) ? raw : 0) - mean;
  }

  // Two cascaded 1-pole high-pass stages (~80 Hz) attenuate AC hum & desk rumble cleanly
  return applyHighPassFilter(applyHighPassFilter(centered, sampleRate, 80), sampleRate, 60);
}

function computeFrameRmsList(samples: Float32Array, frameSize: number): Float32Array {
  const numFrames = Math.max(1, Math.ceil(samples.length / frameSize));
  const rmsList = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const start = f * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += samples[i] * samples[i];
    }
    rmsList[f] = Math.sqrt(sumSq / Math.max(1, end - start));
  }
  return rmsList;
}

function percentileFromSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.round(p * (sorted.length - 1))));
  return sorted[idx];
}

/**
 * Smooth downward expander / noise gate tuned for speech.
 * Reduces steady room hiss & fan noise without cutting quiet consonant tails.
 */
function applyAdaptiveNoiseGate(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length === 0) return samples;
  const frameSize = Math.max(160, Math.round(sampleRate * 0.02));
  const rmsList = computeFrameRmsList(samples, frameSize);
  const sortedRms = Array.from(rmsList).sort((a, b) => a - b);

  const noiseFloor = percentileFromSorted(sortedRms, 0.15);
  const speechRef = percentileFromSorted(sortedRms, 0.85);
  if (speechRef <= 1e-5) return samples;

  const threshold = Math.max(noiseFloor * 2.1, speechRef * 0.055);
  const floorGain = 0.16; // Keep faint natural room tone so silence never sounds abruptly choppy
  const out = new Float32Array(samples.length);

  let gain = 1;
  const attackCoeff = Math.exp(-1 / Math.max(1, sampleRate * 0.008));
  const releaseCoeff = Math.exp(-1 / Math.max(1, sampleRate * 0.12));

  for (let i = 0; i < samples.length; i++) {
    const f = Math.min(rmsList.length - 1, Math.floor(i / frameSize));
    const frameRms = rmsList[f];
    const targetGain =
      frameRms >= threshold
        ? 1
        : Math.max(floorGain, Math.pow(frameRms / Math.max(threshold, 1e-6), 1.6));
    const coeff = targetGain > gain ? attackCoeff : releaseCoeff;
    gain = coeff * gain + (1 - coeff) * targetGain;
    out[i] = samples[i] * gain;
  }
  return out;
}

/**
 * Trims leading/trailing dead silence and tightens overly long internal pauses (>0.45s -> 0.30s)
 * so cloned voice references carry dense, clean vocal timbre.
 */
function trimSilenceAndTightenPauses(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length === 0) return samples;
  const frameSize = Math.max(160, Math.round(sampleRate * 0.02)); // 20ms frames
  const rmsList = computeFrameRmsList(samples, frameSize);
  const sortedRms = Array.from(rmsList).sort((a, b) => a - b);

  const noiseFloor = percentileFromSorted(sortedRms, 0.15);
  const speechRef = percentileFromSorted(sortedRms, 0.88);
  if (speechRef <= 1e-5) return samples;

  const activeThreshold = Math.max(noiseFloor * 2.4, speechRef * 0.08);
  let firstActive = 0;
  let lastActive = rmsList.length - 1;

  while (firstActive < rmsList.length && rmsList[firstActive] < activeThreshold) {
    firstActive++;
  }
  while (lastActive > firstActive && rmsList[lastActive] < activeThreshold) {
    lastActive--;
  }

  // Fallback if clip is extremely quiet throughout
  if (firstActive >= lastActive) return samples;

  const padFrames = Math.max(1, Math.round(0.06 / 0.02)); // 60ms breathing margin
  const startFrame = Math.max(0, firstActive - padFrames);
  const endFrame = Math.min(rmsList.length - 1, lastActive + padFrames);

  const maxPauseFrames = Math.round(0.45 / 0.02); // >450ms pause triggers tightening
  const keptPauseFrames = Math.round(0.28 / 0.02); // tighten down to 280ms
  const keepSegments: Array<{ start: number; end: number }> = [];

  let cursor = startFrame;
  let segStart = startFrame;
  while (cursor <= endFrame) {
    if (rmsList[cursor] < activeThreshold) {
      let silentEnd = cursor;
      while (silentEnd <= endFrame && rmsList[silentEnd] < activeThreshold) {
        silentEnd++;
      }
      const runLen = silentEnd - cursor;
      if (runLen > maxPauseFrames) {
        const leftKeep = Math.floor(keptPauseFrames / 2);
        const rightKeep = keptPauseFrames - leftKeep;
        keepSegments.push({
          start: segStart * frameSize,
          end: Math.min(samples.length, (cursor + leftKeep) * frameSize),
        });
        segStart = Math.max(cursor + leftKeep, silentEnd - rightKeep);
      }
      cursor = silentEnd;
    } else {
      cursor++;
    }
  }

  keepSegments.push({
    start: segStart * frameSize,
    end: Math.min(samples.length, (endFrame + 1) * frameSize),
  });

  // Never shorten a valid clip below 1.2s accidentally
  const totalKept = keepSegments.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0);
  if (totalKept < sampleRate * 1.2) {
    return samples;
  }

  const out = new Float32Array(totalKept);
  const fadeSamples = Math.min(Math.round(sampleRate * 0.008), 192);
  let writePos = 0;

  for (let sIdx = 0; sIdx < keepSegments.length; sIdx++) {
    const seg = keepSegments[sIdx];
    const len = seg.end - seg.start;
    if (len <= 0) continue;
    for (let i = 0; i < len; i++) {
      let sample = samples[seg.start + i];
      if (sIdx > 0 && i < fadeSamples) {
        sample *= i / fadeSamples;
      } else if (sIdx < keepSegments.length - 1 && i >= len - fadeSamples) {
        sample *= (len - 1 - i) / fadeSamples;
      }
      out[writePos++] = sample;
    }
  }

  return out;
}

/**
 * Measures real acoustic metrics (median fundamental pitch Hz, pitch range,
 * speaking pace/modulation, energy dynamics, and pause ratio) directly from speech PCM.
 */
export function analyzeVoiceAcoustics(
  samples: Float32Array,
  sampleRate: number,
  originalDurationSec: number,
  cleanedDurationSec: number,
  noiseReduced: boolean
): VoiceAcousticMetrics {
  const frameSize = Math.max(256, Math.round(sampleRate * 0.04)); // 40ms window for pitch
  const hopSize = Math.max(128, Math.round(sampleRate * 0.02)); // 20ms hop
  const minLag = Math.max(20, Math.floor(sampleRate / 380)); // up to 380 Hz
  const maxLag = Math.min(frameSize - 2, Math.floor(sampleRate / 65)); // down to 65 Hz

  const frameEnergies: number[] = [];
  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i];
      sumSq += v * v;
    }
    frameEnergies.push(Math.sqrt(sumSq / frameSize));
  }

  const sortedE = [...frameEnergies].sort((a, b) => a - b);
  const peakRef = percentileFromSorted(sortedE, 0.92);
  const noiseRef = percentileFromSorted(sortedE, 0.15);
  const voicedThresh = Math.max(noiseRef * 2.2, peakRef * 0.14);

  const pitchSamplesHz: number[] = [];
  let activeFrames = 0;
  let syllablePeaks = 0;
  let prevWasHigh = false;
  const syllThresh = Math.max(voicedThresh * 1.15, peakRef * 0.25);

  for (let f = 0; f < frameEnergies.length; f++) {
    const energy = frameEnergies[f];
    const isActive = energy >= voicedThresh;
    if (isActive) activeFrames++;

    const isHigh = energy >= syllThresh;
    if (isHigh && !prevWasHigh) {
      syllablePeaks++;
    }
    prevWasHigh = isHigh;

    // Limit autocorrelation analysis to active frames (stride up to ~180 frames for speed)
    if (!isActive || f % 2 !== 0 || pitchSamplesHz.length >= 220) continue;

    const start = f * hopSize;
    let bestLag = -1;
    let bestCorr = 0;

    // Compute frame variance for normalized autocorrelation
    let framePower = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = samples[start + i];
      framePower += v * v;
    }
    if (framePower <= 1e-6) continue;

    const lagCount = maxLag - minLag + 1;
    const corrs = new Float32Array(lagCount);
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      let p1 = 0;
      let p2 = 0;
      const limit = frameSize - lag;
      for (let i = 0; i < limit; i += 2) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        sum += a * b;
        p1 += a * a;
        p2 += b * b;
      }
      const denom = Math.sqrt(p1 * p2);
      const corr = denom > 1e-7 ? sum / denom : 0;
      corrs[lag - minLag] = corr;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    // Octave-error prevention: pick the earliest local peak within 92% of the global max
    if (bestCorr >= 0.45) {
      const peakCutoff = bestCorr * 0.92;
      for (let idx = 1; idx < lagCount - 1; idx++) {
        const c = corrs[idx];
        if (c >= peakCutoff && c >= corrs[idx - 1] && c >= corrs[idx + 1]) {
          bestLag = minLag + idx;
          break;
        }
      }
    }

    if (bestLag > 0 && bestCorr >= 0.45) {
      const hz = sampleRate / bestLag;
      if (hz >= 65 && hz <= 380) {
        pitchSamplesHz.push(hz);
      }
    }
  }

  const sortedHz = pitchSamplesHz.sort((a, b) => a - b);
  const medianPitchHz =
    sortedHz.length > 0 ? Math.round(percentileFromSorted(sortedHz, 0.5)) : 160;
  const pitchMinHz =
    sortedHz.length > 0 ? Math.round(percentileFromSorted(sortedHz, 0.12)) : medianPitchHz;
  const pitchMaxHz =
    sortedHz.length > 0 ? Math.round(percentileFromSorted(sortedHz, 0.88)) : medianPitchHz;

  const spread = Math.max(0, pitchMaxHz - pitchMinHz);
  const pitchRangeLabel: VoiceAcousticMetrics['pitchRangeLabel'] =
    spread >= 85 ? 'Expressive' : spread >= 42 ? 'Balanced' : 'Narrow';

  const totalFrames = Math.max(1, frameEnergies.length);
  const pauseRatio = Math.max(0, Math.min(1, 1 - activeFrames / totalFrames));
  const activeSec = Math.max(0.4, cleanedDurationSec * (1 - pauseRatio * 0.65));
  const speakingDensity = Math.round((syllablePeaks / activeSec) * 10) / 10;

  const paceLabel: VoiceAcousticMetrics['paceLabel'] =
    speakingDensity >= 3.4 ? 'Fast' : speakingDensity >= 2.2 ? 'Moderate' : 'Slow';

  const meanActiveRms =
    sortedE.length > 0 ? percentileFromSorted(sortedE, 0.6) / Math.max(1e-5, peakRef) : 0.45;
  const energyLabel: VoiceAcousticMetrics['energyLabel'] =
    meanActiveRms >= 0.56 ? 'Energetic' : meanActiveRms >= 0.36 ? 'Balanced' : 'Soft';

  return {
    medianPitchHz,
    pitchMinHz,
    pitchMaxHz,
    pitchRangeLabel,
    paceLabel,
    energyLabel,
    pauseRatio: Math.round(pauseRatio * 100) / 100,
    speakingDensity,
    originalDurationSec: Math.round(originalDurationSec * 100) / 100,
    cleanedDurationSec: Math.round(cleanedDurationSec * 100) / 100,
    noiseReduced,
  };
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

export interface AudioCleanOptions {
  autoClean?: boolean;
}

export interface PreparedWavSampleResult {
  wavBlob: Blob;
  wavUrl: string;
  base64: string;
  durationSec: number;
  originalDurationSec: number;
  inputPeak: number;
  acousticMetrics: VoiceAcousticMetrics;
}

/**
 * Pure PCM conditioning pipeline (safe in both browser and Node tests).
 * Cleans noise/rumble/hiss, optionally trims dead silence and long pauses,
 * normalizes level, resamples to 24kHz mono, and extracts acoustic metrics.
 */
export function prepareSpeechSamples24k(
  channels: Float32Array[],
  sourceSampleRate: number,
  options: AudioCleanOptions = {}
): {
  samples24k: Float32Array;
  originalDurationSec: number;
  cleanedDurationSec: number;
  inputPeak: number;
  acousticMetrics: VoiceAcousticMetrics;
} {
  const autoClean = options.autoClean !== false;
  const mono = downmixChannelsSafely(channels);
  const rawDuration = sourceSampleRate > 0 ? mono.length / sourceSampleRate : 0;

  if (!Number.isFinite(rawDuration) || rawDuration < 1.2) {
    throw new Error(
      'Audio clip is too short (under 1.2 seconds). Please record or upload at least 2 seconds of speech.'
    );
  }

  const maxSourceSamples = Math.min(mono.length, Math.ceil(45 * sourceSampleRate));
  const capped = mono.subarray(0, maxSourceSamples);
  const originalDurationSec = capped.length / sourceSampleRate;

  const targetSampleRate = 24000;
  const dehummed = removeDcAndSubsonicHum(capped, sourceSampleRate);
  let working = resampleToTargetRate(dehummed, sourceSampleRate, targetSampleRate);

  if (autoClean) {
    working = applyLowPassHissFilter(working, targetSampleRate, 10000);
    working = applyAdaptiveNoiseGate(working, targetSampleRate);
    working = trimSilenceAndTightenPauses(working, targetSampleRate);
  }

  const { normalized, peak } = normalizeSpeechLevel(working);

  if (peak < 0.0005) {
    throw new Error(
      'Microphone captured silence or dead input. Check that the right microphone is selected, unmuted, and allowed in your browser.'
    );
  }

  const cleanedDurationSec = normalized.length / targetSampleRate;
  const acousticMetrics = analyzeVoiceAcoustics(
    normalized,
    targetSampleRate,
    originalDurationSec,
    cleanedDurationSec,
    autoClean
  );

  return {
    samples24k: normalized,
    originalDurationSec,
    cleanedDurationSec,
    inputPeak: peak,
    acousticMetrics,
  };
}

/**
 * Cleans, downmixes, filters rumble/hiss, trims dead silence, normalizes volume,
 * extracts pitch/pace/energy metrics, and encodes to 24kHz mono 16-bit RIFF WAV.
 */
export function encodePcmChannelsTo24kMonoWav(
  channels: Float32Array[],
  sourceSampleRate: number,
  options: AudioCleanOptions = {}
): PreparedWavSampleResult {
  const prepared = prepareSpeechSamples24k(channels, sourceSampleRate, options);
  const { samples24k, cleanedDurationSec, originalDurationSec, inputPeak, acousticMetrics } =
    prepared;

  const pcmBytes = new Uint8Array(samples24k.length * 2);
  const pcmView = new DataView(pcmBytes.buffer);
  for (let i = 0; i < samples24k.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples24k[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    pcmView.setInt16(i * 2, int16, true);
  }

  const wavBytes = wrapRawPcmAsWav(pcmBytes, 24000, 1, 16);
  const wavArrayBuffer = new ArrayBuffer(wavBytes.byteLength);
  new Uint8Array(wavArrayBuffer).set(wavBytes);
  const wavBlob = new Blob([wavArrayBuffer], { type: 'audio/wav' });
  const wavUrl = URL.createObjectURL(wavBlob);
  const base64 = uint8ToBase64(wavBytes);

  return {
    wavBlob,
    wavUrl,
    base64,
    durationSec: cleanedDurationSec,
    originalDurationSec,
    inputPeak,
    acousticMetrics,
  };
}

/**
 * Decodes any browser-supported audio file and converts it cleanly
 * to 24kHz, mono, 16-bit signed little-endian RIFF WAV with optional noise cleanup & trimming.
 */
export async function convertAudioBlobTo24kMonoWav(
  inputBlob: Blob,
  options: AudioCleanOptions = {}
): Promise<PreparedWavSampleResult> {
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

  return encodePcmChannelsTo24kMonoWav(channels, decoded.sampleRate, options);
}
