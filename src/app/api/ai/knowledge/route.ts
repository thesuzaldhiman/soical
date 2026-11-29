import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool, initDbTables } from '@/lib/db/mysql';
import {
  mergeKnowledgeBase,
  recordLearnedTitlesToKnowledgeBase,
  resolveUserAiConfig,
  syncWinningPostsToKnowledgeBase,
} from '@/lib/services/gemini-ai';
import { AppSettings, PostPerformanceMetric } from '@/types';

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (!val) return fallback;
  if (typeof val === 'object') return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

export async function GET(request: NextRequest) {
  try {
    const config = await resolveUserAiConfig(null, request);
    if (!config.email) {
      return NextResponse.json({ success: false, error: 'Authenticated user required' }, { status: 400 });
    }
    return NextResponse.json({
      success: true,
      knowledgeBase: config.knowledgeBase,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to fetch knowledge base' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const config = await resolveUserAiConfig(body.email, request);
    if (!config.email) {
      return NextResponse.json({ success: false, error: 'User email required' }, { status: 400 });
    }

    const action = body.action || 'add_examples';

    if (action === 'sync_from_analytics') {
      let performances: PostPerformanceMetric[] = Array.isArray(body.performances)
        ? body.performances
        : [];
      if (performances.length === 0) {
        const pool = getDbPool();
        if (pool) {
          await initDbTables();
          const [rows] = await pool.query<RowDataPacket[]>(
            'SELECT post_performances FROM app_user_data WHERE email = ? LIMIT 1',
            [config.email]
          );
          if (rows && rows.length > 0) {
            performances = parseJsonSafe<PostPerformanceMetric[]>(rows[0].post_performances, []);
          }
        }
      }
      const updatedKb = await syncWinningPostsToKnowledgeBase(config.email, performances);
      return NextResponse.json({
        success: true,
        knowledgeBase: updatedKb || config.knowledgeBase,
      });
    }

    if (action === 'add_examples') {
      const titles: string[] = Array.isArray(body.titles)
        ? body.titles
        : typeof body.title === 'string'
        ? body.title.split(/\r?\n/).map((s: string) => s.trim()).filter(Boolean)
        : [];

      if (titles.length === 0) {
        return NextResponse.json({ success: false, error: 'No sample titles provided.' }, { status: 400 });
      }

      const updatedKb = await recordLearnedTitlesToKnowledgeBase(
        config.email,
        titles.map((t) => ({
          title: t,
          source: body.source || 'manual',
          category: body.category || undefined,
          language: body.language || undefined,
        }))
      );

      return NextResponse.json({
        success: true,
        knowledgeBase: updatedKb || config.knowledgeBase,
      });
    }

    if (action === 'delete_example') {
      const exampleId = String(body.exampleId || '').trim();
      const pool = getDbPool();
      if (!pool || !exampleId) {
        return NextResponse.json({ success: false, error: 'exampleId and DB required' }, { status: 400 });
      }
      await initDbTables();
      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT settings FROM app_user_data WHERE email = ? LIMIT 1',
        [config.email]
      );
      if (!rows || rows.length === 0) {
        return NextResponse.json({ success: false, error: 'User settings not found' }, { status: 404 });
      }
      const currentSettings = parseJsonSafe<Partial<AppSettings>>(rows[0].settings, {});
      const kb = mergeKnowledgeBase(currentSettings.aiKnowledgeBase);
      const updatedKb = {
        ...kb,
        examples: kb.examples.filter((e) => e.id !== exampleId),
        updatedAt: new Date().toISOString(),
      };
      await pool.query(
        'UPDATE app_user_data SET settings = ?, updated_at = NOW() WHERE email = ?',
        [JSON.stringify({ ...currentSettings, aiKnowledgeBase: updatedKb }), config.email]
      );
      return NextResponse.json({ success: true, knowledgeBase: updatedKb });
    }

    return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Knowledge Base update failed' },
      { status: 500 }
    );
  }
}
