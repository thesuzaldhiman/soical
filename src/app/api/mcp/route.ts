import { NextRequest, NextResponse } from 'next/server';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import { dispatchToTargets, formatWordPressContentWithImage, PublishTarget } from '@/lib/services/publisher';
import { INITIAL_CATEGORIES, INITIAL_PAGES, DEMO_PAGES, DEMO_CATEGORIES } from '@/lib/state/mock-data';
import { PageCategory, Post, SocialPage } from '@/types';
import { getBaseUrl, OAuthTokenPayload, verifyOAuthPayload } from '@/lib/mcp-oauth';
import fs from 'fs';
import path from 'path';

const EXPECTED_SECRET = process.env.MCP_SECRET_KEY || 'sap_mcp_live_secret_99x8a7b6c5d4e3';

// Fallback local storage file for development / offline cache
const LOCAL_STORE_FILE = path.join(process.cwd(), 'src', 'lib', 'data', 'mcp-posts-cache.json');

function authenticateMcpRequest(request: NextRequest): { ok: boolean; email?: string } {
  const searchParams = request.nextUrl.searchParams;
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.replace(/^Bearer\s+/i, '').trim();

  // 1. Check OAuth 2.0 Bearer access token
  if (bearerToken) {
    const oauthPayload = verifyOAuthPayload<OAuthTokenPayload>(bearerToken);
    if (oauthPayload && oauthPayload.type === 'access_token' && oauthPayload.email) {
      return { ok: true, email: oauthPayload.email };
    }
  }

  // 2. Check static MCP secret (header, bearer, or query param)
  const providedSecret =
    searchParams.get('secret') ||
    searchParams.get('key') ||
    request.headers.get('x-mcp-secret') ||
    bearerToken;

  if (providedSecret === EXPECTED_SECRET) {
    return { ok: true };
  }

  if (process.env.NODE_ENV !== 'production' && !providedSecret) {
    return { ok: true };
  }

  return { ok: false };
}

