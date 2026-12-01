
import { NextRequest, NextResponse } from 'next/server';
import { handleFacebookCallback } from '@/services/facebook/callback';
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
        {
          success: false,
          error: 'Missing authorization response.',
        },
        { status: 400 },
      );
    }

    // Validate and atomically consume the Facebook OAuth state.
    const consumedState = await consumeOAuthState(state, 'Facebook');

    if (!consumedState) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid, expired, or already-used OAuth state.',
        },
        { status: 400 },
      );
    }

    const result = await handleFacebookCallback(code, consumedState);

    return NextResponse.json(result, {
      status: result.success ? 200 : 502,
    });
  } catch (error: unknown) {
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
