import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  buildSrtCuesFromAudio,
  serializeSrt,
  stripInlineEmotionTags,
} from '../src/utils/srtGenerator';
import type { LanguageId, SrtCue, SrtSettings, VoiceMode } from '../src/types/tts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CRAZYVOICE_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(CRAZYVOICE_ROOT, '..');

// Load .env from CrazyVoiceBN-EN/.env and workspace root .env if present
for (const envPath of [
  path.join(CRAZYVOICE_ROOT, '.env'),
  path.join(WORKSPACE_ROOT, '.env'),
]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

const ALLOWED_VOICES = new Set([
  'Puck',
  'Fenrir',
  'Charon',
  'Orus',
  'Achird',
  'Algenib',
  'Algieba',
  'Alnilam',
  'Enceladus',
  'Iapetus',
  'Rasalgethi',
  'Sadachbia',
  'Sadaltager',
  'Schedar',
  'Umbriel',
  'Zubenelgenubi',
  'Kore',
  'Zephyr',
  'Aoede',
  'Leda',
  'Sulafat',
  'Vindemiatrix',
  'Achernar',
  'Autonoe',
  'Callirrhoe',
  'Despina',
  'Erinome',
  'Gacrux',
  'Laomedeia',
  'Pulcherrima',
]);

interface BanglaPersonaSpec {
  baseVoiceName: string;
  personaDirection: string;
}

const BANGLA_VOICE_MODELS: Record<string, BanglaPersonaSpec> = {
  'bn-nabanita': {
    baseVoiceName: 'Sulafat',
    personaDirection:
      'Voice persona: Nabanita, a natural, warm, articulate Bangladeshi female speaker with authentic standard Dhaka (bn-BD) Bengali pronunciation, crystal-clear vowels, and graceful studio presence.',
  },
  'bn-pradeep': {
    baseVoiceName: 'Iapetus',
    personaDirection:
      'Voice persona: Pradeep, a confident, authoritative Bangladeshi male narrator with standard Dhaka (bn-BD) Bengali diction, balanced cadence, and crisp documentary clarity.',
  },
  'bn-tanishaa': {
    baseVoiceName: 'Erinome',
    personaDirection:
      'Voice persona: Tanishaa, a bright, sweet, expressive Kolkata Bengali female speaker with natural West Bengal (bn-IN) intonation, crisp articulation, and lively charm.',
  },
  'bn-bashkar': {
    baseVoiceName: 'Rasalgethi',
    personaDirection:
      'Voice persona: Bashkar, an informative, resonant Kolkata Bengali male narrator with crisp West Bengal (bn-IN) pronunciation, authoritative poise, and broadcast-grade projection.',
  },
  'bn-mithila': {
    baseVoiceName: 'Laomedeia',
    personaDirection:
      'Voice persona: Mithila, an upbeat, youthful Bangladeshi female creator with energetic Dhaka (bn-BD) Bengali delivery, bright pitch, and snappy social-reel pacing.',
  },
  'bn-ayan': {
    baseVoiceName: 'Sadachbia',
    personaDirection:
      'Voice persona: Ayan, a lively, fast-paced Bangladeshi male tech host with modern Dhaka (bn-BD) Bengali pronunciation and sharp emphasis on specs and key facts.',
  },
  'bn-katha': {
    baseVoiceName: 'Vindemiatrix',
    personaDirection:
      'Voice persona: Katha, a gentle, poetic Bengali female storyteller with smooth emotional nuance, warm breath control, and literary Bengali diction.',
  },
  'bn-rudra': {
    baseVoiceName: 'Algieba',
    personaDirection:
      'Voice persona: Rudra, a deep, smooth, captivating Bengali male narrator with rich baritone warmth and dramatic storytelling cadence.',
  },
};

const VOICE_MATCHING_CATALOG = [
  'Male: Puck (Bright & Upbeat), Fenrir (Excitable & Punchy), Charon (Deep & Informative), Orus (Firm & Confident), Iapetus (Clear & Steady), Sadachbia (Lively & Energetic), Rasalgethi (Informative Pro), Algieba (Smooth & Resonant Baritone), Algenib (Gravelly & Textured), Achird (Friendly & Soft), Sadaltager (Knowledgeable), Schedar (Even & Balanced), Umbriel (Easy-going), Alnilam (Firm & Direct), Enceladus (Breathy & Intimate), Zubenelgenubi (Relaxed & Casual)',
  'Female: Kore (Firm & Crystal-Clear), Zephyr (Bright & Expressive), Aoede (Warm & Breezy), Leda (Vibrant & Youthful), Sulafat (Warm & Natural), Vindemiatrix (Gentle & Poetic), Erinome (Crisp & Articulate), Laomedeia (Upbeat & Energetic), Achernar (Soft & High-Pitched), Autonoe (Bright & Polished), Callirrhoe (Easy-going & Calm), Despina (Smooth & Silky), Gacrux (Mature & Grounded), Pulcherrima (Forward & Confident)',
].join('\n');

const LANGUAGE_GUIDANCE: Record<string, string> = {
  bn: 'Speak natural, fluent, crystal-clear standard Bengali (Bangla) with crisp articulation of every Bengali word, consonant, and English loanword, maintaining modern broadcast-quality clarity.',
  en: 'Speak crystal-clear, fluent, natural modern English with crisp diction on place names, dates, and numbers, confident rhythm, and zero mumbling.',
};

const TONE_INSTRUCTIONS: Record<string, string> = {
  documentary:
    'Authoritative, captivating geopolitical and world-history documentary narrator tone (~150 words per minute). Crisp enunciation of countries, cities, dates, and numbers, vivid narrative gravity at turning points, natural one-breath phrasing, and zero artificial hype.',
  storytelling:
    'Warm, deeply expressive storytelling tone with dramatic pacing, natural emotional rise and fall, vivid intonation, and clear theatrical articulation.',
  auto:
    'Read each sentence naturally and dynamically shift vocal emotion, pitch contour, pacing, and emphasis to match the exact meaning and feeling of every moment.',
  viral:
    'Deliver with crystal-clear pronunciation, very high energy, enthusiastic excitement, a slightly high-pitched upbeat tone, crisp fast-moving pacing, and strong vocal emphasis on hook words and key reveals.',
  tech:
    'Fast, sharp, engaging tech and fact reels narrator tone. Punchy emphasis on numbers, specs, and surprising facts, with crisp micro-pauses before punchlines and tight modern pacing.',
};

const EMOTION_GUIDANCE: Record<string, string> = {
  excited:
    'Vocal emotion: excited and high-energy. Bright, enthusiastic delivery with strong upward pitch energy on key words.',
  warm:
    'Vocal emotion: warm, friendly, and genuine. Inviting, heartfelt storytelling cadence.',
  curious:
    'Vocal emotion: curious and intrigued. Leaning-in inquisitive delivery with expressive upward inflection on discoveries.',
  surprised:
    'Vocal emotion: genuinely surprised and amazed. Lifted pitch and expressive awe.',
  suspense:
    'Vocal emotion: suspenseful and mysterious. Slightly lower tension, deliberate dramatic pacing, and anticipation before reveals.',
  serious:
    'Vocal emotion: serious and authoritative. Firm, grounded chest voice, crisp articulation, and decisive documentary gravity.',
  authoritative:
    'Vocal emotion: commanding and authoritative. Confident, resonant broadcast presence.',
  sad:
    'Vocal emotion: empathetic and poignant. Softer, unhurried emotional pacing and solemn sincerity.',
  angry:
    'Vocal emotion: intense and urgent. Sharp conviction, crisp consonants, and urgent forward drive.',
  urgent:
    'Vocal emotion: urgent and pressing. Sharp, high-stakes delivery that commands attention.',
  playful:
    'Vocal emotion: playful and witty. Light delivery with nimble inflection.',
  calm:
    'Vocal emotion: calm and measured. Smooth breath control, steady rhythm, and grounded clarity.',
  dramatic:
    'Vocal emotion: dramatic turning-point reveal. Bold dynamic contrast and impactful narrative weight.',
  whisper:
    'Vocal delivery: hushed intimate whisper with delicate articulation.',
  pause:
    'Vocal timing: insert a clear natural dramatic pause before continuing smoothly.',
  sigh:
    'Vocal expression: deliver with a subtle audible sigh.',
  laugh:
    'Vocal expression: deliver with light chuckling warmth.',
  chuckle:
    'Vocal expression: deliver with a subtle warm chuckle.',
  gasp:
    'Vocal expression: deliver with a sharp surprised intake of breath.',
  breath:
    'Vocal pacing: take a natural audible breath pause before speaking clearly.',
};

const INLINE_AUDIO_TAG_REGEX = /\[([a-zA-Z][a-zA-Z0-9\s_-]{0,36})\]/g;

interface CliOptions {
  scriptPath: string;
  outWav: string;
  outSrt: string;
  outCleanScript: string;
  outMeta: string;
  language: LanguageId;
  voice: string;
  voice2: string;
  voiceMode: VoiceMode;
  tone: string;
  customTone: string;
  pitch: number;
  stability: number;
  autoTag: boolean;
  cloneSample: string;
  wordsPerLine: number;
  maxTakeChars: number;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    scriptPath: '',
    outWav: '',
    outSrt: '',
    outCleanScript: '',
    outMeta: '',
    language: 'en',
    voice: 'Iapetus',
    voice2: 'Charon',
    voiceMode: 'single',
    tone: 'documentary',
    customTone: '',
    pitch: 0,
    stability: 68,
    autoTag: false,
    cloneSample: '',
    wordsPerLine: 10,
    maxTakeChars: 3800,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i] ?? '';
    switch (arg) {
      case '--script':
        opts.scriptPath = next();
        break;
      case '--out-wav':
        opts.outWav = next();
        break;
      case '--out-srt':
        opts.outSrt = next();
        break;
      case '--out-clean-script':
        opts.outCleanScript = next();
        break;
      case '--out-meta':
        opts.outMeta = next();
        break;
      case '--lang': {
        const v = next().toLowerCase();
        opts.language = v === 'bn' ? 'bn' : 'en';
        break;
      }
      case '--voice':
        opts.voice = next();
        break;
      case '--voice2':
        opts.voice2 = next();
        break;
      case '--mode':
        opts.voiceMode = next() === 'dual' ? 'dual' : 'single';
        break;
      case '--tone':
        opts.tone = next();
        break;
      case '--custom-tone':
        opts.customTone = next();
        break;
      case '--pitch':
        opts.pitch = Math.max(-10, Math.min(10, Math.round(Number(next()) || 0)));
        break;
      case '--stability':
        opts.stability = Math.max(0, Math.min(100, Math.round(Number(next()) || 68)));
        break;
      case '--auto-tag':
        opts.autoTag = true;
        break;
      case '--clone-sample':
        opts.cloneSample = next();
        break;
      case '--words-per-line':
        opts.wordsPerLine = Math.max(4, Math.min(24, Math.round(Number(next()) || 10)));
        break;
      case '--max-take-chars':
        opts.maxTakeChars = Math.max(1000, Math.min(5800, Math.round(Number(next()) || 3800)));
        break;
      default:
        break;
    }
  }

  if (!opts.scriptPath || !opts.outWav) {
    throw new Error(
      'Usage: tsx cli/geostory-tts.ts --script <script.txt> --out-wav <out.wav> [--out-srt <out.srt>] [--voice Iapetus] [--tone documentary]'
    );
  }
  return opts;
}

function getApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not set. Add GEMINI_API_KEY to CrazyVoiceBN-EN/.env or your environment.'
    );
  }
  return key;
}

function createClients(apiKey: string) {
  const standard = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const beta = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return { standard, beta };
}

function resolveVoice(rawVoice: string, fallback = 'Iapetus'): {
  apiVoiceId: string;
  personaDirection?: string;
} {
  const trimmed = (rawVoice || '').trim();
  if (BANGLA_VOICE_MODELS[trimmed]) {
    return {
      apiVoiceId: BANGLA_VOICE_MODELS[trimmed].baseVoiceName,
      personaDirection: BANGLA_VOICE_MODELS[trimmed].personaDirection,
    };
  }
  if (ALLOWED_VOICES.has(trimmed)) {
    return { apiVoiceId: trimmed };
  }
  // Case-insensitive match against ALLOWED_VOICES
  for (const v of ALLOWED_VOICES) {
    if (v.toLowerCase() === trimmed.toLowerCase()) {
      return { apiVoiceId: v };
    }
  }
  return { apiVoiceId: fallback };
}

function buildVoiceParameterDirection(pitch: number, stability: number): string {
  const parts: string[] = [];
  if (pitch !== 0) {
    const signed = pitch > 0 ? `+${pitch}` : `${pitch}`;
    if (pitch <= -4) {
      parts.push(`Lower vocal pitch moderately (${signed}/10) into a rich, grounded register.`);
    } else if (pitch < 0) {
      parts.push(`Slightly lower vocal pitch (${signed}/10, warmer and deeper).`);
    } else if (pitch <= 4) {
      parts.push(`Slightly lift vocal pitch (${signed}/10, brighter and crisper).`);
    } else {
      parts.push(`Raise vocal pitch (${signed}/10) into a bright, energetic upper register.`);
    }
  }
  if (stability >= 80) {
    parts.push(`Maintain high vocal stability (${stability}% consistency) with steady, controlled documentary cadence.`);
  } else if (stability <= 45) {
    parts.push(`Use dynamic vocal expressiveness (${stability}% stability) with vivid narrative contrast.`);
  }
  return parts.join(' ');
}

