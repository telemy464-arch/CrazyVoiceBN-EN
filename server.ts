import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth, type DecodedIdToken } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const SERVER_BOOT_ID = `boot-${Date.now()}`;
if (!process.env.VOICEOVER_BOOT_ID) {
  process.env.VOICEOVER_BOOT_ID = SERVER_BOOT_ID;
}

const firebaseConfigRaw = fs.readFileSync(
  path.resolve(__dirname, 'firebase-applet-config.json'),
  'utf8'
);
const firebaseConfig = JSON.parse(firebaseConfigRaw) as { projectId?: string };
if (!firebaseConfig.projectId) {
  throw new Error('firebase-applet-config.json is missing projectId');
}

const adminApp =
  getApps().length > 0
    ? getApp()
    : initializeApp({
        projectId: firebaseConfig.projectId,
      });

interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
}

async function requireGoogleAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!idToken) {
    res.status(401).json({
      error: 'Google sign-in is required before generating voices. Please sign in with your Gmail account.',
    });
    return;
  }

  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
    if (!decoded.uid || decoded.email_verified !== true || !decoded.email) {
      res.status(401).json({
        error: 'A verified Gmail / Google account is required to use Voiceover Studio.',
      });
      return;
    }
    req.authUser = decoded;
    next();
  } catch (err) {
    console.warn(
      '[Auth Middleware] ID token verification failed:',
      err instanceof Error ? err.message : String(err)
    );
    res.status(401).json({
      error: 'Your Google sign-in session expired or is invalid. Please sign in again.',
    });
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
      'Voice persona: Nabanita (নবনীতা), a natural, warm, articulate Bangladeshi female speaker with authentic standard Dhaka (bn-BD) Bengali pronunciation, crystal-clear vowels, and graceful studio presence.',
  },
  'bn-pradeep': {
    baseVoiceName: 'Iapetus',
    personaDirection:
      'Voice persona: Pradeep (প্রদীপ), a confident, authoritative Bangladeshi male narrator with standard Dhaka (bn-BD) Bengali diction, balanced cadence, and crisp documentary clarity.',
  },
  'bn-tanishaa': {
    baseVoiceName: 'Erinome',
    personaDirection:
      'Voice persona: Tanishaa (তানিশা), a bright, sweet, expressive Kolkata Bengali female speaker with natural West Bengal (bn-IN) intonation, crisp articulation, and lively charm.',
  },
  'bn-bashkar': {
    baseVoiceName: 'Rasalgethi',
    personaDirection:
      'Voice persona: Bashkar (ভাস্কর), an informative, resonant Kolkata Bengali male narrator with crisp West Bengal (bn-IN) pronunciation, authoritative poise, and broadcast-grade projection.',
  },
  'bn-mithila': {
    baseVoiceName: 'Laomedeia',
    personaDirection:
      'Voice persona: Mithila (মিথিলা), an upbeat, youthful Bangladeshi female creator with energetic Dhaka (bn-BD) Bengali delivery, bright pitch, and snappy social-reel pacing.',
  },
  'bn-ayan': {
    baseVoiceName: 'Sadachbia',
    personaDirection:
      'Voice persona: Ayan (আয়ান), a lively, fast-paced Bangladeshi male tech host with modern Dhaka (bn-BD) Bengali pronunciation and sharp emphasis on specs and key facts.',
  },
  'bn-katha': {
    baseVoiceName: 'Vindemiatrix',
    personaDirection:
      'Voice persona: Katha (কথা), a gentle, poetic Bengali female storyteller with smooth emotional nuance, warm breath control, and literary Bengali diction.',
  },
  'bn-rudra': {
    baseVoiceName: 'Algieba',
    personaDirection:
      'Voice persona: Rudra (রুদ্র), a deep, smooth, captivating Bengali male narrator with rich baritone warmth and dramatic storytelling cadence.',
  },
};

const LANGUAGE_GUIDANCE: Record<string, string> = {
  bn: 'Speak natural, fluent, crystal-clear standard Bengali (Bangla) with crisp articulation of every Bengali word, consonant, and English loanword, maintaining modern broadcast-quality clarity.',
  en: 'Speak crystal-clear, fluent, energetic modern English with sharp diction, confident rhythm, and zero mumbling.',
};

const TONE_INSTRUCTIONS: Record<string, string> = {
  auto:
    'Read each sentence naturally and dynamically shift vocal emotion, pitch contour, pacing, and emphasis to match the exact meaning and feeling of every moment.',
  viral:
    'Deliver with crystal-clear pronunciation, very high energy, enthusiastic excitement, a slightly high-pitched upbeat tone, crisp fast-moving pacing, and strong vocal emphasis on hook words and key reveals so listeners stay completely hooked and cannot drop off.',
  tech:
    'Fast, sharp, engaging tech and fact reels narrator tone. Punchy emphasis on numbers, specs, and surprising facts, with crisp micro-pauses before punchlines and tight modern pacing.',
  storytelling:
    'Warm, deeply expressive storytelling tone with dramatic pacing, natural emotional rise and fall, vivid intonation, and clear theatrical articulation.',
};

const EMOTION_GUIDANCE: Record<string, string> = {
  excited:
    'Vocal emotion: excited and high-energy. Bright, enthusiastic, fast-moving delivery with strong upward pitch energy on key words.',
  happy:
    'Vocal emotion: happy and cheerful. Smiling, upbeat, joyful vocal tone with buoyant energy.',
  warm:
    'Vocal emotion: warm, friendly, and genuine. Conversational smile in the voice with inviting, heartfelt cadence.',
  friendly:
    'Vocal emotion: friendly and approachable. Light, relaxed, conversational warmth.',
  curious:
    'Vocal emotion: curious and intrigued. Leaning-in inquisitive delivery with expressive upward inflection on questions and discoveries.',
  surprised:
    'Vocal emotion: genuinely surprised and amazed. Quick intake of breath, lifted pitch, and wide-eyed expressive awe.',
  suspense:
    'Vocal emotion: suspenseful and mysterious. Slightly lower, hushed tension, deliberate dramatic pacing, and anticipation before reveals.',
  scared:
    'Vocal emotion: fearful and tense. Trembling urgency, tight breathy cadence, and nervous anticipation.',
  nervous:
    'Vocal emotion: nervous and hesitant. Slightly unsteady, rapid tentative phrasing with careful pauses.',
  serious:
    'Vocal emotion: serious and authoritative. Firm, grounded chest voice, crisp articulation, and decisive broadcast gravity.',
  authoritative:
    'Vocal emotion: commanding and authoritative. Confident, resonant, unshakable broadcast presence.',
  confident:
    'Vocal emotion: confident and assured. Crisp diction, steady assertive pacing, and strong conviction.',
  sad:
    'Vocal emotion: empathetic and poignant. Softer, tender volume, unhurried emotional pacing, and heartfelt sincerity.',
  crying:
    'Vocal emotion: deeply emotional and tearful. Fragile, breaking vocal warmth, soft trembling pauses, and raw vulnerability.',
  empathetic:
    'Vocal emotion: gentle and empathetic. Compassionate, comforting softness and sincere warmth.',
  angry:
    'Vocal emotion: angry and intense. Sharp, forceful conviction, crisp hard consonants, raised intensity, and urgent forward drive.',
  furious:
    'Vocal emotion: furious and outraged. Fierce, explosive emphasis, tight aggressive cadence, and intense vocal power.',
  urgent:
    'Vocal emotion: urgent and pressing. Fast, sharp, high-stakes delivery that demands immediate attention.',
  playful:
    'Vocal emotion: playful and witty. Light, smiling delivery with nimble pitch inflection and charming timing.',
  sarcastic:
    'Vocal emotion: dryly sarcastic and wry. Subtle deadpan inflection, raised ironic stress, and knowing wit.',
  whisper:
    'Vocal delivery: hushed intimate whisper. Soft, close-mic breathy voice with delicate articulation and zero shouting.',
  soft:
    'Vocal delivery: soft and gentle. Quiet, tender volume with smooth delicate phrasing.',
  shout:
    'Vocal delivery: bold projecting shout. Powerful high-volume projection and energetic vocal force.',
  calm:
    'Vocal emotion: calm and reassuring. Smooth breath control, steady soothing rhythm, and grounded clarity.',
  dramatic:
    'Vocal emotion: dramatic reveal. Theatrical emotional lift, bold dynamic contrast, and impactful climax delivery.',
  tired:
    'Vocal emotion: weary and exhausted. Heavy breathy sighing tone, slower drooping cadence, and low energy.',
  disgusted:
    'Vocal emotion: repulsed and disgusted. Sharp disdainful inflection and tight critical emphasis.',
  romantic:
    'Vocal emotion: warm, tender, and affectionate. Soft velvety tone with intimate, gentle pacing.',
  informative:
    'Vocal delivery: clear, articulate, engaging explainer style with crisp factual emphasis.',
  fast:
    'Vocal pacing: brisk, snappy, fast-paced delivery with tight transitions.',
  slow:
    'Vocal pacing: slow, deliberate, weighty delivery with spacious pauses.',
  thoughtful:
    'Vocal emotion: thoughtful and contemplative. Reflective, slightly wondering cadence.',
  hesitant:
    'Vocal emotion: hesitant and uncertain. Careful, pausing delivery.',
  pause:
    'Vocal timing: insert a clear natural dramatic pause before continuing smoothly.',
  sigh:
    'Vocal expression: deliver with a gentle, audible weary or emotional sigh.',
  laugh:
    'Vocal expression: deliver with bright amusement and light chuckling warmth.',
  chuckle:
    'Vocal expression: deliver with a subtle warm chuckle and smiling amusement.',
  gasp:
    'Vocal expression: deliver with a sharp surprised gasp and sudden startled energy.',
  breath:
    'Vocal pacing: take a natural audible breath pause before speaking clearly.',
};

const ALLOWED_EMOTIONS = new Set([
  'excited',
  'warm',
  'curious',
  'suspense',
  'serious',
  'sad',
  'angry',
  'playful',
  'calm',
  'dramatic',
]);
const ALLOWED_REACTIONS = new Set(['none', 'breath', 'laugh', 'gasp']);
const INLINE_AUDIO_TAG_REGEX = /\[([a-zA-Z][a-zA-Z0-9\s_-]{0,36})\]/g;

interface DialogueTurn {
  speaker: string;
  text: string;
}

interface CustomVoiceDesignSpec {
  baseVoiceName?: unknown;
  personaDirection?: unknown;
}

interface RawEmotionBeat {
  id?: unknown;
  speaker?: unknown;
  text?: unknown;
  emotion?: unknown;
  styleNote?: unknown;
  reaction?: unknown;
  reactionPosition?: unknown;
}

interface SanitizedEmotionBeat {
  id: string;
  speaker?: string;
  text: string;
  emotion: string;
  styleNote: string;
  reaction: 'none' | 'breath' | 'laugh' | 'gasp';
  reactionPosition: 'before' | 'after';
}

interface AnalyzeEmotionsRequestBody {
  script?: unknown;
  language?: unknown;
  voiceMode?: unknown;
  speaker1Label?: unknown;
  speaker2Label?: unknown;
}

interface TagScriptRequestBody {
  script?: unknown;
  language?: unknown;
  voiceMode?: unknown;
}

interface TtsRequestBody {
  script?: unknown;
  language?: unknown;
  tonePreset?: unknown;
  customTone?: unknown;
  voiceMode?: unknown;
  speaker1Voice?: unknown;
  speaker2Voice?: unknown;
  speaker1Label?: unknown;
  speaker2Label?: unknown;
  speaker1Design?: CustomVoiceDesignSpec;
  speaker2Design?: CustomVoiceDesignSpec;
  pitch?: unknown;
  stability?: unknown;
  emotionBeats?: unknown;
}

interface AcousticMetricsPayload {
  medianPitchHz?: unknown;
  pitchMinHz?: unknown;
  pitchMaxHz?: unknown;
  pitchRangeLabel?: unknown;
  paceLabel?: unknown;
  energyLabel?: unknown;
  pauseRatio?: unknown;
  speakingDensity?: unknown;
  originalDurationSec?: unknown;
  cleanedDurationSec?: unknown;
  noiseReduced?: unknown;
}

interface CloneVoiceRequestBody {
  name?: unknown;
  language?: unknown;
  mode?: unknown;
  sourceAudioBase64?: unknown;
  consentAudioBase64?: unknown;
  acousticMetrics?: AcousticMetricsPayload;
}

