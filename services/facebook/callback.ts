
/**
 * @fileoverview Handles the OAuth callback from Facebook.
 *
 * This implements Facebook Login for Business + Messenger Platform onboarding.
 *
 * @module services/facebook/callback
 */
'use server';

import {
  exchangeCodeForShortLivedToken,
  exchangeForLongLivedToken,
  getUserPages,
  subscribeAppToPageWebhooks,
} from '../../services/facebook/api';
import {
  FACEBOOK_AUTH_INTENTS,
  type FacebookAuthIntent,
} from './auth-intents';
import { encrypt } from '@neup/core/helpers/crypto';
import { dataStore } from '@/services/repositories';
import { logError } from '@/services/error-logging';
import type { ConsumedOAuthState } from '@/services/oauth/state';

function getFacebookIntents(
  metadata: ConsumedOAuthState['metadata'],
): FacebookAuthIntent[] {
  const intents = metadata?.facebookIntents;

  if (!Array.isArray(intents)) {
    return ['posts'];
  }

  const validIntents = new Set(FACEBOOK_AUTH_INTENTS);

  const selected = intents.filter(
    (intent): intent is FacebookAuthIntent =>
      typeof intent === 'string' &&
      validIntents.has(intent as FacebookAuthIntent),
  );

  return selected.length > 0 ? selected : ['posts'];
}

/**
 * Handles the Facebook OAuth callback using an already validated,
 * atomically consumed OAuth state.
 *
 * The callback route is responsible for consuming the state exactly once.
 */
export async function handleFacebookCallback(
  code: string,
  consumedState: ConsumedOAuthState,
) {
  const userId = consumedState.userId;

  try {
    if (!userId) {
      throw new Error('Validated OAuth state does not contain an account ID.');
    }

    if (consumedState.platform !== 'Facebook') {
      throw new Error('OAuth state platform does not match Facebook.');
    }

    const selectedIntents = getFacebookIntents(consumedState.metadata);

    // 1. Exchange the authorization code for a short-lived user access token.
    const shortLivedTokenResponse =
      await exchangeCodeForShortLivedToken(code);

    // 2. Exchange the short-lived token for a long-lived token.
    const longLivedTokenResponse = await exchangeForLongLivedToken(
      shortLivedTokenResponse.access_token,
    );

    const longLivedUserToken = longLivedTokenResponse.access_token;

    // 3. Fetch the user's Facebook Pages.
    const pagesResponse = await getUserPages(longLivedUserToken);

    if (!pagesResponse.data || pagesResponse.data.length === 0) {
      return {
        success: false,
        error: 'No Facebook pages found for this user.',
      };
    }

    // 4. Store Page details and encrypted Page access tokens.
    for (const page of pagesResponse.data) {
      const encryptedToken = await encrypt(page.access_token);

      await dataStore.accounts.upsertByOwnerPlatformId({
        owner: userId,
        platform: 'Facebook',
        platformId: page.id,
        data: {
          name: page.name,
          username: page.name,
          encryptedToken,
          category: page.category,
          status: 'Active',
          updatedAt: new Date(),
          lastSyncedAt: null,
          metadata: {
            tasks: page.tasks ?? [],
            category: page.category ?? null,
            categoryList: page.category_list ?? [],
            authIntents: selectedIntents,
          },
        },
      });

      // 5. Subscribe the app to Page webhooks.
      try {
        const subscribedFields = [
          'feed',
          ...(selectedIntents.includes('messages') ? ['messages'] : []),
        ];

        await subscribeAppToPageWebhooks(
          page.id,
          page.access_token,
          subscribedFields,
        );
      } catch (subscriptionError: unknown) {
        const errorMessage =
          subscriptionError instanceof Error
            ? subscriptionError.message
            : 'Failed to subscribe app to Facebook page webhooks.';

        await logError({
          process: 'subscribeAppToPageWebhooks',
          location: 'Facebook Callback Handler',
          errorMessage,
          user: userId,
          context: {
            pageId: page.id,
            pageName: page.name,
            selectedIntents,
          },
        });
      }
    }

    return {
      success: true,
      message: `${pagesResponse.data.length} Facebook page(s) connected successfully.`,
    };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : 'An unknown error occurred during the Facebook callback.';

    console.error('Error in Facebook callback handler:', error);

    await logError({
      process: 'handleFacebookCallback',
      location: 'Facebook Callback Handler',
      errorMessage,
      user: userId,
      context: {
        step: 'Facebook OAuth Callback Processing',
        platform: 'Facebook',
      },
    });

    return {
      success: false,
      error: errorMessage,
    };
  }
}
