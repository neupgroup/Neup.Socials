/**
 * @fileoverview Provides functionality for enabling and disabling comments
 * on Instagram media through the Instagram Graph API.
 * 
 * @module services/instagram/comments/disable-enable-comment
 */

import { instagramRequest, type InstagramSuccessResponse } from './shared';

/**
 * Updates the commenting status of an Instagram media item.
 *
 * @param mediaId - The unique identifier of the Instagram media item.
 * @param accessToken - The Instagram access token used for authentication.
 * @param enabled - Whether commenting should be enabled or disabled.
 * @returns A promise resolving to the API response indicating whether
 * the commenting status was successfully updated.
 * @throws {Error} If the API request fails.
 */
export async function setInstagramMediaCommentsEnabled(
  mediaId: string,
  accessToken: string,
  enabled: boolean
): Promise<InstagramSuccessResponse> {
  return instagramRequest<InstagramSuccessResponse>(`/${mediaId}`, {
    method: 'POST',
    accessToken,
    body: {
      comment_enabled: enabled,
    },
  });
}

/**
 * Disables commenting on a specified Instagram media item.
 *
 * @param mediaId - The unique identifier of the Instagram media item.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the API response indicating whether
 * commenting was successfully disabled.
 * @throws {Error} If the API request fails.
 * @see setInstagramMediaCommentsEnabled
 */
export async function disableInstagramMediaComments(
  mediaId: string,
  accessToken: string
): Promise<InstagramSuccessResponse> {
  return setInstagramMediaCommentsEnabled(mediaId, accessToken, false);
}

/**
 * Enables commenting on a specified Instagram media item.
 *
 * @param mediaId - The unique identifier of the Instagram media item.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the API response indicating whether
 * commenting was successfully enabled.
 * @throws {Error} If the API request fails.
 * @see setInstagramMediaCommentsEnabled
 */
export async function enableInstagramMediaComments(
  mediaId: string,
  accessToken: string
): Promise<InstagramSuccessResponse> {
  return setInstagramMediaCommentsEnabled(mediaId, accessToken, true);
}