const VOICE_MATCHING_CATALOG = [
  'Male: Puck (Bright & Upbeat), Fenrir (Excitable & Punchy), Charon (Deep & Informative), Orus (Firm & Confident), Iapetus (Clear & Steady), Sadachbia (Lively & Energetic), Rasalgethi (Informative Pro), Algieba (Smooth & Resonant Baritone), Algenib (Gravelly & Textured), Achird (Friendly & Soft), Sadaltager (Knowledgeable), Schedar (Even & Balanced), Umbriel (Easy-going), Alnilam (Firm & Direct), Enceladus (Breathy & Intimate), Zubenelgenubi (Relaxed & Casual)',
  'Female: Kore (Firm & Crystal-Clear), Zephyr (Bright & Expressive), Aoede (Warm & Breezy), Leda (Vibrant & Youthful), Sulafat (Warm & Natural), Vindemiatrix (Gentle & Poetic), Erinome (Crisp & Articulate), Laomedeia (Upbeat & Energetic), Achernar (Soft & High-Pitched), Autonoe (Bright & Polished), Callirrhoe (Easy-going & Calm), Despina (Smooth & Silky), Gacrux (Mature & Grounded), Pulcherrima (Forward & Confident)',
].join('\n');

const DEMO_LIMIT_SECONDS = 120;
const DEMO_USAGE_DIR = path.resolve(__dirname, '.data');
const DEMO_USAGE_FILE = path.join(DEMO_USAGE_DIR, 'demo-usage.json');

const demoUsageMap = new Map<string, number>();
const demoLockMap = new Map<string, Promise<unknown>>();

