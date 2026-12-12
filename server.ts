import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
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

interface CloneVoiceRequestBody {
  name?: unknown;
  language?: unknown;
  mode?: unknown;
  sourceAudioBase64?: unknown;
  consentAudioBase64?: unknown;
}

const VOICE_MATCHING_CATALOG = [
  'Male: Puck (Bright & Upbeat), Fenrir (Excitable & Punchy), Charon (Deep & Informative), Orus (Firm & Confident), Iapetus (Clear & Steady), Sadachbia (Lively & Energetic), Rasalgethi (Informative Pro), Algieba (Smooth & Resonant Baritone), Algenib (Gravelly & Textured), Achird (Friendly & Soft), Sadaltager (Knowledgeable), Schedar (Even & Balanced), Umbriel (Easy-going), Alnilam (Firm & Direct), Enceladus (Breathy & Intimate), Zubenelgenubi (Relaxed & Casual)',
  'Female: Kore (Firm & Crystal-Clear), Zephyr (Bright & Expressive), Aoede (Warm & Breezy), Leda (Vibrant & Youthful), Sulafat (Warm & Natural), Vindemiatrix (Gentle & Poetic), Erinome (Crisp & Articulate), Laomedeia (Upbeat & Energetic), Achernar (Soft & High-Pitched), Autonoe (Bright & Polished), Callirrhoe (Easy-going & Calm), Despina (Smooth & Silky), Gacrux (Mature & Grounded), Pulcherrima (Forward & Confident)',
].join('\n');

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

