import type { Pool } from 'mysql2/promise';
import { sendAlertEmail } from '@/lib/services/mailer';

const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours per pageId to avoid cron spam

const AUTH_DISCONNECT_PATTERNS = [
  'invalid authentication credentials',
  'invalid_grant',
  'token has been expired or revoked',
  'no active oauth access token',
  'oauthexception',
  'error validating access token',
  'session has expired',
  'invalid oauth',
  'access token',
  'permissions error',
  '(#190)',
  '(#200)',
  '(#10)',
  'unauthorized',
  'authentication',
  'credentials',
  'rest_cannot_create',
  'application password',
  'invalid username',
  'disconnected',
  'not connected',
  '401',
  '403',
];

export function isDisconnectOrAuthError(errorMsg?: string): boolean {
  if (!errorMsg) return false;
  const lower = errorMsg.toLowerCase();
  return AUTH_DISCONNECT_PATTERNS.some((pat) => lower.includes(pat));
}

export interface DisconnectAlertParams {
  platform: string;
  pageId: string;
  pageName: string;
  reason: string;
}

/**
 * Sends a disconnect/token-expiry alert email to the user's configured alertEmail (or login email),
 * with a 6-hour per-page cooldown persisted in `app_user_data.settings`.
 */
export async function notifyDisconnectIfNeeded(
  pool: Pool | null,
  email: string,
  settings: any,
  params: DisconnectAlertParams
): Promise<boolean> {
  const toEmail = String(settings?.alertEmail || email || '').trim();
  if (!toEmail || !toEmail.includes('@')) return false;

  const { platform, pageId, pageName, reason } = params;
  const now = Date.now();

  if (settings && typeof settings === 'object') {
    const cooldowns: Record<string, number> = settings.disconnectAlertCooldowns || {};
    const lastSent = Number(cooldowns[pageId] || 0);
    if (lastSent && now - lastSent < ALERT_COOLDOWN_MS) {
      return false;
    }
  }

  const platLabel = platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : 'Social Account';
  const targetLabel = pageName || pageId || 'Connected Channel';

  const result = await sendAlertEmail({
    toEmail,
    subject: `⚠️ Alert: ${platLabel} Disconnected (${targetLabel})`,
    title: `${platLabel} Connection / Auth Error`,
    message: `Aapka ${platLabel} channel/site (${targetLabel}) disconnect ho gaya hai ya uska access token expire/invalidate ho gaya hai. Auto-posting resume karne ke liye kripya ise re-connect karein.`,
    platform: platLabel,
    accountName: targetLabel,
    details: {
      'Page / Site': targetLabel,
      'Platform': platLabel,
      'Error / Reason': reason || 'Token expired or channel disconnected',
      'Time (IST)': new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      'Action Required': 'Social Auto Poster ke Accounts / Settings page par jakar re-connect karein.',
    },
    isTest: false,
  });

  if (result.success && pool) {
    try {
      const nextSettings = settings && typeof settings === 'object' ? { ...settings } : {};
      nextSettings.disconnectAlertCooldowns = {
        ...(nextSettings.disconnectAlertCooldowns || {}),
        [pageId]: now,
      };
      if (settings && typeof settings === 'object') {
        settings.disconnectAlertCooldowns = nextSettings.disconnectAlertCooldowns;
      }
      await pool.query(
        'UPDATE app_user_data SET settings = ?, updated_at = NOW() WHERE email = ?',
        [JSON.stringify(nextSettings), email]
      );
    } catch (err) {
      console.warn('[Disconnect Alert] Failed to persist cooldown:', err);
    }
  }

  return result.success;
}
