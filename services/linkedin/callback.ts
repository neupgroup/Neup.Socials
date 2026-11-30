/**
 * @fileoverview LinkedIn OAuth callback processing services.
 *
 * Handles OAuth state validation, authorization code exchange, member
 * profile retrieval, access token encryption, and connected account persistence.
 * 
 * @module services/linkedin/callback
 */

'use server';

import { exchangeCodeForToken, getUserProfile } from '@/services/linkedin/api';
import { validateState, encrypt } from '@neup/core/helpers/crypto';
import { dataStore } from '@/services/repositories';
import { logError } from '@/services/error-logging';

/**
 * Processes the OAuth callback received from LinkedIn after authorization.
 *
 * Validates the OAuth state and resolves the initiating user's identity,
 * exchanges the authorization code for an access token, and retrieves
 * the authenticated LinkedIn member's profile.
 *
 * The access token is encrypted before persistence. The connected account
 * is created or updated using the internal owner ID, platform name, and
 * LinkedIn member identifier. The account is marked as active and its
 * last synchronization timestamp is reset.
 *
 * Processing errors are logged and returned as unsuccessful results.
 *
 * @param code - Authorization code provided by LinkedIn.
 * @param state - OAuth state parameter used for validation and user identification.
 * @returns A promise resolving to a success result with a confirmation message
 * or a failure result containing an error message.
 */
export async function handleLinkedInCallback(code: string, state: string) {
  let userId = 'anonymous';
  try {
    const validationResult = await validateState(state);
    userId = validationResult.userId;
    if (!userId) {
      throw new Error('State validation failed: No user ID present.');
    }

    const tokenResponse = await exchangeCodeForToken(code);
    const accessToken = tokenResponse.access_token;

    const userProfile = await getUserProfile(accessToken);
    const fullName = userProfile.name;

    const encryptedToken = await encrypt(accessToken);

    await dataStore.accounts.upsertByOwnerPlatformId({
      owner: userId,
      platform: 'LinkedIn',
      platformId: userProfile.sub,
      data: {
        name: fullName,
        username: fullName,
        encryptedToken,
        status: 'Active',
        updatedAt: new Date(),
        lastSyncedAt: null,
      },
    });

    return { success: true, message: `LinkedIn account for ${fullName} connected successfully.` };
  } catch (error: any) {
    console.error('Error in LinkedIn callback handler:', error);

    await logError({
        process: 'handleLinkedInCallback',
        location: 'LinkedIn Callback Handler',
        errorMessage: error.message,
        user: userId,
        context: {
            step: 'LinkedIn OAuth Callback Processing',
            state,
        },
    });

    return { success: false, error: error.message || 'An unknown error occurred during the LinkedIn callback.' };
  }
}
