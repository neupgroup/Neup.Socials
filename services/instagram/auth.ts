/**
 * @fileoverview Action to generate the Instagram business login URL.
 *
 * @module services/instagram/auth
 */
'use server';

import { createOAuthState } from '@/services/oauth/state';
import { logError } from '@/services/error-logging';
import data from '@base/data.json';

const INSTAGRAM_OAUTH_BASE_URL =
  'https://www.instagram.com/oauth/authorize';

const INSTAGRAM_AUTH_SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_messages',
  'instagram_business_manage_comments',
  'instagram_business_content_publish',
  'instagram_business_manage_insights',
].join(',');

/**
 * Generates the Instagram business authorization URL.
 *
 * OAuth state is generated and stored securely on the server.
 */
export async function getInstagramAuthUrl(): Promise<string> {
  try {

    if (!process.env.SOCIALS_INSTAGRAM_APP_ID) {
      throw new Error(
        'Instagram App ID environment variable is not set.',
      );
    }

    const state = await createOAuthState('Instagram');

    const redirectUri = data.instagram.redirect_uri;

    const params = new URLSearchParams({
      force_reauth: 'true',
      client_id: process.env.SOCIALS_INSTAGRAM_APP_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: INSTAGRAM_AUTH_SCOPES,
      state,
    });

    return `${INSTAGRAM_OAUTH_BASE_URL}?${params.toString()}`;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to generate Instagram authorization URL.';

    await logError({
      process: 'Generate Instagram Auth URL',
      location: 'getInstagramAuthUrl',
      errorMessage: message,
      context: error,
    });

    throw error;
  }
}