function composeStyleInstruction(
  language: string,
  tone: string,
  customTone: string,
  personaDirection?: string,
  pitch = 0,
  stability = 68
): string {
  const langGuide = LANGUAGE_GUIDANCE[language] ?? LANGUAGE_GUIDANCE.en;
  const prefix = personaDirection ? `${personaDirection} ` : '';
  const paramGuide = buildVoiceParameterDirection(pitch, stability);
  const suffix = paramGuide ? ` ${paramGuide}` : '';
  if (tone === 'custom' && customTone.trim()) {
    return `${prefix}${langGuide} Vocal direction: ${customTone.trim()}${suffix}`;
  }
  const presetGuide = TONE_INSTRUCTIONS[tone] ?? TONE_INSTRUCTIONS.documentary;
  return `${prefix}${langGuide} ${presetGuide}${suffix}`;
}

function classifyAudioTag(rawTag: string): {
  burst: '' | '<laugh>' | '<gasp>' | '<breath>';
  styleHint: string;
} {
  const normalized = rawTag.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!normalized) return { burst: '', styleHint: '' };
  if (normalized.includes('laugh') || normalized === 'chuckle') {
    return { burst: '<laugh>', styleHint: EMOTION_GUIDANCE.laugh };
  }
  if (normalized.includes('gasp')) {
    return { burst: '<gasp>', styleHint: EMOTION_GUIDANCE.gasp };
  }
  if (
    normalized === 'breath' ||
    normalized.includes('pause') ||
    normalized.includes('sigh')
  ) {
    return {
      burst: '<breath>',
      styleHint: normalized.includes('pause') ? EMOTION_GUIDANCE.pause : EMOTION_GUIDANCE.breath,
    };
  }
  if (EMOTION_GUIDANCE[normalized]) {
    return { burst: '', styleHint: EMOTION_GUIDANCE[normalized] };
  }
  for (const [k, guide] of Object.entries(EMOTION_GUIDANCE)) {
    if (normalized.includes(k)) return { burst: '', styleHint: guide };
  }
  return {
    burst: '',
    styleHint: `Vocal emotion: ${normalized}. Express naturally without speaking the tag word aloud.`,
  };
}