function loadDemoUsageMap(): void {
  try {
    if (!fs.existsSync(DEMO_USAGE_FILE)) return;
    const raw = fs.readFileSync(DEMO_USAGE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [uid, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        demoUsageMap.set(uid, Math.min(DEMO_LIMIT_SECONDS * 2, Math.round(val * 10) / 10));
      }
    }
  } catch (err) {
    console.warn(
      '[Demo Store] Could not load persisted demo usage:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

function saveDemoUsageMap(): void {
  try {
    if (!fs.existsSync(DEMO_USAGE_DIR)) {
      fs.mkdirSync(DEMO_USAGE_DIR, { recursive: true });
    }
    const obj: Record<string, number> = {};
    for (const [uid, val] of demoUsageMap.entries()) {
      obj[uid] = Math.round(val * 10) / 10;
    }
    const tmpFile = `${DEMO_USAGE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmpFile, DEMO_USAGE_FILE);
  } catch (err) {
    console.warn(
      '[Demo Store] Could not persist demo usage:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

loadDemoUsageMap();

async function withDemoLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const previous = demoLockMap.get(uid) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentGate = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.then(() => currentGate);
  demoLockMap.set(uid, chained);

  await previous;
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (demoLockMap.get(uid) === chained) {
      demoLockMap.delete(uid);
    }
  }
}

function getDemoStatus(uid: string | undefined, hasCustomKey: boolean) {
  const usedRaw = uid ? (demoUsageMap.get(uid) ?? 0) : 0;
  const demoUsedSec = Math.max(0, Math.min(DEMO_LIMIT_SECONDS, Math.round(usedRaw * 10) / 10));
  const demoRemainingSec = Math.max(
    0,
    Math.round((DEMO_LIMIT_SECONDS - demoUsedSec) * 10) / 10
  );
  return {
    demoLimitSec: DEMO_LIMIT_SECONDS,
    demoUsedSec,
    demoRemainingSec,
    ownerDemoAvailable: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasCustomKey,
  };
}

function recordDemoUsageSeconds(uid: string, addedSeconds: number) {
  const prev = demoUsageMap.get(uid) ?? 0;
  const next = Math.min(DEMO_LIMIT_SECONDS, Math.round((prev + Math.max(0.5, addedSeconds)) * 10) / 10);
  demoUsageMap.set(uid, next);
  saveDemoUsageMap();
  return getDemoStatus(uid, false);
}

function estimateSpokenSeconds(rawScript: string): number {
  const clean = rawScript
    .replace(INLINE_AUDIO_TAG_REGEX, ' ')
    .replace(/<(?:breath|laugh|gasp|sigh|chuckle)>/gi, ' ')
    .replace(/^(?:speaker\s*[12]|s[12]|host|guest|co-host|বক্তা\s*[১২12])\s*[:\-–]\s*/gim, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).filter(Boolean).length;
  const chars = clean.length;
  return Math.max(2, Math.round(Math.max(words / 2.35, chars / 14)));
}

function measureAudioDurationSeconds(audioBase64: string, mimeType: string): number {
  try {
    const buf = Buffer.from(audioBase64, 'base64');
    if (
      buf.length >= 44 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WAVE'
    ) {
      let offset = 12;
      let byteRate = 48000; // default 24kHz mono 16-bit
      let dataBytes = 0;

      while (offset + 8 <= buf.length) {
        const chunkId = buf.toString('ascii', offset, offset + 4);
        const chunkSize = buf.readUInt32LE(offset + 4);
        const chunkDataStart = offset + 8;

        if (chunkId === 'fmt ' && chunkDataStart + 16 <= buf.length) {
          const channels = Math.max(1, buf.readUInt16LE(chunkDataStart + 2));
          const sampleRate = Math.max(8000, buf.readUInt32LE(chunkDataStart + 4));
          const bitsPerSample = Math.max(8, buf.readUInt16LE(chunkDataStart + 14));
          const headerByteRate = buf.readUInt32LE(chunkDataStart + 8);
          byteRate =
            headerByteRate > 0 ? headerByteRate : sampleRate * channels * (bitsPerSample / 8);
        } else if (chunkId === 'data') {
          dataBytes = Math.min(chunkSize, Math.max(0, buf.length - chunkDataStart));
          break;
        }

        offset = chunkDataStart + chunkSize + (chunkSize % 2);
      }

      if (dataBytes <= 0) {
        dataBytes = Math.max(0, buf.length - 44);
      }
      if (byteRate > 0 && dataBytes > 0) {
        return Math.max(0.5, Math.round((dataBytes / byteRate) * 10) / 10);
      }
    }

    const rateMatch = mimeType.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Math.max(8000, Number(rateMatch[1])) : 24000;
    const rawSec = buf.length / (sampleRate * 2);
    return Math.max(0.5, Math.round(rawSec * 10) / 10);
  } catch {
    return 5;
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(timeoutMessage));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function extractCustomApiKey(req?: Request): string | undefined {
  if (!req) return undefined;
  const raw = req.headers['x-custom-gemini-key'];
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (trimmed.length < 20 || trimmed.length > 256 || !/^[\x21-\x7E]+$/.test(trimmed)) {
    throw new Error(
      'Invalid Custom Gemini API key format. Click your profile name in the top bar to paste a valid Gemini API key.'
    );
  }
  return trimmed;
}

function ensureApiAccessOrRespond(
  req: AuthenticatedRequest,
  res: Response,
  actionLabel: string
): { customKey?: string; uid: string } | null {
  const uid = req.authUser?.uid || '';
  let customKey: string | undefined;
  try {
    customKey = extractCustomApiKey(req);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid Custom Gemini API key format.',
      code: 'API_KEY_INVALID',
      demoStatus: getDemoStatus(uid, false),
    });
    return null;
  }

  if (customKey) {
    return { customKey, uid };
  }

  const demoStatus = getDemoStatus(uid, false);
  if (!demoStatus.ownerDemoAvailable) {
    res.status(402).json({
      error: `Please add your own free Gemini API key in the top bar before using ${actionLabel}.`,
      code: 'API_KEY_REQUIRED',
      demoStatus,
    });
    return null;
  }

  if (demoStatus.demoRemainingSec <= 0) {
    res.status(402).json({
      error:
        'Your 2-minute (120s) free demo is complete! Add your own free Gemini API key in the top bar to generate unlimited voiceovers of any length.',
      code: 'API_KEY_REQUIRED',
      demoStatus,
    });
    return null;
  }

  return { customKey: undefined, uid };
}

const SERVER_GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || '';

const defaultStandardAi = SERVER_GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: SERVER_GEMINI_API_KEY,
      httpOptions: {
        timeout: 30000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Dedicated v1beta client for Gemini 3.8 TTS and Voices APIs (SDK 3.x defaults to v1).
const defaultAudioAi = SERVER_GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: SERVER_GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        timeout: 110000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function getStandardGenAIClient(req?: Request): GoogleGenAI {
  const customKey = extractCustomApiKey(req);
  if (customKey) {
    return new GoogleGenAI({
      apiKey: customKey,
      httpOptions: {
        timeout: 30000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  if (defaultStandardAi) {
    return defaultStandardAi;
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (!envKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Click your profile name in the top bar to add your Custom Gemini API key, or verify Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey: envKey,
    httpOptions: {
      timeout: 30000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGenAIClient(req?: Request): GoogleGenAI {
  const customKey = extractCustomApiKey(req);
  if (customKey) {
    return new GoogleGenAI({
      apiKey: customKey,
      apiVersion: 'v1beta',
      httpOptions: {
        timeout: 110000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  if (defaultAudioAi) {
    return defaultAudioAi;
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (!envKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Click your profile name in the top bar to add your Custom Gemini API key, or verify Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey: envKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 110000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isClonedVoiceId(voiceId: string): boolean {
  return voiceId.startsWith('voice_') || voiceId.startsWith('voicekey_');
}

function isFreeDesignVoiceId(voiceId: string): boolean {
  return voiceId.startsWith('vdesign_');
}

interface ResolvedVoice {
  apiVoiceId: string;
  personaDirection?: string;
  useDesignModel?: boolean;
}

function resolveVoiceSelection(
  raw: unknown,
  fallback: string,
  designSpec?: CustomVoiceDesignSpec
): ResolvedVoice {
  if (typeof raw !== 'string') {
    return { apiVoiceId: fallback };
  }
  const trimmed = raw.trim();
  const banglaSpec = BANGLA_VOICE_MODELS[trimmed];
  if (banglaSpec) {
    return {
      apiVoiceId: banglaSpec.baseVoiceName,
      personaDirection: banglaSpec.personaDirection,
    };
  }
  if (isFreeDesignVoiceId(trimmed) && designSpec) {
    const baseName =
      typeof designSpec.baseVoiceName === 'string' ? designSpec.baseVoiceName.trim() : '';
    const persona =
      typeof designSpec.personaDirection === 'string'
        ? designSpec.personaDirection.trim().slice(0, 900)
        : '';
    if (ALLOWED_VOICES.has(baseName)) {
      return {
        apiVoiceId: baseName,
        personaDirection: persona || undefined,
        useDesignModel: true,
      };
    }
  }
  if (ALLOWED_VOICES.has(trimmed)) {
    return { apiVoiceId: trimmed };
  }
  if (isClonedVoiceId(trimmed) && trimmed.length <= 512) {
    return { apiVoiceId: trimmed, useDesignModel: true };
  }
  return { apiVoiceId: fallback };
}

function buildVoiceConfig(voiceId: string) {
  if (isClonedVoiceId(voiceId)) {
    return { voice: voiceId };
  }
  return {
    prebuiltVoiceConfig: { voiceName: voiceId },
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseDualDialogueTurns(
  rawScript: string,
  label1: string,
  label2: string
): DialogueTurn[] {
  const lines = rawScript
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return [];
  }

  const label1Pattern = new RegExp(
    `^(?:${escapeRegExp(label1)}|speaker\\s*1|s1|host|বক্তা\\s*[১1])\\s*[:\\-–]\\s*(.*)$`,
    'i'
  );
  const label2Pattern = new RegExp(
    `^(?:${escapeRegExp(label2)}|speaker\\s*2|s2|guest|co-host|বক্তা\\s*[২2])\\s*[:\\-–]\\s*(.*)$`,
    'i'
  );

  const hasExplicitTags = lines.some(
    (line) => label1Pattern.test(line) || label2Pattern.test(line)
  );

  const turns: DialogueTurn[] = [];

  if (!hasExplicitTags) {
    if (lines.length === 1) {
      turns.push({ speaker: label1, text: lines[0] });
    } else {
      lines.forEach((line, index) => {
        turns.push({
          speaker: index % 2 === 0 ? label1 : label2,
          text: line,
        });
      });
    }
    return turns;
  }

  let activeSpeaker = label1;

  for (const line of lines) {
    const match1 = line.match(label1Pattern);
    if (match1) {
      activeSpeaker = label1;
      const content = match1[1].trim();
      if (content) {
        turns.push({ speaker: label1, text: content });
      }
      continue;
    }

    const match2 = line.match(label2Pattern);
    if (match2) {
      activeSpeaker = label2;
      const content = match2[1].trim();
      if (content) {
        turns.push({ speaker: label2, text: content });
      }
      continue;
    }

    if (turns.length > 0 && turns[turns.length - 1].speaker === activeSpeaker) {
      turns[turns.length - 1].text = `${turns[turns.length - 1].text} ${line}`;
    } else {
      turns.push({ speaker: activeSpeaker, text: line });
    }
  }

  return turns;
}

function buildVoiceParameterDirection(pitch: number, stability: number): string {
  const parts: string[] = [];

  if (pitch !== 0) {
    const absPitch = Math.abs(pitch);
    const signed = pitch > 0 ? `+${pitch}` : `${pitch}`;
    if (pitch <= -7) {
      parts.push(
        `Speak in a noticeably deeper, lower chest-voice pitch register (${signed}/10 pitch shift, darker and resonant).`
      );
    } else if (pitch <= -4) {
      parts.push(
        `Lower the vocal pitch moderately (${signed}/10 pitch shift) into a rich, grounded register.`
      );
    } else if (pitch < 0) {
      parts.push(
        `Slightly lower the vocal pitch (${signed}/10 pitch shift, ${absPitch} step${absPitch > 1 ? 's' : ''} warmer and deeper).`
      );
    } else if (pitch <= 3) {
      parts.push(
        `Slightly lift the vocal pitch (${signed}/10 pitch shift, ${absPitch} step${absPitch > 1 ? 's' : ''} brighter and crisper).`
      );
    } else if (pitch <= 6) {
      parts.push(
        `Raise the vocal pitch moderately (${signed}/10 pitch shift) into an upbeat, bright upper register.`
      );
    } else {
      parts.push(
        `Speak in a noticeably higher, bright, lively head-voice pitch register (${signed}/10 pitch shift).`
      );
    }
  }

  if (stability >= 85) {
    parts.push(
      `Maintain very high vocal stability (${stability}% consistency): keep cadence, volume, and pitch tightly steady, smooth, and predictable with minimal emotional swings.`
    );
  } else if (stability >= 72) {
    parts.push(
      `Keep steady vocal stability (${stability}% consistency) with controlled pacing and clean, even inflection.`
    );
  } else if (stability <= 25) {
    parts.push(
      `Deliver with maximum dynamic expressiveness (${stability}% stability): allow bold, theatrical pitch swings, vivid emotional contrast, and lively micro-inflections.`
    );
  } else if (stability <= 48) {
    parts.push(
      `Use expressive vocal variability (${stability}% stability): allow natural emotional rises, varied emphasis, and dynamic pitch movement.`
    );
  }

  return parts.join(' ');
}

function composeStyleInstruction(
  language: string,
  tonePreset: string,
  customTone: string,
  personaDirection?: string,
  pitch = 0,
  stability = 65
): string {
  const languageGuide = LANGUAGE_GUIDANCE[language] ?? LANGUAGE_GUIDANCE.bn;
  const prefix = personaDirection ? `${personaDirection} ` : '';
  const paramGuide = buildVoiceParameterDirection(pitch, stability);
  const suffix = paramGuide ? ` ${paramGuide}` : '';

  if (tonePreset === 'custom') {
    const cleanCustom = customTone.trim();
    if (cleanCustom.length > 0) {
      return `${prefix}${languageGuide} Vocal direction: ${cleanCustom}${suffix}`;
    }
    return `${prefix}${languageGuide} ${TONE_INSTRUCTIONS.viral}${suffix}`;
  }

  const presetGuide = TONE_INSTRUCTIONS[tonePreset] ?? TONE_INSTRUCTIONS.viral;
  return `${prefix}${languageGuide} ${presetGuide}${suffix}`;
}

function composeBeatStyleInstruction(
  language: string,
  emotion: string,
  styleNote: string,
  personaDirection?: string,
  pitch = 0,
  stability = 65
): string {
  const languageGuide = LANGUAGE_GUIDANCE[language] ?? LANGUAGE_GUIDANCE.bn;
  const emotionGuide = EMOTION_GUIDANCE[emotion] ?? EMOTION_GUIDANCE.warm;
  const prefix = personaDirection ? `${personaDirection} ` : '';
  const cleanNote = styleNote.trim();
  const noteClause = cleanNote ? ` Specific cue: ${cleanNote}.` : '';
  const paramGuide = buildVoiceParameterDirection(pitch, stability);
  const suffix = paramGuide ? ` ${paramGuide}` : '';
  return `${prefix}${languageGuide} ${emotionGuide}${noteClause}${suffix}`;
}

function formatBeatTextWithReaction(
  text: string,
  reaction: 'none' | 'breath' | 'laugh' | 'gasp',
  reactionPosition: 'before' | 'after'
): string {
  const cleanText = text.trim();
  if (!cleanText || reaction === 'none') {
    return cleanText;
  }
  const tagMap: Record<'breath' | 'laugh' | 'gasp', string> = {
    breath: '<breath>',
    laugh: '<laugh>',
    gasp: '<gasp>',
  };
  const tag = tagMap[reaction];
  if (cleanText.toLowerCase().includes(tag)) {
    return cleanText;
  }
  return reactionPosition === 'after' ? `${cleanText} ${tag}` : `${tag} ${cleanText}`;
}

function stripSpeakerPrefixAndTags(text: string, label1: string, label2: string): string {
  const prefixRegex = new RegExp(
    `^(?:${escapeRegExp(label1)}|${escapeRegExp(label2)}|speaker\\s*[12]|s[12]|host|guest|co-host|বক্তা\\s*[১২12])\\s*[:\\-–]\\s*`,
    'i'
  );
  return text
    .replace(INLINE_AUDIO_TAG_REGEX, ' ')
    .replace(/<(?:breath|laugh|gasp|sigh|chuckle)>/gi, ' ')
    .replace(prefixRegex, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripInlineTagsKeepLines(text: string): string {
  return text
    .replace(INLINE_AUDIO_TAG_REGEX, ' ')
    .replace(/<(?:breath|laugh|gasp|sigh|chuckle)>/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\r?\n */g, '\n')
    .trim();
}

interface InlineTaggedSegment {
  text: string;
  tags: string[];
}

function classifyAudioTag(rawTag: string): {
  burst: '' | '<laugh>' | '<gasp>' | '<breath>';
  styleHint: string;
} {
  const normalized = rawTag.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!normalized) {
    return { burst: '', styleHint: '' };
  }

  if (
    normalized === 'laugh' ||
    normalized === 'laughing' ||
    normalized === 'haha' ||
    normalized === 'hehe' ||
    normalized === 'giggle' ||
    normalized === 'chuckle' ||
    normalized === 'snicker' ||
    normalized.includes('laugh')
  ) {
    return {
      burst: '<laugh>',
      styleHint:
        normalized === 'chuckle' || normalized === 'giggle'
          ? EMOTION_GUIDANCE.chuckle
          : EMOTION_GUIDANCE.laugh,
    };
  }

  if (normalized === 'gasp' || normalized === 'gasping' || normalized.includes('gasp')) {
    return { burst: '<gasp>', styleHint: EMOTION_GUIDANCE.gasp };
  }

  if (normalized === 'sigh' || normalized === 'sighing' || normalized.includes('sigh')) {
    return { burst: '<breath>', styleHint: EMOTION_GUIDANCE.sigh };
  }

  if (
    normalized === 'breath' ||
    normalized === 'deep breath' ||
    normalized === 'inhale' ||
    normalized === 'exhale' ||
    normalized === 'pause' ||
    normalized === 'long pause' ||
    normalized === 'short pause' ||
    normalized === 'beat'
  ) {
    return {
      burst: '<breath>',
      styleHint: normalized.includes('pause') ? EMOTION_GUIDANCE.pause : EMOTION_GUIDANCE.breath,
    };
  }

  if (
    normalized === 'hmm' ||
    normalized === 'humm' ||
    normalized === 'hm' ||
    normalized === 'thinking'
  ) {
    return {
      burst: '<breath>',
      styleHint: EMOTION_GUIDANCE.thoughtful,
    };
  }

  if (EMOTION_GUIDANCE[normalized]) {
    return { burst: '', styleHint: EMOTION_GUIDANCE[normalized] };
  }

  for (const [key, guidance] of Object.entries(EMOTION_GUIDANCE)) {
    if (normalized.includes(key)) {
      return { burst: '', styleHint: guidance };
    }
  }

  return {
    burst: '',
    styleHint: `Vocal emotion and delivery: ${normalized}. Perform this feeling naturally in the voice without ever speaking the tag word aloud.`,
  };
}

function splitTextByInlineAudioTags(rawText: string): InlineTaggedSegment[] {
  const regex = new RegExp(INLINE_AUDIO_TAG_REGEX.source, 'g');
  const segments: InlineTaggedSegment[] = [];
  let pendingTags: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawText)) !== null) {
    const chunk = rawText
      .slice(lastIndex, match.index)
      .replace(/\s+/g, ' ')
      .trim();

    if (chunk) {
      segments.push({
        text: chunk,
        tags: [...pendingTags],
      });
      pendingTags = [];
    }

    const tagName = (match[1] ?? '').trim();
    if (tagName) {
      pendingTags.push(tagName);
    }
    lastIndex = regex.lastIndex;
  }

  const tail = rawText.slice(lastIndex).replace(/\s+/g, ' ').trim();
  if (tail) {
    segments.push({
      text: tail,
      tags: [...pendingTags],
    });
    pendingTags = [];
  } else if (pendingTags.length > 0 && segments.length > 0) {
    // Trailing reaction tag (e.g., "...amazing! [laugh]") attaches cleanly to end of last spoken chunk
    const trailingBursts: string[] = [];
    const trailingHints: string[] = [];
    for (const t of pendingTags) {
      const info = classifyAudioTag(t);
      if (info.burst && !trailingBursts.includes(info.burst)) {
        trailingBursts.push(info.burst);
      }
      if (info.styleHint) {
        trailingHints.push(t);
      }
    }
    const lastSeg = segments[segments.length - 1];
    if (trailingBursts.length > 0) {
      lastSeg.text = `${lastSeg.text} ${trailingBursts.join(' ')}`;
    }
    if (trailingHints.length > 0) {
      lastSeg.tags.push(...trailingHints);
    }
  }

  return segments;
}

function buildPartsFromTaggedText(
  rawText: string,
  baseLanguage: string,
  baseToneStyle: string,
  personaDirection?: string,
  pitch = 0,
  stability = 65,
  speakerPrefix?: string
): Array<{ text: string; speechMetadata: { speaker?: string; style: string } }> {
  const segments = splitTextByInlineAudioTags(rawText);
  if (segments.length === 0) {
    return [];
  }

  const languageGuide = LANGUAGE_GUIDANCE[baseLanguage] ?? LANGUAGE_GUIDANCE.bn;
  const prefixPersona = personaDirection ? `${personaDirection} ` : '';
  const paramGuide = buildVoiceParameterDirection(pitch, stability);
  const paramSuffix = paramGuide ? ` ${paramGuide}` : '';

  const parts: Array<{ text: string; speechMetadata: { speaker?: string; style: string } }> = [];

  for (const seg of segments) {
    const bursts: string[] = [];
    const emotionHints: string[] = [];

    for (const rawTag of seg.tags) {
      const info = classifyAudioTag(rawTag);
      if (info.burst && !bursts.includes(info.burst)) {
        bursts.push(info.burst);
      }
      if (info.styleHint && !emotionHints.includes(info.styleHint)) {
        emotionHints.push(info.styleHint);
      }
    }

    const spokenCore = seg.text.trim();
    if (!spokenCore) continue;

    const textWithBursts =
      bursts.length > 0 ? `${bursts.join(' ')} ${spokenCore}` : spokenCore;
    const finalText = speakerPrefix ? `${speakerPrefix}: ${textWithBursts}` : textWithBursts;

    const styleBody =
      emotionHints.length > 0
        ? `${prefixPersona}${languageGuide} ${emotionHints.join(' ')} Never speak tag names aloud; express them purely through vocal performance.${paramSuffix}`
        : `${baseToneStyle}`;

    parts.push({
      text: finalText,
      speechMetadata: speakerPrefix
        ? { speaker: speakerPrefix, style: styleBody }
        : { style: styleBody },
    });
  }

  return parts;
}

function normalizeSpeakerName(
  rawSpeaker: unknown,
  label1: string,
  safeLabel2: string,
  fallbackIndex: number
): string {
  if (typeof rawSpeaker === 'string') {
    const trimmed = rawSpeaker.trim();
    const lower = trimmed.toLowerCase();
    if (
      trimmed === label1 ||
      lower === 'speaker 1' ||
      lower === 's1' ||
      lower === 'host' ||
      lower === 'বক্তা ১' ||
      lower === 'বক্তা 1'
    ) {
      return label1;
    }
    if (
      trimmed === safeLabel2 ||
      lower === 'speaker 2' ||
      lower === 's2' ||
      lower === 'guest' ||
      lower === 'co-host' ||
      lower === 'বক্তা ২' ||
      lower === 'বক্তা 2'
    ) {
      return safeLabel2;
    }
  }
  return fallbackIndex % 2 === 0 ? label1 : safeLabel2;
}

function sanitizeEmotionBeats(
  rawBeats: unknown,
  voiceMode: 'single' | 'dual',
  label1: string,
  safeLabel2: string
): SanitizedEmotionBeat[] {
  if (!Array.isArray(rawBeats)) {
    return [];
  }

  const sanitized: SanitizedEmotionBeat[] = [];
  for (let i = 0; i < rawBeats.length && sanitized.length < 30; i++) {
    const item = rawBeats[i] as RawEmotionBeat | null | undefined;
    if (!item || typeof item !== 'object') continue;

    const rawText = typeof item.text === 'string' ? item.text.trim() : '';
    const cleanText = stripSpeakerPrefixAndTags(rawText, label1, safeLabel2);
    if (!cleanText) continue;

    const rawEmotion =
      typeof item.emotion === 'string' ? item.emotion.trim().toLowerCase() : 'warm';
    const emotion = ALLOWED_EMOTIONS.has(rawEmotion) ? rawEmotion : 'warm';

    const rawReaction =
      typeof item.reaction === 'string' ? item.reaction.trim().toLowerCase() : 'none';
    const reaction = ALLOWED_REACTIONS.has(rawReaction)
      ? (rawReaction as 'none' | 'breath' | 'laugh' | 'gasp')
      : 'none';

    const reactionPosition = item.reactionPosition === 'after' ? 'after' : 'before';
    const styleNote =
      typeof item.styleNote === 'string' ? item.styleNote.trim().slice(0, 220) : '';

    const id =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id.trim().slice(0, 64)
        : `beat_${sanitized.length + 1}`;

    sanitized.push({
      id,
      speaker:
        voiceMode === 'dual'
          ? normalizeSpeakerName(item.speaker, label1, safeLabel2, sanitized.length)
          : undefined,
      text: cleanText,
      emotion,
      styleNote,
      reaction,
      reactionPosition,
    });
  }

  return sanitized;
}

function buildFallbackEmotionBeats(
  script: string,
  voiceMode: 'single' | 'dual',
  label1: string,
  safeLabel2: string
): SanitizedEmotionBeat[] {
  if (voiceMode === 'dual') {
    const turns = parseDualDialogueTurns(script, label1, safeLabel2);
    return turns.slice(0, 30).map((turn, idx) => ({
      id: `beat_${idx + 1}`,
      speaker: turn.speaker,
      text: turn.text,
      emotion: turn.text.includes('?') || turn.text.includes('?!') ? 'curious' : 'warm',
      styleNote: 'Natural conversational dialogue pacing',
      reaction: 'none',
      reactionPosition: 'before',
    }));
  }

  const segments = script
    .split(/(?<=[।!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 30);

  return segments.map((segment, idx) => {
    const isExclamation = segment.includes('!');
    const isQuestion = segment.includes('?');
    return {
      id: `beat_${idx + 1}`,
      text: segment,
      emotion: isExclamation ? 'excited' : isQuestion ? 'curious' : 'warm',
      styleNote: isExclamation
        ? 'Punchy emphatic delivery'
        : isQuestion
          ? 'Inquisitive upward inflection'
          : 'Warm engaging flow',
      reaction: 'none',
      reactionPosition: 'before',
    };
  });
}

function buildSmartFallbackTaggedScript(cleanScript: string): string {
  const inferTag = (sentence: string): string => {
    const s = sentence.trim();
    const lower = s.toLowerCase();

    if (
      /থামুন|সাবধান|হুঁশিয়ার|ভুলেও|রাগ|অসম্ভব|লজ্জা|এখনই বন্ধ|খবরদার|stop|angry|furious|never do|outrageous|terrible/.test(
        lower
      )
    ) {
      return s.includes('!') ? '[angry]' : '[urgent]';
    }
    if (/গোপন|সিক্রেট|লুকিয়ে|চুপ|ফিসফিস|কেউ জানে না|secret|whisper|quiet|nobody knows/.test(lower)) {
      return '[whisper]';
    }
    if (/হাসি|মজা|হাস্যকর|কৌতুক|জোক|funny|hilarious|haha|laugh|joke/.test(lower)) {
      return '[laugh]';
    }
    if (/দুঃখ|কষ্ট|কান্না|বেদনা|হারিয়ে|অসহায়|sad|crying|sorry|tragic|heartbreak/.test(lower)) {
      return '[sad]';
    }
    if (/রহস্য|ভয়|চমক|অবাক|ভুত|অদ্ভুত|সত্যি বলছ|mystery|shocking|scary|suspense|unbelievable/.test(lower)) {
      return s.includes('?!') || s.includes('!?') ? '[gasp]' : '[suspense]';
    }
    if (s.includes('?!') || s.includes('!?')) return '[surprised]';
    if (s.includes('?')) return '[curious]';
    if (s.includes('!')) return '[excited]';
    return '[warm]';
  };

  return cleanScript
    .split(/\r?\n/)
    .map((line) => {
      const trimmedLine = line.trim();
      if (!trimmedLine) return line;
      const speakerMatch = trimmedLine.match(
        /^((?:speaker\s*[12]|s[12]|host|guest|co-host|বক্তা\s*[১২12])\s*[:\-–]\s*)(.*)$/i
      );
      const prefix = speakerMatch ? speakerMatch[1] : '';
      const content = speakerMatch ? speakerMatch[2].trim() : trimmedLine;
      if (!content) return line;
      const sentences = content.split(/(?<=[।!?])\s+/).filter(Boolean);
      let prevTag = '';
      const taggedSentences = sentences.map((sentence) => {
        const tag = inferTag(sentence);
        if (tag === prevTag) {
          return sentence;
        }
        prevTag = tag;
        return `${tag} ${sentence}`;
      });
      return `${prefix}${taggedSentences.join(' ')}`;
    })
    .join('\n');
}

function unwrapSdkErrorText(err: unknown): {
  statusCode?: number;
  combined: string;
  readableMessage: string;
} {
  if (typeof err === 'string') {
    return { combined: err, readableMessage: err };
  }
  if (!err || typeof err !== 'object') {
    return { combined: 'Voice generation failed.', readableMessage: 'Voice generation failed.' };
  }

  const record = err as {
    status?: unknown;
    statusCode?: unknown;
    body?: unknown;
    message?: unknown;
  };
  const statusCode =
    typeof record.status === 'number'
      ? record.status
      : typeof record.statusCode === 'number'
        ? record.statusCode
        : undefined;
  const bodyStr = typeof record.body === 'string' ? record.body.trim() : '';
  const msgStr = typeof record.message === 'string' ? record.message.trim() : '';

  const parseJsonErrorMessage = (raw: string): string | null => {
    if (!raw || (!raw.startsWith('{') && !raw.startsWith('['))) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      if (first && typeof first === 'object') {
        const inner = (first as { error?: { message?: unknown } }).error;
        if (inner && typeof inner.message === 'string' && inner.message.trim()) {
          return inner.message.trim();
        }
        const directMsg = (first as { message?: unknown }).message;
        if (typeof directMsg === 'string' && directMsg.trim()) {
          return directMsg.trim();
        }
      }
    } catch {
      // Ignore non-JSON payloads
    }
    return null;
  };

  const readableMessage =
    parseJsonErrorMessage(bodyStr) ||
    parseJsonErrorMessage(msgStr) ||
    (msgStr && !msgStr.includes('"httpMeta"') ? msgStr : '') ||
    (bodyStr ? bodyStr.slice(0, 320) : '') ||
    'Voice generation failed.';

  const combined = `${statusCode ?? ''} ${bodyStr} ${msgStr}`.trim();
  return { statusCode, combined, readableMessage };
}

function isInvalidApiKeyError(err: unknown): boolean {
  const { combined } = unwrapSdkErrorText(err);
  const lower = combined.toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('api_key_service_blocked') ||
    lower.includes('invalid custom gemini api key format')
  );
}

function isQuotaError(err: unknown): boolean {
  const { statusCode, combined } = unwrapSdkErrorText(err);
  const lower = combined.toLowerCase();
  return (
    statusCode === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

function isMissingOrUnsupportedModelError(err: unknown): boolean {
  if (isInvalidApiKeyError(err) || isQuotaError(err)) {
    return false;
  }
  const { statusCode, combined } = unwrapSdkErrorText(err);
  const lower = combined.toLowerCase();
  return (
    statusCode === 404 ||
    statusCode === 400 ||
    statusCode === 403 ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('no longer available') ||
    lower.includes('is not supported') ||
    lower.includes('unknown name') ||
    lower.includes('invalid_argument') ||
    lower.includes('permission_denied')
  );
}

function parseJsonFromModelText<T>(rawText: string | undefined, fallback: T): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const startObj = cleaned.indexOf('{');
    const startArr = cleaned.indexOf('[');
    const start =
      startObj === -1
        ? startArr
        : startArr === -1
          ? startObj
          : Math.min(startObj, startArr);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function resolveBcp47Language(language: string, rawVoiceSelection: unknown): string {
  if (language === 'en') return 'en-US';
  if (rawVoiceSelection === 'bn-tanishaa' || rawVoiceSelection === 'bn-bashkar') {
    return 'bn-IN';
  }
  return 'bn-BD';
}

interface TtsSpeechPart {
  text: string;
  speechMetadata: {
    speaker?: string;
    style: string;
  };
}

interface SynthesizedAudioResult {
  audioBase64: string;
  mimeType: string;
  model: string;
}

async function runSingleSpeakerTts(
  ai: GoogleGenAI,
  primaryModel: string,
  parts: TtsSpeechPart[],
  voiceId: string,
  languageCode: string,
  cleanSpokenFallback: string,
  styleSummary: string
): Promise<SynthesizedAudioResult> {
  const isCloned = isClonedVoiceId(voiceId);
  const candidateModels =
    primaryModel === 'gemini-3.8-flash-tts' && !isCloned
      ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
      : [primaryModel];

  const interactionInput = parts.map((part) => ({
    type: 'text' as const,
    text: part.text,
    annotations: [
      {
        type: 'speech_metadata' as const,
        style: part.speechMetadata.style,
      },
    ],
  }));

  let lastError: unknown;

  // Primary: Gemini 3.8 TTS via Interactions API on v1beta
  for (const model of candidateModels) {
    try {
      const interaction = await generateWithRetry(() =>
        (
          ai.interactions.create as unknown as (
            params: Record<string, unknown>
          ) => Promise<{ output_audio?: { data?: string; mime_type?: string } }>
        )({
          model,
          input: interactionInput,
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: languageCode, voice: voiceId }],
          },
          store: false,
        })
      );
      const audioBase64 = interaction.output_audio?.data?.trim();
      if (audioBase64) {
        return {
          audioBase64,
          mimeType: interaction.output_audio?.mime_type || 'audio/wav',
          model,
        };
      }
      lastError = new Error(`Empty audio response from ${model}.`);
    } catch (err) {
      lastError = err;
      if (isInvalidApiKeyError(err) || isQuotaError(err)) {
        throw err;
      }
      const info = unwrapSdkErrorText(err);
      console.warn(`[TTS Interactions ${model}]`, info.statusCode ?? '', info.readableMessage);
      // If a replicated/cloned voice itself wasn't found, surface that directly
      if (isCloned && info.statusCode === 404) {
        throw err;
      }
    }
  }

  // Secondary: Gemini 3.8 TTS via generateContent if Interactions returned 400/empty
  for (const model of candidateModels) {
    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: buildVoiceConfig(voiceId),
            },
          },
        })
      );
      const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      const audioBase64 = audioPart?.inlineData?.data?.trim();
      if (audioBase64) {
        return {
          audioBase64,
          mimeType: audioPart?.inlineData?.mimeType || 'audio/wav',
          model,
        };
      }
    } catch (err) {
      lastError = err;
      if (isInvalidApiKeyError(err) || isQuotaError(err)) {
        throw err;
      }
      const info = unwrapSdkErrorText(err);
      console.warn(`[TTS generateContent ${model}]`, info.statusCode ?? '', info.readableMessage);
    }
  }

  // Tertiary fallback for external API keys that only allow Gemini 2.5 preview TTS
  if (!isCloned && isMissingOrUnsupportedModelError(lastError)) {
    const directorPrompt = `Vocal direction: ${styleSummary}\n\nRead the following transcript aloud verbatim without adding or skipping any words:\n${cleanSpokenFallback}`;
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ role: 'user', parts: [{ text: directorPrompt }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceId } },
          },
        },
      });
      const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      const audioBase64 = audioPart?.inlineData?.data?.trim();
      if (audioBase64) {
        return {
          audioBase64,
          mimeType: audioPart?.inlineData?.mimeType || 'audio/L16;codec=pcm;rate=24000',
          model: 'gemini-2.5-flash-preview-tts',
        };
      }
    } catch (err) {
      lastError = err;
      const info = unwrapSdkErrorText(err);
      console.warn('[TTS 2.5 Fallback]', info.statusCode ?? '', info.readableMessage);
    }
  }

  throw lastError ?? new Error('Gemini TTS returned an empty audio payload. Please try again.');
}

async function runDualSpeakerTts(
  ai: GoogleGenAI,
  parts: Array<{ text: string; speechMetadata: { speaker: string; style: string } }>,
  label1: string,
  voice1: string,
  label2: string,
  voice2: string,
  fallbackDialogueTranscript: string
): Promise<SynthesizedAudioResult> {
  const model = 'gemini-3.8-flash-tts';
  const interactionInput = parts.map((part) => ({
    type: 'text' as const,
    text: part.text,
    annotations: [
      {
        type: 'speech_metadata' as const,
        speaker: part.speechMetadata.speaker,
        style: part.speechMetadata.style,
      },
    ],
  }));

  let lastError: unknown;

  // Primary: Gemini 3.8 Flash TTS dual-speaker via Interactions API on v1beta
  try {
    const interaction = await generateWithRetry(() =>
      (
        ai.interactions.create as unknown as (
          params: Record<string, unknown>
        ) => Promise<{ output_audio?: { data?: string; mime_type?: string } }>
      )({
        model,
        input: interactionInput,
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: {
            speakers: [
              { speaker: label1, voice: voice1 },
              { speaker: label2, voice: voice2 },
            ],
          },
        },
        store: false,
      })
    );
    const audioBase64 = interaction.output_audio?.data?.trim();
    if (audioBase64) {
      return {
        audioBase64,
        mimeType: interaction.output_audio?.mime_type || 'audio/wav',
        model,
      };
    }
    lastError = new Error('Empty audio response from dual-speaker TTS.');
  } catch (err) {
    lastError = err;
    if (isInvalidApiKeyError(err) || isQuotaError(err)) {
      throw err;
    }
    const info = unwrapSdkErrorText(err);
    console.warn('[TTS Dual Interactions]', info.statusCode ?? '', info.readableMessage);
  }

  // Secondary: Gemini 3.8 Flash TTS via generateContent
  try {
    const response = await generateWithRetry(() =>
      ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                { speaker: label1, voiceConfig: buildVoiceConfig(voice1) },
                { speaker: label2, voiceConfig: buildVoiceConfig(voice2) },
              ],
            },
          },
        },
      })
    );
    const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const audioBase64 = audioPart?.inlineData?.data?.trim();
    if (audioBase64) {
      return {
        audioBase64,
        mimeType: audioPart?.inlineData?.mimeType || 'audio/wav',
        model,
      };
    }
  } catch (err) {
    lastError = err;
    if (isInvalidApiKeyError(err) || isQuotaError(err)) {
      throw err;
    }
    const info = unwrapSdkErrorText(err);
    console.warn('[TTS Dual generateContent]', info.statusCode ?? '', info.readableMessage);
  }

  // Tertiary fallback for external API keys that only allow Gemini 2.5 preview TTS
  if (!isClonedVoiceId(voice1) && !isClonedVoiceId(voice2) && isMissingOrUnsupportedModelError(lastError)) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [
          {
            role: 'user',
            parts: [{ text: `TTS the following conversation verbatim:\n${fallbackDialogueTranscript}` }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                { speaker: label1, voiceConfig: { prebuiltVoiceConfig: { voiceName: voice1 } } },
                { speaker: label2, voiceConfig: { prebuiltVoiceConfig: { voiceName: voice2 } } },
              ],
            },
          },
        },
      });
      const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      const audioBase64 = audioPart?.inlineData?.data?.trim();
      if (audioBase64) {
        return {
          audioBase64,
          mimeType: audioPart?.inlineData?.mimeType || 'audio/L16;codec=pcm;rate=24000',
          model: 'gemini-2.5-flash-preview-tts',
        };
      }
    } catch (err) {
      lastError = err;
      const info = unwrapSdkErrorText(err);
      console.warn('[TTS Dual 2.5 Fallback]', info.statusCode ?? '', info.readableMessage);
    }
  }

  throw (
    lastError ??
    new Error(
      'Gemini TTS returned an empty audio payload for this dialogue. Try simplifying special symbols or splitting into shorter turns.'
    )
  );
}

function extractErrorDetails(
  err: unknown,
  usingCustomKey = false
): { status: number; message: string; retryable: boolean; code?: string } {
  const { statusCode, combined, readableMessage } = unwrapSdkErrorText(err);
  const lower = combined.toLowerCase();

  if (lower.includes('invalid custom gemini api key format')) {
    return {
      status: 400,
      message: readableMessage,
      retryable: false,
      code: 'API_KEY_INVALID',
    };
  }

  if (isInvalidApiKeyError(err)) {
    return {
      status: 400,
      message: usingCustomKey
        ? 'Your Custom Gemini API key is invalid. Click your profile name in the top bar to paste a valid key from Google AI Studio or remove it.'
        : 'Server Gemini API key could not be verified. Add your own free Gemini API key in the top bar to generate voices.',
      retryable: false,
      code: 'API_KEY_INVALID',
    };
  }

  if (
    lower.includes('consent') ||
    lower.includes('vr_takedown') ||
    lower.includes('verification')
  ) {
    return {
      status: 400,
      message:
        'Voice consent verification did not match. Please record the consent phrase clearly in a quiet environment using the same voice as your reference sample.',
      retryable: false,
    };
  }

  if (
    statusCode === 401 ||
    statusCode === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api key')
  ) {
    return {
      status: 403,
      message: usingCustomKey
        ? `Your Custom Gemini API key lacks permission for this action (${readableMessage}). Click your profile name in the top bar to update or remove your key.`
        : `Gemini API permission check failed (${readableMessage}). Exact Google voice replication requires a billing-enabled Gemini API key, or use Free Voice Match mode instead.`,
      retryable: false,
      code: 'API_KEY_REQUIRED',
    };
  }

  if (isQuotaError(err)) {
    return {
      status: 429,
      message: usingCustomKey
        ? 'Quota reached on your Custom Gemini API key. Click your profile name in the top bar to paste a new Gemini API key or wait a minute and retry.'
        : 'Demo rate limit reached right now. Click your profile name in the top bar to add your own free Gemini API key and continue immediately.',
      retryable: true,
      code: 'API_KEY_REQUIRED',
    };
  }

  if (statusCode === 404 || lower.includes('not_found') || lower.includes('not found')) {
    return {
      status: 404,
      message: `Requested Gemini voice resource was unavailable: ${readableMessage}`,
      retryable: false,
    };
  }

  if (statusCode === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      message: readableMessage,
      retryable: false,
    };
  }

  if (
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  ) {
    return {
      status: 503,
      message: `Temporary voice server hiccup: ${readableMessage}`,
      retryable: true,
    };
  }

  return {
    status: 500,
    message: readableMessage,
    retryable: false,
  };
}

async function generateWithRetry<T>(operation: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const info = extractErrorDetails(err);
      if (!info.retryable || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 700 * attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/version.json', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (IS_PRODUCTION) {
      const versionFile = path.resolve(__dirname, 'dist', 'version.json');
      if (fs.existsSync(versionFile)) {
        try {
          const content = fs.readFileSync(versionFile, 'utf8');
          res.type('application/json').send(content);
          return;
        } catch {
          // Fallback to SERVER_BOOT_ID below
        }
      }
    }

    res.json({
      buildId: process.env.VOICEOVER_BOOT_ID || SERVER_BOOT_ID,
      builtAt: new Date().toISOString(),
    });
  });

  // Check user's demo remaining balance & whether their custom Gemini key is active (zero Gemini API call)
  app.get('/api/demo-status', requireGoogleAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.authUser?.uid;
    let hasCustomKey = false;
    try {
      hasCustomKey = Boolean(extractCustomApiKey(req));
    } catch {
      hasCustomKey = false;
    }
    res.json(getDemoStatus(uid, hasCustomKey));
  });

  // List stored cloned/replicated voices ONLY when the user provides their own Gemini API key
  app.get('/api/voices', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    let customKey: string | undefined;
    try {
      customKey = extractCustomApiKey(req);
    } catch {
      res.json({ voices: [] });
      return;
    }

    if (!customKey) {
      res.json({ voices: [] });
      return;
    }

    try {
      const ai = getGenAIClient(req);
      const response = await withTimeout(
        ai.voices.list({ type: ['replicated'] }),
        10000,
        'Voice list request timed out'
      );
      const voices = (response.voices ?? [])
        .filter((v) => v.type === 'replicated' && (v.id || v.key))
        .map((v) => ({
          id: v.id || v.key || '',
          name: v.display_name || 'Cloned Voice',
          language: v.language_code?.toLowerCase().startsWith('en') ? 'en' : 'bn',
          createdAt: Date.now(),
          expireTime: v.expire_time,
          stored: Boolean(v.id),
        }));
      res.json({ voices });
    } catch (err) {
      const details = extractErrorDetails(err, true);
      console.warn('[Voices List]', details.status, details.message);
      res.json({ voices: [], warning: details.message });
    }
  });

  // Create a cloned voice: 'free_design' (default, free-tier audio analysis + Voice Design) or 'replicated' (requires user billing key)
  app.post('/api/voices/clone', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    const access = ensureApiAccessOrRespond(req, res, 'Voice Cloning');
    if (!access) return;

    const body = (req.body ?? {}) as CloneVoiceRequestBody;
    const name =
      typeof body.name === 'string' && body.name.trim().length > 0
        ? body.name.trim().slice(0, 60)
        : '';
    const language = body.language === 'en' ? 'en' : 'bn';
    const mode = body.mode === 'replicated' ? 'replicated' : 'free_design';
    const sourceAudioBase64 =
      typeof body.sourceAudioBase64 === 'string' ? body.sourceAudioBase64.trim() : '';
    const consentAudioBase64 =
      typeof body.consentAudioBase64 === 'string' ? body.consentAudioBase64.trim() : '';

    if (!name) {
      res.status(400).json({ error: 'Please provide a name for your cloned voice.' });
      return;
    }
    if (!sourceAudioBase64) {
      res.status(400).json({
        error: 'Please record or upload a reference voice sample before cloning.',
      });
      return;
    }

    if (mode === 'replicated' && !access.customKey) {
      res.status(402).json({
        error:
          'Exact Google Voice Replication requires your own billing-enabled Gemini API key. Paste your key in the top bar, or use Free Voice Match during your demo.',
        code: 'API_KEY_REQUIRED',
        demoStatus: getDemoStatus(access.uid, false),
      });
      return;
    }

    if (mode === 'free_design') {
      try {
        const metrics = body.acousticMetrics;
        const safeNum = (val: unknown, min: number, max: number): number | null =>
          typeof val === 'number' && Number.isFinite(val)
            ? Math.max(min, Math.min(max, val))
            : null;
        const medianHz = safeNum(metrics?.medianPitchHz, 65, 380);
        const minHz = safeNum(metrics?.pitchMinHz, 65, 380);
        const maxHz = safeNum(metrics?.pitchMaxHz, 65, 380);
        const speakingDensity = safeNum(metrics?.speakingDensity, 0.2, 12);
        const pauseRatio = safeNum(metrics?.pauseRatio, 0, 1);
        const rangeLabel =
          metrics?.pitchRangeLabel === 'Expressive' ||
          metrics?.pitchRangeLabel === 'Balanced' ||
          metrics?.pitchRangeLabel === 'Narrow'
            ? metrics.pitchRangeLabel
            : null;
        const paceLabel =
          metrics?.paceLabel === 'Fast' ||
          metrics?.paceLabel === 'Moderate' ||
          metrics?.paceLabel === 'Slow'
            ? metrics.paceLabel
            : null;
        const energyLabel =
          metrics?.energyLabel === 'Energetic' ||
          metrics?.energyLabel === 'Balanced' ||
          metrics?.energyLabel === 'Soft'
            ? metrics.energyLabel
            : null;

        const metricsSummary = [
          medianHz ? `Median pitch: ${Math.round(medianHz)} Hz` : null,
          minHz && maxHz ? `Pitch range: ${Math.round(minHz)}–${Math.round(maxHz)} Hz (${rangeLabel ?? 'Balanced'})` : null,
          paceLabel ? `Measured pace: ${paceLabel}${speakingDensity ? ` (${speakingDensity.toFixed(1)} syllables/sec)` : ''}` : null,
          energyLabel ? `Vocal energy: ${energyLabel}` : null,
          pauseRatio !== null ? `Pause ratio: ${Math.round(pauseRatio * 100)}%` : null,
        ]
          .filter(Boolean)
          .join('; ');

        const ai = getStandardGenAIClient(req);
        const analysisInteraction = await withTimeout(
          (
            ai.interactions.create as unknown as (
              params: Record<string, unknown>
            ) => Promise<{ output_text?: string }>
          )({
            model: 'gemini-3.5-flash-lite',
            input: [
              {
                type: 'audio',
                mime_type: 'audio/wav',
                data: sourceAudioBase64,
              },
              {
                type: 'text',
                text: `You are a master voice director and acoustic engineer. Analyze this speaker's cleaned reference audio with extreme precision so Gemini 3.8 Flash TTS reproduces the closest possible match to their exact voice style, pitch, rhythm, and energy.
Target synthesis language: ${language === 'bn' ? 'Bengali (Bangla — preserve Dhaka bn-BD or Kolkata bn-IN natural phrasing if heard)' : 'English (preserve natural accent cadence if heard)'}.
${metricsSummary ? `Measured DSP acoustic telemetry from the clip: ${metricsSummary}.` : ''}

Choose the SINGLE closest matching base voice by vocal tract resonance, brightness, warmth, and gender from this exact catalog:
${VOICE_MATCHING_CATALOG}

Return JSON with:
1. matchedBaseVoice: exact voice name from the catalog above (e.g., "Puck", "Sulafat", "Iapetus", "Erinome").
2. gender: "Male" or "Female".
3. accentHint: short label (e.g., "Dhaka Bangla", "Kolkata Bangla", "Neutral English", "South Asian English").
4. recommendedPitchOffset: integer from -6 to 6 adjusting the base voice pitch to match this speaker's exact register (0 if already matched).
5. recommendedStability: integer from 25 to 90 matching the speaker's expressiveness (lower = more expressive pitch swings, higher = steadier news/doc cadence).
6. personaDirection: a detailed, vivid vocal blueprint (under 750 characters) specifying exact pitch register, chest vs head resonance, warmth/brightness/rasp/breathiness, speaking tempo and syllable rhythm, pause timing before key words, sentence-ending intonation, consonant crispness, and emotional energy so TTS closely mirrors this exact speaker's delivery in both Bangla and English.`,
              },
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  matchedBaseVoice: { type: 'string' },
                  gender: { type: 'string' },
                  accentHint: { type: 'string' },
                  recommendedPitchOffset: { type: 'integer' },
                  recommendedStability: { type: 'integer' },
                  personaDirection: { type: 'string' },
                },
                required: ['matchedBaseVoice', 'gender', 'personaDirection'],
              },
            },
            store: false,
          }),
          28000,
          'Voice match analysis timed out. Please try a shorter 10-20s sample.'
        );

        const parsed = parseJsonFromModelText<{
          matchedBaseVoice?: unknown;
          gender?: unknown;
          accentHint?: unknown;
          recommendedPitchOffset?: unknown;
          recommendedStability?: unknown;
          personaDirection?: unknown;
        }>(analysisInteraction.output_text, {});

        const candidateVoice =
          typeof parsed.matchedBaseVoice === 'string' ? parsed.matchedBaseVoice.trim() : '';
        const isFemale =
          typeof parsed.gender === 'string' && parsed.gender.toLowerCase().includes('female');
        const baseVoiceName = ALLOWED_VOICES.has(candidateVoice)
          ? candidateVoice
          : isFemale
            ? 'Sulafat'
            : 'Puck';

        const accentHint =
          typeof parsed.accentHint === 'string' && parsed.accentHint.trim().length > 0
            ? parsed.accentHint.trim().slice(0, 60)
            : language === 'bn'
              ? 'Natural Bangla'
              : 'Natural English';

        const rawPitchOffset =
          typeof parsed.recommendedPitchOffset === 'number' &&
          Number.isFinite(parsed.recommendedPitchOffset)
            ? Math.max(-6, Math.min(6, Math.round(parsed.recommendedPitchOffset)))
            : 0;

        const defaultStability =
          rangeLabel === 'Expressive' ? 45 : rangeLabel === 'Narrow' ? 78 : 62;
        const rawStability =
          typeof parsed.recommendedStability === 'number' &&
          Number.isFinite(parsed.recommendedStability)
            ? Math.max(25, Math.min(90, Math.round(parsed.recommendedStability)))
            : defaultStability;

        const rawPersona =
          typeof parsed.personaDirection === 'string' && parsed.personaDirection.trim().length > 0
            ? parsed.personaDirection.trim().slice(0, 820)
            : `Voice persona modeled after ${name}: expressive, natural pitch contour, crisp articulation, and engaging broadcast pacing.`;

        const telemetrySuffix = metricsSummary ? ` Acoustic target: ${metricsSummary}.` : '';
        const combinedPersona = `${rawPersona}${telemetrySuffix}`.slice(0, 900);

        const designId = `vdesign_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        res.json({
          voice: {
            id: designId,
            name,
            language,
            createdAt: Date.now(),
            stored: true,
            cloneMode: 'free_design',
            baseVoiceName,
            accentHint,
            recommendedPitchOffset: rawPitchOffset,
            recommendedStability: rawStability,
            personaDirection: combinedPersona,
          },
        });
        return;
      } catch (err) {
        const details = extractErrorDetails(err, Boolean(access.customKey));
        console.error('[Free Voice Design Clone Error]', details.status, details.message);
        res.status(details.status).json({ error: details.message, code: details.code });
        return;
      }
    }

    if (!consentAudioBase64) {
      res.status(400).json({
        error: 'Please record or upload the spoken consent verification clip before exact Google voice replication.',
      });
      return;
    }

    const languageCode = language === 'en' ? 'en-US' : 'bn-BD';

    const buildCreatePayload = (store: boolean) => ({
      store,
      voice: {
        type: 'replicated' as const,
        display_name: name,
        language_code: languageCode,
        replicated: {
          source_audio: {
            data: sourceAudioBase64,
            mime_type: 'audio/wav',
          },
          consent_audio: {
            data: consentAudioBase64,
            mime_type: 'audio/wav',
          },
        },
      },
    });

    try {
      const ai = getGenAIClient(req);
      let created;
      let stored = true;

      try {
        created = await ai.voices.create(buildCreatePayload(true));
      } catch (storeErr) {
        const msg =
          storeErr instanceof Error ? storeErr.message.toLowerCase() : String(storeErr).toLowerCase();
        // If project stored voice quota is full, fall back automatically to stateless key mode
        if (msg.includes('resource_exhausted') || msg.includes('quota')) {
          stored = false;
          created = await ai.voices.create(buildCreatePayload(false));
        } else {
          throw storeErr;
        }
      }

      const voiceIdentifier = created.id || created.key;
      if (!voiceIdentifier) {
        res.status(502).json({
          error: 'Voice cloning succeeded without returning a usable voice identifier.',
        });
        return;
      }

      res.json({
        voice: {
          id: voiceIdentifier,
          name: created.display_name || name,
          language,
          createdAt: Date.now(),
          expireTime: created.expire_time,
          stored,
          cloneMode: 'replicated',
        },
      });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(access.customKey));
      console.error('[Voice Clone Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message, code: details.code });
    }
  });

  // SSRF-safe validation for user-supplied custom GPU cloning endpoints (Colab, Kaggle, Modal, RunPod, etc.)
  function isPrivateOrReservedIp(rawIp: string): boolean {
    const ip = rawIp.trim().toLowerCase();
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    }

    if (net.isIPv4(ip)) {
      const parts = ip.split('.').map((p) => Number(p));
      if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
        return true;
      }
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      if (a >= 224) return true;
      return false;
    }

    if (net.isIPv6(ip)) {
      if (ip === '::' || ip === '::1') return true;
      if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
      if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
        return true;
      }
      if (ip.startsWith('ff')) return true;
      return false;
    }

    return true;
  }

  async function validateExternalGpuUrl(rawUrl: unknown): Promise<string> {
    if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
      throw new Error('Please enter a valid public HTTPS GPU server URL.');
    }
    const trimmed = rawUrl.trim().slice(0, 512);
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error('Invalid GPU server URL format. Example: https://your-gpu-app.modal.run');
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Only http:// or https:// GPU server URLs are supported.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('Embedded credentials in the GPU URL are not allowed. Use the optional token field instead.');
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal'
    ) {
      throw new Error('Local or internal addresses cannot be reached. Use a public HTTPS tunnel or cloud GPU URL.');
    }

    if (net.isIP(hostname)) {
      if (isPrivateOrReservedIp(hostname)) {
        throw new Error('Private or loopback IP addresses are blocked. Use a public cloud GPU endpoint.');
      }
    } else {
      let resolved: Array<{ address: string; family: number }>;
      try {
        resolved = await dns.lookup(hostname, { all: true, verbatim: true });
      } catch {
        throw new Error(`Could not resolve GPU server host "${hostname}". Check that your server is running and public.`);
      }
      if (!resolved || resolved.length === 0) {
        throw new Error(`Could not resolve GPU server host "${hostname}".`);
      }
      for (const record of resolved) {
        if (isPrivateOrReservedIp(record.address)) {
          throw new Error('The GPU hostname resolved to a private address and was blocked.');
        }
      }
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  }

  function sanitizeGpuBearerToken(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    return raw.trim().replace(/[^\x21-\x7E]/g, '').slice(0, 512);
  }

  // Test connectivity to a user-supplied custom zero-shot cloning GPU server (GET /health)
  app.post('/api/gpu/test', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body ?? {}) as { endpointUrl?: unknown; authToken?: unknown };
    let baseUrl: string;
    try {
      baseUrl = await validateExternalGpuUrl(body.endpointUrl);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid GPU server URL.',
      });
      return;
    }

    const authToken = sanitizeGpuBearerToken(body.authToken);
    const headers: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
    };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const targetUrl = `${baseUrl}/health`;
      const upstream = await fetch(targetUrl, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!upstream.ok) {
        res.status(502).json({
          ok: false,
          latencyMs,
          error: `GPU server responded with HTTP ${upstream.status} at /health.`,
        });
        return;
      }
      const rawText = (await upstream.text().catch(() => '')).slice(0, 240);
      let info = 'Connected and ready';
      try {
        const parsed = JSON.parse(rawText) as { model?: unknown; status?: unknown; engine?: unknown };
        const label =
          typeof parsed.model === 'string'
            ? parsed.model
            : typeof parsed.engine === 'string'
              ? parsed.engine
              : typeof parsed.status === 'string'
                ? parsed.status
                : '';
        if (label) info = label.slice(0, 80);
      } catch {
        if (rawText.trim()) info = rawText.trim().slice(0, 80);
      }
      res.json({ ok: true, latencyMs, info });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Connection timed out after 12s. Make sure your GPU server is awake and publicly reachable.'
          : err instanceof Error
            ? `Could not reach GPU server: ${err.message}`
            : 'Could not reach GPU server.';
      res.status(502).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  // Synthesize speech via a user-supplied custom zero-shot cloning GPU server (POST /synthesize)
  app.post(
    '/api/tts/custom-gpu',
    requireGoogleAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body ?? {}) as {
        endpointUrl?: unknown;
        authToken?: unknown;
        text?: unknown;
        language?: unknown;
        referenceAudioBase64?: unknown;
        referenceText?: unknown;
        speed?: unknown;
        pitch?: unknown;
        voiceName?: unknown;
      };

      let baseUrl: string;
      try {
        baseUrl = await validateExternalGpuUrl(body.endpointUrl);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Invalid GPU server URL.',
        });
        return;
      }

      const rawScript = typeof body.text === 'string' ? body.text.trim() : '';
      const cleanText = stripInlineTagsKeepLines(rawScript).trim();
      if (!cleanText) {
        res.status(400).json({ error: 'Enter spoken script text before generating.' });
        return;
      }
      if (cleanText.length > 6000) {
        res.status(400).json({
          error: 'Script is too long for a single take (maximum 6,000 characters).',
        });
        return;
      }

      const referenceAudioBase64 =
        typeof body.referenceAudioBase64 === 'string' ? body.referenceAudioBase64.trim() : '';
      if (!referenceAudioBase64 || referenceAudioBase64.length > 12 * 1024 * 1024) {
        res.status(400).json({
          error: 'Valid reference voice audio (cleaned 24kHz WAV) is required for custom GPU cloning.',
        });
        return;
      }

      const language = body.language === 'en' ? 'en' : 'bn';
      const referenceText =
        typeof body.referenceText === 'string' ? body.referenceText.trim().slice(0, 1200) : '';
      const speed =
        typeof body.speed === 'number' && Number.isFinite(body.speed)
          ? Math.max(0.5, Math.min(3, body.speed))
          : 1;
      const pitch =
        typeof body.pitch === 'number' && Number.isFinite(body.pitch)
          ? Math.max(-10, Math.min(10, Math.round(body.pitch)))
          : 0;
      const voiceName =
        typeof body.voiceName === 'string' ? body.voiceName.trim().slice(0, 60) : 'Custom Clone';

      const authToken = sanitizeGpuBearerToken(body.authToken);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'audio/wav, audio/mpeg, application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 115000);
      const maxResponseBytes = 28 * 1024 * 1024;

      try {
        const upstream = await fetch(`${baseUrl}/synthesize`, {
          method: 'POST',
          headers,
          redirect: 'error',
          signal: controller.signal,
          body: JSON.stringify({
            text: cleanText,
            language,
            referenceAudioBase64,
            referenceText,
            speed,
            pitch,
            voiceName,
          }),
        });

        if (!upstream.ok) {
          const errSnippet = (await upstream.text().catch(() => '')).slice(0, 320);
          res.status(502).json({
            error: `Custom GPU server returned HTTP ${upstream.status}${errSnippet ? `: ${errSnippet}` : ''}`,
          });
          return;
        }

        const contentLength = Number(upstream.headers.get('content-length') || 0);
        if (contentLength > maxResponseBytes) {
          res.status(502).json({
            error: 'Custom GPU server audio response exceeded the 28 MB safety limit.',
          });
          return;
        }

        const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
        let audioBase64 = '';
        let mimeType = 'audio/wav';

        if (contentType.includes('application/json')) {
          const jsonText = await upstream.text();
          if (jsonText.length > maxResponseBytes * 1.45) {
            res.status(502).json({
              error: 'Custom GPU JSON audio payload exceeded the safety limit.',
            });
            return;
          }
          const parsed = JSON.parse(jsonText) as {
            audioBase64?: unknown;
            audio_base64?: unknown;
            mimeType?: unknown;
            mime_type?: unknown;
            error?: unknown;
          };
          if (typeof parsed.error === 'string' && parsed.error.trim()) {
            res.status(502).json({ error: `Custom GPU error: ${parsed.error.trim().slice(0, 300)}` });
            return;
          }
          audioBase64 =
            typeof parsed.audioBase64 === 'string'
              ? parsed.audioBase64.trim()
              : typeof parsed.audio_base64 === 'string'
                ? parsed.audio_base64.trim()
                : '';
          mimeType =
            typeof parsed.mimeType === 'string'
              ? parsed.mimeType
              : typeof parsed.mime_type === 'string'
                ? parsed.mime_type
                : 'audio/wav';
        } else {
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (buf.byteLength === 0) {
            res.status(502).json({ error: 'Custom GPU server returned empty audio bytes.' });
            return;
          }
          if (buf.byteLength > maxResponseBytes) {
            res.status(502).json({
              error: 'Custom GPU audio response exceeded the 28 MB safety limit.',
            });
            return;
          }
          audioBase64 = buf.toString('base64');
          mimeType = contentType.startsWith('audio/') ? contentType.split(';')[0] : 'audio/wav';
        }

        if (!audioBase64) {
          res.status(502).json({
            error: 'Custom GPU server did not return valid audio data. Expected audio/wav bytes or { audioBase64 } JSON.',
          });
          return;
        }

        const actualDurationSec = measureAudioDurationSeconds(audioBase64, mimeType);
        res.json({
          audioBase64,
          mimeType,
          model: 'custom-gpu-clone',
          actualDurationSec,
        });
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'AbortError'
            ? 'Custom GPU synthesis timed out after 115s. Try shorter text or check GPU load.'
            : err instanceof Error
              ? `Custom GPU synthesis failed: ${err.message}`
              : 'Custom GPU synthesis failed.';
        res.status(502).json({ error: msg });
      } finally {
        clearTimeout(timer);
      }
    }
  );

  // Delete a stored cloned voice from Gemini Voices API (requires user's own key for remote delete)
  app.delete('/api/voices/:id', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rawId = req.params.id;
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || !id.startsWith('voice_')) {
      res.json({ deleted: true });
      return;
    }

    let customKey: string | undefined;
    try {
      customKey = extractCustomApiKey(req);
    } catch {
      res.json({ deleted: true });
      return;
    }

    if (!customKey) {
      res.json({ deleted: true });
      return;
    }

    try {
      const ai = getGenAIClient(req);
      await ai.voices.delete(id);
      res.json({ deleted: true });
    } catch (err) {
      const details = extractErrorDetails(err, true);
      if (details.status === 404) {
        res.json({ deleted: true });
        return;
      }
      console.error('[Voice Delete Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message, code: details.code });
    }
  });

  app.post('/api/emotions/analyze', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    const access = ensureApiAccessOrRespond(req, res, 'Auto-Emotion analysis');
    if (!access) return;

    const body = (req.body ?? {}) as AnalyzeEmotionsRequestBody;
    const script = typeof body.script === 'string' ? body.script.trim() : '';
    if (!script) {
      res.status(400).json({ error: 'Please enter a script before analyzing emotions.' });
      return;
    }
    if (script.length > 6000) {
      res.status(400).json({
        error: 'Script exceeds the 6,000-character limit for emotion analysis.',
      });
      return;
    }

    const language = body.language === 'en' ? 'en' : 'bn';
    const voiceMode = body.voiceMode === 'dual' ? 'dual' : 'single';
    const label1 =
      typeof body.speaker1Label === 'string' && body.speaker1Label.trim().length > 0
        ? body.speaker1Label.trim().slice(0, 32)
        : 'Speaker 1';
    const label2 =
      typeof body.speaker2Label === 'string' && body.speaker2Label.trim().length > 0
        ? body.speaker2Label.trim().slice(0, 32)
        : 'Speaker 2';
    const safeLabel2 = label2.toLowerCase() === label1.toLowerCase() ? `${label2} 2` : label2;

    const preparedInput =
      voiceMode === 'dual'
        ? parseDualDialogueTurns(script, label1, safeLabel2)
            .map((t) => `${t.speaker}: ${t.text}`)
            .join('\n')
        : script;

    if (!preparedInput.trim()) {
      res.status(400).json({ error: 'Could not find spoken lines in your script.' });
      return;
    }

    const model = 'gemini-3.5-flash-lite';
    const demoStatus = getDemoStatus(access.uid, Boolean(access.customKey));

    try {
      const ai = getStandardGenAIClient(req);
      const analysisPrompt = `You are a voiceover emotion director (like ElevenLabs Emotional Direction).
