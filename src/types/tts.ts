export type LanguageId = 'bn' | 'en';

export type TonePresetId = 'viral' | 'tech' | 'storytelling' | 'auto' | 'custom';

export type VoiceMode = 'single' | 'dual';

export type EmotionId =
  | 'excited'
  | 'warm'
  | 'curious'
  | 'suspense'
  | 'serious'
  | 'sad'
  | 'angry'
  | 'playful'
  | 'calm'
  | 'dramatic';

export type VocalReactionCue = 'none' | 'breath' | 'laugh' | 'gasp';

export type ReactionPosition = 'before' | 'after';

export interface EmotionBeat {
  id: string;
  speaker?: string;
  text: string;
  emotion: EmotionId;
  styleNote: string;
  reaction: VocalReactionCue;
  reactionPosition: ReactionPosition;
}

export interface EmotionOption {
  id: EmotionId;
  label: string;
  banglaLabel: string;
  description: string;
}

export interface VocalReactionOption {
  id: VocalReactionCue;
  label: string;
  tag: string;
}

export interface DemoStatus {
  demoLimitSec: number;
  demoUsedSec: number;
  demoRemainingSec: number;
  ownerDemoAvailable: boolean;
  hasCustomKey: boolean;
}

export interface AnalyzeEmotionsResponse {
  beats: EmotionBeat[];
  model: string;
  demoStatus?: DemoStatus;
}

export interface TagScriptResponse {
  taggedScript: string;
  tagsCount: number;
  model: string;
  demoStatus?: DemoStatus;
}

export interface InlineAudioTagOption {
  tag: string;
  label: string;
  category: 'emotion' | 'reaction' | 'delivery';
}

export type GeminiVoiceName =
  | 'Puck'
  | 'Fenrir'
  | 'Charon'
  | 'Orus'
  | 'Achird'
  | 'Algenib'
  | 'Algieba'
  | 'Alnilam'
  | 'Enceladus'
  | 'Iapetus'
  | 'Rasalgethi'
  | 'Sadachbia'
  | 'Sadaltager'
  | 'Schedar'
  | 'Umbriel'
  | 'Zubenelgenubi'
  | 'Kore'
  | 'Zephyr'
  | 'Aoede'
  | 'Leda'
  | 'Sulafat'
  | 'Vindemiatrix'
  | 'Achernar'
  | 'Autonoe'
  | 'Callirrhoe'
  | 'Despina'
  | 'Erinome'
  | 'Gacrux'
  | 'Laomedeia'
  | 'Pulcherrima';

export type BanglaVoiceModelId =
  | 'bn-nabanita'
  | 'bn-pradeep'
  | 'bn-tanishaa'
  | 'bn-bashkar'
  | 'bn-mithila'
  | 'bn-ayan'
  | 'bn-katha'
  | 'bn-rudra';

export type SpeakerVoiceId = BanglaVoiceModelId | GeminiVoiceName | string;

export type VoiceCloneMode = 'free_design' | 'replicated' | 'custom_gpu';

export interface VoiceAcousticMetrics {
  medianPitchHz: number;
  pitchMinHz: number;
  pitchMaxHz: number;
  pitchRangeLabel: 'Narrow' | 'Balanced' | 'Expressive';
  paceLabel: 'Slow' | 'Moderate' | 'Fast';
  energyLabel: 'Soft' | 'Balanced' | 'Energetic';
  pauseRatio: number;
  speakingDensity: number;
  originalDurationSec: number;
  cleanedDurationSec: number;
  noiseReduced: boolean;
}

export interface ClonedVoice {
  id: string; // Gemini voice_... / voicekey_..., free vdesign_..., OR custom GPU gpuv_...
  name: string;
  language: LanguageId;
  createdAt: number;
  expireTime?: string;
  stored: boolean;
  cloneMode?: VoiceCloneMode;
  baseVoiceName?: GeminiVoiceName;
  personaDirection?: string;
  accentHint?: string;
  recommendedPitchOffset?: number;
  recommendedStability?: number;
  acousticMetrics?: VoiceAcousticMetrics;
  gpuEndpointUrl?: string;
  referenceTranscript?: string;
  referenceAudioBase64?: string;
}

