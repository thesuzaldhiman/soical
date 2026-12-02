import { NextRequest, NextResponse } from 'next/server';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import {
  parseJsonSafe,
  resolveRequestEmail,
  stripLeakedOwnerMetaApps,
  withUserDbLock,
} from '@/lib/utils/db-sync';

function mergeKnowledgeBase(dbKb: any, clientKb: any) {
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
}

/**
 * GET /api/settings?email=...
 * Fetches authoritative user settings directly from MySQL.
 */
export async function GET(request: NextRequest) {
  const email = resolveRequestEmail(request);
  if (!email) {
    return NextResponse.json({ success: false, error: 'Valid email parameter required' }, { status: 400 });
  }

  const pool = getDbPool();
  if (!pool) {
    return NextResponse.json({ success: true, settings: null, source: 'no_db_configured' });
  }

  try {
    await initDbTables();
    const [rows] = await pool.query<any[]>(
      'SELECT settings, updated_at FROM app_user_data WHERE email = ? LIMIT 1',
      [email]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json({ success: true, settings: {}, source: 'mysql_empty' });
    }

    const parsed = parseJsonSafe<Record<string, any>>(rows[0].settings, {});
    const cleanSettings = stripLeakedOwnerMetaApps(email, parsed);

    return NextResponse.json({
      success: true,
      settings: cleanSettings,
      updatedAt: rows[0].updated_at,
      source: 'mysql',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database query error';
    console.error('[Settings API GET] Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

async function upsertSettingsHandler(request: NextRequest) {
  try {
    const body = await request.json();
    const email = resolveRequestEmail(request, body.email);
    if (!email) {
      return NextResponse.json({ success: false, error: 'Valid email required' }, { status: 400 });
    }

    const incomingSettings =
      body.settings && typeof body.settings === 'object' ? body.settings : {};

    const pool = getDbPool();
    if (!pool) {
      return NextResponse.json({
        success: true,
        synced: false,
        settings: stripLeakedOwnerMetaApps(email, incomingSettings),
        message: 'DB not connected',
      });
    }

    await initDbTables();

    const saved = await withUserDbLock(email, async () => {
      const [rows] = await pool.query<any[]>(
        'SELECT settings FROM app_user_data WHERE email = ? LIMIT 1',
        [email]
      );

      const dbSettings =
        rows && rows.length > 0 ? parseJsonSafe<Record<string, any>>(rows[0].settings, {}) : {};

      let targetMetaApps: any[] = [];
      if (Array.isArray(body.metaApps)) {
        targetMetaApps = body.metaApps;
      } else if (Array.isArray(incomingSettings.metaApps)) {
        targetMetaApps = incomingSettings.metaApps;
      } else if (Array.isArray(dbSettings.metaApps)) {
        targetMetaApps = dbSettings.metaApps;
      }

      const mergedKb = mergeKnowledgeBase(dbSettings?.aiKnowledgeBase, incomingSettings?.aiKnowledgeBase);

      let nextSettings: Record<string, any> = body.replaceSettings
        ? { ...incomingSettings }
        : {
            ...(dbSettings || {}),
            ...incomingSettings,
            ...(mergedKb ? { aiKnowledgeBase: mergedKb } : {}),
            metaApps: targetMetaApps,
          };

      if (targetMetaApps.length === 0 && (Array.isArray(body.metaApps) || Array.isArray(incomingSettings.metaApps))) {
        if (incomingSettings.metaAppId === undefined) {
          nextSettings.metaAppId = '';
        }
        if (incomingSettings.metaAppSecret === undefined) {
          nextSettings.metaAppSecret = '';
        }
      }

      nextSettings = stripLeakedOwnerMetaApps(email, nextSettings);

      await pool.query(
        `INSERT INTO app_user_data (email, settings, updated_at)
         VALUES (?, ?, NOW())
         ON DUPLICATE KEY UPDATE settings = VALUES(settings), updated_at = NOW()`,
        [email, JSON.stringify(nextSettings)]
      );

      return nextSettings;
    });

    return NextResponse.json({
      success: true,
      synced: true,
      settings: saved,
      updatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database save error';
    console.error('[Settings API POST/PATCH] Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/settings - Atomically updates user settings in MySQL.
 */
export async function POST(request: NextRequest) {
  return upsertSettingsHandler(request);
}

/**
 * PATCH /api/settings - Atomically merges partial user settings in MySQL.
 */
export async function PATCH(request: NextRequest) {
  return upsertSettingsHandler(request);
}

/**
 * DELETE /api/settings
 * Atomically deletes a specific Meta Developer App credential (or clears all) from app_user_data.settings.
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

    const targetId = String(
      body.metaAppId || body.id || searchParams.get('metaAppId') || searchParams.get('id') || ''
    ).trim();
    const clearAllMetaApps = Boolean(body.clearAllMetaApps || searchParams.get('clearAllMetaApps') === 'true');

    if (!targetId && !clearAllMetaApps) {
      return NextResponse.json({ success: false, error: 'metaAppId or id required' }, { status: 400 });
    }

    const pool = getDbPool();
    if (!pool) {
      return NextResponse.json({ success: true, synced: false, settings: null, message: 'DB not connected' });
    }

    await initDbTables();

    const updated = await withUserDbLock(email, async () => {
      const [rows] = await pool.query<any[]>(
        'SELECT settings FROM app_user_data WHERE email = ? LIMIT 1',
        [email]
      );

      if (!rows || rows.length === 0) {
        return { settings: { metaApps: [], metaAppId: '', metaAppSecret: '' }, metaApps: [] };
      }

      const dbSettings = parseJsonSafe<Record<string, any>>(rows[0].settings, {});
      const currentApps: any[] = Array.isArray(dbSettings.metaApps) ? dbSettings.metaApps : [];

      let nextApps: any[] = [];
      let removedApp: any = null;

      if (!clearAllMetaApps) {
        removedApp = currentApps.find((a) => a && (a.id === targetId || a.appId === targetId)) || null;
        nextApps = currentApps.filter((a) => a && a.id !== targetId && a.appId !== targetId);
      }

      if (nextApps.length > 0 && !nextApps.some((a) => a.isDefault)) {
        nextApps[0] = { ...nextApps[0], isDefault: true };
      }

      const defaultApp = nextApps.find((a) => a.isDefault) || nextApps[0] || null;

      const nextSettings: Record<string, any> = stripLeakedOwnerMetaApps(email, {
        ...dbSettings,
        metaApps: nextApps,
        metaAppId: defaultApp
          ? defaultApp.appId
          : clearAllMetaApps ||
            targetId === 'meta_app_primary' ||
            (removedApp && dbSettings.metaAppId === removedApp.appId) ||
            dbSettings.metaAppId === targetId ||
            nextApps.length === 0
          ? ''
          : dbSettings.metaAppId || '',
        metaAppSecret: defaultApp
          ? defaultApp.appSecret
          : clearAllMetaApps ||
            targetId === 'meta_app_primary' ||
            (removedApp && dbSettings.metaAppId === removedApp.appId) ||
            dbSettings.metaAppId === targetId ||
            nextApps.length === 0
          ? ''
          : dbSettings.metaAppSecret || '',
      });

      await pool.query(
        'UPDATE app_user_data SET settings = ?, updated_at = NOW() WHERE email = ?',
        [JSON.stringify(nextSettings), email]
      );

      return { settings: nextSettings, metaApps: nextApps };
    });

    return NextResponse.json({
      success: true,
      synced: true,
      settings: updated.settings,
      metaApps: updated.metaApps,
      updatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database delete error';
    console.error('[Settings API DELETE] Error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
