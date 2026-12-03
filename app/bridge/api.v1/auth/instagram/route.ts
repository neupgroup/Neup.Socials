
import { NextRequest, NextResponse } from 'next/server';
import { handleInstagramCallback } from '@/services/instagram/callback';
import { consumeOAuthState } from '@/services/oauth/state';

export async function POST(request: NextRequest) {
  try {
    const { code, state } = await request.json();

    if (
      typeof code !== 'string' ||
      !code.trim() ||
      typeof state !== 'string' ||
      !state.trim()
    ) {
      return NextResponse.json(
        { success: false, error: 'Missing authorization response.' },
        { status: 400 },
      );
    }

    const consumedState = await consumeOAuthState(state, 'Instagram');

    if (!consumedState) {
      return NextResponse.json(
        { success: false, error: 'Invalid, expired, or already used OAuth state.' },
        { status: 400 },
      );
    }

    const result = await handleInstagramCallback(code, consumedState);

    return NextResponse.json(result, {
      status: result.success ? 200 : 502,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Authorization processing failed.',
      },
      { status: 500 },
    );
  }
}
