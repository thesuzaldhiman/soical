import { NextRequest, NextResponse } from 'next/server';
import {
  OAuthCodePayload,
  OAuthTokenPayload,
  signOAuthPayload,
  verifyOAuthPayload,
  verifyPkceChallenge,
} from '@/lib/mcp-oauth';

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let params: Record<string, string> = {};

    if (contentType.includes('application/x-www-form-urlencoded')) {
      const text = await request.text();
      const sp = new URLSearchParams(text);
      sp.forEach((v, k) => {
        params[k] = v;
      });
    } else {
      params = await request.json().catch(() => ({}));
    }

    const grantType = params.grant_type;

    if (grantType === 'authorization_code') {
      const { code, redirect_uri, code_verifier } = params;
      if (!code) {
        return NextResponse.json({ error: 'invalid_request', error_description: 'Missing code' }, { status: 400 });
      }

      const payload = verifyOAuthPayload<OAuthCodePayload>(code);
      if (!payload || payload.type !== 'auth_code') {
        return NextResponse.json({ error: 'invalid_grant', error_description: 'Invalid or expired code' }, { status: 400 });
      }

      if (redirect_uri && payload.redirectUri && redirect_uri !== payload.redirectUri) {
        return NextResponse.json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' }, { status: 400 });
      }

      if (!verifyPkceChallenge(code_verifier, payload.codeChallenge, payload.codeChallengeMethod)) {
        return NextResponse.json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, { status: 400 });
      }

      const accessToken = signOAuthPayload(
        {
          type: 'access_token',
          email: payload.email,
          clientId: payload.clientId,
        },
        60 * 60 * 24 * 30 // 30 days
      );

      const refreshToken = signOAuthPayload(
        {
          type: 'refresh_token',
          email: payload.email,
          clientId: payload.clientId,
        },
        60 * 60 * 24 * 90 // 90 days
      );

      return NextResponse.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 60 * 60 * 24 * 30,
        refresh_token: refreshToken,
        scope: 'mcp:tools',
      });
    }

    if (grantType === 'refresh_token') {
      const { refresh_token } = params;
      if (!refresh_token) {
        return NextResponse.json({ error: 'invalid_request', error_description: 'Missing refresh_token' }, { status: 400 });
      }

      const payload = verifyOAuthPayload<OAuthTokenPayload>(refresh_token);
      if (!payload || payload.type !== 'refresh_token') {
        return NextResponse.json({ error: 'invalid_grant', error_description: 'Invalid or expired refresh_token' }, { status: 400 });
      }

      const accessToken = signOAuthPayload(
        {
          type: 'access_token',
          email: payload.email,
          clientId: payload.clientId,
        },
        60 * 60 * 24 * 30
      );

      return NextResponse.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 60 * 60 * 24 * 30,
        refresh_token,
        scope: 'mcp:tools',
      });
    }

    return NextResponse.json({ error: 'unsupported_grant_type' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: 'server_error', error_description: err?.message || 'Token exchange failed' },
      { status: 500 }
    );
  }
}
