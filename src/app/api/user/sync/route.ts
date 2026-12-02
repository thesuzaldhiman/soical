import { NextRequest, NextResponse } from 'next/server';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import { sanitizePostMedia, sanitizeDeepMedia } from '@/lib/utils/media-storage';
import {
  parseJsonSafe,
  resolveRequestEmail,
  stripLeakedOwnerMetaApps,
  withUserDbLock,
} from '@/lib/utils/db-sync';

export async function GET(request: NextRequest) {
  const email = resolveRequestEmail(request);
  if (!email) {
    return NextResponse.json({ success: false, error: 'Valid email parameter required' }, { status: 400 });
  }

  const pool = getDbPool();

  if (!pool) {
    // If DB is not configured, gracefully let client use local cache
    return NextResponse.json({ success: true, data: null, source: 'no_db_configured' });
  }

  try {
    await initDbTables();
    const [rows] = await pool.query<any[]>(
      'SELECT * FROM app_user_data WHERE email = ? LIMIT 1',
      [email]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json({ success: true, data: null, source: 'mysql_empty' });
    }

    const row = rows[0];

    const rawPosts = parseJsonSafe<any[]>(row.posts, []);
    const rawTemplates = parseJsonSafe<any[]>(row.sig_templates, []);
    const rawReelTemplates = parseJsonSafe<any[]>(row.reel_templates, []);
    const rawPerformances = parseJsonSafe<any[]>(row.post_performances, []);
    const rawLogs = parseJsonSafe<any[]>(row.logs, []);
    const cleanPageAnalytics = parseJsonSafe<Record<string, any>>(row.page_analytics, {});
    const cleanPostComments = parseJsonSafe<any[]>(row.post_comments, []);

    const sanitizedPosts = sanitizeDeepMedia(rawPosts);
    const sanitizedTemplates = sanitizeDeepMedia(rawTemplates);
    const sanitizedReelTemplates = sanitizeDeepMedia(rawReelTemplates);
    const sanitizedPerformances = sanitizeDeepMedia(rawPerformances);
    // Keep latest 150 logs to prevent infinite bloat
    const sanitizedLogs = sanitizeDeepMedia(Array.isArray(rawLogs) ? rawLogs.slice(0, 150) : []);

    const hadBloatedOrBase64 =
      JSON.stringify(sanitizedPosts).length !== JSON.stringify(rawPosts).length ||
      JSON.stringify(sanitizedTemplates).length !== JSON.stringify(rawTemplates).length ||
      JSON.stringify(sanitizedReelTemplates).length !== JSON.stringify(rawReelTemplates).length ||
      JSON.stringify(sanitizedPerformances).length !== JSON.stringify(rawPerformances).length ||
      JSON.stringify(sanitizedLogs).length !== JSON.stringify(rawLogs).length ||
      (typeof row.page_analytics === 'string' && row.page_analytics.trim().startsWith('"')) ||
      (typeof row.post_comments === 'string' && row.post_comments.trim().startsWith('"'));

    if (hadBloatedOrBase64) {
      pool.query(
        `UPDATE app_user_data 
         SET posts = ?, sig_templates = ?, reel_templates = ?, post_performances = ?, logs = ?, page_analytics = ?, post_comments = ?, updated_at = NOW() 
         WHERE email = ?`,
        [
          JSON.stringify(sanitizedPosts),
          JSON.stringify(sanitizedTemplates),
          JSON.stringify(sanitizedReelTemplates),
          JSON.stringify(sanitizedPerformances),
          JSON.stringify(sanitizedLogs),
          JSON.stringify(cleanPageAnalytics),
          JSON.stringify(cleanPostComments),
          email,
        ]
      ).catch((err) => console.warn('[Sync GET] Background cleanup error:', err));
    }

    const userSettings = stripLeakedOwnerMetaApps(
      email,
      parseJsonSafe<Record<string, any> | null>(row.settings, null)
    );

    const data = {
      workspace: parseJsonSafe<Record<string, any> | null>(row.workspace, null),
      accounts: parseJsonSafe<any[]>(row.accounts, []),
      pages: parseJsonSafe<any[]>(row.pages, []),
      categories: parseJsonSafe<any[] | null>(row.categories, null),
      posts: sanitizedPosts,
      sigTemplates: sanitizedTemplates,
      reelTemplates: sanitizedReelTemplates,
      pageAnalytics: cleanPageAnalytics,
      postPerformances: sanitizedPerformances,
      postComments: cleanPostComments,
      automations: parseJsonSafe<any[]>(row.automations, []),
      settings: userSettings,
      logs: sanitizedLogs,
      updatedAt: row.updated_at,
    };

    return NextResponse.json({ success: true, data, source: 'mysql' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database query error';
    console.error('[MySQL Sync GET] Error fetching user data:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email: rawEmail, payload, user } = body;

    const email = resolveRequestEmail(request, rawEmail);
    if (!email) {
      return NextResponse.json({ success: false, error: 'Valid email required' }, { status: 400 });
    }

    const pool = getDbPool();

    if (!pool) {
      return NextResponse.json({ success: true, synced: false, message: 'DB not connected' });
    }

    await initDbTables();

    // 1. Safely upsert display profile into app_users without overwriting role/approval_status on existing users
    if (user && user.email) {
      try {
        await pool.query(
          `INSERT INTO app_users (id, email, name, avatar, role, approval_status, provider)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             name = VALUES(name),
             avatar = VALUES(avatar)`,
          [
            user.id || `u_${Date.now()}`,
            email,
            user.name || email.split('@')[0],
            user.avatar || '',
            user.role || 'member',
            user.approvalStatus || 'approved',
            user.provider || 'email',
          ]
        );
      } catch (userSyncErr) {
        console.warn('[MySQL Sync POST] app_users metadata update note:', userSyncErr);
      }
    }

    // 2. Upsert user data atomically per email lock to prevent concurrent overwrite races
    if (payload) {
      const result = await withUserDbLock(email, async () => {
        const toJson = (val: any) => (val !== undefined && val !== null ? JSON.stringify(val) : null);

        let existingRow: any = null;
        try {
          const [existingRows] = await pool.query<any[]>(
            'SELECT * FROM app_user_data WHERE email = ? LIMIT 1',
            [email]
          );
          if (existingRows && existingRows.length > 0) {
            existingRow = existingRows[0];
          }
        } catch (e) {
          console.warn('[MySQL Sync] Error fetching existing row:', e);
        }

        // --- 1. POSTS SAFETY & AUTHORITATIVE UPDATE ---
        const dbPosts: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.posts, []) : [];
        let finalPosts: any[] = [];
        if (Array.isArray(payload.posts)) {
          const dbPostMap = new Map<string, any>();
          for (const dp of dbPosts) {
            if (dp && dp.id) dbPostMap.set(dp.id, dp);
          }

          finalPosts = payload.posts.map((clientPost: any) => {
            const dbPost = dbPostMap.get(clientPost.id);
            if (dbPost) {
              if ((dbPost.status === 'published' || dbPost.status === 'publishing') && clientPost.status === 'scheduled') {
                return {
                  ...clientPost,
                  status: dbPost.status,
                  publishedAt: dbPost.publishedAt || clientPost.publishedAt,
                  results: Array.isArray(dbPost.results) && dbPost.results.length > 0 ? dbPost.results : clientPost.results,
                };
              }
            }
            return clientPost;
          });
        } else if (dbPosts.length > 0) {
          finalPosts = dbPosts;
        }

        finalPosts.sort((a, b) => {
          const timeA = new Date(a.createdAt || a.updatedAt || a.publishedAt || 0).getTime();
          const timeB = new Date(b.createdAt || b.updatedAt || b.publishedAt || 0).getTime();
          return timeB - timeA;
        });

        finalPosts = finalPosts.map((p) => sanitizePostMedia(p));

        // --- 2. AUTOMATIONS / RULES SAFETY & AUTHORITATIVE UPDATE ---
        const dbAutomations: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.automations, []) : [];
        const finalAutomations: any[] = Array.isArray(payload.automations)
          ? payload.automations
          : dbAutomations;

        // --- 3. CATEGORIES SAFETY & AUTHORITATIVE UPDATE ---
        const dbCategories: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.categories, []) : [];
        const finalCategories: any[] = Array.isArray(payload.categories)
          ? payload.categories
          : dbCategories;

        // --- 4. SIGNATURE & REEL TEMPLATES SAFETY & AUTHORITATIVE UPDATE ---
        const dbTemplates: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.sig_templates, []) : [];
        const finalTemplates = sanitizeDeepMedia(
          Array.isArray(payload.sigTemplates) ? payload.sigTemplates : dbTemplates
        );

        const dbReelTemplates: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.reel_templates, []) : [];
        const finalReelTemplates = sanitizeDeepMedia(
          Array.isArray(payload.reelTemplates) ? payload.reelTemplates : dbReelTemplates
        );

        // --- 5. PAGES & ACCOUNTS SAFETY ---
        const dbPages: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.pages, []) : [];
        const finalPages = Array.isArray(payload.pages) ? payload.pages : dbPages;

        const dbAccounts: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.accounts, []) : [];
        const finalAccounts = Array.isArray(payload.accounts) ? payload.accounts : dbAccounts;

        // --- 6. SETTINGS SAFETY & MERGING ---
        const dbSettings = existingRow ? parseJsonSafe<Record<string, any>>(existingRow.settings, {}) : {};
        let targetMetaApps: any[] = [];
        if (payload.settings && Array.isArray(payload.settings.metaApps)) {
          targetMetaApps = payload.settings.metaApps;
        } else if (Array.isArray(dbSettings?.metaApps)) {
          targetMetaApps = dbSettings.metaApps;
        }

        const mergedKb = (() => {
          const dbKb = dbSettings?.aiKnowledgeBase;
          const clientKb = payload.settings?.aiKnowledgeBase;
          if (!dbKb && !clientKb) return undefined;
          if (!dbKb) return clientKb;
          if (!clientKb) return dbKb;
          const dbLearnedMs = new Date(dbKb.lastLearnedAt || dbKb.updatedAt || 0).getTime();
          const clientUpdatedMs = new Date(clientKb.updatedAt || 0).getTime();
          if (dbLearnedMs > clientUpdatedMs && Array.isArray(dbKb.examples)) {
            const seen = new Set(
              (Array.isArray(clientKb.examples) ? clientKb.examples : []).map((e: any) =>
                String(e?.title || '').trim().toLowerCase()
              )
            );
            const extraFromDb = dbKb.examples.filter(
              (e: any) =>
                e?.source !== 'manual' &&
                !seen.has(String(e?.title || '').trim().toLowerCase())
            );
            return {
              ...clientKb,
              examples: [...(clientKb.examples || []), ...extraFromDb].slice(0, 65),
              learnedPatternsSummary: dbKb.learnedPatternsSummary || clientKb.learnedPatternsSummary,
              lastLearnedAt: dbKb.lastLearnedAt || clientKb.lastLearnedAt,
            };
          }
          return clientKb;
        })();

        const finalSettings = stripLeakedOwnerMetaApps(email, {
          ...(dbSettings || {}),
          ...(payload.settings || {}),
          ...(mergedKb ? { aiKnowledgeBase: mergedKb } : {}),
          metaApps: targetMetaApps,
        });

        // --- 7. WORKSPACE ---
        const dbWorkspace = existingRow ? parseJsonSafe<Record<string, any> | null>(existingRow.workspace, null) : null;
        const finalWorkspace = payload.workspace || dbWorkspace;

        // --- 8. LOGS, PAGE ANALYTICS & POST COMMENTS (always parsed before saving to prevent double-stringification!) ---
        const dbLogs: any[] = existingRow ? parseJsonSafe<any[]>(existingRow.logs, []) : [];
        let finalLogs: any[] = [];
        if (Array.isArray(payload.logs) && payload.logs.length > 0) {
          const logMap = new Map<string, any>();
          payload.logs.forEach((l: any) => {
            if (l && l.id) logMap.set(l.id, l);
          });
          finalLogs = [
            ...payload.logs,
            ...dbLogs.filter((l: any) => l && l.id && !logMap.has(l.id)),
          ];
        } else if (dbLogs.length > 0) {
          finalLogs = dbLogs;
        }
        finalLogs.sort((a, b) => {
          const timeA = new Date(a.timestamp || 0).getTime();
          const timeB = new Date(b.timestamp || 0).getTime();
          return timeB - timeA;
        });
        finalLogs = sanitizeDeepMedia(finalLogs.slice(0, 150));

        const finalPerformances = sanitizeDeepMedia(
          Array.isArray(payload.postPerformances)
            ? payload.postPerformances
            : parseJsonSafe<any[]>(existingRow?.post_performances, [])
        );

        const finalPageAnalytics =
          payload.pageAnalytics && typeof payload.pageAnalytics === 'object' && !Array.isArray(payload.pageAnalytics)
            ? payload.pageAnalytics
            : parseJsonSafe<Record<string, any>>(existingRow?.page_analytics, {});

        const finalPostComments = Array.isArray(payload.postComments)
          ? payload.postComments
          : parseJsonSafe<any[]>(existingRow?.post_comments, []);

        try {
          await pool.query(
            `INSERT INTO app_user_data (
              email, workspace, accounts, pages, categories, posts,
              sig_templates, reel_templates, page_analytics, post_performances, post_comments,
              automations, settings, logs
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              workspace = VALUES(workspace),
              accounts = VALUES(accounts),
              pages = VALUES(pages),
              categories = VALUES(categories),
              posts = VALUES(posts),
              sig_templates = VALUES(sig_templates),
              reel_templates = VALUES(reel_templates),
              page_analytics = VALUES(page_analytics),
              post_performances = VALUES(post_performances),
              post_comments = VALUES(post_comments),
              automations = VALUES(automations),
              settings = VALUES(settings),
              logs = VALUES(logs)`,
            [
              email,
              toJson(finalWorkspace),
              toJson(finalAccounts),
              toJson(finalPages),
              toJson(finalCategories),
              toJson(finalPosts),
              toJson(finalTemplates),
              toJson(finalReelTemplates),
              toJson(finalPageAnalytics),
              toJson(finalPerformances),
              toJson(finalPostComments),
              toJson(finalAutomations),
              toJson(finalSettings),
              toJson(finalLogs),
            ]
          );
        } catch {
          // Fallback without reel_templates if column not yet added
          await pool.query(
            `INSERT INTO app_user_data (
              email, workspace, accounts, pages, categories, posts,
              sig_templates, page_analytics, post_performances, post_comments,
              automations, settings, logs
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              workspace = VALUES(workspace),
              accounts = VALUES(accounts),
              pages = VALUES(pages),
              categories = VALUES(categories),
              posts = VALUES(posts),
              sig_templates = VALUES(sig_templates),
              page_analytics = VALUES(page_analytics),
              post_performances = VALUES(post_performances),
              post_comments = VALUES(post_comments),
              automations = VALUES(automations),
              settings = VALUES(settings),
              logs = VALUES(logs)`,
            [
              email,
              toJson(finalWorkspace),
              toJson(finalAccounts),
              toJson(finalPages),
              toJson(finalCategories),
              toJson(finalPosts),
              toJson(finalTemplates),
              toJson(finalPageAnalytics),
              toJson(finalPerformances),
              toJson(finalPostComments),
              toJson(finalAutomations),
              toJson(finalSettings),
              toJson(finalLogs),
            ]
          );
        }

        return {
          postsCount: finalPosts.length,
          automationsCount: finalAutomations.length,
          posts: finalPosts,
          automations: finalAutomations,
          settings: finalSettings,
          accounts: finalAccounts,
          pages: finalPages,
        };
      });

      return NextResponse.json({
        success: true,
        synced: true,
        ...result,
        timestamp: new Date().toISOString(),
      });
    }

    return NextResponse.json({ success: true, synced: true, timestamp: new Date().toISOString() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database save error';
    console.error('[MySQL Sync POST] Error saving user data:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
