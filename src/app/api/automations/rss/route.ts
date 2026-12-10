import { NextRequest, NextResponse } from 'next/server';
import { fetchAndParseRssFeed, RssItem } from '@/lib/services/rss-parser';
import { dispatchToTargets, PublishTarget } from '@/lib/services/publisher';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import { generateServerCardImage } from '@/lib/services/server-image-generator';
import { offloadBase64Media } from '@/lib/utils/media-storage';
import {
  generateMultiPageVariationsWithAI,
  recordLearnedTitlesToKnowledgeBase,
  resolveUserAiConfig,
} from '@/lib/services/gemini-ai';
import { INITIAL_SIG_TEMPLATES } from '@/lib/state/mock-data';
import { Post, SigTemplate } from '@/types';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const url = searchParams.get('url');

    if (!url) {
      return NextResponse.json(
        { success: false, error: 'Query parameter "url" is required.' },
        { status: 400 }
      );
    }

    const feed = await fetchAndParseRssFeed(url, {
      scrapeMissingImages: true,
      scrapeFullArticle: true,
      maxItems: 8,
    });

    return NextResponse.json({
      success: true,
      feed: {
        title: feed.title,
        description: feed.description,
        link: feed.link,
        itemCount: feed.items.length,
        items: feed.items.slice(0, 10),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch or parse RSS feed';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      action = 'dispatch', // 'preview' | 'dispatch'
      feedUrl,
      targets = [],
      processedGuids = [],
      maxItems = 3,
      linkInComment = true,
      customCaption = '',
      postStatus = 'published',
      scrapeMissingImages = true,
      scrapeFullArticle = true,
      generatedMediaMap = {}, // Record<string, string> map of item link/id -> generated composite template image
    } = body;

    if (!feedUrl) {
      return NextResponse.json(
        { success: false, error: 'Missing required field: "feedUrl"' },
        { status: 400 }
      );
    }

    // 1. Fetch & Parse RSS Feed (with Auto Engine scraping fallbacks for missing images & full body)
    const feed = await fetchAndParseRssFeed(feedUrl, {
      scrapeMissingImages,
      scrapeFullArticle,
      maxItems,
    });

    // If only preview requested
    if (action === 'preview') {
      return NextResponse.json({
        success: true,
        feed: {
          title: feed.title,
          description: feed.description,
          link: feed.link,
          itemCount: feed.items.length,
          items: feed.items.slice(0, 10),
        },
      });
    }

    // 2. Action === 'dispatch'
    if (!targets || targets.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            'No publishing targets selected. Choose at least one connected WordPress website or social page.',
        },
        { status: 400 }
      );
    }

    // Deduplication: Filter out items already processed
    const seenSet = new Set<string>(processedGuids);
    const newItems = feed.items.filter(
      (item) => !seenSet.has(item.id) && !seenSet.has(item.link)
    );

    if (newItems.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'No new articles found. All feed items have already been processed.',
        feedTitle: feed.title,
        totalItemsInFeed: feed.items.length,
        newItemsDispatched: 0,
        dispatched: [],
        updatedProcessedGuids: processedGuids,
      });
    }

    // Pick top items according to maxItems limit (default 2-3 to avoid spamming)
    const itemsToProcess = newItems.slice(0, Math.min(maxItems, 5));
    const newlyAddedGuids: string[] = [];
    const dispatchResults: Array<{
      item: { id: string; title: string; link: string; imageUrl?: string };
      results: any[];
    }> = [];

    const aiConfig = await resolveUserAiConfig(body.email || body.userEmail, request);
    const useAi = Boolean(aiConfig.apiKey) && body.aiEnabled !== false;
    let defaultSigTemplate: SigTemplate = INITIAL_SIG_TEMPLATES[0];
    let availableSigTemplates: SigTemplate[] = [...INITIAL_SIG_TEMPLATES];
    let pageTemplateMap: Record<string, string> =
      body.pageTemplateMap && typeof body.pageTemplateMap === 'object' ? body.pageTemplateMap : {};

    if (body.autoGenerateImage && aiConfig.email) {
      const pool = getDbPool();
      if (pool) {
        try {
          const [tRows] = await pool.query<any[]>(
            'SELECT sig_templates, settings FROM app_user_data WHERE email = ? LIMIT 1',
            [aiConfig.email]
          );
          if (tRows?.[0]?.settings) {
            const parsedSettings =
              typeof tRows[0].settings === 'string'
                ? JSON.parse(tRows[0].settings)
                : tRows[0].settings;
            if (parsedSettings?.pageTemplateMap && typeof parsedSettings.pageTemplateMap === 'object') {
              pageTemplateMap = { ...pageTemplateMap, ...parsedSettings.pageTemplateMap };
            }
          }
          if (tRows?.[0]?.sig_templates) {
            const tmpls = typeof tRows[0].sig_templates === 'string'
              ? JSON.parse(tRows[0].sig_templates)
              : tRows[0].sig_templates;
            if (Array.isArray(tmpls) && tmpls.length > 0) {
              availableSigTemplates = tmpls;
              defaultSigTemplate =
                tmpls.find((t: SigTemplate) => t.id === body.sigTemplateId) ||
                tmpls.find((t: SigTemplate) => t.isDefault && t.templateImageUrl) ||
                tmpls[0];
            }
          }
        } catch {}
      }
    }

    for (const item of itemsToProcess) {
      // Build social caption
      let caption = '';
      if (customCaption && customCaption.trim()) {
        caption = customCaption
          .replace(/{title}/gi, item.title)
          .replace(/{summary}/gi, item.summary)
          .replace(/{link}/gi, item.link);
      } else {
        caption = `${item.title}\n\n${item.summary}`;
        if (!linkInComment && item.link) {
          caption += `\n\n👉 पूरा पढ़ें: ${item.link}`;
        }
      }

      // First comment link (improves Facebook organic reach)
      const comment =
        linkInComment && item.link
          ? `👉 पूरी खबर और विस्तृत जानकारी के लिए यहाँ पढ़ें:\n${item.link}`
          : '';

      // Use generated template card image if available, else scraped image
      const baseMediaUrl =
        generatedMediaMap[item.id] || generatedMediaMap[item.link] || item.imageUrl || '';

      const isDraftMode = postStatus === 'draft';
      let targetResults: any[] = [];

      // If user has Gemini API configured, generate unique clickbait title + caption + hashtags + highlight per target
      if (useAi && (targets as PublishTarget[]).length > 0) {
        try {
          const aiMulti = await generateMultiPageVariationsWithAI({
            apiKey: aiConfig.apiKey,
            model: aiConfig.model,
            baseTitle: item.title,
            excerpt: item.summary,
            category: feed.title || 'News',
            pages: (targets as PublishTarget[]).map((t) => ({
              id: t.id,
              name: t.name,
              platform: t.platform,
              category: t.category,
            })),
            knowledgeBase: aiConfig.knowledgeBase,
            rulePromptOverride: body.aiPromptOverride,
            rewriteTitles: true,
          });

          if (aiConfig.knowledgeBase.autoLearnFromIncoming && aiConfig.email) {
            recordLearnedTitlesToKnowledgeBase(aiConfig.email, [
              { title: item.title, source: 'webhook', language: aiMulti.language },
              ...aiMulti.variations.slice(0, 2).map((v) => ({
                title: v.title,
                source: 'webhook' as const,
                language: aiMulti.language,
              })),
            ]).catch(() => {});
          }

          for (const target of targets as PublishTarget[]) {
            const v = aiMulti.variations.find((x) => x.pageId === target.id) || aiMulti.variations[0];
            const perTargetTitle = v?.title || item.title;
            const perTargetCaption = v
              ? `${v.caption}\n\n${v.hashtags.join(' ')}${
                  !linkInComment && item.link ? `\n\n👉 पूरा पढ़ें: ${item.link}` : ''
                }`.trim()
              : caption;

            let targetMediaUrl = baseMediaUrl;
            const mappedTplId =
              pageTemplateMap[target.id] ||
              (target.pageId ? pageTemplateMap[target.pageId] : undefined);
            const targetTemplate =
              (mappedTplId
                ? availableSigTemplates.find((t: SigTemplate) => t.id === mappedTplId)
                : undefined) || defaultSigTemplate;
            if (body.autoGenerateImage && !generatedMediaMap[item.id] && !generatedMediaMap[item.link]) {
              try {
                const cardB64 = await generateServerCardImage({
                  headline: perTargetTitle,
                  highlightPhrase: v?.highlightPhrase || undefined,
                  featuredImageUrl: item.imageUrl || undefined,
                  template: targetTemplate,
                  category: feed.title || 'News',
                });
                targetMediaUrl = offloadBase64Media(cardB64) || cardB64;
              } catch {}
            }

            if (isDraftMode) {
              targetResults.push({
                pageId: target.id,
                platform: target.platform,
                pageName: target.name,
                status: 'draft',
                titleUsed: perTargetTitle,
                highlightUsed: v?.highlightPhrase,
                mediaUrl: targetMediaUrl,
                externalPostId: '',
                timestamp: new Date().toISOString(),
              });
            } else {
              const singleRes = await dispatchToTargets({
                postType: targetMediaUrl ? 'image' : 'text',
                title: perTargetTitle,
                message: perTargetCaption,
                mediaUrl: targetMediaUrl,
                linkUrl: item.link || '',
                commentText: comment,
                contentHtml: item.content || item.summary,
                targets: [target],
              });
              targetResults.push(
                ...(singleRes || []).map((r) => ({
                  ...r,
                  titleUsed: perTargetTitle,
                  highlightUsed: v?.highlightPhrase,
                  mediaUrl: targetMediaUrl,
                }))
              );
            }
          }

          dispatchResults.push({
            item: {
              id: item.id,
              title: aiMulti.variations[0]?.title || item.title,
              link: item.link,
              imageUrl: targetResults[0]?.mediaUrl || baseMediaUrl,
            },
            results: targetResults,
          });
          newlyAddedGuids.push(item.id);
          if (item.link) newlyAddedGuids.push(item.link);
          continue;
        } catch (aiErr) {
          console.warn('[RSS Automation] AI variation fallback to standard dispatch:', aiErr);
        }
      }

      if (isDraftMode) {
        // Safe Draft Mode: Prepare card image and formatted caption, but DO NOT dispatch live to Facebook or external APIs yet!
        targetResults = (targets as PublishTarget[]).map((t) => ({
          pageId: t.id,
          platform: t.platform,
          pageName: t.name,
          status: 'draft',
          externalPostId: '',
          timestamp: new Date().toISOString(),
        }));
      } else {
        // Live auto-publishing mode
        targetResults = await dispatchToTargets({
          postType: baseMediaUrl ? 'image' : 'text',
          title: item.title,
          message: caption,
          mediaUrl: baseMediaUrl,
          linkUrl: item.link || '',
          commentText: comment,
          contentHtml: item.content || item.summary,
          targets: targets as PublishTarget[],
        });
      }

      dispatchResults.push({
        item: {
          id: item.id,
          title: item.title,
          link: item.link,
          imageUrl: baseMediaUrl,
        },
        results: targetResults,
      });

      newlyAddedGuids.push(item.id);
      if (item.link) newlyAddedGuids.push(item.link);
    }

    // Merge updated GUIDs (keep last 500)
    const updatedProcessedGuids = Array.from(new Set([...newlyAddedGuids, ...processedGuids])).slice(
      0,
      500
    );

    // Save dispatched / draft posts directly to MySQL app_user_data.posts so they always show in Post Library
    const userEmail = (body.email || body.userEmail || '').trim().toLowerCase();
    if (userEmail && userEmail.includes('@') && dispatchResults.length > 0) {
      const pool = getDbPool();
      if (pool) {
        try {
          await initDbTables();
          const postsToSave: Post[] = dispatchResults.map((dr) => {
            const isDraft = postStatus === 'draft';
            return {
              id: `post_rss_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              workspaceId: 'ws_default',
              postType: dr.item.imageUrl ? 'image' : 'link',
              title: dr.item.title,
              message: dr.item.title,
              mediaUrl: dr.item.imageUrl || undefined,
              linkUrl: dr.item.link || undefined,
              commentText: linkInComment && dr.item.link ? `👉 पूरी खबर यहाँ पढ़ें: ${dr.item.link}` : undefined,
              pageIds: (targets as PublishTarget[]).map((t) => t.id),
              status: isDraft ? 'draft' : dr.results.some((r) => r.status === 'success') ? 'published' : 'failed',
              scheduledAt: new Date().toISOString(),
              publishedAt: isDraft ? undefined : new Date().toISOString(),
              results: dr.results.map((r: any) => ({
                pageId: r.pageId || r.targetId || 'target',
                platform: r.platform || 'facebook',
                pageName: r.pageName || 'Channel Target',
                status: isDraft ? 'draft' : r.status === 'success' ? 'success' : 'failed',
                externalPostId: isDraft ? '' : r.externalPostId || r.externalId || '',
                error: r.error,
                timestamp: new Date().toISOString(),
              })),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
          });

          const [rows] = await pool.query<any[]>(
            'SELECT posts FROM app_user_data WHERE email = ? LIMIT 1',
            [userEmail]
          );
          if (rows && rows.length > 0) {
            const rawPosts = rows[0].posts;
            const existing = (typeof rawPosts === 'string' ? JSON.parse(rawPosts) : rawPosts) || [];
            const merged = [...postsToSave, ...(Array.isArray(existing) ? existing : [])].slice(0, 500);
            await pool.query(
              'UPDATE app_user_data SET posts = ?, updated_at = NOW() WHERE email = ?',
              [JSON.stringify(merged), userEmail]
            );
          }
        } catch (dbErr) {
          console.warn('[RSS Automation] Post persistence note:', dbErr);
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: `Successfully processed ${itemsToProcess.length} new article(s) from "${feed.title}".`,
      feedTitle: feed.title,
      totalItemsInFeed: feed.items.length,
      newItemsDispatched: itemsToProcess.length,
      dispatched: dispatchResults,
      updatedProcessedGuids,
      executedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Automation RSS dispatch error';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