export interface GpuTestResponse {
  ok: boolean;
  latencyMs?: number;
  info?: string;
  error?: string;
}

export interface SrtSettings {
  enabled: boolean;
  wordsPerLine: number;
  linesPerCue: number;
  stripSpeakerLabels: boolean;
}

export interface SrtCue {
  index: number;
  startSec: number;
  endSec: number;
  lines: string[];
}

export interface TimestampWord {
  word: string;
  start: number;
  end: number;
}

export interface FlatTimestampWord extends TimestampWord {
  index: number;
  segmentIndex: number;
}

export interface TimestampSegment {
  index: number;
  start: number;
  end: number;
  duration: number;
  startSrt: string;
  endSrt: string;
  text: string;
  lines: string[];
  words: TimestampWord[];
}

export interface TimestampJsonPayload {
  file: 'timestamp.json';
  takeNumber: number;
  language: LanguageId;
  voiceMode: VoiceMode;
  speaker: string;
  duration: number;
  cueCount: number;
  wordCount: number;
  text: string;
  segments: TimestampSegment[];
  words: FlatTimestampWord[];
}

export interface VoiceParameters {
  pitch: number; // -10 to +10 (0 = Natural)
  stability: number; // 0 to 100 (65 = Balanced)
}

export const DEFAULT_VOICE_PARAMETERS: VoiceParameters = {
  pitch: 0,
  stability: 65,
};

export const DEFAULT_SRT_SETTINGS: SrtSettings = {
  enabled: true,
  wordsPerLine: 10,
  linesPerCue: 1,
  stripSpeakerLabels: true,
};

export interface LanguageOption {
  id: LanguageId;
  label: string;
  shortLabel: string;
  speechGuidance: string;
}

export interface TonePresetOption {
  id: TonePresetId;
  label: string;
  shortDescription: string;
  styleInstruction: string;
}

export interface VoicePreset {
  id: SpeakerVoiceId;
  baseVoiceName: GeminiVoiceName;
  category: 'bangla' | 'gemini';
  name: string;
  shortName: string;
  gender: 'Male' | 'Female';
  region?: string;
  profile: string;
  bestFor: string;
}

export interface CustomVoiceDesignSpec {
  baseVoiceName: string;
  personaDirection: string;
}

export interface GenerateTtsRequest {
  script: string;
  language: LanguageId;
  tonePreset: TonePresetId;
  customTone?: string;
  voiceMode: VoiceMode;
  speaker1Voice: SpeakerVoiceId;
  speaker2Voice?: SpeakerVoiceId;
  speaker1Label?: string;
  speaker2Label?: string;
  speaker1Design?: CustomVoiceDesignSpec;
  speaker2Design?: CustomVoiceDesignSpec;
  pitch?: number;
  stability?: number;
  emotionBeats?: EmotionBeat[];
}

export interface GenerateTtsResponse {
  audioBase64: string;
  mimeType: string;
  model: string;
  actualDurationSec?: number;
  demoStatus?: DemoStatus;
}

export interface VoiceClip {
  id: string;
  takeNumber: number;
  createdAt: number;
  script: string;
  excerpt: string;
  language: LanguageId;
  languageLabel: string;
  tonePreset: TonePresetId;
  toneLabel: string;
  voiceMode: VoiceMode;
  speakersSummary: string;
  wavBlob: Blob;
  wavUrl: string;
  mp3Blob?: Blob;
  mp3Cache?: Record<string, Blob>;
  durationSec: number;
  waveformPeaks: number[];
  srtText: string;
  srtCues: SrtCue[];
  srtSettings: SrtSettings;
}

