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
  viral:
    'Deliver with crystal-clear pronunciation, very high energy, enthusiastic excitement, a slightly high-pitched upbeat tone, crisp fast-moving pacing, and strong vocal emphasis on hook words and key reveals so listeners stay completely hooked and cannot drop off.',
  tech:
    'Fast, sharp, engaging tech and fact reels narrator tone. Punchy emphasis on numbers, specs, and surprising facts, with crisp micro-pauses before punchlines and tight modern pacing.',
  storytelling:
    'Warm, deeply expressive storytelling tone with dramatic pacing, natural emotional rise and fall, vivid intonation, and clear theatrical articulation.',
};

interface DialogueTurn {
  speaker: string;
  text: string;
}

interface CustomVoiceDesignSpec {
  baseVoiceName?: unknown;
  personaDirection?: unknown;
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

function getStandardGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.'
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

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.'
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

function composeStyleInstruction(
  language: string,
  tonePreset: string,
  customTone: string,
  personaDirection?: string
): string {
  const languageGuide = LANGUAGE_GUIDANCE[language] ?? LANGUAGE_GUIDANCE.bn;
  const prefix = personaDirection ? `${personaDirection} ` : '';

  if (tonePreset === 'custom') {
    const cleanCustom = customTone.trim();
    if (cleanCustom.length > 0) {
      return `${prefix}${languageGuide} Vocal direction: ${cleanCustom}`;
    }
    return `${prefix}${languageGuide} ${TONE_INSTRUCTIONS.viral}`;
  }

  const presetGuide = TONE_INSTRUCTIONS[tonePreset] ?? TONE_INSTRUCTIONS.viral;
  return `${prefix}${languageGuide} ${presetGuide}`;
}

function extractErrorDetails(err: unknown): { status: number; message: string; retryable: boolean } {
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
      message:
        'Gemini API authentication or permission check failed. Exact Google voice replication requires a billing-enabled Gemini API key in Settings > Secrets, or use Free Voice Match mode instead.',
      retryable: false,
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached for Gemini TTS. Please wait a moment and try again, or check your billing-enabled API key in Settings > Secrets.',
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

  // List stored cloned/replicated voices from Gemini Voices API
  app.get('/api/voices', requireGoogleAuth, async (_req: Request, res: Response) => {
    try {
      const ai = getGenAIClient();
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
      const details = extractErrorDetails(err);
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
        const ai = getStandardGenAIClient();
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
        const details = extractErrorDetails(err);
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
      const ai = getGenAIClient();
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
      const details = extractErrorDetails(err);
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
      const ai = getGenAIClient();
      await ai.voices.delete(id);
      res.json({ deleted: true });
    } catch (err) {
      const details = extractErrorDetails(err);
      if (details.status === 404) {
        res.json({ deleted: true });
        return;
      }
      console.error('[Voice Delete Error]', details.status, details.message);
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
      ['viral', 'tech', 'storytelling', 'custom'].includes(body.tonePreset)
        ? body.tonePreset
        : 'viral';
    const customTone =
      typeof body.customTone === 'string' ? body.customTone.slice(0, 500) : '';
    const voiceMode = body.voiceMode === 'dual' ? 'dual' : 'single';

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
    const styleInstruction1 = composeStyleInstruction(
      language,
      tonePreset,
      customTone,
      speaker1Resolved.personaDirection
    );
    const styleInstruction2 = composeStyleInstruction(
      language,
      tonePreset,
      customTone,
      speaker2Resolved.personaDirection
    );

    try {
      const ai = getGenAIClient();

      if (voiceMode === 'dual') {
        const turns = parseDualDialogueTurns(script, label1, safeLabel2);
        if (turns.length === 0) {
          res.status(400).json({
            error: 'Could not detect any spoken lines in your dual dialogue script. Add dialogue text after Speaker 1: and Speaker 2:.',
          });
          return;
        }

        const model = 'gemini-3.8-flash-tts';
        const parts = turns.map((turn) => ({
          text: `${turn.speaker}: ${turn.text}`,
          speechMetadata: {
            speaker: turn.speaker,
            style: turn.speaker === safeLabel2 ? styleInstruction2 : styleInstruction1,
          },
        }));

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

      // Cloned & Voice Design voices use flagship gemini-3.8-flash-tts; prebuilt single voice uses fast gemini-3.8-flash-lite-tts
      const model =
        speaker1Resolved.useDesignModel || isClonedVoiceId(speaker1Resolved.apiVoiceId)
          ? 'gemini-3.8-flash-tts'
          : 'gemini-3.8-flash-lite-tts';

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: script,
                  speechMetadata: {
                    style: styleInstruction1,
                  },
                },
              ],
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
      const details = extractErrorDetails(err);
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
          if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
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
