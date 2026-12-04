import { NextRequest, NextResponse } from 'next/server';
import { stripEmojisForCard } from '@/lib/utils/text-decoder';
import {
  analyzePerformanceWithAI,
  callGemini,
  extractHighlightKeywordsWithAI,
  formatKnowledgeBaseContext,
  generateCommentRepliesWithAI,
  generateMultiPageVariationsWithAI,
  optimizeYouTubeAndReelMetadataWithAI,
  recordLearnedTitlesToKnowledgeBase,
  resolveUserAiConfig,
  syncWinningPostsToKnowledgeBase,
  verifyHighlightInHeadline,
} from '@/lib/services/gemini-ai';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '').trim();

    const config = await resolveUserAiConfig(
      body.email,
      request,
      typeof body.apiKey === 'string' ? body.apiKey : undefined,
      typeof body.model === 'string' ? body.model : undefined
    );

    if (!config.apiKey) {
      return NextResponse.json(
        {
          success: false,
          missingApiKey: true,
          error: 'Please add your Google Gemini API Key in Settings → AI Studio first.',
        },
        { status: 400 }
      );
    }

    const kb = body.knowledgeBase || config.knowledgeBase;

    // 1. Highlight keyword extraction (+ optional clickbait headline rewrite) for Image Generator / Reel Studio
    if (action === 'highlight') {
      const headline = String(body.headline || '').trim();
      if (!headline) {
        return NextResponse.json({ success: false, error: 'Headline is required' }, { status: 400 });
      }

      if (body.rewriteClickbait) {
        const kbCtx = formatKnowledgeBaseContext(kb, body.promptOverride);
        const res = await callGemini<{
          title?: string;
          highlightPhrase?: string;
          language?: string;
        }>({
          apiKey: config.apiKey,
          model: config.model,
          jsonMode: true,
          temperature: 0.8,
          prompt: `${kbCtx}

Original Headline: "${headline}"
Context: "${String(body.context || '').slice(0, 600)}"

Task:
1. Rewrite the headline into a punchy, high-CTR clickbait headline (7-14 words) in the EXACT same language & script. STRICTLY DO NOT include any emojis or pictographs in "title" (pure text & punctuation only).
2. Pick 1 to 3 impactful consecutive words VERBATIM from your rewritten headline to highlight in accent color.

Return JSON ONLY:
{
  "title": "...",
  "highlightPhrase": "exact words from title",
  "language": "detected language"
}`,
        });

        const finalTitle = stripEmojisForCard((res?.title || headline).trim());
        const highlightPhrase = verifyHighlightInHeadline(finalTitle, res?.highlightPhrase);
        if (config.email && kb.autoLearnFromIncoming) {
          recordLearnedTitlesToKnowledgeBase(config.email, [
            { title: finalTitle, source: body.source || 'reel', language: res?.language },
          ]).catch(() => {});
        }
        return NextResponse.json({
          success: true,
          title: finalTitle,
          highlightPhrase,
          language: res?.language,
        });
      }

      const extracted = await extractHighlightKeywordsWithAI({
        apiKey: config.apiKey,
        model: config.model,
        headline,
        knowledgeBase: kb,
      });

      return NextResponse.json({
        success: true,
        title: headline,
        highlightPhrase: extracted.highlightPhrase,
        language: extracted.language,
      });
    }

    // 2. Single caption + clickbait title + hashtags (Composer)
    if (action === 'caption') {
      const inputText = String(body.topic || body.message || body.headline || '').trim();
      if (!inputText) {
        return NextResponse.json(
          { success: false, error: 'Write a topic, headline, or draft caption first.' },
          { status: 400 }
        );
      }

      const kbCtx = formatKnowledgeBaseContext(kb, body.promptOverride);
      const platforms: string[] = Array.isArray(body.platforms) ? body.platforms : ['facebook'];
      const isYoutubeOrVideo =
        body.postType === 'video' || platforms.some((p) => p === 'youtube');

      if (isYoutubeOrVideo) {
        const ytMeta = await optimizeYouTubeAndReelMetadataWithAI({
          apiKey: config.apiKey,
          model: config.model,
          rawTitle: inputText.split('\n')[0],
          description: inputText,
          contentContext: body.context,
          isShort: true,
          platform: platforms.includes('youtube') ? 'youtube' : 'all',
          knowledgeBase: kb,
          rulePromptOverride: body.promptOverride,
        });
        if (config.email && kb.autoLearnFromIncoming) {
          recordLearnedTitlesToKnowledgeBase(config.email, [
            { title: ytMeta.title, source: 'youtube', language: ytMeta.language },
          ]).catch(() => {});
        }
        return NextResponse.json({
          success: true,
          title: ytMeta.title,
          highlightPhrase: ytMeta.highlightPhrase,
          caption: ytMeta.fullCaption,
          description: ytMeta.description,
          hashtags: ytMeta.hashtags,
          tags: ytMeta.tags,
          language: ytMeta.language,
        });
      }

      const res = await callGemini<{
        language?: string;
        title?: string;
        highlightPhrase?: string;
        caption?: string;
        hashtags?: string[];
      }>({
        apiKey: config.apiKey,
        model: config.model,
        jsonMode: true,
        temperature: 0.78,
        prompt: `${kbCtx}

INPUT TOPIC / DRAFT / NEWS:
"${inputText.slice(0, 1800)}"
Target Platforms: ${platforms.join(', ')}

TASK:
1. "title": A punchy high-CTR clickbait headline (7-14 words) in the EXACT same language & script as the input.
2. "highlightPhrase": 1 to 3 impactful words VERBATIM from "title".
3. "caption": Engaging social post caption (3-5 crisp lines, hook first, optional call-to-action) in the EXACT same language. Do NOT embed URLs.
4. "hashtags": 5 to 7 relevant hashtags (with # prefix) in the matching language/topic.

Return strict JSON ONLY:
{
  "language": "...",
  "title": "...",
  "highlightPhrase": "...",
  "caption": "...",
  "hashtags": ["#tag1", "#tag2"]
}`,
      });

      const title = (res?.title || inputText.split('\n')[0]).trim();
      const highlightPhrase = verifyHighlightInHeadline(title, res?.highlightPhrase);
      const hashtags = (Array.isArray(res?.hashtags) ? res.hashtags : [])
        .map((h) => String(h).trim())
        .filter(Boolean)
        .map((h) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`));
      const captionBody = (res?.caption || inputText).trim();
      const fullCaption = hashtags.length > 0 ? `${captionBody}\n\n${hashtags.join(' ')}` : captionBody;

      if (config.email && kb.autoLearnFromIncoming) {
        recordLearnedTitlesToKnowledgeBase(config.email, [
          { title, source: 'manual', language: res?.language },
        ]).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        title,
        highlightPhrase,
        caption: fullCaption,
        rawCaption: captionBody,
        hashtags,
        language: res?.language,
      });
    }

    // 3. Multi-page unique variations (Composer multi-page OR preview)
    if (action === 'multi_page') {
      const baseTitle = String(body.baseTitle || body.topic || body.message || '').trim();
      const pages = Array.isArray(body.pages) ? body.pages : [];
      if (!baseTitle || pages.length === 0) {
        return NextResponse.json(
          { success: false, error: 'baseTitle and at least 1 target page are required.' },
          { status: 400 }
        );
      }

      const result = await generateMultiPageVariationsWithAI({
        apiKey: config.apiKey,
        model: config.model,
        baseTitle,
        excerpt: body.excerpt || body.message || '',
        category: body.category || 'General',
        pages,
        knowledgeBase: kb,
        rulePromptOverride: body.promptOverride,
      });

      if (config.email && kb.autoLearnFromIncoming && result.variations.length > 0) {
        recordLearnedTitlesToKnowledgeBase(
          config.email,
          result.variations.slice(0, 3).map((v) => ({
            title: v.title,
            source: 'webhook',
            language: result.language,
            category: body.category,
          }))
        ).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        language: result.language,
        variations: result.variations,
      });
    }

    // 4. YouTube Shorts / Reel Studio metadata optimizer
    if (action === 'youtube_reel') {
      const rawTitle = String(body.title || body.headline || '').trim();
      if (!rawTitle) {
        return NextResponse.json(
          { success: false, error: 'Video/Reel title or topic is required.' },
          { status: 400 }
        );
      }

      const meta = await optimizeYouTubeAndReelMetadataWithAI({
        apiKey: config.apiKey,
        model: config.model,
        rawTitle,
        description: body.description || '',
        contentContext: body.context || '',
        isShort: body.isShort !== false,
        platform: body.platform || 'youtube',
        customHashtags: body.customHashtags || '',
        knowledgeBase: kb,
        rulePromptOverride: body.promptOverride,
      });

      if (config.email && kb.autoLearnFromIncoming) {
        recordLearnedTitlesToKnowledgeBase(config.email, [
          { title: meta.title, source: body.source || 'reel', language: meta.language },
        ]).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        ...meta,
      });
    }

    // 5. AI Comment Reply Assistant (CommentDrawer)
    if (action === 'comment_reply') {
      const commentText = String(body.commentText || '').trim();
      if (!commentText) {
        return NextResponse.json({ success: false, error: 'commentText is required' }, { status: 400 });
      }

      const replyRes = await generateCommentRepliesWithAI({
        apiKey: config.apiKey,
        model: config.model,
        pageName: body.pageName,
        postMessage: body.postMessage,
        commentAuthor: body.commentAuthor,
        commentText,
        tone: body.tone || 'engaging',
      });

      return NextResponse.json({
        success: true,
        replies: replyRes.replies,
        detectedLanguage: replyRes.detectedLanguage,
      });
    }

    // 6. AI Performance Analyzer (Analytics Hub) + Auto-Learn winners to Knowledge Base
    if (action === 'analytics_insights') {
      const performances = Array.isArray(body.performances) ? body.performances : [];
      if (performances.length === 0) {
        return NextResponse.json(
          { success: false, error: 'No post performance metrics found to analyze. Sync live posts first.' },
          { status: 400 }
        );
      }

      const report = await analyzePerformanceWithAI({
        apiKey: config.apiKey,
        model: config.model,
        performances,
        pageAnalytics: body.pageAnalytics || {},
        knowledgeBase: kb,
      });

      let updatedKb = null;
      if (config.email && kb.autoLearnFromAnalytics) {
        updatedKb = await syncWinningPostsToKnowledgeBase(config.email, performances);
      }

      return NextResponse.json({
        success: true,
        report,
        knowledgeBase: updatedKb || undefined,
      });
    }

    return NextResponse.json({ success: false, error: `Unsupported AI action: ${action}` }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'AI generation failed';
    console.error('[api/ai/generate] Error:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
