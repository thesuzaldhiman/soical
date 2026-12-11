import crypto from 'crypto';
import { NextRequest } from 'next/server';

const SIGNING_SECRET =
  process.env.MCP_SECRET_KEY ||
  process.env.CRON_SECRET_KEY ||
  'sap_mcp_live_secret_99x8a7b6c5d4e3';

export interface OAuthCodePayload {
  type: 'auth_code';
  email: string;
  clientId: string;
  redirectUri: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  exp: number;
}

export interface OAuthTokenPayload {
  type: 'access_token' | 'refresh_token';
  email: string;
  clientId: string;
  exp: number;
}

export function getBaseUrl(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (host) {
    return `${proto}://${host}`;
  }
  return process.env.NEXT_PUBLIC_APP_URL || 'https://game.khabarmonkey.com';
}

export function signOAuthPayload(payload: Record<string, any>, expiresInSeconds: number): string {
  const fullPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthPayload<T = Record<string, any>>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SIGNING_SECRET)
      .update(encoded)
      .digest('base64url');

    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }

    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded as T;
  } catch {
    return null;
  }
}

export function verifyPkceChallenge(
  codeVerifier: string | undefined,
  codeChallenge: string | undefined,
  method: string | undefined
): boolean {
  if (!codeChallenge) return true;
  if (!codeVerifier) return false;
  if (!method || method === 'plain') {
    return codeVerifier === codeChallenge;
  }
  if (method === 'S256') {
    const hash = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    return hash === codeChallenge;
  }
  return false;
}
