import { NextRequest } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import { stripEmojisForCard } from '@/lib/utils/text-decoder';
import {
  AIKnowledgeBase,
  AIKnowledgeExample,
  AIKnowledgeSource,
  AppSettings,
  PageAnalyticsSnapshot,
  PostPerformanceMetric,
} from '@/types';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const SUPPORTED_GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Free Tier & Fast)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
] as const;

const DEPRECATED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
]);

export function normalizeGeminiModel(rawModel?: string | null): string {
  const m = (rawModel || '').trim().replace(/^models\//, '');
  if (!m || DEPRECATED_MODELS.has(m) || /^gemini-[12]\./i.test(m)) {
    return DEFAULT_GEMINI_MODEL;
  }
  return m;
}

export function getDefaultKnowledgeBase(): AIKnowledgeBase {
  return {
    enabled: true,
    autoLearnFromIncoming: true,
    autoLearnFromAnalytics: true,
    clickbaitLevel: 'balanced',
    clickbaitPrompt:
      'Create high-CTR, curiosity-driven viral headlines that stay truthful to the core news. Keep headlines punchy (7–14 words), match the exact input language/script, and create strong curiosity without fake death/hoax claims.',
    imageHighlightPrompt:
      'Pick 1 to 3 consecutive high-impact words, numbers, names, or dramatic keywords verbatim from the headline to highlight in a contrasting accent color.',
    youtubePrompt:
      'Write an irresistible YouTube Shorts / Reel title (under 90 chars), engaging hook description, and trending niche hashtags matching the video language.',
    customHashtagsPrompt:
      'Generate 4 to 7 relevant, high-discovery hashtags matching the topic, region, and language.',
    examples: [],
    learnedPatternsSummary: '',
  };
}

export function mergeKnowledgeBase(kb?: Partial<AIKnowledgeBase> | null): AIKnowledgeBase {
  const def = getDefaultKnowledgeBase();
  if (!kb) return def;
  return {
    ...def,
    ...kb,
    examples: Array.isArray(kb.examples) ? kb.examples : [],
  };
}

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (!val) return fallback;
  if (typeof val === 'object') return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

/**
 * Extracts logged-in user email from explicit arg, query param, or session cookie.
 */
export function resolveRequestUserEmail(request?: NextRequest | null, explicitEmail?: string | null): string {
  if (explicitEmail && explicitEmail.includes('@')) {
    return explicitEmail.toLowerCase().trim();
  }
  if (request) {
    const queryEmail = request.nextUrl.searchParams.get('email');
    if (queryEmail && queryEmail.includes('@')) {
      return queryEmail.toLowerCase().trim();
    }
    const cookieVal =
      request.cookies.get('sap_user_session')?.value ||
      request.cookies.get('sap_google_user')?.value;
    if (cookieVal) {
      try {
        let decoded = cookieVal;
        try {
          decoded = decodeURIComponent(cookieVal);
        } catch {}
        const parsed = JSON.parse(decoded);
        if (parsed?.email && String(parsed.email).includes('@')) {
          return String(parsed.email).toLowerCase().trim();
        }
      } catch {}
    }
  }
  return '';
}

export interface ResolvedUserAiConfig {
  email: string;
  apiKey: string;
  model: string;
  settings: Partial<AppSettings>;
  knowledgeBase: AIKnowledgeBase;
}

/**
 * Resolves a specific user's Gemini API key, chosen model, and AI Knowledge Base strictly from their MySQL row.
 * Never falls back to another user's API key.
 */
export async function resolveUserAiConfig(
  emailInput?: string | null,
  request?: NextRequest | null,
  overrideApiKey?: string | null,
  overrideModel?: string | null
): Promise<ResolvedUserAiConfig> {
  const email = resolveRequestUserEmail(request, emailInput);
  let settings: Partial<AppSettings> = {};

  if (email) {
    const pool = getDbPool();
    if (pool) {
      try {
        await initDbTables();
        const [rows] = await pool.query<RowDataPacket[]>(
          'SELECT settings FROM app_user_data WHERE email = ? LIMIT 1',
          [email]
        );
        if (rows && rows.length > 0 && rows[0].settings) {
          settings = parseJsonSafe<Partial<AppSettings>>(rows[0].settings, {});
        }
      } catch (err) {
        console.warn('[Gemini AI] Failed loading user settings:', err);
      }
    }
  }

  const apiKey = (overrideApiKey || settings.geminiApiKey || '').trim();
  const model = normalizeGeminiModel(overrideModel || settings.geminiModel);
  const knowledgeBase = mergeKnowledgeBase(settings.aiKnowledgeBase);

  return { email, apiKey, model, settings, knowledgeBase };
}

interface GeminiCallOptions {
  apiKey: string;
  model?: string;
  systemInstruction?: string;
  prompt: string;
  jsonMode?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  _retryAttempted?: boolean;
}

const discoveredModelByKey = new Map<string, string>();

async function resolveFallbackGeminiModel(
  apiKey: string,
  failedModel: string,
  errorMessage: string
): Promise<string | null> {
  // 1. Check if Google API error explicitly tells us which model to use
  const suggestedMatch = errorMessage.match(/use\s+models\/([a-zA-Z0-9._-]+)/i);
  if (suggestedMatch?.[1] && suggestedMatch[1] !== failedModel) {
    return suggestedMatch[1];
  }

  // 2. Query ListModels for this specific API key to find an active generateContent model
  try {
    const listUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
      apiKey
    )}`;
    const listRes = await fetch(listUrl);
    if (!listRes.ok) return null;
    const listData = await listRes.json().catch(() => ({}));
    const models: Array<{ name?: string; supportedGenerationMethods?: string[] }> =
      Array.isArray(listData?.models) ? listData.models : [];

    const candidates = models
      .filter(
        (m) =>
          m.name &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => String(m.name).replace(/^models\//, ''))
      .filter((name) => name !== failedModel && /gemini/i.test(name));

    const preferred =
      candidates.find((n) => /flash-lite/i.test(n) && !/^gemini-[12]\./i.test(n)) ||
      candidates.find((n) => /flash/i.test(n) && !/^gemini-[12]\./i.test(n)) ||
      candidates.find((n) => /flash/i.test(n)) ||
      candidates[0];

    return preferred || null;
  } catch {
    return null;
  }
}

/**
 * Strips markdown code fences if a model wraps JSON in ```json ... ```
 */
function extractJsonPayload<T>(rawText: string): T {
  const trimmed = (rawText || '').trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Fallback: locate first { or [ to last } or ]
    const firstObj = candidate.indexOf('{');
    const firstArr = candidate.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
      start = firstArr;
      end = candidate.lastIndexOf(']');
    } else if (firstObj !== -1) {
      start = firstObj;
      end = candidate.lastIndexOf('}');
    }
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    }
    throw new Error('Gemini returned malformed JSON response.');
  }
}

export async function callGemini<T = string>(opts: GeminiCallOptions): Promise<T> {
  const apiKey = (opts.apiKey || '').trim();
  if (!apiKey) {
    throw new Error('Google Gemini API Key is not configured for this user.');
  }

  const cachedWorking = discoveredModelByKey.get(apiKey);
  const model = cachedWorking || normalizeGeminiModel(opts.model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [{ text: opts.prompt }],
      },
    ],
    generationConfig: {
      temperature: opts.temperature ?? 0.75,
      maxOutputTokens: opts.maxOutputTokens ?? 2048,
      ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  if (opts.systemInstruction && opts.systemInstruction.trim()) {
    payload.systemInstruction = {
      parts: [{ text: opts.systemInstruction.trim() }],
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      const errMessage =
        data?.error?.message || `Gemini API request failed with status ${res.status}`;
      if (
        !opts._retryAttempted &&
        /no longer available|not found|not supported|deprecated/i.test(errMessage)
      ) {
        const fallbackModel = await resolveFallbackGeminiModel(apiKey, model, errMessage);
        if (fallbackModel && fallbackModel !== model) {
          discoveredModelByKey.set(apiKey, fallbackModel);
          return callGemini<T>({ ...opts, model: fallbackModel, _retryAttempted: true });
        }
      }
      throw new Error(errMessage);
    }

    const parts: Array<{ text?: string }> = data?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }

    if (opts.jsonMode) {
      return extractJsonPayload<T>(text);
    }
    return text as unknown as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function testGeminiApiKey(
  apiKey: string,
  model: string = DEFAULT_GEMINI_MODEL
): Promise<{ ok: boolean; model: string; reply?: string; error?: string }> {
  try {
    const reply = await callGemini<string>({
      apiKey,
      model,
      prompt: 'Reply with strictly two words: Gemini Ready',
      temperature: 0,
      maxOutputTokens: 32,
    });
    const activeModel = discoveredModelByKey.get(apiKey.trim()) || normalizeGeminiModel(model);
    return { ok: true, model: activeModel, reply };
  } catch (err: unknown) {
    return {
      ok: false,
      model,
      error: err instanceof Error ? err.message : 'Failed to verify Gemini API key',
    };
  }
}

/**
 * Formats user's custom clickbait prompt + self-learned Knowledge Base examples into a system/context block.
 */
export function formatKnowledgeBaseContext(
  kb: AIKnowledgeBase,
  rulePromptOverride?: string
): string {
  const levelGuide: Record<AIKnowledgeBase['clickbaitLevel'], string> = {
    curiosity:
      'Use intriguing curiosity-gap questions and suspense hooks while keeping tone respectful and believable.',
    balanced:
      'Use sharp, scroll-stopping high-CTR headlines with strong action/emotion words and curiosity hooks without fabricating facts.',
    viral_breaking:
      'Use punchy, high-urgency viral social news headlines (strong dramatic hooks, impactful numbers, exclamation/curiosity tension) while staying faithful to the core story.',
  };

  const manualExamples = kb.examples.filter((e) => e.source === 'manual').slice(0, 12);
  const analyticsWinners = kb.examples
    .filter((e) => e.source === 'analytics')
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, 10);
  const recentIncoming = kb.examples
    .filter((e) => e.source !== 'manual' && e.source !== 'analytics')
    .slice(0, 8);

  const lines: string[] = [
    `LANGUAGE RULE (CRITICAL): Automatically detect the exact language and script of the input content (e.g., Hindi Devanagari, English, Hinglish, Punjabi Gurmukhi, Marathi, Gujarati, Bengali, etc.). Write ALL outputs (titles, highlight phrases, captions, descriptions, hashtags) in that EXACT SAME language & script.`,
    `CLICKBAIT STYLE LEVEL (${kb.clickbaitLevel}): ${levelGuide[kb.clickbaitLevel] || levelGuide.balanced}`,
  ];

  if (kb.clickbaitPrompt?.trim()) {
    lines.push(`USER MASTER STYLE PROMPT:\n${kb.clickbaitPrompt.trim()}`);
  }
  if (rulePromptOverride?.trim()) {
    lines.push(`RULE-SPECIFIC OVERRIDE PROMPT (PRIORITY):\n${rulePromptOverride.trim()}`);
  }
  if (kb.learnedPatternsSummary?.trim()) {
    lines.push(`LEARNED WINNING PATTERNS:\n${kb.learnedPatternsSummary.trim()}`);
  }
  if (manualExamples.length > 0) {
    lines.push(
      `USER REFERENCE CLICKBAIT EXAMPLES (Mimic this tone, hook style & pacing):\n${manualExamples
        .map((e) => `- ${e.title}${e.category ? ` [${e.category}]` : ''}`)
        .join('\n')}`
    );
  }
  if (analyticsWinners.length > 0) {
    lines.push(
      `TOP-PERFORMING WINNING TITLES FROM USER ANALYTICS (High reach/engagement patterns):\n${analyticsWinners
        .map((e) => `- ${e.title}${e.score ? ` (Score: ${Math.round(e.score)})` : ''}`)
        .join('\n')}`
    );
  }
  if (recentIncoming.length > 0) {
    lines.push(
      `RECENT INCOMING TOPIC / TITLE STYLE CONTEXT:\n${recentIncoming
        .map((e) => `- ${e.title}`)
        .join('\n')}`
    );
  }

  return lines.join('\n\n');
}

/**
 * Ensures the highlight phrase actually exists verbatim inside headline (important for exact SVG/Canvas splitting).
 */
export function verifyHighlightInHeadline(headline: string, candidate?: string | null): string {
  const cleanHeadline = (headline || '').trim();
  if (!cleanHeadline) return '';

  const rawCandidate = (candidate || '').trim();
  if (rawCandidate) {
    const parts = rawCandidate
      .split(/[,|]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const matchedParts: string[] = [];
    const lowerHeadline = cleanHeadline.toLowerCase();

    for (const part of parts) {
      const idx = lowerHeadline.indexOf(part.toLowerCase());
      if (idx !== -1) {
        // Grab exact casing/characters from headline
        matchedParts.push(cleanHeadline.slice(idx, idx + part.length));
      }
    }

    if (matchedParts.length > 0) {
      return matchedParts.join(', ');
    }
  }

  // Fallback: pick an impactful numeric/uppercase/meaningful 1-2 word span from headline
  const words = cleanHeadline.split(/\s+/).filter(Boolean);
  if (words.length <= 2) return words[0] || '';

  const numericIdx = words.findIndex((w) => /\d/.test(w));
  if (numericIdx !== -1) {
    const next = words[numericIdx + 1];
    return next && words.length > 4 ? `${words[numericIdx]} ${next}` : words[numericIdx];
  }

  const midStart = Math.max(1, Math.floor(words.length / 2) - 1);
  return words.slice(midStart, midStart + 2).join(' ');
}

/**
 * Extracts 1-3 impactful highlight keywords verbatim from a headline (in any language).
 */
export async function extractHighlightKeywordsWithAI(opts: {
  apiKey: string;
  model?: string;
  headline: string;
  knowledgeBase?: AIKnowledgeBase;
}): Promise<{ highlightPhrase: string; language?: string }> {
  const headline = (opts.headline || '').trim();
  if (!headline) return { highlightPhrase: '' };

  const kb = opts.knowledgeBase || getDefaultKnowledgeBase();
  const prompt = `Headline: "${headline}"

Task:
Pick the 1 to 3 most eye-catching consecutive words (or up to 2 short phrases separated by comma) from this EXACT headline to highlight in a bright accent color on a social media news graphic.
Rules:
1. ${kb.imageHighlightPrompt || 'Focus on key names, numbers, shocking verbs, locations, or core urgency words.'}
2. The chosen words MUST appear VERBATIM (exact spelling, exact script, exact punctuation) inside the Headline above.
3. Do NOT highlight the entire headline — keep it under 35% of total characters.
4. Detect the language name (e.g. "Hindi", "English", "Hinglish", "Punjabi").

Return JSON ONLY:
{
  "highlightPhrase": "exact words from headline",
  "language": "detected language"
}`;

  const result = await callGemini<{ highlightPhrase?: string; language?: string }>({
    apiKey: opts.apiKey,
    model: opts.model,
    prompt,
    jsonMode: true,
    temperature: 0.2,
    maxOutputTokens: 256,
  });

  return {
    highlightPhrase: verifyHighlightInHeadline(headline, result?.highlightPhrase),
    language: result?.language,
  };
}

export interface MultiPageVariationOutput {
  pageId: string;
  pageName: string;
  title: string;
  highlightPhrase: string;
  caption: string;
  hashtags: string[];
  language?: string;
}

/**
 * Generates unique clickbait titles, verbatim image highlight keywords, captions & hashtags
 * for each target page, matching the input news language and user's Knowledge Base.
 */
export async function generateMultiPageVariationsWithAI(opts: {
  apiKey: string;
  model?: string;
  baseTitle: string;
  excerpt?: string;
  category?: string;
  pages: Array<{ id: string; name: string; platform?: string; category?: string }>;
  knowledgeBase?: AIKnowledgeBase;
  rulePromptOverride?: string;
  existingTitles?: string[];
  rewriteTitles?: boolean;
}): Promise<{ language: string; variations: MultiPageVariationOutput[] }> {
  const kb = opts.knowledgeBase || getDefaultKnowledgeBase();
  const kbContext = formatKnowledgeBaseContext(kb, opts.rulePromptOverride);
  const targetPages = opts.pages.slice(0, 20); // guard upper bound per single call
  const rewriteTitles = opts.rewriteTitles !== false;

  const pageSpecs = targetPages.map((p, idx) => ({
    index: idx,
    pageId: p.id,
    pageName: p.name,
    platform: p.platform || 'facebook',
    pageCategory: p.category || opts.category || 'General',
    presetTitle: opts.existingTitles?.[idx] || '',
  }));

  const prompt = `${kbContext}

SOURCE NEWS / CONTENT:
Original Headline: "${opts.baseTitle}"
Category: "${opts.category || 'General'}"
Summary / Excerpt: "${(opts.excerpt || '').slice(0, 1200)}"

TARGET PAGES (${pageSpecs.length}):
${JSON.stringify(pageSpecs, null, 2)}

TASK:
For EACH target page in the list above, generate a DISTINCT, unique entry so no two pages publish identical text or visuals:
1. "title": ${
    rewriteTitles
      ? 'If "presetTitle" is non-empty you may polish it slightly, otherwise write a unique, high-CTR clickbait headline (7-14 words) in the EXACT same language & script as the Original Headline, using a different hook angle for each page (curiosity, shock, urgency, question, number/fact). STRICTLY DO NOT include any emojis or pictographs in "title" (pure text & punctuation only).'
      : 'Use the presetTitle if provided, otherwise keep the Original Headline. STRICTLY no emojis in "title".'
  }
2. "highlightPhrase": Pick 1 to 3 impactful consecutive words (or up to 2 short phrases separated by comma) VERBATIM from THIS page's own "title" so the graphic designer renders them in a contrasting highlight color.
3. "caption": Write a unique, engaging social media post caption (2-4 short punchy lines) in the EXACT same language as the news. Do NOT include any URLs in caption. Make each page's caption wording fresh and different.
4. "hashtags": Array of 4 to 7 relevant hashtags (with # prefix) tailored to the story and that page's angle/category, varied across pages.

Return strict JSON ONLY:
{
  "language": "detected language name",
  "variations": [
    {
      "pageId": "exact pageId from input",
      "title": "...",
      "highlightPhrase": "exact substring from this variation's title",
      "caption": "...",
      "hashtags": ["#tag1", "#tag2"]
    }
  ]
}`;

  const raw = await callGemini<{
    language?: string;
    variations?: Array<{
      pageId?: string;
      title?: string;
      highlightPhrase?: string;
      caption?: string;
      hashtags?: string[];
    }>;
  }>({
    apiKey: opts.apiKey,
    model: opts.model,
    prompt,
    jsonMode: true,
    temperature: 0.8,
    maxOutputTokens: Math.min(8192, Math.max(1500, targetPages.length * 420)),
  });

  const rawList = Array.isArray(raw?.variations) ? raw.variations : [];
  const variations: MultiPageVariationOutput[] = targetPages.map((pg, idx) => {
    const matched =
      rawList.find((v) => v.pageId === pg.id) || rawList[idx] || {};
    const finalTitle = stripEmojisForCard(
      (matched.title || opts.existingTitles?.[idx] || opts.baseTitle).trim()
    );
    const finalHighlight = verifyHighlightInHeadline(finalTitle, matched.highlightPhrase);
    const hashtags = Array.isArray(matched.hashtags)
      ? matched.hashtags
          .map((h) => String(h).trim())
          .filter(Boolean)
          .map((h) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`))
      : [];
    const finalCaption = (matched.caption || finalTitle).trim();
    return {
      pageId: pg.id,
      pageName: pg.name,
      title: finalTitle,
      highlightPhrase: finalHighlight,
      caption: finalCaption,
      hashtags,
      language: raw?.language,
    };
  });

  return {
    language: raw?.language || 'Auto',
    variations,
  };
}