Break this ${language === 'bn' ? 'Bengali (Bangla)' : 'English'} ${
        voiceMode === 'dual' ? 'dual-speaker dialogue' : 'single-speaker voiceover'
      } into natural emotional beats (max 24 beats).

RULES:
1. Keep EXACT original spoken wording in "text" (${
        language === 'bn' ? 'Bangla Unicode + English loanwords' : 'English'
      }). Never translate, rewrite, or drop words.
2. Put ONLY clean spoken words in "text" (no speaker prefixes or <tags>).
3. ${
        voiceMode === 'dual'
          ? `Set "speaker" on each beat to "${label1}" or "${safeLabel2}".`
          : 'Omit "speaker".'
      }
4. "emotion" must be one of: excited, warm, curious, suspense, serious, sad, angry, playful, calm, dramatic.
5. "styleNote": concise 4-10 word vocal delivery direction in English.
6. "reaction": none, breath, laugh, or gasp. "reactionPosition": before or after.

SCRIPT:
${preparedInput}`;

      const interaction = await withTimeout(
        (
          ai.interactions.create as unknown as (
            params: Record<string, unknown>
          ) => Promise<{ output_text?: string }>
        )({
          model,
          input: analysisPrompt,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  speaker: { type: 'string' },
                  text: { type: 'string' },
                  emotion: { type: 'string' },
                  styleNote: { type: 'string' },
                  reaction: { type: 'string' },
                  reactionPosition: { type: 'string' },
                },
                required: ['text', 'emotion', 'styleNote', 'reaction', 'reactionPosition'],
              },
            },
          },
          store: false,
        }),
        20000,
        'Emotion analysis timed out.'
      );

      const parsedRaw: unknown = parseJsonFromModelText<unknown>(interaction.output_text, []);

      let beats = sanitizeEmotionBeats(parsedRaw, voiceMode, label1, safeLabel2);
      if (beats.length === 0) {
        beats = buildFallbackEmotionBeats(script, voiceMode, label1, safeLabel2);
      }

      res.json({ beats, model, demoStatus });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(access.customKey));
      if (
        (details.status === 400 && details.code === 'API_KEY_INVALID') ||
        details.status === 401 ||
        details.status === 403 ||
        details.status === 429
      ) {
        console.error('[Emotion Analysis Error]', details.status, details.message);
        res
          .status(details.status)
          .json({ error: details.message, code: details.code, demoStatus });
        return;
      }

      console.warn('[Emotion Analysis Fallback]', details.message);
      const beats = buildFallbackEmotionBeats(script, voiceMode, label1, safeLabel2);
      res.json({ beats, model: 'fallback-director', demoStatus });
    }
  });

  app.post('/api/emotions/tag-script', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    const access = ensureApiAccessOrRespond(req, res, 'Add Auto Emotion');
    if (!access) return;

    const body = (req.body ?? {}) as TagScriptRequestBody;
    const rawScript = typeof body.script === 'string' ? body.script.trim() : '';
    if (!rawScript) {
      res.status(400).json({ error: 'Please write or paste a script before adding auto-emotions.' });
      return;
    }
    if (rawScript.length > 5500) {
      res.status(400).json({
        error: 'Script is too long to auto-tag (maximum 5,500 characters).',
      });
      return;
    }

    const cleanScript = stripInlineTagsKeepLines(rawScript);
    if (!cleanScript) {
      res.status(400).json({ error: 'No spoken text found in the script box.' });
      return;
    }

    const language = body.language === 'en' ? 'en' : 'bn';
    const voiceMode = body.voiceMode === 'dual' ? 'dual' : 'single';
    const model = 'gemini-3.5-flash-lite';
    const demoStatus = getDemoStatus(access.uid, Boolean(access.customKey));

    const normalizeWords = (s: string) =>
      stripInlineTagsKeepLines(s)
        .replace(/\s+/g, ' ')
        .trim();

    try {
      const ai = getStandardGenAIClient(req);

      const prompt = `You are an ElevenLabs v3 Audio Tagging Director.