interface TaggedSegment {
  text: string;
  tags: string[];
}

function splitTextByInlineTags(rawText: string): TaggedSegment[] {
  const regex = new RegExp(INLINE_AUDIO_TAG_REGEX.source, 'g');
  const segments: TaggedSegment[] = [];
  let pendingTags: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawText)) !== null) {
    const chunk = rawText.slice(lastIndex, match.index).replace(/\s+/g, ' ').trim();
    if (chunk) {
      segments.push({ text: chunk, tags: [...pendingTags] });
      pendingTags = [];
    }
    const tagName = (match[1] ?? '').trim();
    if (tagName) pendingTags.push(tagName);
    lastIndex = regex.lastIndex;
  }

  const tail = rawText.slice(lastIndex).replace(/\s+/g, ' ').trim();
  if (tail) {
    segments.push({ text: tail, tags: [...pendingTags] });
  }
  return segments;
}

function buildMetadataParts(
  rawText: string,
  language: string,
  baseStyle: string,
  personaDirection?: string,
  pitch = 0,
  stability = 68
): Array<{ text: string; speechMetadata: { style: string } }> {
  const hasTags = new RegExp(INLINE_AUDIO_TAG_REGEX.source).test(rawText);
  if (!hasTags) {
    return [{ text: rawText.trim(), speechMetadata: { style: baseStyle } }];
  }
  const segments = splitTextByInlineTags(rawText);
  const langGuide = LANGUAGE_GUIDANCE[language] ?? LANGUAGE_GUIDANCE.en;
  const prefix = personaDirection ? `${personaDirection} ` : '';
  const paramSuffix = buildVoiceParameterDirection(pitch, stability);
  const parts: Array<{ text: string; speechMetadata: { style: string } }> = [];

  for (const seg of segments) {
    const bursts: string[] = [];
    const hints: string[] = [];
    for (const t of seg.tags) {
      const info = classifyAudioTag(t);
      if (info.burst && !bursts.includes(info.burst)) bursts.push(info.burst);
      if (info.styleHint && !hints.includes(info.styleHint)) hints.push(info.styleHint);
    }
    const core = seg.text.trim();
    if (!core) continue;
    const textWithBursts = bursts.length > 0 ? `${bursts.join(' ')} ${core}` : core;
    const style =
      hints.length > 0
        ? `${prefix}${langGuide} ${hints.join(' ')} Never speak tag names aloud.${paramSuffix ? ' ' + paramSuffix : ''}`
        : baseStyle;
    parts.push({ text: textWithBursts, speechMetadata: { style } });
  }
  return parts;
}

