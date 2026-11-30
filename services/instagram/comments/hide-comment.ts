/**
 * @fileoverview Provides Instagram comment moderation functionality,
 * including hiding and unhiding comments through the Instagram Graph API.
 * 
 * @module services/instagram/comments/hide-comment
 */

import { instagramRequest, type InstagramSuccessResponse } from './shared';

/**
 * Updates the visibility status of a specified Instagram comment.
 *
 * @param commentId - The unique identifier of the Instagram comment.
 * @param accessToken - The Instagram access token used for authentication.
 * @param hidden - Whether the comment should be hidden or unhidden.
 * @returns A promise resolving to the API response indicating whether
 * the visibility status was successfully updated.
 * @throws {Error} If the API request fails.
 */
export async function setInstagramCommentHidden(
  commentId: string,
  accessToken: string,
  hidden: boolean
): Promise<InstagramSuccessResponse> {
  return instagramRequest<InstagramSuccessResponse>(`/${commentId}`, {
    method: 'POST',
    accessToken,
    query: {
      hide: hidden,
    },
  });
}

/**
 * Hides a specified Instagram comment without deleting it.
 *
 * @param commentId - The unique identifier of the Instagram comment.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the API response indicating whether
 * the comment was successfully hidden.
 * @throws {Error} If the API request fails.
 * @see setInstagramCommentHidden
 */
export async function hideInstagramComment(
  commentId: string,
  accessToken: string
): Promise<InstagramSuccessResponse> {
  return setInstagramCommentHidden(commentId, accessToken, true);
}

/**
 * Restores the visibility of a previously hidden Instagram comment.
 *
 * @param commentId - The unique identifier of the Instagram comment.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the API response indicating whether
 * the comment was successfully unhidden.
 * @throws {Error} If the API request fails.
 * @see setInstagramCommentHidden
 */
export async function unhideInstagramComment(
  commentId: string,
  accessToken: string
): Promise<InstagramSuccessResponse> {
  return setInstagramCommentHidden(commentId, accessToken, false);
}