Insert accurate ElevenLabs-style inline audio tags inside [square brackets] into this ${
        language === 'bn' ? 'Bengali (Bangla)' : 'English'
      } ${voiceMode === 'dual' ? 'dual-speaker dialogue' : 'script'} based on the exact emotional flow.

TAGS:
Emotions/delivery: [excited], [angry], [furious], [sad], [crying], [empathetic], [curious], [surprised], [suspense], [scared], [nervous], [serious], [authoritative], [warm], [playful], [sarcastic], [whisper], [soft], [urgent], [calm], [dramatic], [confident], [tired], [romantic], [fast], [slow]
Reactions/timing: [laugh], [chuckle], [gasp], [sigh], [breath], [pause]

RULES:
1. Keep 100% of the exact original spoken words unchanged. Never translate, rewrite, add, or drop spoken words.
2. NEVER write literal reaction words like "haha", "hehe", "humm", "hmm" into spoken text — ONLY use [laugh], [chuckle], [gasp], [sigh], [breath], [pause].
3. Insert 1-2 expressive [tag] markers per sentence/beat at natural shifts.
4. ${
        voiceMode === 'dual'
          ? 'Keep Speaker 1: / Speaker 2: labels and newlines intact; place tags AFTER the colon (e.g., "Speaker 1: [excited] ...").'
          : 'Preserve original line breaks.'
      }
