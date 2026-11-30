/**
 * @fileoverview Provides functionality for publishing replies to Instagram
 * comments through the Instagram Graph API.
 * 
 * @module services/instagram/comments/reply-comment
 */

import { instagramRequest, type InstagramReplyCommentResponse } from './shared';

/**
 * Publishes a reply to a specified Instagram comment.
 *
 * Trims leading and trailing whitespace from the reply message and
 * validates that the resulting message is not empty before submission.
 *
 * @param commentId - The unique identifier of the Instagram comment
 * being replied to.
 * @param accessToken - The Instagram access token used for authentication.
 * @param message - The text content of the reply.
 * @returns A promise resolving to the API response containing the
 * unique identifier of the newly created reply.
 * @throws {Error} If the reply message is empty after trimming
 * or the API request fails.
 */
export async function replyToInstagramComment(
  commentId: string,
  accessToken: string,
  message: string
): Promise<InstagramReplyCommentResponse> {
  const trimmedMessage = message.trim();

  if (!trimmedMessage) {
    throw new Error('Instagram comment reply message is required.');
  }

  return instagramRequest<InstagramReplyCommentResponse>(`/${commentId}/replies`, {
    method: 'POST',
    accessToken,
    body: {
      message: trimmedMessage,
    },
  });
}
