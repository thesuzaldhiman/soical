import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModel,
  resolveUserAiConfig,
  testGeminiApiKey,
} from '@/lib/services/gemini-ai';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const explicitKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const explicitModel = typeof body.model === 'string' ? body.model.trim() : '';

    const config = await resolveUserAiConfig(body.email, request, explicitKey, explicitModel);
    const apiKey = explicitKey || config.apiKey;
    const model = normalizeGeminiModel(explicitModel || config.model || DEFAULT_GEMINI_MODEL);

    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: 'Please enter your Google Gemini API Key first.' },
        { status: 400 }
      );
    }

    const res = await testGeminiApiKey(apiKey, model);
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: res.error || 'Gemini API key verification failed.', model },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      model: res.model,
      reply: res.reply,
      message: `Connected successfully to ${res.model}!`,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Test failed' },
      { status: 500 }
    );
  }
}
