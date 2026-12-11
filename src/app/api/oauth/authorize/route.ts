import { NextRequest, NextResponse } from 'next/server';
import { signOAuthPayload } from '@/lib/mcp-oauth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      email,
      client_id,
      redirect_uri,
      state,
      code_challenge,
      code_challenge_method,
    } = body;

    if (!email || !redirect_uri) {
      return NextResponse.json(
        { success: false, error: 'Email and redirect_uri are required.' },
        { status: 400 }
      );
    }

    const code = signOAuthPayload(
      {
        type: 'auth_code',
        email: String(email).toLowerCase().trim(),
        clientId: client_id || 'mcp_client',
        redirectUri: redirect_uri,
        codeChallenge: code_challenge || undefined,
        codeChallengeMethod: code_challenge_method || undefined,
      },
      300 // 5 minutes
    );

    const targetUrl = new URL(redirect_uri);
    targetUrl.searchParams.set('code', code);
    if (state) {
      targetUrl.searchParams.set('state', state);
    }

    return NextResponse.json({
      success: true,
      redirectUrl: targetUrl.toString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to authorize' },
      { status: 500 }
    );
  }
}