export const MANDATORY_CONSENT_PHRASE =
  'I am the owner of this voice and have consented to the creation of a synthetic model of my voice through the use of Google Cloud.';

export function isClonedVoiceId(voiceId: string): boolean {
  return voiceId.startsWith('voice_') || voiceId.startsWith('voicekey_');
}

export function isFreeDesignVoiceId(voiceId: string): boolean {
  return voiceId.startsWith('vdesign_');
}

export function isCustomGpuVoiceId(voiceId: string): boolean {
  return voiceId.startsWith('gpuv_');
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    id: 'bn',
    label: 'বাংলা (Clear & Energetic)',
    shortLabel: 'বাংলা',
    speechGuidance:
      'Speak natural, fluent, crystal-clear standard Bengali (Bangla) with crisp articulation of every Bengali word, consonant, and English loanword, maintaining energetic modern creator delivery.',
  },
  {
    id: 'en',
    label: 'English (Clear & Energetic)',
    shortLabel: 'English',
    speechGuidance:
      'Speak crystal-clear, fluent, energetic modern English with sharp diction, punchy rhythm, and zero mumbling.',
  },
];

export const EMOTION_OPTIONS: EmotionOption[] = [
  {
    id: 'excited',
    label: 'Excited & High Energy',
    banglaLabel: 'উত্তেজিত',
    description: 'Bright, enthusiastic, fast-moving hook delivery',
  },
  {
    id: 'warm',
    label: 'Warm & Friendly',
    banglaLabel: 'আন্তরিক',
    description: 'Welcoming, conversational, heartfelt warmth',
  },
  {
    id: 'curious',
    label: 'Curious & Questioning',
    banglaLabel: 'কৌতূহলী',
    description: 'Upward inflection, intrigued, leaning-in discovery',
  },
  {
    id: 'suspense',
    label: 'Suspense & Mystery',
    banglaLabel: 'রহস্যময়',
    description: 'Lower breathy tension, slower deliberate buildup',
  },
  {
    id: 'serious',
    label: 'Serious & Authoritative',
    banglaLabel: 'গভীর ও দৃঢ়',
    description: 'Firm, credible, decisive broadcast gravity',
  },
  {
    id: 'sad',
    label: 'Sad & Empathetic',
    banglaLabel: 'আবেগী / বিষণ্ণ',
    description: 'Soft, tender, reflective emotional weight',
  },
  {
    id: 'angry',
    label: 'Intense & Urgent',
    banglaLabel: 'তীব্র / রাগান্বিত',
    description: 'Sharp, forceful, high-conviction intensity',
  },
  {
    id: 'playful',
    label: 'Playful & Witty',
    banglaLabel: 'রসিক / হাসিখুশি',
    description: 'Light, smiling delivery with lively timing',
  },
  {
    id: 'calm',
    label: 'Calm & Reassuring',
    banglaLabel: 'শান্ত ও স্থির',
    description: 'Steady, smooth, grounded reassurance',
  },
  {
    id: 'dramatic',
    label: 'Dramatic Reveal',
    banglaLabel: 'নাটকীয়',
    description: 'Theatrical climax, big emotional dynamic lift',
  },
];

export const VOCAL_REACTION_OPTIONS: VocalReactionOption[] = [
  { id: 'none', label: 'No Reaction', tag: '' },
  { id: 'breath', label: 'Breath Pause', tag: '<breath>' },
  { id: 'laugh', label: 'Natural Laugh', tag: '<laugh>' },
  { id: 'gasp', label: 'Surprised Gasp', tag: '<gasp>' },
];

