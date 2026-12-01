
/**
 * @fileoverview Action to generate the Facebook OAuth URL.
 *
 * This implements Facebook Login for Business + Messenger Platform onboarding.
 * Based on Meta's current documentation (v25.0), this flow:
 * 1. Uses Facebook Login for Business (not plain Facebook Login)
 * 2. Requests Messenger Platform permissions (pages_messaging, pages_manage_metadata, etc.)
 * 3. Obtains Page access tokens for Messenger API integration
 * 4. Requires Advanced Access Approval from Meta for Messenger permissions
 *
 * @see https://developers.facebook.com/docs/facebook-login
 * @see https://developers.facebook.com/docs/messages
 * @see https://developers.facebook.com/docs/pages-api
 *
 * @module services/facebook/auth
 */
'use server';

import { createOAuthState } from '@/services/oauth/state';
import { getEnvVariable } from '@neup/core/helpers/env';
import { logError } from '@/services/error-logging';
import {
  FACEBOOK_AUTH_INTENTS,
  type FacebookAuthIntent,
} from './auth-intents';
import data from '@base/data.json';

const FB_OAUTH_BASE_URL = 'https://www.facebook.com/v23.0/dialog/oauth';
const FACEBOOK_BASE_SCOPES = ['pages_show_list'];

function getFacebookRedirectUri() {
  return data.facebook.redirect_uri;
}

function normalizeIntents(
  intents?: FacebookAuthIntent[],
): FacebookAuthIntent[] {
  const valid = new Set(FACEBOOK_AUTH_INTENTS);
  const selected = (intents ?? ['posts']).filter((intent) =>
    valid.has(intent),
  );

  return selected.length > 0
    ? Array.from(new Set(selected))
    : ['posts'];
}

function scopesForIntents(intents: FacebookAuthIntent[]): string[] {
  const scopes = new Set<string>(FACEBOOK_BASE_SCOPES);

  // pages_manage_metadata: Required for webhook subscriptions + Messenger onboarding.
  // This permission must be approved via Advanced Access in Meta App Dashboard.
  if (intents.length > 0) {
    scopes.add('pages_manage_metadata');
  }

  if (intents.includes('messages')) {
    // Messenger Platform permissions:
    // - pages_messaging: Send/receive Page messages.
    // - pages_read_engagement: Read conversation metadata and engagement data.
    scopes.add('pages_messaging');
    scopes.add('pages_read_engagement');
  }

  if (intents.includes('posts')) {
    // Feed/Posts management:
    // - pages_read_engagement: Read page posts and analytics.
    // - pages_manage_posts: Create and manage page posts.
    // - pages_manage_engagement: Moderate and manage comments.
    scopes.add('pages_read_engagement');
    scopes.add('pages_manage_posts');
    scopes.add('pages_manage_engagement');
  }

  return Array.from(scopes);
}

/**
 * Generates the URL to redirect the user to for Facebook authentication.
 *
 * The authenticated account is resolved server-side when OAuth state is created.
 * No account ID supplied by the browser is trusted.
 *
 * @param intents - User intentions: 'messages' or 'posts' (or both).
 * @param redirectUri - Optional redirect URI override.
 * @returns The full Facebook OAuth dialog URL.
 */
export async function getFacebookAuthUrl(
  intents?: FacebookAuthIntent[],
  redirectUri?: string,
): Promise<string> {
  try {
    const selectedIntents = normalizeIntents(intents);

    // Creates a secure, one-time state token linked to the authenticated account.
    // The selected Facebook intents are stored as server-side state metadata.
    const state = await createOAuthState('Facebook', {
      facebookIntents: selectedIntents,
    });

    const appId = getEnvVariable('SOCIALS_FACEBOOK_APP_ID', false);

    if (!appId) {
      throw new Error('Facebook App ID environment variable is not set.');
    }

    const scope = scopesForIntents(selectedIntents).join(',');

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri || getFacebookRedirectUri(),
      state,
      scope,
      response_type: 'code',
    });

    return `${FB_OAUTH_BASE_URL}?${params.toString()}`;
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);

    await logError({
      process: 'Generate Facebook Auth URL',
      location: 'getFacebookAuthUrl',
      errorMessage,
      context: error,
    });

    throw error;
  }
}