async function analyzeFreeVoiceClone(
  standardClient: GoogleGenAI,
  samplePath: string,
  language: LanguageId
): Promise<{ baseVoiceName: string; personaDirection: string }> {
  const audioBytes = fs.readFileSync(samplePath);
  const base64 = audioBytes.toString('base64');
  const candidateModels = ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'];

  let lastErr: unknown;
  for (const model of candidateModels) {
    try {
      const resp = await standardClient.models.generateContent({
        model,
        contents: {
          parts: [
            { inlineData: { mimeType: 'audio/wav', data: base64 } },
            {
              text: `Analyze this speaker's voice carefully so we can recreate a close vocal match using Gemini TTS.
Target language: ${language === 'bn' ? 'Bengali (Bangla)' : 'English'}.
Choose the SINGLE closest matching base voice from:
${VOICE_MATCHING_CATALOG}
Return JSON with matchedBaseVoice, gender, and personaDirection (under 420 chars).`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              matchedBaseVoice: { type: Type.STRING },
              gender: { type: Type.STRING },
              personaDirection: { type: Type.STRING },
            },
          },
        },
      });
      const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
        matchedBaseVoice?: string;
        gender?: string;
        personaDirection?: string;
      };
      const candidate = (parsed.matchedBaseVoice ?? '').trim();
      const isFemale = (parsed.gender ?? '').toLowerCase().includes('female');
      const baseVoiceName = ALLOWED_VOICES.has(candidate)
        ? candidate
        : isFemale
          ? 'Sulafat'
          : 'Iapetus';
      const personaDirection = (parsed.personaDirection ?? '').trim().slice(0, 480);
      return { baseVoiceName, personaDirection };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Voice sample analysis failed');
}

async function autoTagScriptWithAI(
  standardClient: GoogleGenAI,
  cleanScript: string,
  language: LanguageId
): Promise<string> {
  const candidateModels = ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const model of candidateModels) {
    try {
      const resp = await standardClient.models.generateContent({
        model,
        contents: `You are a documentary voiceover director. Insert natural inline emotion tags in square brackets ([serious], [dramatic], [suspense], [curious], [warm], [urgent], [calm], [pause], [breath]) at key sentence turns in this ${
          language === 'bn' ? 'Bangla' : 'English'
        } documentary script.
STRICT RULES:
1. Keep 100% of the exact original spoken words unchanged. Never add, delete, or rewrite any word.
2. Aim for 1 tag every 1-2 sentences where the narrative mood shifts.
3. Return JSON: { "taggedScript": "..." }

SCRIPT:
${cleanScript}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: { taggedScript: { type: Type.STRING } },
            required: ['taggedScript'],
          },
        },
      });
      const parsed = JSON.parse((resp.text ?? '{}').trim()) as { taggedScript?: string };
      const candidate = (parsed.taggedScript ?? '').trim();
      const strippedOrig = stripInlineEmotionTags(cleanScript).replace(/\s+/g, ' ').trim();
      const strippedCand = stripInlineEmotionTags(candidate).replace(/\s+/g, ' ').trim();
      if (
        candidate &&
        strippedCand.length >= strippedOrig.length * 0.92 &&
        strippedCand.length <= strippedOrig.length * 1.08
      ) {
        return candidate;
      }
    } catch {
      // Fall through to next model
    }
  }
  return cleanScript;
}

/**
 * Splits a long script into natural paragraph/sentence takes under maxTakeChars
 * so 10-20 minute GeoStory documentaries synthesize cleanly without hitting the 6,000-char single-take cap.
 */
function splitScriptIntoTakes(script: string, maxChars: number): string[] {
  const trimmed = script.trim();
  if (trimmed.length <= maxChars) return [trimmed];

  const paragraphs = trimmed
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const units: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      units.push(para);
    } else {
      const sentences = para.split(/(?<=[.!?।])\s+/).filter(Boolean);
      units.push(...sentences);
    }
  }

  const takes: string[] = [];
  let current = '';
  for (const u of units) {
    if (!current) {
      current = u;
    } else if (current.length + 1 + u.length <= maxChars) {
      current = `${current}\n\n${u}`;
    } else {
      takes.push(current);
      current = u;
    }
  }
  if (current) takes.push(current);
  return takes;
}

interface DecodedPcm {
  pcmSamples: Int16Array;
  sampleRate: number;
}

function hasRiffHeader(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  );
}

function decodeAudioBase64ToMonoPcm(base64Audio: string, mimeType = ''): DecodedPcm {
  const buf = Buffer.from(base64Audio, 'base64');
  if (!hasRiffHeader(buf)) {
    // Raw 16-bit little-endian PCM (Gemini 2.5 preview TTS returns audio/L16;rate=24000)
    const rateMatch = mimeType.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    const sampleCount = Math.floor(buf.length / 2);
    const pcmSamples = new Int16Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      pcmSamples[i] = buf.readInt16LE(i * 2);
    }
    return { pcmSamples, sampleRate };
  }

  // Parse RIFF WAV chunks (Gemini 3.8 TTS returns full RIFF WAV)
  let sampleRate = 24000;
  let numChannels = 1;
  let dataOffset = 44;
  let dataSize = Math.max(0, buf.length - 44);
  let offset = 12;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ' && bodyStart + 16 <= buf.length) {
      numChannels = buf.readUInt16LE(bodyStart + 2) || 1;
      sampleRate = buf.readUInt32LE(bodyStart + 4) || 24000;
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, buf.length - bodyStart);
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  const totalSamples = Math.floor(dataSize / 2);
  if (numChannels <= 1) {
    const pcmSamples = new Int16Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      pcmSamples[i] = buf.readInt16LE(dataOffset + i * 2);
    }
    return { pcmSamples, sampleRate };
  }

  // Downmix stereo/multi-channel to mono
  const frames = Math.floor(totalSamples / numChannels);
  const mono = new Int16Array(frames);
  for (let f = 0; f < frames; f++) {
    let acc = 0;
    for (let c = 0; c < numChannels; c++) {
      acc += buf.readInt16LE(dataOffset + (f * numChannels + c) * 2);
    }
    mono[f] = Math.max(-32768, Math.min(32767, Math.round(acc / numChannels)));
  }
  return { pcmSamples: mono, sampleRate };
}

function writeMonoWavFile(filePath: string, pcmSamples: Int16Array, sampleRate: number): void {
  const dataByteLen = pcmSamples.length * 2;
  const wav = Buffer.alloc(44 + dataByteLen);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataByteLen, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataByteLen, 40);
  for (let i = 0; i < pcmSamples.length; i++) {
    wav.writeInt16LE(pcmSamples[i], 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, wav);
}

async function synthesizeSingleTake(
  betaClient: GoogleGenAI,
  takeText: string,
  opts: CliOptions,
  voiceId: string,
  styleInstruction: string,
  personaDirection?: string
): Promise<{ decoded: DecodedPcm; modelUsed: string }> {
  const hasTags = new RegExp(INLINE_AUDIO_TAG_REGEX.source).test(takeText);
  const cleanSpoken = stripInlineEmotionTags(takeText);

  // Strategy 1: CrazyVoiceBN-EN flagship Gemini 3.8 TTS with speechMetadata
  const primary38Models = hasTags
    ? ['gemini-3.8-flash-tts']
    : ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

  const metadataParts = buildMetadataParts(
    takeText,
    opts.language,
    styleInstruction,
    personaDirection,
    opts.pitch,
    opts.stability
  );

  let lastError: unknown;

  for (const model of primary38Models) {
    try {
      const response = await betaClient.models.generateContent({
        model,
        contents: [{ role: 'user', parts: metadataParts as unknown as Array<{ text: string }> }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceId } },
          },
        },
      });
      const part = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (part?.inlineData?.data) {
        return {
          decoded: decodeAudioBase64ToMonoPcm(
            part.inlineData.data,
            part.inlineData.mimeType || ''
          ),
          modelUsed: model,
        };
      }
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      if (msg.includes('api_key_invalid') || msg.includes('401') || msg.includes('403')) {
        throw err;
      }
    }
  }

  // Strategy 2: Public Google AI Studio Gemini 2.5 TTS models (standard text prompt without internal speechMetadata field)
  const publicTtsModels = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
  const directorPrompt = `Audio Profile & Direction: ${styleInstruction}\n\nRead the following transcript aloud verbatim with natural documentary pacing (do not add or omit any words):\n${cleanSpoken}`;

  for (const model of publicTtsModels) {
    try {
      const response = await betaClient.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: directorPrompt }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceId } },
          },
        },
      });
      const part = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (part?.inlineData?.data) {
        return {
          decoded: decodeAudioBase64ToMonoPcm(
            part.inlineData.data,
            part.inlineData.mimeType || ''
          ),
          modelUsed: model,
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError ?? new Error('Gemini TTS returned no audio across candidate TTS models.');
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const apiKey = getApiKey();
  const { standard, beta } = createClients(apiKey);

  let rawScript = fs.readFileSync(opts.scriptPath, 'utf8').trim();
  if (!rawScript) {
    throw new Error(`Script file is empty: ${opts.scriptPath}`);
  }

  let resolved = resolveVoice(opts.voice, opts.language === 'bn' ? 'Iapetus' : 'Iapetus');
  if (opts.cloneSample && fs.existsSync(opts.cloneSample)) {
    const cloned = await analyzeFreeVoiceClone(standard, opts.cloneSample, opts.language);
    resolved = {
      apiVoiceId: cloned.baseVoiceName,
      personaDirection: cloned.personaDirection,
    };
  }

  const cleanScript = stripInlineEmotionTags(rawScript)
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  if (opts.autoTag && !new RegExp(INLINE_AUDIO_TAG_REGEX.source).test(rawScript)) {
    rawScript = await autoTagScriptWithAI(standard, cleanScript, opts.language);
  }

  const styleInstruction = composeStyleInstruction(
    opts.language,
    opts.tone,
    opts.customTone,
    resolved.personaDirection,
    opts.pitch,
    opts.stability
  );

  const takes = splitScriptIntoTakes(rawScript, opts.maxTakeChars);
  const srtSettings: SrtSettings = {
    enabled: true,
    wordsPerLine: opts.wordsPerLine,
    linesPerCue: 1,
    stripSpeakerLabels: true,
  };

  const pcmChunks: Int16Array[] = [];
  const allCues: SrtCue[] = [];
  let masterRate = 24000;
  let cumulativeSec = 0;
  let modelUsed = '';
  const interTakePauseSec = 0.32;

  for (let t = 0; t < takes.length; t++) {
    const takeText = takes[t];
    const { decoded, modelUsed: takeModel } = await synthesizeSingleTake(
      beta,
      takeText,
      opts,
      resolved.apiVoiceId,
      styleInstruction,
      resolved.personaDirection
    );
    modelUsed = takeModel;
    if (t === 0) {
      masterRate = decoded.sampleRate;
    }

    const takeDurationSec = decoded.pcmSamples.length / masterRate;
    const takeCues = buildSrtCuesFromAudio(
      takeText,
      'single',
      decoded.pcmSamples,
      masterRate,
      takeDurationSec,
      srtSettings
    );

    for (const cue of takeCues) {
      allCues.push({
        index: allCues.length + 1,
        startSec: Number((cumulativeSec + cue.startSec).toFixed(3)),
        endSec: Number((cumulativeSec + cue.endSec).toFixed(3)),
        lines: cue.lines,
      });
    }

    pcmChunks.push(decoded.pcmSamples);
    cumulativeSec += takeDurationSec;

    if (t < takes.length - 1) {
      const pauseSamples = new Int16Array(Math.round(masterRate * interTakePauseSec));
      pcmChunks.push(pauseSamples);
      cumulativeSec += pauseSamples.length / masterRate;
    }
  }

  const totalSamples = pcmChunks.reduce((acc, c) => acc + c.length, 0);
  const mergedPcm = new Int16Array(totalSamples);
  let cursor = 0;
  for (const chunk of pcmChunks) {
    mergedPcm.set(chunk, cursor);
    cursor += chunk.length;
  }

  writeMonoWavFile(opts.outWav, mergedPcm, masterRate);

  if (opts.outSrt) {
    fs.mkdirSync(path.dirname(path.resolve(opts.outSrt)), { recursive: true });
    fs.writeFileSync(opts.outSrt, serializeSrt(allCues), 'utf8');
  }

  if (opts.outCleanScript) {
    fs.mkdirSync(path.dirname(path.resolve(opts.outCleanScript)), { recursive: true });
    fs.writeFileSync(opts.outCleanScript, cleanScript + '\n', 'utf8');
  }

  const meta = {
    engine: 'crazyvoice-gemini',
    model: modelUsed,
    requestedVoice: opts.voice,
    resolvedBaseVoice: resolved.apiVoiceId,
    language: opts.language,
    tone: opts.tone,
    takesCount: takes.length,
    sampleRate: masterRate,
    durationSec: Number((totalSamples / masterRate).toFixed(3)),
    srtCueCount: allCues.length,
  };

  if (opts.outMeta) {
    fs.mkdirSync(path.dirname(path.resolve(opts.outMeta)), { recursive: true });
    fs.writeFileSync(opts.outMeta, JSON.stringify(meta, null, 2), 'utf8');
  }

  console.log(JSON.stringify(meta));
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[CrazyVoice GeoStory CLI Error] ${msg}`);
  process.exit(1);
});