export const INLINE_AUDIO_TAGS: InlineAudioTagOption[] = [
  { tag: '[excited]', label: 'Excited', category: 'emotion' },
  { tag: '[angry]', label: 'Angry', category: 'emotion' },
  { tag: '[sad]', label: 'Sad', category: 'emotion' },
  { tag: '[curious]', label: 'Curious', category: 'emotion' },
  { tag: '[whisper]', label: 'Whisper', category: 'delivery' },
  { tag: '[dramatic]', label: 'Dramatic', category: 'emotion' },
  { tag: '[suspense]', label: 'Suspense', category: 'emotion' },
  { tag: '[serious]', label: 'Serious', category: 'emotion' },
  { tag: '[warm]', label: 'Warm', category: 'emotion' },
  { tag: '[playful]', label: 'Playful', category: 'emotion' },
  { tag: '[sarcastic]', label: 'Sarcastic', category: 'emotion' },
  { tag: '[urgent]', label: 'Urgent', category: 'delivery' },
  { tag: '[calm]', label: 'Calm', category: 'emotion' },
  { tag: '[laugh]', label: 'Laugh', category: 'reaction' },
  { tag: '[chuckle]', label: 'Chuckle', category: 'reaction' },
  { tag: '[gasp]', label: 'Gasp', category: 'reaction' },
  { tag: '[sigh]', label: 'Sigh', category: 'reaction' },
  { tag: '[breath]', label: 'Breath', category: 'reaction' },
  { tag: '[pause]', label: 'Pause', category: 'delivery' },
];

export const TONE_PRESETS: TonePresetOption[] = [
  {
    id: 'auto',
    label: 'Auto-Detect Emotion (AI)',
    shortDescription:
      'Reads your script line-by-line and shifts vocal expression, pacing & reactions automatically',
    styleInstruction:
      'Adapt vocal emotion, pacing, pitch contour, and emphasis dynamically to match the emotional meaning of each sentence naturally.',
  },
  {
    id: 'viral',
    label: 'Viral High-Energetic (High Pitch)',
    shortDescription: 'High-energy, slightly high-pitched upbeat hook delivery',
    styleInstruction:
      'Deliver with crystal-clear pronunciation, very high energy, enthusiastic excitement, a slightly high-pitched upbeat tone, crisp fast-moving pacing, and strong vocal emphasis on hook words and key revelations so listeners stay completely hooked and cannot drop off.',
  },
  {
    id: 'tech',
    label: 'Tech / Fact Reels',
    shortDescription: 'Fast, sharp, engaging explainer narrator tone',
    styleInstruction:
      'Fast, sharp, confident, engaging tech and fact reels narrator tone. Crisp pauses before punchlines, clear enunciation of numbers and technical terms, tight modern pacing.',
  },
  {
    id: 'storytelling',
    label: 'Storytelling',
    shortDescription: 'Warm, expressive, dramatic cinematic pacing',
    styleInstruction:
      'Warm, deeply expressive storytelling voice with dramatic pacing, natural emotional rise and fall, clear articulation, and immersive narrative presence.',
  },
  {
    id: 'custom',
    label: 'Custom Tone',
    shortDescription: 'Write your own custom voice & pacing direction',
    styleInstruction: '',
  },
];

