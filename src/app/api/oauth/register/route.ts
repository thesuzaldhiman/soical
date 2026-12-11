import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const clientId = `mcp_client_${crypto.randomBytes(8).toString('hex')}`;

    return NextResponse.json(
      {
        client_id: clientId,
        client_name: body.client_name || 'External AI Agent',
        redirect_uris: Array.isArray(body.redirect_uris) ? body.redirect_uris : [],
        grant_types: body.grant_types || ['authorization_code', 'refresh_token'],
        response_types: body.response_types || ['code'],
        token_endpoint_auth_method: body.token_endpoint_auth_method || 'none',
        client_id_issued_at: Math.floor(Date.now() / 1000),
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: 'invalid_client_metadata', error_description: err?.message || 'Invalid registration request' },
      { status: 400 }
    );
  }
}
