/**
 * @fileoverview Provides functionality for deleting Instagram comments
 * through the Instagram Graph API.
 * 
 * @module services/instagram/comments/delete-comment
 */

import { instagramRequest, type InstagramSuccessResponse } from './shared';

/**
 * Deletes an Instagram comment using its unique identifier.
 *
 * Sends a DELETE request to the Instagram Graph API for the specified comment.
 *
 * @param commentId - The unique identifier of the Instagram comment.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the API response indicating whether
 * the deletion was successful.
 * @throws {Error} If the API request fails.
 */
export async function deleteInstagramComment(
  commentId: string,
  accessToken: string
): Promise<InstagramSuccessResponse> {
  return instagramRequest<InstagramSuccessResponse>(`/${commentId}`, {
    method: 'DELETE',
    accessToken,
  });
}