export const BANGLA_VOICE_PRESETS: VoicePreset[] = [
  {
    id: 'bn-nabanita',
    baseVoiceName: 'Sulafat',
    category: 'bangla',
    name: 'Nabanita / Nobonita (নবনীতা)',
    shortName: 'Nabanita (বাংলা)',
    gender: 'Female',
    region: 'Dhaka · bn-BD',
    profile: 'Warm & Crystal-Clear Bangla',
    bestFor: 'YouTube, Reels & Natural Narration',
  },
  {
    id: 'bn-pradeep',
    baseVoiceName: 'Iapetus',
    category: 'bangla',
    name: 'Pradeep (প্রদীপ)',
    shortName: 'Pradeep (বাংলা)',
    gender: 'Male',
    region: 'Dhaka · bn-BD',
    profile: 'Clear & Authoritative',
    bestFor: 'Bangla Documentary & Commentary',
  },
  {
    id: 'bn-tanishaa',
    baseVoiceName: 'Erinome',
    category: 'bangla',
    name: 'Tanishaa (তানিশা)',
    shortName: 'Tanishaa (বাংলা)',
    gender: 'Female',
    region: 'Kolkata · bn-IN',
    profile: 'Bright & Expressive',
    bestFor: 'Kolkata Reels, Shorts & Lifestyle',
  },
  {
    id: 'bn-bashkar',
    baseVoiceName: 'Rasalgethi',
    category: 'bangla',
    name: 'Bashkar (ভাস্কর)',
    shortName: 'Bashkar (বাংলা)',
    gender: 'Male',
    region: 'Kolkata · bn-IN',
    profile: 'Bold & Informative',
    bestFor: 'News, Explainers & Tech Facts',
  },
  {
    id: 'bn-mithila',
    baseVoiceName: 'Laomedeia',
    category: 'bangla',
    name: 'Mithila (মিথিলা)',
    shortName: 'Mithila (বাংলা)',
    gender: 'Female',
    region: 'Dhaka · bn-BD',
    profile: 'High-Energy & Upbeat',
    bestFor: 'Viral Hooks & Fast Bangla Shorts',
  },
  {
    id: 'bn-ayan',
    baseVoiceName: 'Sadachbia',
    category: 'bangla',
    name: 'Ayan (আয়ান)',
    shortName: 'Ayan (বাংলা)',
    gender: 'Male',
    region: 'Dhaka · bn-BD',
    profile: 'Lively & Fast-Paced',
    bestFor: 'Tech Reviews & Dynamic Reels',
  },
  {
    id: 'bn-katha',
    baseVoiceName: 'Vindemiatrix',
    category: 'bangla',
    name: 'Katha (কথা)',
    shortName: 'Katha (বাংলা)',
    gender: 'Female',
    region: 'Dhaka / Kolkata',
    profile: 'Gentle & Cinematic',
    bestFor: 'Audiobooks, Stories & Poetry',
  },
  {
    id: 'bn-rudra',
    baseVoiceName: 'Algieba',
    category: 'bangla',
    name: 'Rudra (রুদ্র)',
    shortName: 'Rudra (বাংলা)',
    gender: 'Male',
    region: 'Kolkata / Dhaka',
    profile: 'Deep & Smooth',
    bestFor: 'Mystery, History & Dramatic Tales',
  },
];