5. Return JSON: { "taggedScript": "..." }.

SCRIPT:
${cleanScript}`;

      const interaction = await withTimeout(
        (
          ai.interactions.create as unknown as (
            params: Record<string, unknown>
          ) => Promise<{ output_text?: string }>
        )({
          model,
          input: prompt,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                taggedScript: { type: 'string' },
              },
              required: ['taggedScript'],
            },
          },
          store: false,
        }),
        18000,
        'Auto-emotion tagging timed out.'
      );

      const parsed = parseJsonFromModelText<{ taggedScript?: unknown }>(
        interaction.output_text,
        {}
      );
      const candidateTagged =
        typeof parsed.taggedScript === 'string' ? parsed.taggedScript.trim() : '';

      const originalNormalized = normalizeWords(cleanScript);
      const candidateNormalized = normalizeWords(candidateTagged);
      const hasTags = /\[[a-zA-Z][a-zA-Z0-9\s_-]{0,36}\]/.test(candidateTagged);

      let finalTaggedScript = candidateTagged;
      if (
        !candidateTagged ||
        !hasTags ||
        candidateNormalized.length < originalNormalized.length * 0.8 ||
        candidateNormalized.length > originalNormalized.length * 1.25
      ) {
        finalTaggedScript = buildSmartFallbackTaggedScript(cleanScript);
      }

      const matchedTags = finalTaggedScript.match(INLINE_AUDIO_TAG_REGEX) ?? [];
      res.json({
        taggedScript: finalTaggedScript.slice(0, 6000),
        tagsCount: matchedTags.length,
        model,
        demoStatus,
      });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(access.customKey));
      if (
        (details.status === 400 && details.code === 'API_KEY_INVALID') ||
        details.status === 401 ||
        details.status === 403 ||
        details.status === 429
      ) {
        console.error('[Tag Script Error]', details.status, details.message);
        res
          .status(details.status)
          .json({ error: details.message, code: details.code, demoStatus });
        return;
      }

      console.warn('[Tag Script Fast Fallback]', details.message);
      const fallbackTagged = buildSmartFallbackTaggedScript(cleanScript);
      const matchedTags = fallbackTagged.match(INLINE_AUDIO_TAG_REGEX) ?? [];
      res.json({
        taggedScript: fallbackTagged.slice(0, 6000),
        tagsCount: matchedTags.length,
        model: 'smart-local-tagger',
        demoStatus,
      });
    }
  });

  app.post('/api/tts', requireGoogleAuth, async (req: AuthenticatedRequest, res: Response) => {
    const access = ensureApiAccessOrRespond(req, res, 'voice generation');
    if (!access) return;

    const body = (req.body ?? {}) as TtsRequestBody;

    const script = typeof body.script === 'string' ? body.script.trim() : '';
    if (!script) {
      res.status(400).json({ error: 'Please enter a Bangla or English script before generating voice.' });
      return;
    }
    if (script.length > 6000) {
      res.status(400).json({
        error: 'Script is too long for a single take (maximum 6,000 characters). Split it into two continuous takes for best clarity.',
      });
      return;
    }

    const language = body.language === 'en' ? 'en' : 'bn';
    const tonePreset =
      typeof body.tonePreset === 'string' &&
      ['viral', 'tech', 'storytelling', 'auto', 'custom'].includes(body.tonePreset)
        ? body.tonePreset
        : 'viral';
    const customTone =
      typeof body.customTone === 'string' ? body.customTone.slice(0, 500) : '';
    const voiceMode = body.voiceMode === 'dual' ? 'dual' : 'single';
    const rawPitch = typeof body.pitch === 'number' && Number.isFinite(body.pitch) ? body.pitch : 0;
    const pitch = Math.max(-10, Math.min(10, Math.round(rawPitch)));
    const rawStability =
      typeof body.stability === 'number' && Number.isFinite(body.stability)
        ? body.stability
        : 65;
    const stability = Math.max(0, Math.min(100, Math.round(rawStability)));

    const speaker1Resolved = resolveVoiceSelection(
      body.speaker1Voice,
      'Sulafat',
      body.speaker1Design
    );
    const speaker2Resolved = resolveVoiceSelection(
      body.speaker2Voice,
      'Iapetus',
      body.speaker2Design
    );

    const label1 =
      typeof body.speaker1Label === 'string' && body.speaker1Label.trim().length > 0
        ? body.speaker1Label.trim().slice(0, 32)
        : 'Speaker 1';
    const label2 =
      typeof body.speaker2Label === 'string' && body.speaker2Label.trim().length > 0
        ? body.speaker2Label.trim().slice(0, 32)
        : 'Speaker 2';

    const safeLabel2 = label2.toLowerCase() === label1.toLowerCase() ? `${label2} 2` : label2;
    const hasInlineTags = /\[[a-zA-Z][a-zA-Z0-9\s_-]{0,36}\]/.test(script);
    const emotionBeats =
      tonePreset === 'auto'
        ? sanitizeEmotionBeats(body.emotionBeats, voiceMode, label1, safeLabel2)
        : [];
    const useEmotionBeats = tonePreset === 'auto' && emotionBeats.length > 0 && !hasInlineTags;

    const styleInstruction1 = composeStyleInstruction(
      language,
      tonePreset,
      customTone,
      speaker1Resolved.personaDirection,
      pitch,
      stability
    );
    const styleInstruction2 = composeStyleInstruction(
      language,
      tonePreset,
      customTone,
      speaker2Resolved.personaDirection,
      pitch,
      stability
    );

    const executeTtsGeneration = async () => {
      const usingCustomKey = Boolean(access.customKey);

      if (!usingCustomKey) {
        const currentDemo = getDemoStatus(access.uid, false);
        if (currentDemo.demoRemainingSec <= 0) {
          res.status(402).json({
            error:
              'Your 2-minute (120s) free demo is complete! Add your own free Gemini API key in the top bar to generate unlimited voiceovers.',
            code: 'API_KEY_REQUIRED',
            demoStatus: currentDemo,
          });
          return;
        }

        const estSec = estimateSpokenSeconds(script);
        if (estSec > currentDemo.demoRemainingSec + 8) {
          res.status(400).json({
            error: `This script (~${estSec}s) exceeds your remaining free demo (${Math.round(currentDemo.demoRemainingSec)}s left). Shorten the script for the free demo, or add your own free Gemini API key in the top bar for unlimited voice length.`,
            code: currentDemo.demoRemainingSec < 12 ? 'API_KEY_REQUIRED' : 'DEMO_LENGTH_EXCEEDED',
            demoStatus: currentDemo,
          });
          return;
        }
      }

      try {
        const ai = getGenAIClient(req);

        if (voiceMode === 'dual') {
          const turns = useEmotionBeats
            ? emotionBeats.map((beat, idx) => ({
                speaker: beat.speaker ?? (idx % 2 === 0 ? label1 : safeLabel2),
                text: formatBeatTextWithReaction(beat.text, beat.reaction, beat.reactionPosition),
                emotion: beat.emotion,
                styleNote: beat.styleNote,
              }))
            : parseDualDialogueTurns(script, label1, safeLabel2).map((turn) => ({
                speaker: turn.speaker,
                text: turn.text,
                emotion: '',
                styleNote: '',
              }));

          if (turns.length === 0) {
            res.status(400).json({
              error: 'Could not detect any spoken lines in your dual dialogue script. Add dialogue text after Speaker 1: and Speaker 2:.',
            });
            return;
          }

          const parts: Array<{ text: string; speechMetadata: { speaker: string; style: string } }> = [];

          for (const turn of turns) {
            const isSecondSpeaker = turn.speaker === safeLabel2;
            const persona = isSecondSpeaker
              ? speaker2Resolved.personaDirection
              : speaker1Resolved.personaDirection;
            const baseTurnStyle = isSecondSpeaker ? styleInstruction2 : styleInstruction1;

            if (useEmotionBeats) {
              parts.push({
                text: `${turn.speaker}: ${turn.text}`,
                speechMetadata: {
                  speaker: turn.speaker,
                  style: composeBeatStyleInstruction(
                    language,
                    turn.emotion,
                    turn.styleNote,
                    persona,
                    pitch,
                    stability
                  ),
                },
              });
            } else if (/\[[a-zA-Z][a-zA-Z0-9\s_-]{0,36}\]/.test(turn.text)) {
              const subParts = buildPartsFromTaggedText(
                turn.text,
                language,
                baseTurnStyle,
                persona,
                pitch,
                stability,
                turn.speaker
              );
              for (const sub of subParts) {
                parts.push({
                  text: sub.text,
                  speechMetadata: {
                    speaker: turn.speaker,
                    style: sub.speechMetadata.style,
                  },
                });
              }
            } else {
              parts.push({
                text: `${turn.speaker}: ${turn.text}`,
                speechMetadata: {
                  speaker: turn.speaker,
                  style: baseTurnStyle,
                },
              });
            }
          }

          if (parts.length === 0) {
            res.status(400).json({
              error: 'No spoken words found after stripping emotion tags. Please include spoken text alongside tags.',
            });
            return;
          }

          const fallbackDialogueTranscript = turns
            .map((t) => `${t.speaker}: ${stripInlineTagsKeepLines(t.text)}`)
            .join('\n');

          const result = await withTimeout(
            runDualSpeakerTts(
              ai,
              parts,
              label1,
              speaker1Resolved.apiVoiceId,
              safeLabel2,
              speaker2Resolved.apiVoiceId,
              fallbackDialogueTranscript
            ),
            115000,
            'Voice generation timed out. Try shortening the script or checking your connection.'
          );

          const { audioBase64, mimeType } = result;
          const actualDurationSec = measureAudioDurationSeconds(audioBase64, mimeType);
          const updatedDemoStatus = usingCustomKey
            ? getDemoStatus(access.uid, true)
            : recordDemoUsageSeconds(access.uid, actualDurationSec);

          res.json({
            audioBase64,
            mimeType,
            model: result.model,
            actualDurationSec,
            demoStatus: updatedDemoStatus,
          });
          return;
        }

        // Cloned, Voice Design, Auto-Emotion / Inline Audio Tags & fine-tuned parameter voices use flagship gemini-3.8-flash-tts
        const hasCustomVoiceTuning = pitch !== 0 || Math.abs(stability - 65) >= 15;
        const model =
          hasInlineTags ||
          tonePreset === 'auto' ||
          hasCustomVoiceTuning ||
          speaker1Resolved.useDesignModel ||
          isClonedVoiceId(speaker1Resolved.apiVoiceId)
            ? 'gemini-3.8-flash-tts'
            : 'gemini-3.8-flash-lite-tts';

        const singleParts = useEmotionBeats
          ? emotionBeats.map((beat) => ({
              text: formatBeatTextWithReaction(beat.text, beat.reaction, beat.reactionPosition),
              speechMetadata: {
                style: composeBeatStyleInstruction(
                  language,
                  beat.emotion,
                  beat.styleNote,
                  speaker1Resolved.personaDirection,
                  pitch,
                  stability
                ),
              },
            }))
          : hasInlineTags
            ? buildPartsFromTaggedText(
                script,
                language,
                styleInstruction1,
                speaker1Resolved.personaDirection,
                pitch,
                stability
              )
            : [
                {
                  text: script,
                  speechMetadata: {
                    style: styleInstruction1,
                  },
                },
              ];

        if (singleParts.length === 0) {
          res.status(400).json({
            error: 'No spoken words found after removing inline emotion tags. Please add spoken text.',
          });
          return;
        }

        const result = await withTimeout(
          runSingleSpeakerTts(
            ai,
            model,
            singleParts,
            speaker1Resolved.apiVoiceId,
            resolveBcp47Language(language, body.speaker1Voice),
            stripInlineTagsKeepLines(script),
            styleInstruction1
          ),
          115000,
          'Voice generation timed out. Try shortening the script or checking your connection.'
        );

        const { audioBase64, mimeType } = result;
        const actualDurationSec = measureAudioDurationSeconds(audioBase64, mimeType);
        const updatedDemoStatus = usingCustomKey
          ? getDemoStatus(access.uid, true)
          : recordDemoUsageSeconds(access.uid, actualDurationSec);

        res.json({
          audioBase64,
          mimeType,
          model: result.model,
          actualDurationSec,
          demoStatus: updatedDemoStatus,
        });
      } catch (err) {
        const details = extractErrorDetails(err, usingCustomKey);
        console.error('[TTS Error]', details.status, details.message);
        res.status(details.status).json({
          error: details.message,
          code: details.code,
          demoStatus: getDemoStatus(access.uid, usingCustomKey),
        });
      }
    };

    if (access.customKey) {
      await executeTtsGeneration();
    } else {
      await withDemoLock(access.uid, executeTtsGeneration);
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Prevent @vite/client from opening a failing HMR WebSocket to port 24678 when HMR is disabled
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    accept() {},
    prune() {},
    dispose() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
    data: {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay {
  constructor() {}
}
      `.trim());
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('version.json') ||
            filePath.endsWith('index.html')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Voiceover Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Voiceover Studio server:', err);
  process.exit(1);
});
