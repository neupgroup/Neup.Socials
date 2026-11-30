/**
 * @fileoverview LinkedIn OAuth authorization services.
 *
 * Generates authorization URLs for connecting LinkedIn member accounts
 * using OpenID Connect and member publishing permissions.
 * 
 * @module services/linkedin/auth
 */

'use server';

import { generateRandomState } from '@neup/core/helpers/crypto';
import { logError } from '@/services/error-logging';

/** Base URL for the LinkedIn OAuth authorization endpoint. */
const LINKEDIN_OAUTH_BASE_URL = 'https://www.linkedin.com/oauth/v2/authorization';

/**
 * Generates a LinkedIn OAuth authorization URL for the specified user.
 *
 * Creates a user-associated OAuth state, validates the configured client ID,
 * and constructs the authorization URL with the required redirect URI and
 * permission scopes.
 *
 * Requested scopes:
 * - `openid`: Enables OpenID Connect authentication.
 * - `profile`: Grants access to basic member profile information.
 * - `w_member_social`: Grants permission to publish on behalf of the member.
 *
 * Errors encountered during URL generation are logged and rethrown.
 *
 * @param userId - Internal ID of the user initiating the account connection.
 * @returns A promise resolving to the complete LinkedIn OAuth authorization URL.
 * @throws {Error} When the client ID is missing or authorization URL generation fails.
 */
export async function getLinkedInAuthUrl(userId: string): Promise<string> {
  try {
    const state = await generateRandomState(userId);

    if (!process.env.SOCIALS_LINKEDIN_CLIENT_ID) {
      throw new Error('LinkedIn Client ID environment variable is not set.');
    }

    // Scopes for OIDC login and posting on behalf of the user.
    const scope = 'openid profile w_member_social';

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: process.env.SOCIALS_LINKEDIN_CLIENT_ID!,
      redirect_uri: 'https://khanalcwani.com/bridge/callback.v1/auth.linkedin',
      state: encodeURIComponent(state),
      scope,
    });

    return `${LINKEDIN_OAUTH_BASE_URL}?${params.toString()}`;
  } catch (error: any) {
    await logError({
      process: 'Generate LinkedIn Auth URL',
      location: 'getLinkedInAuthUrl',
      user: userId,
      errorMessage: error.message,
      context: error,
    });
    throw error;
  }
}