export const GEMINI_VOICE_PRESETS: VoicePreset[] = [
  // Male Gemini TTS Prebuilt Voices (16)
  {
    id: 'Puck',
    baseVoiceName: 'Puck',
    category: 'gemini',
    name: 'Puck',
    shortName: 'Puck',
    gender: 'Male',
    profile: 'Bright & Upbeat',
    bestFor: 'Viral Reels & Hooks',
  },
  {
    id: 'Fenrir',
    baseVoiceName: 'Fenrir',
    category: 'gemini',
    name: 'Fenrir',
    shortName: 'Fenrir',
    gender: 'Male',
    profile: 'Excitable & Punchy',
    bestFor: 'Tech Explainers',
  },
  {
    id: 'Charon',
    baseVoiceName: 'Charon',
    category: 'gemini',
    name: 'Charon',
    shortName: 'Charon',
    gender: 'Male',
    profile: 'Deep & Informative',
    bestFor: 'Storytelling & Facts',
  },
  {
    id: 'Orus',
    baseVoiceName: 'Orus',
    category: 'gemini',
    name: 'Orus',
    shortName: 'Orus',
    gender: 'Male',
    profile: 'Firm & Confident',
    bestFor: 'News & Commentary',
  },
  {
    id: 'Iapetus',
    baseVoiceName: 'Iapetus',
    category: 'gemini',
    name: 'Iapetus',
    shortName: 'Iapetus',
    gender: 'Male',
    profile: 'Clear & Steady',
    bestFor: 'Documentaries & Guides',
  },
  {
    id: 'Sadachbia',
    baseVoiceName: 'Sadachbia',
    category: 'gemini',
    name: 'Sadachbia',
    shortName: 'Sadachbia',
    gender: 'Male',
    profile: 'Lively & Energetic',
    bestFor: 'Fast Social Creators',
  },
  {
    id: 'Rasalgethi',
    baseVoiceName: 'Rasalgethi',
    category: 'gemini',
    name: 'Rasalgethi',
    shortName: 'Rasalgethi',
    gender: 'Male',
    profile: 'Informative Pro',
    bestFor: 'Tutorials & News',
  },
  {
    id: 'Algieba',
    baseVoiceName: 'Algieba',
    category: 'gemini',
    name: 'Algieba',
    shortName: 'Algieba',
    gender: 'Male',
    profile: 'Smooth & Resonant',
    bestFor: 'Audiobooks & History',
  },
  {
    id: 'Algenib',
    baseVoiceName: 'Algenib',
    category: 'gemini',
    name: 'Algenib',
    shortName: 'Algenib',
    gender: 'Male',
    profile: 'Gravelly & Textured',
    bestFor: 'Trailers & Thrillers',
  },
  {
    id: 'Achird',
    baseVoiceName: 'Achird',
    category: 'gemini',
    name: 'Achird',
    shortName: 'Achird',
    gender: 'Male',
    profile: 'Friendly & Soft',
    bestFor: 'Conversational Podcasts',
  },
  {
    id: 'Sadaltager',
    baseVoiceName: 'Sadaltager',
    category: 'gemini',
    name: 'Sadaltager',
    shortName: 'Sadaltager',
    gender: 'Male',
    profile: 'Knowledgeable',
    bestFor: 'Science & Education',
  },
  {
    id: 'Schedar',
    baseVoiceName: 'Schedar',
    category: 'gemini',
    name: 'Schedar',
    shortName: 'Schedar',
    gender: 'Male',
    profile: 'Even & Balanced',
    bestFor: 'Voiceover Essays',
  },
  {
    id: 'Umbriel',
    baseVoiceName: 'Umbriel',
    category: 'gemini',
    name: 'Umbriel',
    shortName: 'Umbriel',
    gender: 'Male',
    profile: 'Easy-going',
    bestFor: 'Casual Dialogue',
  },
  {
    id: 'Alnilam',
    baseVoiceName: 'Alnilam',
    category: 'gemini',
    name: 'Alnilam',
    shortName: 'Alnilam',
    gender: 'Male',
    profile: 'Firm & Direct',
    bestFor: 'Product Launches',
  },
  {
    id: 'Enceladus',
    baseVoiceName: 'Enceladus',
    category: 'gemini',
    name: 'Enceladus',
    shortName: 'Enceladus',
    gender: 'Male',
    profile: 'Breathy & Intimate',
    bestFor: 'Late-Night Storytelling',
  },
  {
    id: 'Zubenelgenubi',
    baseVoiceName: 'Zubenelgenubi',
    category: 'gemini',
    name: 'Zubenelgenubi',
    shortName: 'Zubenelgenubi',
    gender: 'Male',
    profile: 'Relaxed & Casual',
    bestFor: 'Vlogs & Reactions',
  },

  // Female Gemini TTS Prebuilt Voices (14)
  {
    id: 'Kore',
    baseVoiceName: 'Kore',
    category: 'gemini',
    name: 'Kore',
    shortName: 'Kore',
    gender: 'Female',
    profile: 'Firm & Crystal-Clear',
    bestFor: 'High-Energy Reels',
  },
  {
    id: 'Zephyr',
    baseVoiceName: 'Zephyr',
    category: 'gemini',
    name: 'Zephyr',
    shortName: 'Zephyr',
    gender: 'Female',
    profile: 'Bright & Expressive',
    bestFor: 'Bangla & English Hooks',
  },
  {
    id: 'Aoede',
    baseVoiceName: 'Aoede',
    category: 'gemini',
    name: 'Aoede',
    shortName: 'Aoede',
    gender: 'Female',
    profile: 'Warm & Breezy',
    bestFor: 'Narrative & Stories',
  },
  {
    id: 'Leda',
    baseVoiceName: 'Leda',
    category: 'gemini',
    name: 'Leda',
    shortName: 'Leda',
    gender: 'Female',
    profile: 'Vibrant & Youthful',
    bestFor: 'Fast Social Shorts',
  },
  {
    id: 'Sulafat',
    baseVoiceName: 'Sulafat',
    category: 'gemini',
    name: 'Sulafat',
    shortName: 'Sulafat',
    gender: 'Female',
    profile: 'Warm & Natural',
    bestFor: 'Bangla & Global Narration',
  },
  {
    id: 'Vindemiatrix',
    baseVoiceName: 'Vindemiatrix',
    category: 'gemini',
    name: 'Vindemiatrix',
    shortName: 'Vindemiatrix',
    gender: 'Female',
    profile: 'Gentle & Poetic',
    bestFor: 'Storytelling & Audiobooks',
  },
  {
    id: 'Erinome',
    baseVoiceName: 'Erinome',
    category: 'gemini',
    name: 'Erinome',
    shortName: 'Erinome',
    gender: 'Female',
    profile: 'Crisp & Articulate',
    bestFor: 'Explainers & Podcasts',
  },
  {
    id: 'Laomedeia',
    baseVoiceName: 'Laomedeia',
    category: 'gemini',
    name: 'Laomedeia',
    shortName: 'Laomedeia',
    gender: 'Female',
    profile: 'Upbeat & Energetic',
    bestFor: 'Viral Shorts & Promos',
  },
  {
    id: 'Achernar',
    baseVoiceName: 'Achernar',
    category: 'gemini',
    name: 'Achernar',
    shortName: 'Achernar',
    gender: 'Female',
    profile: 'Soft & High-Pitched',
    bestFor: 'Friendly Guides & Reels',
  },
  {
    id: 'Autonoe',
    baseVoiceName: 'Autonoe',
    category: 'gemini',
    name: 'Autonoe',
    shortName: 'Autonoe',
    gender: 'Female',
    profile: 'Bright & Polished',
    bestFor: 'Lifestyle & Tech Reviews',
  },
  {
    id: 'Callirrhoe',
    baseVoiceName: 'Callirrhoe',
    category: 'gemini',
    name: 'Callirrhoe',
    shortName: 'Callirrhoe',
    gender: 'Female',
    profile: 'Easy-going & Calm',
    bestFor: 'Conversational Dialogue',
  },
  {
    id: 'Despina',
    baseVoiceName: 'Despina',
    category: 'gemini',
    name: 'Despina',
    shortName: 'Despina',
    gender: 'Female',
    profile: 'Smooth & Silky',
    bestFor: 'Commercial & Brand Reads',
  },
  {
    id: 'Gacrux',
    baseVoiceName: 'Gacrux',
    category: 'gemini',
    name: 'Gacrux',
    shortName: 'Gacrux',
    gender: 'Female',
    profile: 'Mature & Grounded',
    bestFor: 'Documentaries & News',
  },
  {
    id: 'Pulcherrima',
    baseVoiceName: 'Pulcherrima',
    category: 'gemini',
    name: 'Pulcherrima',
    shortName: 'Pulcherrima',
    gender: 'Female',
    profile: 'Forward & Confident',
    bestFor: 'Bold Hooks & Announcements',
  },
];

