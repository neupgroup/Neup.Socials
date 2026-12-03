
/**
 * @fileoverview Handles the OAuth callback from Instagram business login.
 *
 * @module services/instagram/callback
 */
'use server';

import {
  exchangeCodeForToken,
  exchangeForLongLivedToken,
  getUserProfile,
} from '../../services/instagram/api';
import { encrypt } from '@neup/core/helpers/crypto';
import { dataStore } from '@/services/repositories';
import { logError } from '@/services/error-logging';
import type { ConsumedOAuthState } from '@/services/oauth/state';
import data from '@base/data.json';

/**
 * Handles the Instagram OAuth callback using previously consumed,
 * database-backed OAuth state.
 *
 * @param code - The authorization code provided by Instagram.
 * @param consumedState - The validated OAuth state record.
 */
export async function handleInstagramCallback(
  code: string,
  consumedState: ConsumedOAuthState,
) {
  const userId = consumedState.userId;

  try {
    if (consumedState.platform !== 'Instagram') {
      throw new Error('Invalid OAuth platform for Instagram callback.');
    }

    if (!userId) {
      throw new Error('Authenticated account ID could not be resolved.');
    }

    const redirectUri = data.instagram.redirect_uri;

    // 1. Exchange the authorization code for a short-lived access token.
    const shortLivedTokenResponse = await exchangeCodeForToken(
      code,
      redirectUri,
    );

    // 2. Exchange the short-lived token for a long-lived token.
    const longLivedTokenResponse = await exchangeForLongLivedToken(
      shortLivedTokenResponse.access_token,
    );

    const longLivedToken = longLivedTokenResponse.access_token;

    // 3. Fetch the Instagram professional-account profile.
    const userProfile = await getUserProfile(longLivedToken);

    // 4. Encrypt the token and save the connected account.
    const encryptedToken = await encrypt(longLivedToken);

    await dataStore.accounts.upsertByOwnerPlatformId({
      owner: userId,
      platform: 'Instagram',
      platformId: userProfile.user_id,
      data: {
        name: userProfile.username,
        username: userProfile.username,
        encryptedToken,
        status: 'Active',
        updatedAt: new Date(),
        lastSyncedAt: null,
        metadata: {
          permissions: shortLivedTokenResponse.permissions ?? null,
          tokenType: longLivedTokenResponse.token_type,
          expiresIn: longLivedTokenResponse.expires_in,
          loginFlow: 'instagram_business_login',
        },
      },
    });

    return {
      success: true,
      message: `Instagram account @${userProfile.username} connected successfully.`,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : 'An unknown error occurred during the Instagram callback.';

    console.error('Error in Instagram callback handler:', errorMessage);

    await logError({
      process: 'handleInstagramCallback',
      location: 'Instagram Callback Handler',
      errorMessage,
      user: userId,
      context: {
        step: 'Instagram OAuth Callback Processing',
        platform: 'Instagram',
      },
    });

    return {
      success: false,
      error: errorMessage,
    };
  }
}