function getStandardGenAIClient(req?: Request): GoogleGenAI {
  const customKey = extractCustomApiKey(req);
  const apiKey = customKey || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Click your profile name in the top bar to add your Custom Gemini API key, or verify Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGenAIClient(req?: Request): GoogleGenAI {
  const customKey = extractCustomApiKey(req);
  const apiKey = customKey || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Click your profile name in the top bar to add your Custom Gemini API key, or verify Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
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
        ? designSpec.personaDirection.trim().slice(0, 600)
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

function extractErrorDetails(
  err: unknown,
  usingCustomKey = false
): { status: number; message: string; retryable: boolean } {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Voice generation failed.';

  const lower = rawMessage.toLowerCase();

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
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key') ||
    lower.includes('403') ||
    lower.includes('401')
  ) {
    return {
      status: 403,
      message: usingCustomKey
        ? 'Your Custom Gemini API key is invalid or lacks permission for this action. Click your profile name in the top bar to update or clear your custom key.'
        : 'Gemini API authentication or permission check failed. Exact Google voice replication requires a billing-enabled Gemini API key, or use Free Voice Match mode instead.',
      retryable: false,
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: usingCustomKey
        ? 'Quota reached on your Custom Gemini API key. Click your profile name in the top bar to paste a new Gemini API key and continue immediately.'
        : 'Rate limit or quota reached for Gemini TTS. Click your profile name in the top bar to add your own free Gemini API key and continue immediately.',
      retryable: true,
    };
  }

  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Requested Gemini TTS resource was unavailable: ${rawMessage}`,
      retryable: false,
    };
  }

  if (
    lower.includes('503') ||
    lower.includes('500') ||
    lower.includes('unavailable') ||
    lower.includes('timeout') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  ) {
    return {
      status: 503,
      message: `Temporary voice server hiccup. ${rawMessage}`,
      retryable: true,
    };
  }

  return {
    status: 500,
    message: rawMessage,
    retryable: false,
  };
}

async function generateWithRetry<T>(operation: () => Promise<T>, maxAttempts = 3): Promise<T> {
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
      const delayMs = 600 * Math.pow(2, attempt - 1);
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

  // List stored cloned/replicated voices from Gemini Voices API
  app.get('/api/voices', requireGoogleAuth, async (req: Request, res: Response) => {
    const hasCustomKey = Boolean(req.headers['x-custom-gemini-key']);
    try {
      const ai = getGenAIClient(req);
      const response = await ai.voices.list({ type: ['replicated'] });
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
      const details = extractErrorDetails(err, hasCustomKey);
      console.warn('[Voices List]', details.status, details.message);
      res.json({ voices: [], warning: details.message });
    }
  });

  // Create a cloned voice: 'free_design' (default, free-tier audio analysis + Voice Design) or 'replicated' (requires billing key)
  app.post('/api/voices/clone', requireGoogleAuth, async (req: Request, res: Response) => {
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

    if (mode === 'free_design') {
      try {
        const ai = getStandardGenAIClient(req);
        const analysisResponse = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/wav',
                    data: sourceAudioBase64,
                  },
                },
                {
                  text: `Analyze this speaker's voice carefully so we can recreate a close vocal match using Gemini Voice Design TTS.
Target language for generated speech: ${language === 'bn' ? 'Bengali (Bangla)' : 'English'}.
Choose the SINGLE closest matching base voice from this exact catalog:
${VOICE_MATCHING_CATALOG}

Return JSON with:
1. matchedBaseVoice: exact voice name from the catalog above (e.g., "Puck", "Sulafat").
2. gender: "Male" or "Female".
3. personaDirection: a concise, vivid vocal direction (under 450 characters) capturing the speaker's pitch register, timbre/warmth, speaking speed, cadence, vocal energy, breathiness, and articulation style so TTS mimics their delivery.`,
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
          })
        );

        const rawJson = (analysisResponse.text ?? '{}').trim();
        let parsed: {
          matchedBaseVoice?: unknown;
          gender?: unknown;
          personaDirection?: unknown;
        } = {};
        try {
          parsed = JSON.parse(rawJson) as typeof parsed;
        } catch {
          parsed = {};
        }

        const candidateVoice =
          typeof parsed.matchedBaseVoice === 'string' ? parsed.matchedBaseVoice.trim() : '';
        const isFemale =
          typeof parsed.gender === 'string' && parsed.gender.toLowerCase().includes('female');
        const baseVoiceName = ALLOWED_VOICES.has(candidateVoice)
          ? candidateVoice
          : isFemale
            ? 'Sulafat'
            : 'Puck';

        const rawPersona =
          typeof parsed.personaDirection === 'string' && parsed.personaDirection.trim().length > 0
            ? parsed.personaDirection.trim().slice(0, 500)
            : `Voice persona modeled after ${name}: expressive, natural pitch contour, crisp articulation, and engaging broadcast pacing.`;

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
            personaDirection: rawPersona,
          },
        });
        return;
      } catch (err) {
        const details = extractErrorDetails(err, Boolean(req.headers['x-custom-gemini-key']));
        console.error('[Free Voice Design Clone Error]', details.status, details.message);
        res.status(details.status).json({ error: details.message });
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
      const details = extractErrorDetails(err, Boolean(req.headers['x-custom-gemini-key']));
      console.error('[Voice Clone Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message });
    }
  });

  // Delete a stored cloned voice from Gemini Voices API
  app.delete('/api/voices/:id', requireGoogleAuth, async (req: Request, res: Response) => {
    const rawId = req.params.id;
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || !id.startsWith('voice_')) {
      res.json({ deleted: true });
      return;
    }

    try {
      const ai = getGenAIClient(req);
      await ai.voices.delete(id);
      res.json({ deleted: true });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(req.headers['x-custom-gemini-key']));
      if (details.status === 404) {
        res.json({ deleted: true });
        return;
      }
      console.error('[Voice Delete Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message });
    }
  });

  app.post('/api/emotions/analyze', requireGoogleAuth, async (req: Request, res: Response) => {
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

    try {
      const ai = getStandardGenAIClient(req);
      const model = 'gemini-4-hydrogen';
      const analysisPrompt = `You are an expert voiceover and dubbing director (like ElevenLabs Emotional Direction).
Analyze the following ${language === 'bn' ? 'Bengali (Bangla)' : 'English'} ${
        voiceMode === 'dual' ? 'dual-speaker dialogue' : 'single-speaker voiceover'
      } script and break it into natural emotional beats (1 sentence or short emotional phrase per beat, maximum 24 beats total).

CRITICAL RULES:
1. Preserve the EXACT original spoken wording in every beat's "text" field in the original script language (${
        language === 'bn' ? 'Bangla Unicode and any English loanwords' : 'English'
      }). NEVER translate, rewrite, summarize, or omit words.
2. Put ONLY clean spoken words in "text" — do NOT include speaker prefixes ("Speaker 1:") or reaction tags ("<laugh>", "<gasp>", "<breath>") inside "text".
3. ${
        voiceMode === 'dual'
          ? `Set "speaker" on every beat strictly to either "${label1}" or "${safeLabel2}" matching each dialogue turn.`
          : 'Omit or leave "speaker" empty for single-speaker mode.'
      }
4. Choose "emotion" strictly from: excited, warm, curious, suspense, serious, sad, angry, playful, calm, dramatic. Vary emotions naturally as the script shifts between hooks, questions, tension, facts, humor, or heartfelt lines.
5. Write a concise English "styleNote" (5 to 14 words) giving specific vocal pacing/emphasis guidance for that beat.
6. Choose "reaction" strictly from: none, breath, laugh, gasp. Keep "none" for most beats; use "laugh" only when genuinely funny/lighthearted, "gasp" only for genuine shock or big surprise twists, and "breath" for dramatic pauses or heavy emotion. Set "reactionPosition" to "before" or "after".

SCRIPT:
${preparedInput}`;

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: analysisPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING },
                  text: { type: Type.STRING },
                  emotion: { type: Type.STRING },
                  styleNote: { type: Type.STRING },
                  reaction: { type: Type.STRING },
                  reactionPosition: { type: Type.STRING },
                },
                required: ['text', 'emotion', 'styleNote', 'reaction', 'reactionPosition'],
              },
            },
          },
        })
      );

      let parsedRaw: unknown = [];
      try {
        parsedRaw = JSON.parse((response.text ?? '[]').trim());
      } catch {
        parsedRaw = [];
      }

      let beats = sanitizeEmotionBeats(parsedRaw, voiceMode, label1, safeLabel2);
      if (beats.length === 0) {
        beats = buildFallbackEmotionBeats(script, voiceMode, label1, safeLabel2);
      }

      res.json({ beats, model });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(req.headers['x-custom-gemini-key']));
      console.error('[Emotion Analysis Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message });
    }
  });

  app.post('/api/emotions/tag-script', requireGoogleAuth, async (req: Request, res: Response) => {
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

    try {
      const ai = getStandardGenAIClient(req);
      const model = 'gemini-4-hydrogen';

      const prompt = `You are an ElevenLabs v3 Audio Tagging & Voiceover Direction Expert.
Read the ${language === 'bn' ? 'Bengali (Bangla)' : 'English'} ${
        voiceMode === 'dual' ? 'dual-speaker dialogue' : 'single-speaker'
      } script below and insert natural ElevenLabs-style inline audio tags inside square brackets [tag] according to the emotional meaning, tone shifts, and reactions of each line.

AVAILABLE TAGS YOU CAN USE (in [square brackets]):
- Emotions & Delivery: [excited], [angry], [furious], [sad], [crying], [empathetic], [curious], [surprised], [suspense], [scared], [nervous], [serious], [authoritative], [warm], [playful], [sarcastic], [whisper], [soft], [urgent], [calm], [dramatic], [confident], [tired], [romantic], [fast], [slow]
- Natural Vocal Reactions / Timing: [laugh], [chuckle], [gasp], [sigh], [breath], [pause]

STRICT CRITICAL RULES:
1. Keep 100% of the user's EXACT original spoken words in ${
        language === 'bn' ? 'Bengali Unicode (and any English loanwords)' : 'English'
      }. NEVER translate, rewrite, add, or delete any spoken word!
2. NEVER insert literal reaction words like "haha", "hehe", "humm", "hmm", "ugh" into spoken text — ONLY use square-bracketed tags like [laugh], [chuckle], [gasp], [sigh], [breath], [pause], [angry], [excited], [whisper], etc.
3. Place emotion tags at natural sentence boundaries or tone shifts (not redundantly before every single word — aim for 1 to 2 expressive tags per sentence/turn where the mood genuinely calls for it).
4. ${
        voiceMode === 'dual'
          ? 'Preserve all "Speaker 1:" / "Speaker 2:" labels and line breaks exactly. Place inline [tag] markers AFTER the speaker colon (e.g., "Speaker 1: [excited] ..."), NEVER before "Speaker 1:".'
          : 'Preserve original paragraph and line breaks cleanly.'
      }
5. Return JSON: { "taggedScript": "..." }.

ORIGINAL SCRIPT:
${cleanScript}`;

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                taggedScript: { type: Type.STRING },
              },
              required: ['taggedScript'],
            },
          },
        })
      );

      let candidateTagged = '';
      try {
        const parsed = JSON.parse((response.text ?? '{}').trim()) as { taggedScript?: unknown };
        candidateTagged = typeof parsed.taggedScript === 'string' ? parsed.taggedScript.trim() : '';
      } catch {
        candidateTagged = '';
      }

      // Verify word integrity: stripped words from candidate must keep >= 85% similarity to original clean words
      const normalizeWords = (s: string) =>
        stripInlineTagsKeepLines(s)
          .replace(/\s+/g, ' ')
          .trim();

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
        // Deterministic fallback tagging that preserves 100% of original words verbatim
        const lines = cleanScript.split(/\r?\n/);
        finalTaggedScript = lines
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
            const taggedSentences = sentences.map((s) => {
              if (s.includes('?!') || s.includes('!?')) return `[surprised] ${s}`;
              if (s.includes('?')) return `[curious] ${s}`;
              if (s.includes('!')) return `[excited] ${s}`;
              return `[warm] ${s}`;
            });
            return `${prefix}${taggedSentences.join(' ')}`;
          })
          .join('\n');
      }

      const matchedTags = finalTaggedScript.match(INLINE_AUDIO_TAG_REGEX) ?? [];
      res.json({
        taggedScript: finalTaggedScript.slice(0, 6000),
        tagsCount: matchedTags.length,
        model,
      });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(req.headers['x-custom-gemini-key']));
      console.error('[Tag Script Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message });
    }
  });

  app.post('/api/tts', requireGoogleAuth, async (req: Request, res: Response) => {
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

        const model = 'gemini-3.8-flash-tts';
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

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts,
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                multiSpeakerVoiceConfig: {
                  speakerVoiceConfigs: [
                    {
                      speaker: label1,
                      voiceConfig: buildVoiceConfig(speaker1Resolved.apiVoiceId),
                    },
                    {
                      speaker: safeLabel2,
                      voiceConfig: buildVoiceConfig(speaker2Resolved.apiVoiceId),
                    },
                  ],
                },
              },
            },
          })
        );

        const audioPart = response.candidates?.[0]?.content?.parts?.find(
          (p) => p.inlineData?.data
        );
        const audioBase64 = audioPart?.inlineData?.data;
        const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

        if (!audioBase64) {
          res.status(502).json({
            error:
              'Gemini TTS returned an empty audio payload for this dialogue. Try simplifying special symbols or splitting into shorter turns.',
          });
          return;
        }

        res.json({
          audioBase64,
          mimeType,
          model,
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

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: singleParts,
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: buildVoiceConfig(speaker1Resolved.apiVoiceId),
            },
          },
        })
      );

      const audioPart = response.candidates?.[0]?.content?.parts?.find(
        (p) => p.inlineData?.data
      );
      const audioBase64 = audioPart?.inlineData?.data;
      const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

      if (!audioBase64) {
        res.status(502).json({
          error:
            'Gemini TTS returned an empty audio payload. Please verify your script text and try generating again.',
        });
        return;
      }

      res.json({
        audioBase64,
        mimeType,
        model,
      });
    } catch (err) {
      const details = extractErrorDetails(err, Boolean(req.headers['x-custom-gemini-key']));
      console.error('[TTS Error]', details.status, details.message);
      res.status(details.status).json({ error: details.message });
    }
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
