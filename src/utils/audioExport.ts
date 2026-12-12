import { Mp3Encoder } from '@breezystack/lamejs';
import type { LanguageId } from '../types/tts';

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
export function base64ToWavAudio(base64Audio: string): {
  wavBlob: Blob;
  wavBuffer: ArrayBuffer;
} {
  const binary = atob(base64Audio);
  const rawBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    rawBytes[i] = binary.charCodeAt(i);
  }

  const finalBytes = hasRiffWavHeader(rawBytes)
    ? rawBytes
    : wrapRawPcmAsWav(rawBytes, 24000, 1, 16);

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
        dataSize = Math.min(chunkSize, wavBuffer.byteLength - bodyStart);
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
 * Encodes a WAV Blob into a standard MP3 Blob using pure-JS @breezystack/lamejs.
 */
export async function encodeWavBlobToMp3(wavBlob: Blob, kbps = 128): Promise<Blob> {
  const wavBuffer = await wavBlob.arrayBuffer();
  const { sampleRate, numChannels, pcmSamples } = parseWavBuffer(wavBuffer);

  const channels = numChannels === 2 ? 2 : 1;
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
  ext: 'mp3' | 'wav'
): string {
  const padded = String(takeNumber).padStart(2, '0');
  return `voiceover-take-${padded}-${language}.${ext}`;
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

/**
 * Decodes any browser-supported audio file or microphone recording and resamples
 * it to 24kHz, mono, 16-bit signed little-endian RIFF WAV for Gemini Voice Cloning.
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

  if (!Number.isFinite(decoded.duration) || decoded.duration < 1.2) {
    throw new Error(
      'Audio clip is too short (under 1.2 seconds). Please provide a clearer voice sample.'
    );
  }

  const targetSampleRate = 24000;
  // Cap at 45 seconds to keep upload fast and well within API limits
  const cappedDuration = Math.min(decoded.duration, 45);
  const frameCount = Math.max(1, Math.ceil(cappedDuration * targetSampleRate));
  const offline = new OfflineAudioContext(1, frameCount, targetSampleRate);

  // Downmix multi-channel source cleanly into mono buffer
  const sourceLength = Math.min(
    decoded.length,
    Math.ceil(cappedDuration * decoded.sampleRate)
  );
  const monoBuffer = offline.createBuffer(1, sourceLength, decoded.sampleRate);
  const monoData = monoBuffer.getChannelData(0);

  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const channelData = decoded.getChannelData(ch);
    const scale = 1 / decoded.numberOfChannels;
    for (let i = 0; i < sourceLength; i++) {
      monoData[i] += channelData[i] * scale;
    }
  }

  const sourceNode = offline.createBufferSource();
  sourceNode.buffer = monoBuffer;
  sourceNode.connect(offline.destination);
  sourceNode.start(0);

  const resampled = await offline.startRendering();
  const floatSamples = resampled.getChannelData(0);

  const pcmBytes = new Uint8Array(floatSamples.length * 2);
  const pcmView = new DataView(pcmBytes.buffer);
  for (let i = 0; i < floatSamples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, floatSamples[i]));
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
  };
}
