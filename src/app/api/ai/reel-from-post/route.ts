import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import { INITIAL_REEL_TEMPLATES } from '@/lib/state/mock-data';
import {
  AppSettings,
  LogEntry,
  Post,
  SigTemplate,
  SocialAccount,
  SocialPage,
  VideoMotionEffect,
  VideoOverlayType,
} from '@/types';
import { generateServerCardFrameLayer, generateServerCardImage } from '@/lib/services/server-image-generator';
import { generateServerVideoReel } from '@/lib/services/server-video-generator';
import { dispatchToTargets, PublishTarget } from '@/lib/services/publisher';
import { cleanHeadlineText, stripEmojisForCard } from '@/lib/utils/text-decoder';
import { sanitizePostMedia } from '@/lib/utils/media-storage';
import {
  extractHighlightKeywordsWithAI,
  mergeKnowledgeBase,
  optimizeYouTubeAndReelMetadataWithAI,
  recordLearnedTitlesToKnowledgeBase,
  resolveRequestUserEmail,
} from '@/lib/services/gemini-ai';

export const maxDuration = 120;

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (!val) return fallback;
  if (typeof val === 'object') return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = resolveRequestUserEmail(request, body.email);
    const {
      pageId,
      templateId,
      headline: rawHeadline,
      message: rawMessage,
      photoUrl,
      permalinkUrl,
      publishMode = 'publish', // 'publish' | 'draft'
      useAiCaption = true,
      targetPageOverride,
    } = body;

    if (!photoUrl || typeof photoUrl !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Source post photo URL is required to build a Reel.' },
        { status: 400 }
      );
    }

    const pool = getDbPool();
    let userPages: SocialPage[] = [];
    let userAccounts: SocialAccount[] = [];
    let reelTemplates: SigTemplate[] = INITIAL_REEL_TEMPLATES;
    let userPosts: Post[] = [];
    let userLogs: LogEntry[] = [];
    let userSettings: Partial<AppSettings> = {};
    let workspace = { monthlyPostsUsed: 0 };

    if (pool && email) {
      await initDbTables();
      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT pages, accounts, reel_templates, posts, logs, settings, workspace FROM app_user_data WHERE email = ? LIMIT 1',
        [email]
      );
      if (rows && rows.length > 0) {
        const r = rows[0];
        userPages = parseJsonSafe<SocialPage[]>(r.pages, []);
        userAccounts = parseJsonSafe<SocialAccount[]>(r.accounts, []);
        const dbReelTmpls = parseJsonSafe<SigTemplate[]>(r.reel_templates, []);
        if (dbReelTmpls.length > 0) reelTemplates = dbReelTmpls;
        userPosts = parseJsonSafe<Post[]>(r.posts, []);
        userLogs = parseJsonSafe<LogEntry[]>(r.logs, []);
        userSettings = parseJsonSafe<Partial<AppSettings>>(r.settings, {});
        workspace = parseJsonSafe<{ monthlyPostsUsed: number }>(r.workspace, { monthlyPostsUsed: 0 });
      }
    }

    const targetPage: SocialPage | undefined =
      userPages.find((p) => p.id === pageId || p.pageId === pageId) ||
      targetPageOverride;

    if (publishMode === 'publish' && !targetPage) {
      return NextResponse.json(
        { success: false, error: 'Target social page not found in your connected pages.' },
        { status: 404 }
      );
    }

    const templateToUse: SigTemplate =
      reelTemplates.find((t) => t.id === templateId) ||
      reelTemplates.find((t) => t.isDefault) ||
      reelTemplates[0] ||
      INITIAL_REEL_TEMPLATES[0];

    const baseTitle = stripEmojisForCard(
      cleanHeadlineText(String(rawHeadline || rawMessage || 'Breaking Update').split('\n')[0])
    );
    const baseDescription = cleanHeadlineText(String(rawMessage || baseTitle));

    let reelTitle = baseTitle;
    let highlightPhrase = '';
    let reelCaption = String(rawMessage || baseTitle).trim();
    let reelTags: string[] = ['Reels', 'Viral', 'News'];

    const geminiKey = (userSettings.geminiApiKey || '').trim();
    const kb = mergeKnowledgeBase(userSettings.aiKnowledgeBase);

    // 1. AI Title, Highlight Keyword & Caption generation (strictly per-user Gemini key)
    if (geminiKey && useAiCaption !== false) {
      try {
        const aiMeta = await optimizeYouTubeAndReelMetadataWithAI({
          apiKey: geminiKey,
          model: userSettings.geminiModel,
          rawTitle: baseTitle,
          description: baseDescription,
          isShort: true,
          platform:
            targetPage?.platform === 'youtube'
              ? 'youtube'
              : targetPage?.platform === 'instagram'
              ? 'instagram'
              : 'facebook',
          knowledgeBase: kb,
        });
        reelTitle = stripEmojisForCard(aiMeta.title || baseTitle);
        highlightPhrase = stripEmojisForCard(aiMeta.highlightPhrase || '');
        reelCaption = aiMeta.fullCaption || reelCaption;
        if (Array.isArray(aiMeta.tags) && aiMeta.tags.length > 0) {
          reelTags = aiMeta.tags;
        }
        if (email && kb.autoLearnFromIncoming) {
          recordLearnedTitlesToKnowledgeBase(email, [
            { title: reelTitle, source: 'reel', language: aiMeta.language },
          ]).catch(() => {});
        }
      } catch (aiErr) {
        console.warn('[reel-from-post] AI caption/title fallback to original post text:', aiErr);
      }
    }

    if (!highlightPhrase && geminiKey && userSettings.aiAutoHighlightEnabled !== false) {
      try {
        const hl = await extractHighlightKeywordsWithAI({
          apiKey: geminiKey,
          model: userSettings.geminiModel,
          headline: reelTitle,
          knowledgeBase: kb,
        });
        highlightPhrase = stripEmojisForCard(hl.highlightPhrase || '');
      } catch {}
    }

    // 2. Render Card & Frame Layer using Reel Studio template
    const [cardBase64, frameOverlayBase64] = await Promise.all([
      generateServerCardImage({
        headline: reelTitle,
        highlightPhrase: highlightPhrase || undefined,
        featuredImageUrl: photoUrl,
        template: templateToUse,
      }),
      generateServerCardFrameLayer({
        headline: reelTitle,
        highlightPhrase: highlightPhrase || undefined,
        featuredImageUrl: photoUrl,
        template: templateToUse,
      }).catch(() => undefined),
    ]);

    // 3. Render 9:16 Video Reel via FFmpeg using template's motion, overlays & music
    const vConfig = templateToUse.videoConfig;
    const reelRes = await generateServerVideoReel({
      imageBase64: cardBase64,
      featuredImageUrl: photoUrl,
      frameOverlayBase64,
      layerMode: templateToUse.layerMode || 'overlay',
      backgroundColor: templateToUse.backgroundColor || '#0B0F19',
      featuredImageBox: templateToUse.featuredImageBox,
      canvasWidth: templateToUse.canvasWidth || 1080,
      canvasHeight: templateToUse.canvasHeight || 1920,
      durationSeconds: vConfig?.durationSeconds || 15,
      effect: (vConfig?.effect as VideoMotionEffect) || 'subtle_float',
      effects: Array.isArray(vConfig?.effects)
        ? (vConfig.effects as VideoMotionEffect[])
        : vConfig?.effect
        ? [vConfig.effect as VideoMotionEffect]
        : ['subtle_float'],
      effectDurationSeconds: vConfig?.effectDurationSeconds || vConfig?.durationSeconds || 15,
      motionIntensity: vConfig?.motionIntensity ?? 20,
      overlays: Array.isArray(vConfig?.overlays) ? (vConfig.overlays as VideoOverlayType[]) : [],
      overlayIntensity: vConfig?.overlayIntensity ?? 50,
      musicUrl: vConfig?.musicUrl,
      musicVolume: vConfig?.musicVolume ?? 100,
      outputFilename: `viral_reel_${Date.now()}`,
    });

    const firstCommentText = permalinkUrl
      ? `👉 पूरी खबर यहाँ पढ़ें: ${permalinkUrl}`
      : undefined;

    let finalStatus: 'published' | 'draft' | 'failed' = 'draft';
    let postUrl: string | undefined;
    let externalPostId: string | undefined;
    let publishError: string | undefined;

    // 4. Publish live to target page if publishMode === 'publish'
    if (publishMode === 'publish' && targetPage) {
      const acc = userAccounts.find((a) => a.id === targetPage.accountId);
      const dispatchTarget: PublishTarget = {
        id: targetPage.id,
        platform: targetPage.platform,
        name: targetPage.name,
        pageId: targetPage.pageId,
        accessToken: targetPage.accessToken || acc?.accessToken,
        botToken: targetPage.botToken || acc?.botToken,
        chatId: targetPage.chatId || targetPage.pageId,
        metaAppId: targetPage.metaAppId || acc?.metaAppId,
        metaAppName: targetPage.metaAppName || acc?.metaAppName,
      };

      const dispatchRes = await dispatchToTargets({
        postType: 'video',
        title: reelTitle,
        message: reelCaption,
        mediaUrl: reelRes.videoUrl,
        commentText: firstCommentText,
        tags: reelTags,
        isAiGenerated: true,
        targets: [dispatchTarget],
      });

      const res0 = dispatchRes?.[0];
      if (res0?.status === 'success') {
        finalStatus = 'published';
        postUrl = res0.postUrl;
        externalPostId = res0.externalPostId;
      } else {
        finalStatus = 'failed';
        publishError = res0?.error || 'Failed to publish Reel to target page.';
      }
    }

    // 5. Persist Post & Audit Log to MySQL app_user_data
    const nowIso = new Date().toISOString();
    const newPostId = `post_viral_reel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const pageDisplayName = targetPage?.name || 'Connected Page';
    const pageDisplayId = targetPage?.id || String(pageId || 'unknown');
    const pagePlatform = (targetPage?.platform || 'facebook') as Post['results'][number]['platform'];

    const newPost: Post = sanitizePostMedia({
      id: newPostId,
      workspaceId: 'ws_default',
      postType: 'video',
      title: reelTitle,
      message: reelCaption,
      mediaUrl: reelRes.videoUrl,
      featuredImageUrl: photoUrl,
      isAiGenerated: true,
      sigTemplateId: templateToUse.id,
      linkUrl: permalinkUrl || undefined,
      commentText: firstCommentText,
      pageIds: [pageDisplayId],
      status: finalStatus,
      externalPostId,
      publishedAt: finalStatus === 'published' ? nowIso : undefined,
      results: [
        {
          pageId: pageDisplayId,
          platform: pagePlatform,
          pageName: pageDisplayName,
          status: finalStatus === 'published' ? 'success' : finalStatus === 'draft' ? 'draft' : 'failed',
          titleUsed: reelTitle,
          highlightUsed: highlightPhrase || undefined,
          mediaUrl: reelRes.videoUrl,
          externalPostId,
          postUrl,
          error: publishError,
          timestamp: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    if (pool && email) {
      try {
        const updatedPosts = [newPost, ...userPosts].slice(0, 500);
        const newLog: LogEntry = {
          id: `log_${newPostId}_${pageDisplayId}_0`,
          postId: newPostId,
          postMessage: reelCaption,
          postType: 'video',
          mediaUrl: reelRes.videoUrl,
          pageId: pageDisplayId,
          pageName: pageDisplayName,
          platform: pagePlatform,
          status: finalStatus === 'published' ? 'success' : finalStatus === 'draft' ? 'draft' : 'failed',
          externalPostId,
          postUrl,
          error: publishError,
          timestamp: nowIso,
        };
        const updatedLogs = [newLog, ...userLogs].slice(0, 1000);
        if (finalStatus === 'published') {
          workspace.monthlyPostsUsed = (workspace.monthlyPostsUsed || 0) + 1;
        }
        await pool.query(
          'UPDATE app_user_data SET posts = ?, logs = ?, workspace = ?, updated_at = NOW() WHERE email = ?',
          [
            JSON.stringify(updatedPosts),
            JSON.stringify(updatedLogs),
            JSON.stringify(workspace),
            email,
          ]
        );
      } catch (dbErr) {
        console.warn('[reel-from-post] Failed persisting post/log to MySQL:', dbErr);
      }
    }

    return NextResponse.json({
      success: finalStatus !== 'failed',
      videoUrl: reelRes.videoUrl,
      reelTitle,
      highlightPhrase,
      caption: reelCaption,
      tags: reelTags,
      post: newPost,
      postId: newPostId,
      status: finalStatus,
      postUrl,
      externalPostId,
      error: publishError,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to create & publish Reel from post';
    console.error('[api/ai/reel-from-post] Error:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