export interface YouTubeReelMetadataOutput {
  title: string;
  highlightPhrase: string;
  description: string;
  hashtags: string[];
  tags: string[];
  fullCaption: string;
  language?: string;
}

/**
 * Optimizes Title, Highlight Keyword, SEO Description, #Shorts Hashtags & Tags
 * for YouTube Shorts, Reel Studio renders, and YouTube Sync auto-posts.
 */
export async function optimizeYouTubeAndReelMetadataWithAI(opts: {
  apiKey: string;
  model?: string;
  rawTitle: string;
  description?: string;
  contentContext?: string;
  isShort?: boolean;
  platform?: 'youtube' | 'facebook' | 'instagram' | 'all';
  customHashtags?: string;
  knowledgeBase?: AIKnowledgeBase;
  rulePromptOverride?: string;
}): Promise<YouTubeReelMetadataOutput> {
  const kb = opts.knowledgeBase || getDefaultKnowledgeBase();
  const kbContext = formatKnowledgeBaseContext(kb, opts.rulePromptOverride || kb.youtubePrompt);

  const prompt = `${kbContext}

VIDEO / REEL INPUT:
Original Title: "${opts.rawTitle}"
Original Description: "${(opts.description || '').slice(0, 1200)}"
Extra Context: "${(opts.contentContext || '').slice(0, 800)}"
Format: ${opts.isShort !== false ? 'Short-form Vertical Video (YouTube Shorts / Reels)' : 'Standard Video'}
Target Platform: ${opts.platform || 'youtube'}
Base Hashtags Preference: "${opts.customHashtags || ''}"

TASK:
1. "title": Rewrite into an irresistible, high-CTR clickbait title (max 85 characters so it fits cleanly on YouTube Shorts & Reel cards) in the EXACT same language & script as the Original Title. STRICTLY DO NOT put emojis or pictographs in "title" (pure text & punctuation only).
2. "highlightPhrase": Pick 1 to 3 impactful words VERBATIM from the rewritten "title" for Reel overlay highlighting.
3. "description": Write a clean, engaging 2–4 line hook description + call-to-action (Subscribe / Follow / Comment) in the same language.
4. "hashtags": Array of 5 to 8 hashtags (include #Shorts or #Reels when appropriate plus niche tags in the right language).
5. "tags": Array of 8 to 12 SEO keyword tags (without #) for YouTube metadata.

Return strict JSON ONLY:
{
  "language": "detected language",
  "title": "...",
  "highlightPhrase": "exact substring from title",
  "description": "...",
  "hashtags": ["#Shorts", "..."],
  "tags": ["keyword1", "keyword2"]
}`;

  const res = await callGemini<{
    language?: string;
    title?: string;
    highlightPhrase?: string;
    description?: string;
    hashtags?: string[];
    tags?: string[];
  }>({
    apiKey: opts.apiKey,
    model: opts.model,
    prompt,
    jsonMode: true,
    temperature: 0.75,
    maxOutputTokens: 1024,
  });

  const finalTitle = stripEmojisForCard((res?.title || opts.rawTitle).trim()).slice(0, 100);
  const highlightPhrase = verifyHighlightInHeadline(finalTitle, res?.highlightPhrase);
  const hashtags = (Array.isArray(res?.hashtags) ? res.hashtags : ['#Shorts', '#Viral'])
    .map((h) => String(h).trim())
    .filter(Boolean)
    .map((h) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`));
  const tags = (Array.isArray(res?.tags) ? res.tags : ['Shorts', 'Viral', 'News'])
    .map((t) => String(t).replace(/^#/, '').trim())
    .filter(Boolean);
  const description = (res?.description || opts.description || finalTitle).trim();
  const fullCaption = `${finalTitle}\n\n${description}\n\n${hashtags.join(' ')}`.trim();

  return {
    title: finalTitle,
    highlightPhrase,
    description,
    hashtags,
    tags,
    fullCaption,
    language: res?.language,
  };
}

/**
 * Generates contextual comment replies matching the commenter's language.
 */
export async function generateCommentRepliesWithAI(opts: {
  apiKey: string;
  model?: string;
  pageName?: string;
  postMessage?: string;
  commentAuthor?: string;
  commentText: string;
  tone?: 'friendly' | 'witty' | 'helpful' | 'engaging';
}): Promise<{ replies: string[]; detectedLanguage?: string }> {
  const tone = opts.tone || 'engaging';
  const prompt = `You manage the social media page "${opts.pageName || 'News & Media Page'}".
Post caption context: "${(opts.postMessage || '').slice(0, 600)}"
User "${opts.commentAuthor || 'Viewer'}" commented: "${opts.commentText}"

Task:
Generate 3 distinct, natural, human-sounding reply options in the EXACT same language & script as the user's comment (Hindi Devanagari, Hinglish, English, etc.).
Requested tone: ${tone}.
Rules:
- Keep each reply concise (1-2 sentences), warm, and authentic (no robotic AI phrasing).
- If the user asks a question, answer or acknowledge gracefully; if they praise, thank warmly and invite further discussion; if negative/skeptical, respond calmly and respectfully.

Return strict JSON ONLY:
{
  "detectedLanguage": "...",
  "replies": ["option 1", "option 2", "option 3"]
}`;

  const res = await callGemini<{ detectedLanguage?: string; replies?: string[] }>({
    apiKey: opts.apiKey,
    model: opts.model,
    prompt,
    jsonMode: true,
    temperature: 0.7,
    maxOutputTokens: 512,
  });

  const replies = Array.isArray(res?.replies)
    ? res.replies.map((r) => String(r).trim()).filter(Boolean).slice(0, 3)
    : [];

  return { replies, detectedLanguage: res?.detectedLanguage };
}

export interface AnalyticsAiReport {
  overallSummary: string;
  winningPatterns: string[];
  weakPatterns: string[];
  bestFormatsAndTimings: string[];
  recommendedNextTopics: Array<{ title: string; highlightPhrase: string; reason: string }>;
  suggestedPromptImprovements: string;
  learnedWinnersCount: number;
}

/**
 * Analyzes post & page performance using Gemini and returns actionable insights
 * + suggested winning title patterns.
 */
export async function analyzePerformanceWithAI(opts: {
  apiKey: string;
  model?: string;
  performances: PostPerformanceMetric[];
  pageAnalytics?: Record<string, PageAnalyticsSnapshot>;
  knowledgeBase?: AIKnowledgeBase;
}): Promise<AnalyticsAiReport> {
  const scored = opts.performances
    .map((p) => ({
      id: p.id,
      pageName: p.pageName,
      postType: p.postType,
      title: (p.message || '').split('\n')[0].slice(0, 140),
      publishedAt: p.publishedAt,
      reach: p.reach || 0,
      views: p.mediaViews || 0,
      likes: p.likes || 0,
      comments: p.commentsCount || 0,
      shares: p.sharesCount || 0,
      score:
        (p.reach || 0) +
        (p.mediaViews || 0) * 0.5 +
        (p.sharesCount || 0) * 20 +
        (p.commentsCount || 0) * 12 +
        (p.likes || 0) * 3,
    }))
    .sort((a, b) => b.score - a.score);

  const topPosts = scored.slice(0, 12);
  const bottomPosts = scored.length > 5 ? scored.slice(-5) : [];

  const pageSummaries = Object.values(opts.pageAnalytics || {}).map((pa) => ({
    pageId: pa.pageId,
    followers: pa.followersCount,
    reach7d: pa.pageReach7d,
    views7d: pa.pageMediaViews7d,
    engagements7d: pa.pagePostEngagements7d,
  }));

  const kb = opts.knowledgeBase || getDefaultKnowledgeBase();

  const prompt = `You are a Senior Social Media Growth Strategist. Analyze this creator/publisher's real post performance metrics and clickbait headline patterns.

CURRENT CLICKBAIT PROMPT IN USE:
"${kb.clickbaitPrompt || 'Default'}"

PAGE SUMMARIES:
${JSON.stringify(pageSummaries.slice(0, 10), null, 2)}

TOP PERFORMING POSTS (Highest Reach/Views/Shares):
${JSON.stringify(topPosts, null, 2)}

LOWEST PERFORMING POSTS:
${JSON.stringify(bottomPosts, null, 2)}

TASK:
Analyze why the top posts outperformed the bottom posts (look at headline hooks, language, postType, length, emotional triggers, posting hour).
Write insights clearly (Hinglish/English friendly, clear bullet points), and generate 5 ready-to-use high-CTR topic/title ideas matching the dominant language of the user's top posts!

Return strict JSON ONLY:
{
  "overallSummary": "2-3 sentence executive summary of channel/page health and biggest growth lever",
  "winningPatterns": ["pattern 1", "pattern 2", "pattern 3"],
  "weakPatterns": ["what to avoid 1", "what to avoid 2"],
  "bestFormatsAndTimings": ["insight 1", "insight 2"],
  "recommendedNextTopics": [
    {
      "title": "ready-to-use clickbait headline in user's top post language",
      "highlightPhrase": "1-3 exact words from title",
      "reason": "why this hook fits their top performers"
    }
  ],
  "suggestedPromptImprovements": "1-2 sentences suggesting how to refine their Master Clickbait Prompt based on data"
}`;

  const parsed = await callGemini<Partial<AnalyticsAiReport>>({
    apiKey: opts.apiKey,
    model: opts.model,
    prompt,
    jsonMode: true,
    temperature: 0.6,
    maxOutputTokens: 2048,
  });

  return {
    overallSummary: parsed.overallSummary || 'Analysis completed.',
    winningPatterns: Array.isArray(parsed.winningPatterns) ? parsed.winningPatterns : [],
    weakPatterns: Array.isArray(parsed.weakPatterns) ? parsed.weakPatterns : [],
    bestFormatsAndTimings: Array.isArray(parsed.bestFormatsAndTimings)
      ? parsed.bestFormatsAndTimings
      : [],
    recommendedNextTopics: Array.isArray(parsed.recommendedNextTopics)
      ? parsed.recommendedNextTopics.map((t) => ({
          title: t.title || '',
          highlightPhrase: verifyHighlightInHeadline(t.title || '', t.highlightPhrase),
          reason: t.reason || '',
        }))
      : [],
    suggestedPromptImprovements: parsed.suggestedPromptImprovements || '',
    learnedWinnersCount: topPosts.length,
  };
}

/**
 * Self-Learning Knowledge Base updater:
 * Records incoming/generated/winning titles into user's MySQL `settings.aiKnowledgeBase`
 * while keeping manual pinned examples and top analytics winners intact.
 */
export async function recordLearnedTitlesToKnowledgeBase(
  emailInput: string,
  entries: Array<{
    title: string;
    source: AIKnowledgeSource;
    language?: string;
    category?: string;
    score?: number;
  }>
): Promise<AIKnowledgeBase | null> {
  const email = (emailInput || '').toLowerCase().trim();
  if (!email || !email.includes('@') || entries.length === 0) return null;

  const pool = getDbPool();
  if (!pool) return null;

  try {
    await initDbTables();
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT settings FROM app_user_data WHERE email = ? LIMIT 1',
      [email]
    );
    if (!rows || rows.length === 0) return null;

    const currentSettings = parseJsonSafe<Partial<AppSettings>>(rows[0].settings, {});
    const kb = mergeKnowledgeBase(currentSettings.aiKnowledgeBase);

    if (!kb.enabled) return kb;

    const existingMap = new Map<string, AIKnowledgeExample>();
    for (const ex of kb.examples) {
      const key = ex.title.trim().toLowerCase();
      if (key) existingMap.set(key, ex);
    }

    const nowIso = new Date().toISOString();
    let changed = false;

    for (const entry of entries) {
      const cleanTitle = (entry.title || '').trim();
      if (cleanTitle.length < 8) continue;

      if (entry.source === 'analytics' && !kb.autoLearnFromAnalytics) continue;
      if (
        (entry.source === 'webhook' || entry.source === 'youtube' || entry.source === 'reel') &&
        !kb.autoLearnFromIncoming
      ) {
        continue;
      }

      const key = cleanTitle.toLowerCase();
      const prev = existingMap.get(key);
      if (prev) {
        // Upgrade score or metadata if analytics score is higher
        if (entry.score && (!prev.score || entry.score > prev.score)) {
          existingMap.set(key, {
            ...prev,
            score: entry.score,
            source: entry.source === 'analytics' && prev.source !== 'manual' ? 'analytics' : prev.source,
            language: entry.language || prev.language,
            category: entry.category || prev.category,
          });
          changed = true;
        }
      } else {
        existingMap.set(key, {
          id: `kb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: cleanTitle,
          source: entry.source,
          language: entry.language,
          category: entry.category,
          score: entry.score,
          createdAt: nowIso,
        });
        changed = true;
      }
    }

    if (!changed) return kb;

    const all = Array.from(existingMap.values());
    const manual = all.filter((e) => e.source === 'manual').slice(0, 25);
    const analytics = all
      .filter((e) => e.source === 'analytics')
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, 20);
    const incoming = all
      .filter((e) => e.source !== 'manual' && e.source !== 'analytics')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 20);

    const mergedExamples = [...manual, ...analytics, ...incoming].slice(0, 65);

    // Build compact deterministic pattern summary so AI sees language & length tendencies
    const langs = Array.from(
      new Set(mergedExamples.map((e) => e.language).filter(Boolean))
    ).slice(0, 5);
    const avgWords = Math.round(
      mergedExamples.reduce((acc, e) => acc + e.title.split(/\s+/).length, 0) /
        Math.max(1, mergedExamples.length)
    );
    const summaryText = `Tracked ${mergedExamples.length} reference/learned titles (avg ~${avgWords} words${
      langs.length > 0 ? `, languages: ${langs.join(', ')}` : ''
    }; ${analytics.length} top-performing analytics winners).`;

    const updatedKb: AIKnowledgeBase = {
      ...kb,
      examples: mergedExamples,
      learnedPatternsSummary: summaryText,
      lastLearnedAt: nowIso,
      updatedAt: nowIso,
    };

    const nextSettings: Partial<AppSettings> = {
      ...currentSettings,
      aiKnowledgeBase: updatedKb,
    };

    await pool.query(
      'UPDATE app_user_data SET settings = ?, updated_at = NOW() WHERE email = ?',
      [JSON.stringify(nextSettings), email]
    );

    return updatedKb;
  } catch (err) {
    console.warn('[Gemini AI] Knowledge base learn error:', err);
    return null;
  }
}

/**
 * Extracts top performing posts from PostPerformanceMetric[] and feeds them into Knowledge Base.
 */
export async function syncWinningPostsToKnowledgeBase(
  email: string,
  performances: PostPerformanceMetric[]
): Promise<AIKnowledgeBase | null> {
  if (!email || !Array.isArray(performances) || performances.length === 0) return null;

  const ranked = performances
    .map((p) => {
      const headline = (p.message || '').split('\n')[0].trim();
      const score =
        (p.reach || 0) +
        (p.mediaViews || 0) * 0.5 +
        (p.sharesCount || 0) * 20 +
        (p.commentsCount || 0) * 12 +
        (p.likes || 0) * 3;
      return { headline, score };
    })
    .filter((item) => item.headline.length >= 10 && item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  if (ranked.length === 0) return null;

  return recordLearnedTitlesToKnowledgeBase(
    email,
    ranked.map((item) => ({
      title: item.headline,
      source: 'analytics',
      score: item.score,
    }))
  );
}
