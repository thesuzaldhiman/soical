import { NextRequest, NextResponse } from 'next/server';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import { parseJsonSafe, resolveRequestEmail, withUserDbLock } from '@/lib/utils/db-sync';

/**
 * GET /api/accounts?email=...
 * Fetches authoritative connected accounts & pages directly from MySQL.
 */
export async function GET(request: NextRequest) {
  const email = resolveRequestEmail(request);
  if (!email) {
    return NextResponse.json({ success: false, error: 'Valid email parameter required' }, { status: 400 });
  }

  const pool = getDbPool();
  if (!pool) {
    return NextResponse.json({ success: true, accounts: null, pages: null, source: 'no_db_configured' });
  }

  try {
    await initDbTables();
    const [rows] = await pool.query<any[]>(
      'SELECT accounts, pages, updated_at FROM app_user_data WHERE email = ? LIMIT 1',
      [email]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json({ success: true, accounts: [], pages: [], source: 'mysql_empty' });
    }

    const accounts = parseJsonSafe<any[]>(rows[0].accounts, []);
    const pages = parseJsonSafe<any[]>(rows[0].pages, []);

    return NextResponse.json({
      success: true,
      accounts,
      pages,
      updatedAt: rows[0].updated_at,
      source: 'mysql',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database query error';
    console.error('[Accounts API GET] Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

async function upsertAccountsHandler(request: NextRequest) {
  try {
    const body = await request.json();
    const email = resolveRequestEmail(request, body.email);
    if (!email) {
      return NextResponse.json({ success: false, error: 'Valid email required' }, { status: 400 });
    }

    const pool = getDbPool();
    if (!pool) {
      return NextResponse.json({
        success: true,
        synced: false,
        accounts: Array.isArray(body.accounts) ? body.accounts : [],
        pages: Array.isArray(body.pages) ? body.pages : [],
        message: 'DB not connected',
      });
    }

    await initDbTables();

    const saved = await withUserDbLock(email, async () => {
      const [rows] = await pool.query<any[]>(
        'SELECT accounts, pages FROM app_user_data WHERE email = ? LIMIT 1',
        [email]
      );

      const dbAccounts = rows && rows.length > 0 ? parseJsonSafe<any[]>(rows[0].accounts, []) : [];
      const dbPages = rows && rows.length > 0 ? parseJsonSafe<any[]>(rows[0].pages, []) : [];

      const finalAccounts = Array.isArray(body.accounts) ? body.accounts : dbAccounts;
      const finalPages = Array.isArray(body.pages) ? body.pages : dbPages;

      await pool.query(
        `INSERT INTO app_user_data (email, accounts, pages, updated_at)
         VALUES (?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE accounts = VALUES(accounts), pages = VALUES(pages), updated_at = NOW()`,
        [email, JSON.stringify(finalAccounts), JSON.stringify(finalPages)]
      );

      return { accounts: finalAccounts, pages: finalPages };
    });

    return NextResponse.json({
      success: true,
      synced: true,
      accounts: saved.accounts,
      pages: saved.pages,
      updatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database save error';
    console.error('[Accounts API POST] Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/accounts - Atomically saves user accounts & pages to MySQL.
 */
export async function POST(request: NextRequest) {
  return upsertAccountsHandler(request);
}

/**
 * PUT /api/accounts - Atomically saves user accounts & pages to MySQL.
 */
export async function PUT(request: NextRequest) {
  return upsertAccountsHandler(request);
}

/**
 * DELETE /api/accounts
 * Atomically disconnects a page, removes an account, clears a platform, or resets workspace data in MySQL.
 */
export async function DELETE(request: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await request.json();
    } catch {}

    const searchParams = request.nextUrl.searchParams;
    const email = resolveRequestEmail(request, body.email);
    if (!email) {
      return NextResponse.json({ success: false, error: 'Valid email required' }, { status: 400 });
    }

    const pageId = String(body.pageId || searchParams.get('pageId') || '').trim();
    const accountId = String(body.accountId || searchParams.get('accountId') || '').trim();
    const platform = String(body.platform || searchParams.get('platform') || '').trim().toLowerCase();
    const clearAll = Boolean(body.clearAll || searchParams.get('clearAll') === 'true');

    if (!pageId && !accountId && !platform && !clearAll) {
      return NextResponse.json(
        { success: false, error: 'pageId, accountId, platform, or clearAll required' },
        { status: 400 }
      );
    }

    const pool = getDbPool();
    if (!pool) {
      return NextResponse.json({ success: true, synced: false, accounts: [], pages: [], message: 'DB not connected' });
    }

    await initDbTables();

    const updated = await withUserDbLock(email, async () => {
      if (clearAll) {
        await pool.query(
          `INSERT INTO app_user_data (
            email, accounts, pages, categories, posts, automations, page_analytics, post_performances, post_comments, updated_at
          ) VALUES (?, '[]', '[]', '[]', '[]', '[]', '{}', '[]', '[]', NOW())
          ON DUPLICATE KEY UPDATE
            accounts = '[]',
            pages = '[]',
            categories = '[]',
            posts = '[]',
            automations = '[]',
            page_analytics = '{}',
            post_performances = '[]',
            post_comments = '[]',
            updated_at = NOW()`,
          [email]
        );
        return { accounts: [], pages: [], clearedAll: true };
      }

      const [rows] = await pool.query<any[]>(
        'SELECT accounts, pages, page_analytics FROM app_user_data WHERE email = ? LIMIT 1',
        [email]
      );

      if (!rows || rows.length === 0) {
        return { accounts: [], pages: [], clearedAll: false };
      }

      const currentAccounts = parseJsonSafe<any[]>(rows[0].accounts, []);
      const currentPages = parseJsonSafe<any[]>(rows[0].pages, []);
      const currentAnalytics = parseJsonSafe<Record<string, any>>(rows[0].page_analytics, {});

      let nextAccounts = [...currentAccounts];
      let nextPages = [...currentPages];

      if (platform) {
        const removedAccIds = new Set(
          currentAccounts
            .filter((a) => String(a?.platform || '').toLowerCase() === platform)
            .map((a) => a.id)
        );
        nextAccounts = currentAccounts.filter(
          (a) => String(a?.platform || '').toLowerCase() !== platform
        );
        nextPages = currentPages.filter(
          (p) =>
            String(p?.platform || '').toLowerCase() !== platform &&
            (!p?.accountId || !removedAccIds.has(p.accountId))
        );
      } else if (accountId) {
        const targetAcc = currentAccounts.find(
          (a) => a && (a.id === accountId || a.accountId === accountId)
        );
        nextAccounts = currentAccounts.filter(
          (a) => a && a.id !== accountId && a.accountId !== accountId
        );
        nextPages = currentPages.filter((p) => {
          if (!p) return false;
          if (p.accountId === accountId || p.id === accountId) return false;
          if (targetAcc) {
            if (p.accountId === targetAcc.id) return false;
            if (
              targetAcc.platform === 'wordpress' &&
              p.platform === 'wordpress' &&
              targetAcc.siteUrl &&
              p.siteUrl === targetAcc.siteUrl
            ) {
              return false;
            }
          }
          return true;
        });
      } else if (pageId) {
        const targetPage = currentPages.find((p) => p && (p.id === pageId || p.pageId === pageId));
        nextPages = currentPages.filter((p) => p && p.id !== pageId && p.pageId !== pageId);

        const targetPlatform = String(targetPage?.platform || '').toLowerCase();
        const remainingWpPages = nextPages.filter((p) => p.platform === 'wordpress');
        const remainingSamePlatformCount = targetPlatform
          ? nextPages.filter((p) => String(p.platform || '').toLowerCase() === targetPlatform).length
          : -1;

        nextAccounts = currentAccounts.filter((a) => {
          if (!a) return false;
          const accPlat = String(a.platform || '').toLowerCase();

          if (accPlat === 'wordpress') {
            if (remainingWpPages.length === 0) return false;
            if (targetPage && (a.id === targetPage.accountId || a.id === targetPage.id)) return false;
            if (
              targetPage?.siteUrl &&
              a.siteUrl &&
              a.siteUrl.toLowerCase().trim() === targetPage.siteUrl.toLowerCase().trim()
            ) {
              return false;
            }
          }

          if (targetPage?.accountId && a.id === targetPage.accountId) {
            const hasOtherPages = nextPages.some((p) => p.accountId === targetPage.accountId);
            if (!hasOtherPages) return false;
          }

          // If all pages for this platform were deleted, prune orphaned accounts of that platform
          if (targetPlatform && accPlat === targetPlatform && remainingSamePlatformCount === 0) {
            return false;
          }

          return true;
        });
      }

      const activePageIds = new Set(nextPages.map((p) => p.id));
      const cleanedAnalytics: Record<string, any> = {};
      for (const [pid, val] of Object.entries(currentAnalytics)) {
        if (activePageIds.has(pid)) {
          cleanedAnalytics[pid] = val;
        }
      }

      await pool.query(
        'UPDATE app_user_data SET accounts = ?, pages = ?, page_analytics = ?, updated_at = NOW() WHERE email = ?',
        [JSON.stringify(nextAccounts), JSON.stringify(nextPages), JSON.stringify(cleanedAnalytics), email]
      );

      return { accounts: nextAccounts, pages: nextPages, clearedAll: false };
    });

    return NextResponse.json({
      success: true,
      synced: true,
      accounts: updated.accounts,
      pages: updated.pages,
      clearedAll: updated.clearedAll,
      updatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database delete error';
    console.error('[Accounts API DELETE] Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
