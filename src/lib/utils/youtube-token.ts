import type { Pool } from 'mysql2/promise';
import { notifyDisconnectIfNeeded } from '@/lib/utils/disconnect-alert';

export interface YouTubeRefreshResult {
  accessToken: string;
  expiresAt: string;
}

/**
 * Exchanges a Google OAuth2 refresh_token for a fresh YouTube access_token.
 */
export async function refreshYouTubeAccessToken(
  refreshToken: string,
  clientId: string,
  clientSecret: string
): Promise<YouTubeRefreshResult | null> {
  if (!refreshToken || !clientId || !clientSecret) {
    return null;
  }

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    });

    const data = await res.json();
    if (!res.ok || !data.access_token) {
      console.warn('[YouTube Token Refresh] OAuth refresh failed:', data.error_description || data.error || res.status);
      return null;
    }

    const expiresInSec = Number(data.expires_in) || 3600;
    return {
      accessToken: data.access_token,
      expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
    };
  } catch (err) {
    console.warn('[YouTube Token Refresh] Network error:', err);
    return null;
  }
}

/**
 * Checks targeted YouTube pages and refreshes expired (or soon-to-expire) access tokens
 * using the linked SocialAccount's refreshToken. Mutates `accounts` and `pages` in-place
 * and persists updates to MySQL if any token was refreshed.
 */
export async function ensureFreshYouTubeTokensForUser(
  pool: Pool,
  email: string,
  accounts: any[],
  pages: any[],
  settings: any,
  targetPageIds: string[]
): Promise<boolean> {
  if (!Array.isArray(pages) || !Array.isArray(accounts) || targetPageIds.length === 0) {
    return false;
  }

  const clientId = (
    process.env.YOUTUBE_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    settings?.ytClientId ||
    ''
  ).trim();

  const clientSecret = (
    process.env.YOUTUBE_CLIENT_SECRET ||
    process.env.GOOGLE_CLIENT_SECRET ||
    settings?.ytClientSecret ||
    ''
  ).trim();

  if (!clientId || !clientSecret) {
    return false;
  }

  const targetSet = new Set(targetPageIds);
  const nowMs = Date.now();
  const refreshBufferMs = 5 * 60 * 1000; // Refresh if within 5 minutes of expiry
  let updatedAny = false;

  for (const pg of pages) {
    if (!pg || pg.platform !== 'youtube' || !targetSet.has(pg.id)) continue;

    const acc = accounts.find(
      (a: any) =>
        a &&
        a.platform === 'youtube' &&
        (a.id === pg.accountId || a.accountId === pg.pageId)
    );
    if (!acc || !acc.refreshToken) continue;

    const expiresAtMs = acc.tokenExpiresAt ? new Date(acc.tokenExpiresAt).getTime() : 0;
    const needsRefresh = !acc.accessToken || !expiresAtMs || Number.isNaN(expiresAtMs) || expiresAtMs - nowMs <= refreshBufferMs;

    if (!needsRefresh) continue;

    const refreshed = await refreshYouTubeAccessToken(acc.refreshToken, clientId, clientSecret);
    if (!refreshed) {
      await notifyDisconnectIfNeeded(pool, email, settings, {
        platform: 'youtube',
        pageId: pg.id,
        pageName: pg.name || acc.name || pg.id,
        reason: 'YouTube OAuth refresh token expired or revoked. Please reconnect your YouTube channel.',
      });
      continue;
    }

    const nowIso = new Date().toISOString();
    acc.accessToken = refreshed.accessToken;
    acc.tokenExpiresAt = refreshed.expiresAt;
    acc.lastCheckedAt = nowIso;
    acc.status = 'active';

    // Sync fresh token to all YouTube pages belonging to this account
    for (const p of pages) {
      if (p && p.platform === 'youtube' && (p.accountId === acc.id || p.pageId === acc.accountId)) {
        p.accessToken = refreshed.accessToken;
        p.lastCheckedAt = nowIso;
      }
    }

    updatedAny = true;
    console.log(`[YouTube Token Refresh] Refreshed access token for ${email} (${pg.name || pg.id})`);
  }

  if (updatedAny) {
    await pool
      .query(
        'UPDATE app_user_data SET accounts = ?, pages = ?, updated_at = NOW() WHERE email = ?',
        [JSON.stringify(accounts), JSON.stringify(pages), email]
      )
      .catch((err) => {
        console.warn('[YouTube Token Refresh] Failed to persist refreshed tokens to DB:', err);
      });
  }

  return updatedAny;
}