export const VOICE_PRESETS: VoicePreset[] = [
  ...BANGLA_VOICE_PRESETS,
  ...GEMINI_VOICE_PRESETS,
];

export function findVoicePreset(voiceId: string): VoicePreset | undefined {
  return VOICE_PRESETS.find((v) => v.id === voiceId);
}

export const SAMPLE_SCRIPTS: Record<LanguageId, { single: string; dual: string }> = {
  bn: {
    single:
      'থামুন! আপনার স্মার্টফোনের এই একটা সিক্রেট সেটিংস অন করলেই ব্যাটারি ব্যাকআপ হবে ডাবল! হ্যাঁ, ঠিকই শুনেছেন! আমরা অনেকেই জানি না, ব্যাকগ্রাউন্ডে লুকিয়ে থাকা এই ফিচারটা প্রতিদিন আমাদের ফোনের ৪০ পার্সেন্ট চার্জ শেষ করে দেয়। চলুন, মাত্র ১০ সেকেন্ডে দেখে নিই কীভাবে এটি বন্ধ করবেন!',
    dual: `Speaker 1: আরে! তুমি কি জানো, নতুন AI টুল দিয়ে এখন মাত্র ৩০ সেকেন্ডেই প্রো-লেভেল বাংলা ভয়েসওভার বানানো যায়?
Speaker 2: সত্যি বলছো?! আমি তো ভাবতাম বাংলা উচ্চারণ একদম রোবটিক শোনায়!
Speaker 1: একদমই না! এখন তো হাই-এনার্জি রিলস, টেক ফ্যাক্টস, এমনকি ডুয়াল ডায়ালগও শোনায় একদম স্টুডিও রেকর্ডিংয়ের মতো!
Speaker 2: দারুণ তো! চলো এখনই একটা স্ক্রিপ্ট টেস্ট করে দেখি!`,
  },
  en: {
    single:
      'Stop scrolling right now! One hidden setting inside your smartphone is quietly draining up to forty percent of your battery every single day. The crazy part? It takes less than ten seconds to turn off, and your phone will immediately run faster and cooler. Let me show you exactly where it is!',
    dual: `Speaker 1: Wait, did you actually record that entire tech reel voiceover in under thirty seconds?
Speaker 2: Yep! Zero microphone setup, zero background noise, and it exports straight to MP3 and WAV.
Speaker 1: No wonder the pacing sounds so crisp! Even the hook words hit like a broadcast studio.
Speaker 2: Ready to test the next script? Hit generate and listen!`,
  },
};