function unauthorizedMcpResponse(request: NextRequest) {
  const baseUrl = getBaseUrl(request);
  return NextResponse.json(
    { success: false, error: 'Unauthorized. Valid OAuth Bearer token or MCP secret required.' },
    {
      status: 401,
      headers: {
        'WWW-Authenticate': `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
      },
    }
  );
}

function parseJsonSafe(val: any, fallback: any) {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function getLocalPosts(): Post[] {
  try {
    if (fs.existsSync(LOCAL_STORE_FILE)) {
      const raw = fs.readFileSync(LOCAL_STORE_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch {}
  return [];
}

function saveLocalPosts(posts: Post[]) {
  try {
    const dir = path.dirname(LOCAL_STORE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(LOCAL_STORE_FILE, JSON.stringify(posts, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[MCP API] Failed saving local posts cache:', err);
  }
}

async function getUserState(email: string = 'me.sumitji@gmail.com') {
  const cleanEmail = email.toLowerCase().trim();
  const pool = getDbPool();
  if (!pool) {
    return {
      source: 'local' as const,
      pages: DEMO_PAGES,
      categories: DEMO_CATEGORIES,
      posts: getLocalPosts(),
      workspace: { id: `ws_${cleanEmail.replace(/[^a-z0-9_]/g, '_')}`, monthlyPostsUsed: 0 },
    };
  }

  try {
    await initDbTables();
    const [rows] = await pool.query<any[]>(
      'SELECT email, workspace, pages, categories, posts FROM app_user_data WHERE email = ? LIMIT 1',
      [cleanEmail]
    );

    if (rows && rows.length > 0) {
      const row = rows[0];
      const parsedPages = parseJsonSafe(row.pages, DEMO_PAGES) as SocialPage[];
      const parsedCats = parseJsonSafe(row.categories, []) as PageCategory[];
      return {
        source: 'mysql' as const,
        pages: parsedPages.length > 0 ? parsedPages : DEMO_PAGES,
        categories: parsedCats,
        posts: parseJsonSafe(row.posts, []) as Post[],
        workspace: parseJsonSafe(row.workspace, { id: 'ws_default', monthlyPostsUsed: 0 }),
      };
    }
  } catch (err) {
    console.warn('[MCP API] Database read error, using fallback:', err);
  }

  return {
    source: 'fallback' as const,
    pages: DEMO_PAGES,
    categories: [] as PageCategory[],
    posts: getLocalPosts(),
    workspace: { id: `ws_${cleanEmail.replace(/[^a-z0-9_]/g, '_')}`, monthlyPostsUsed: 0 },
  };
}

async function persistPosts(newPosts: Post[], email: string = 'me.sumitji@gmail.com') {
  // Always update local cache
  const localCurrent = getLocalPosts();
  saveLocalPosts([...newPosts, ...localCurrent]);

  const pool = getDbPool();
  if (!pool) return;

  try {
    const cleanEmail = email.toLowerCase().trim();
    const [rows] = await pool.query<any[]>(
      'SELECT posts, workspace FROM app_user_data WHERE email = ? LIMIT 1',
      [cleanEmail]
    );

    if (rows && rows.length > 0) {
      const existingPosts = parseJsonSafe(rows[0].posts, []);
      const updatedPosts = [...newPosts, ...existingPosts];
      await pool.query(
        'UPDATE app_user_data SET posts = ?, updated_at = NOW() WHERE email = ?',
        [JSON.stringify(updatedPosts), cleanEmail]
      );
    } else {
      // Upsert record
      await pool.query(
        `INSERT INTO app_user_data (email, posts, updated_at) 
         VALUES (?, ?, NOW()) 
         ON DUPLICATE KEY UPDATE posts = VALUES(posts), updated_at = NOW()`,
        [cleanEmail, JSON.stringify(newPosts)]
      );
    }
  } catch (err) {
    console.error('[MCP API] Failed to persist posts in MySQL:', err);
  }
}

// ==========================================
// GET HANDLER: Targets & Queue Discovery
// ==========================================
export async function GET(request: NextRequest) {
  const auth = authenticateMcpRequest(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(request);
  }

  const searchParams = request.nextUrl.searchParams;
  const action = searchParams.get('action') || 'targets';
  const email = auth.email || searchParams.get('email') || 'me.sumitji@gmail.com';

  const state = await getUserState(email);

  if (action === 'queue') {
    const now = Date.now();
    const scheduled = state.posts
      .filter((p) => p.status === 'scheduled')
      .sort((a, b) => new Date(a.scheduledAt || 0).getTime() - new Date(b.scheduledAt || 0).getTime());

    const published = state.posts.filter((p) => p.status === 'published');

    let nextAvailableSlot = new Date(now + 15 * 60000).toISOString();
    if (scheduled.length > 0) {
      const last = scheduled[scheduled.length - 1];
      if (last.scheduledAt) {
        nextAvailableSlot = new Date(new Date(last.scheduledAt).getTime() + 45 * 60000).toISOString();
      }
    }

    return NextResponse.json({
      success: true,
      action: 'queue',
      scheduledCount: scheduled.length,
      publishedCount: published.length,
      nextAvailableSlot,
      queue: scheduled.map((p) => ({
        id: p.id,
        title: p.title || p.message.slice(0, 50),
        postType: p.postType,
        targetPageIds: p.pageIds,
        scheduledAt: p.scheduledAt,
        hasMedia: !!p.mediaUrl,
        hasComment: !!p.commentText,
      })),
    });
  }

  if (action === 'wp_categories') {
    const rawSiteUrl = (searchParams.get('siteUrl') || searchParams.get('site_url') || '').trim().replace(/\/+$/, '').toLowerCase();
    const siteId = searchParams.get('siteId') || '';

    const wpSites = state.pages.filter((p) => p.platform === 'wordpress');
    const targetSite = wpSites.find(
      (p) =>
        (siteId && p.id === siteId) ||
        (rawSiteUrl && (p.siteUrl || p.targetUrl || '').toLowerCase().includes(rawSiteUrl))
    ) || wpSites[0];

    if (!targetSite || !(targetSite.siteUrl || targetSite.targetUrl)) {
      return NextResponse.json({ success: false, error: 'No matching WordPress site found.' }, { status: 404 });
    }

    const baseSite = (targetSite.siteUrl || targetSite.targetUrl || '').trim().replace(/\/+$/, '');
    const catEndpoints = [
      `${baseSite}/wp-json/social-poster/v1/categories`,
      `${baseSite}/index.php?rest_route=/social-poster/v1/categories`,
      `${baseSite}/?rest_route=/social-poster/v1/categories`,
      `${baseSite}/wp-json/wp/v2/categories?per_page=100`,
      `${baseSite}/index.php?rest_route=/wp/v2/categories&per_page=100`,
    ];

    for (const ep of catEndpoints) {
      try {
        const res = await fetch(ep, { headers: { Accept: 'application/json' } });
        if (!res.ok) continue;
        const data = await res.json().catch(() => null);
        const cats = Array.isArray(data?.categories) ? data.categories : Array.isArray(data) ? data : null;
        if (cats) {
          return NextResponse.json({
            success: true,
            action: 'wp_categories',
            site: { id: targetSite.id, name: targetSite.name, siteUrl: baseSite },
            categories: cats.map((c: any) => ({
              id: c.id || c.term_id,
              name: c.name,
              slug: c.slug,
              count: c.count ?? 0,
            })),
          });
        }
      } catch {}
    }

    return NextResponse.json({ success: false, error: `Could not fetch categories from ${baseSite}` }, { status: 502 });
  }

  // Action: Targets (Pages, WordPress sites, Categories)
  const wpSites = state.pages
    .filter((p) => p.platform === 'wordpress')
    .map((p) => ({
      id: p.id,
      name: p.name,
      siteUrl: p.siteUrl || p.targetUrl || '',
      category: p.category || 'General',
      bridgeType: p.bridgeType || 'rest-api',
      isActive: p.isActive !== false,
    }));

  const socialPages = state.pages
    .filter((p) => p.platform !== 'wordpress')
    .map((p) => ({
      id: p.id,
      name: p.name,
      platform: p.platform,
      category: p.category || 'General',
      isActive: p.isActive !== false,
    }));

  const enrichedCategories = state.categories.map((cat) => {
    const matchingPages = state.pages.filter((pg) => (cat.pageIds || []).includes(pg.id));
    return {
      id: cat.id,
      name: cat.name,
      color: cat.color,
      pageCount: matchingPages.length,
      pageIds: cat.pageIds,
      pages: matchingPages.map((pg) => ({
        id: pg.id,
        name: pg.name,
        platform: pg.platform,
      })),
      defaultTags: cat.tags || [],
    };
  });

  return NextResponse.json({
    success: true,
    action: 'targets',
    counts: {
      totalDestinations: state.pages.length,
      wordpressSites: wpSites.length,
      socialPages: socialPages.length,
      categories: enrichedCategories.length,
    },
    wordpressSites: wpSites,
    socialPages: socialPages,
    categories: enrichedCategories,
  });
}

// ==========================================
// POST HANDLER: Scheduling & Batch Engine
// ==========================================
export async function POST(request: NextRequest) {
  const auth = authenticateMcpRequest(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(request);
  }

  try {
    const body = await request.json();

    // Handle standard MCP JSON-RPC 2.0 protocol (Claude, Cursor, etc.)
    if (body && body.jsonrpc === '2.0' && typeof body.method === 'string') {
      const { id, method, params } = body;
      const userEmail = auth.email || params?.email || 'me.sumitji@gmail.com';

      if (method === 'initialize') {
        return NextResponse.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'social-auto-poster-pro', version: '1.0.0' },
          },
        });
      }

      if (method === 'notifications/initialized') {
        return NextResponse.json({ jsonrpc: '2.0', result: {} }, { status: 202 });
      }

      if (method === 'tools/list') {
        return NextResponse.json({
          jsonrpc: '2.0',
          id,
          result: {
            tools: [
              {
                name: 'list_targets',
                description: 'List all connected social media pages (Facebook, Instagram, Threads, Telegram, YouTube) and WordPress sites for the logged-in user.',
                inputSchema: { type: 'object', properties: {} },
              },
              {
                name: 'get_queue',
                description: 'Get the current scheduled and published posts summary.',
                inputSchema: { type: 'object', properties: {} },
              },
              {
                name: 'schedule_post',
                description: 'Schedule or immediately publish a post to connected pages.',
                inputSchema: {
                  type: 'object',
                  properties: {
                    message: { type: 'string', description: 'Post caption / text' },
                    mediaUrl: { type: 'string', description: 'Optional image or video URL' },
                    postType: { type: 'string', enum: ['text', 'image', 'video', 'link'], description: 'Type of post' },
                    targetPageIds: { type: 'array', items: { type: 'string' }, description: 'Optional list of page IDs; defaults to all active pages' },
                    publishNow: { type: 'boolean', description: 'Set true to publish immediately instead of scheduling' },
                  },
                  required: ['message'],
                },
              },
            ],
          },
        });
      }

      if (method === 'tools/call') {
        const toolName = params?.name;
        const args = params?.arguments || {};
        const state = await getUserState(userEmail);

        if (toolName === 'list_targets') {
          const targets = state.pages.map((p) => ({
            id: p.id,
            name: p.name,
            platform: p.platform,
            isActive: p.isActive,
          }));
          return NextResponse.json({
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text: JSON.stringify({ email: userEmail, count: targets.length, targets }, null, 2) }] },
          });
        }

        if (toolName === 'get_queue') {
          const scheduled = state.posts.filter((p) => p.status === 'scheduled');
          const published = state.posts.filter((p) => p.status === 'published');
          return NextResponse.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    email: userEmail,
                    scheduledCount: scheduled.length,
                    publishedCount: published.length,
                    upcoming: scheduled.slice(0, 10).map((p) => ({
                      id: p.id,
                      message: p.message?.slice(0, 120),
                      scheduledAt: p.scheduledAt,
                    })),
                  }, null, 2),
                },
              ],
            },
          });
        }

        if (toolName === 'schedule_post') {
          const targetIds = Array.isArray(args.targetPageIds) && args.targetPageIds.length > 0
            ? args.targetPageIds
            : state.pages.filter((p) => p.isActive).map((p) => p.id);

          const newPost: Post = {
            id: `post_mcp_${Date.now()}`,
            workspaceId: 'ws_default',
            postType: args.postType || (args.mediaUrl ? 'image' : 'text'),
            message: args.message || '',
            mediaUrl: args.mediaUrl || undefined,
            pageIds: targetIds,
            status: args.publishNow ? 'published' : 'scheduled',
            scheduledAt: new Date(Date.now() + 15 * 60000).toISOString(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            results: [],
          };

          if (args.publishNow && targetIds.length > 0) {
            const targets: PublishTarget[] = state.pages
              .filter((p) => targetIds.includes(p.id))
              .map((p) => ({
                id: p.id,
                pageId: p.pageId || p.id,
                platform: p.platform,
                accessToken: p.accessToken || '',
                name: p.name,
              }));
            newPost.results = (await dispatchToTargets({
              message: newPost.message,
              postType: newPost.postType,
              mediaUrl: newPost.mediaUrl,
              targets,
            })) as any;
          }

          await persistPosts([newPost], userEmail);
          return NextResponse.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify({ success: true, post: newPost }, null, 2) }],
            },
          });
        }

        return NextResponse.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        });
      }

      return NextResponse.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }

    const {
      action = 'schedule',
      email = auth.email || 'me.sumitji@gmail.com',
      // Target Selection Options
      targetMode = 'all', // 'wordpress_only' | 'social_only' | 'all'
      targetPageIds = [],
      targetSiteUrl = '',
      siteUrl = '',
      targetCategoryNames = [],
      targetCategoryIds = [],
      wpCategory,
      wpCategories,
      wpStatus = 'publish',
      injectImageAfterFirstParagraph = true,
      // Interval / Time Window Options
      startDate, // 'YYYY-MM-DD'
      startTime, // '10:00' or ISO
      intervalMinutes = 45, // Minutes between posts
      jitterMinutes = 0, // Random noise (+/- minutes)
      // Posts Data
      posts = [],
      publishNow = false,
    } = body;

    if (!Array.isArray(posts) || posts.length === 0) {
      return NextResponse.json(
        { success: false, error: 'The "posts" array is required and must contain at least one item.' },
        { status: 400 }
      );
    }

    const state = await getUserState(email);

    // 1. Resolve Target Page IDs
    const resolvedPageIdSet = new Set<string>();

    // Add direct page IDs
    if (Array.isArray(targetPageIds)) {
      targetPageIds.forEach((pid) => resolvedPageIdSet.add(pid));
    }

    // Add matching WordPress site(s) if targetSiteUrl / siteUrl provided
    const cleanTargetSite = (targetSiteUrl || siteUrl || '').trim().replace(/\/+$/, '').toLowerCase();
    if (cleanTargetSite) {
      state.pages.forEach((pg) => {
        if (pg.platform === 'wordpress') {
          const pgSite = (pg.siteUrl || pg.targetUrl || '').trim().replace(/\/+$/, '').toLowerCase();
          if (pgSite && (pgSite.includes(cleanTargetSite) || cleanTargetSite.includes(pgSite))) {
            resolvedPageIdSet.add(pg.id);
          }
        }
      });
    }

    // Add page IDs from category names
    if (Array.isArray(targetCategoryNames) && targetCategoryNames.length > 0) {
      const lowerNames = targetCategoryNames.map((n: string) => n.toLowerCase().trim());
      state.categories.forEach((cat) => {
        if (lowerNames.includes(cat.name.toLowerCase().trim())) {
          (cat.pageIds || []).forEach((pid) => resolvedPageIdSet.add(pid));
        }
      });
    }

    // Add page IDs from category IDs
    if (Array.isArray(targetCategoryIds) && targetCategoryIds.length > 0) {
      state.categories.forEach((cat) => {
        if (targetCategoryIds.includes(cat.id)) {
          (cat.pageIds || []).forEach((pid) => resolvedPageIdSet.add(pid));
        }
      });
    }

    // If no target specified at all, default to all active pages
    let finalTargetPages = state.pages.filter((pg) => {
      if (resolvedPageIdSet.size > 0) {
        return resolvedPageIdSet.has(pg.id);
      }
      return true;
    });

    // Apply targetMode filter
    if (targetMode === 'wordpress_only') {
      finalTargetPages = finalTargetPages.filter((pg) => pg.platform === 'wordpress');
    } else if (targetMode === 'social_only') {
      finalTargetPages = finalTargetPages.filter((pg) => pg.platform !== 'wordpress');
    }

    if (finalTargetPages.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: `No matching destinations found for targetMode="${targetMode}" with provided criteria.`,
          availableDestinations: state.pages.map((p) => ({ id: p.id, name: p.name, platform: p.platform })),
        },
        { status: 400 }
      );
    }

    const finalPageIds = finalTargetPages.map((pg) => pg.id);

    // 2. Base Start Timestamp Calculation
    let currentSlotMs = Date.now() + 5 * 60000; // default 5 mins from now
    if (startDate && startTime) {
      const combo = `${startDate}T${startTime.length === 5 ? startTime + ':00' : startTime}`;
      const parsed = new Date(combo).getTime();
      if (!isNaN(parsed)) currentSlotMs = parsed;
    } else if (startTime) {
      const parsed = new Date(startTime).getTime();
      if (!isNaN(parsed)) currentSlotMs = parsed;
    }

    const createdPosts: Post[] = [];
    const nowIso = new Date().toISOString();

    // 3. Process and Build Each Post
    for (let i = 0; i < posts.length; i++) {
      const item = posts[i];

      // Item-level target overrides if specified
      let itemPageIds = finalPageIds;
      if (Array.isArray(item.pageIds) && item.pageIds.length > 0) {
        itemPageIds = item.pageIds;
      }

      // Calculate scheduled timestamp
      let postScheduledAt = item.scheduledAt;
      if (!postScheduledAt && !publishNow) {
        // Compute staggered interval time
        const jitter = jitterMinutes > 0 ? (Math.random() * jitterMinutes * 2 - jitterMinutes) * 60000 : 0;
        const targetMs = currentSlotMs + i * intervalMinutes * 60000 + jitter;
        postScheduledAt = new Date(targetMs).toISOString();
      }

      const postTitle = item.title || (item.message ? item.message.split('\n')[0] : 'Scheduled Post');
      const postMessage = item.message || item.content || item.title || '';
      const rawHtmlOrText = item.contentHtml || item.content || item.message || '';
      const shouldInjectImage =
        item.injectImageAfterFirstParagraph !== undefined
          ? Boolean(item.injectImageAfterFirstParagraph)
          : Boolean(injectImageAfterFirstParagraph);
      const postHtml = shouldInjectImage
        ? formatWordPressContentWithImage(rawHtmlOrText, item.mediaUrl, postTitle)
        : rawHtmlOrText;

      const resolvedItemCategories: (string | number)[] | undefined =
        Array.isArray(item.wpCategories) && item.wpCategories.length > 0
          ? item.wpCategories
          : Array.isArray(item.categories) && item.categories.length > 0
          ? item.categories
          : item.wpCategory || item.category
          ? [item.wpCategory || item.category]
          : Array.isArray(wpCategories) && wpCategories.length > 0
          ? wpCategories
          : wpCategory
          ? [wpCategory]
          : undefined;

      // DEDUPLICATION GUARD: Prevent creating duplicate scheduled posts
      const isDuplicate = state.posts.some((existing) => {
        const sharesPage = (existing.pageIds || []).some((pid) => itemPageIds.includes(pid));
        if (!sharesPage) return false;

        // Check media URL match
        if (item.mediaUrl && existing.mediaUrl && item.mediaUrl.trim() === existing.mediaUrl.trim()) {
          return true;
        }

        // Check title match (case-insensitive trimmed)
        if (
          postTitle &&
          existing.title &&
          postTitle.trim().toLowerCase() === existing.title.trim().toLowerCase() &&
          (existing.status === 'scheduled' || existing.status === 'publishing')
        ) {
          return true;
        }

        return false;
      });

      if (isDuplicate) {
        console.warn(`[MCP API] Skipping duplicate post: "${postTitle}"`);
        continue;
      }

      const newPost: Post = {
        id: `pst_mcp_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
        workspaceId: state.workspace.id || 'ws_default',
        postType: item.postType || (item.mediaUrl ? 'image' : 'text'),
        title: postTitle,
        message: postMessage,
        contentHtml: postHtml,
        mediaUrl: item.mediaUrl || undefined,
        linkUrl: item.linkUrl || undefined,
        commentText: item.commentText || undefined,
        wpCategories: resolvedItemCategories,
        pageIds: itemPageIds,
        status: publishNow ? 'published' : 'scheduled',
        scheduledAt: publishNow ? undefined : postScheduledAt,
        publishedAt: publishNow ? nowIso : undefined,
        results: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // If publishNow is requested, immediately broadcast to targets
      if (publishNow) {
        try {
          const itemTargets = finalTargetPages.filter((pg) => itemPageIds.includes(pg.id));
          const targetsPayload: PublishTarget[] = (itemTargets.length > 0 ? itemTargets : finalTargetPages).map((pg) => ({
            id: pg.id,
            platform: pg.platform,
            name: pg.name,
            pageId: pg.pageId,
            botToken: pg.botToken,
            chatId: pg.chatId,
            accessToken: pg.accessToken,
            siteUrl: pg.siteUrl,
            targetUrl: pg.targetUrl,
            bridgeApiKey: pg.bridgeApiKey,
            bridgeType: pg.bridgeType,
            wpUsername: pg.wpUsername,
            wpAppPassword: pg.wpAppPassword,
            category: (resolvedItemCategories?.[0] ? String(resolvedItemCategories[0]) : undefined) || pg.category,
          }));

          const dispatchResults = await dispatchToTargets({
            postType: newPost.postType,
            title: newPost.title,
            message: newPost.message,
            contentHtml: newPost.contentHtml,
            mediaUrl: newPost.mediaUrl,
            linkUrl: newPost.linkUrl,
            commentText: newPost.commentText,
            wpCategories: resolvedItemCategories,
            wpStatus: item.wpStatus || wpStatus || 'publish',
            injectImageAfterFirstParagraph: shouldInjectImage,
            isAiGenerated: false,
            targets: targetsPayload,
          });

          newPost.results = dispatchResults.map((r) => ({
            pageId: r.pageId,
            platform: (r.platform || 'facebook') as any,
            pageName: r.pageName,
            status: r.status,
            externalPostId: r.externalPostId,
            postUrl: r.postUrl,
            error: r.error,
            timestamp: r.timestamp,
          }));

          const anySuccess = dispatchResults.some((r) => r.status === 'success');
          if (!anySuccess) {
            newPost.status = 'failed';
          }
        } catch (dispatchErr) {
          console.error('[MCP API] Immediate dispatch error:', dispatchErr);
          newPost.status = 'failed';
        }
      }

      createdPosts.push(newPost);
    }

    // 4. Persist to MySQL and Local Cache
    await persistPosts(createdPosts, email);

    return NextResponse.json({
      success: publishNow ? createdPosts.some((p) => p.status === 'published') : true,
      message: `Successfully ${publishNow ? 'processed' : 'scheduled'} ${createdPosts.length} post(s) across ${finalTargetPages.length} destination(s).`,
      count: createdPosts.length,
      targetMode,
      destinations: finalTargetPages.map((pg) => ({ id: pg.id, name: pg.name, platform: pg.platform, siteUrl: pg.siteUrl })),
      scheduledPosts: createdPosts.map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        scheduledAt: p.scheduledAt,
        wpCategories: p.wpCategories,
        targetsCount: p.pageIds.length,
        hasMedia: !!p.mediaUrl,
        hasHtmlContent: !!p.contentHtml,
        results: p.results,
      })),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error handling MCP request';
    console.error('[MCP API Error]:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