export const MIN_PLAYBACK_SPEED = 0.5;
export const MAX_PLAYBACK_SPEED = 3.0;
export const PLAYBACK_SPEED_STEP = 0.005;

export const PLAYBACK_SPEED_PRESETS = [
  0.5,
  0.75,
  1,
  1.1,
  1.12,
  1.125,
  1.15,
  1.25,
  1.35,
  1.5,
  2,
  3,
] as const;

export const PLAYBACK_SPEEDS = PLAYBACK_SPEED_PRESETS;

export function clampPlaybackSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  const clamped = Math.max(MIN_PLAYBACK_SPEED, Math.min(MAX_PLAYBACK_SPEED, speed));
  return Math.round(clamped * 1000) / 1000;
}

export function isDefaultPlaybackSpeed(speed: number): boolean {
  return Math.abs(clampPlaybackSpeed(speed) - 1) < 0.001;
}

export function formatPlaybackSpeed(speed: number): string {
  const safe = clampPlaybackSpeed(speed);
  if (Math.abs(safe - Math.round(safe)) < 0.0005) {
    return `${Math.round(safe)}x`;
  }
  if (Math.abs(safe - 1.1) < 0.0005) {
    return '1.10x';
  }
  const fixed3 = safe.toFixed(3);
  const trimmed = fixed3.replace(/0+$/, '');
  return `${trimmed}x`;
}

export function getPlaybackSpeedLabel(speed: number): string {
  const safe = clampPlaybackSpeed(speed);
  if (safe < 0.995) return 'Slow';
  if (safe <= 1.005) return 'Normal';
  if (safe < 1.8) return 'Fast';
  return 'Turbo';
}
