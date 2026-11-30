/**
 * @fileoverview Provides functionality for retrieving replies associated
 * with Instagram comments through the Instagram Graph API.
 * 
 * @module services/instagram/comments/get-comment-replies
 */

import {
  instagramRequest,
  type InstagramCommentRepliesResponse,
  type InstagramComment,
} from './shared';

/**
 * Default comma-separated fields requested when retrieving comment replies.
 *
 * Includes identifiers, text, timestamps, usernames, visibility status,
 * like counts, and parent comment identifiers.
 */
const DEFAULT_REPLY_FIELDS = 'id,text,timestamp,username,hidden,like_count,parent_id';

/**
 * Represents the nested Instagram Graph API response for comment replies.
 *
 * @property replies - Optional collection of replies and pagination metadata.
 * @property replies.data - Array of Instagram comment replies.
 * @property replies.paging - Pagination information for additional replies.
 */
type InstagramCommentRepliesNodeResponse = {
  replies?: {
    data?: InstagramComment[];
    paging?: InstagramCommentRepliesResponse['paging'];
  };
};

/**
 * Retrieves replies associated with a specified Instagram comment.
 *
 * Uses Graph API field expansion to request nested comment replies and
 * normalizes the response into a consistent data and pagination structure.
 *
 * @param commentId - The unique identifier of the parent Instagram comment.
 * @param accessToken - The Instagram access token used for authentication.
 * @param options - Optional configuration for retrieving replies.
 * @param options.fields - Comma-separated fields to retrieve for each reply.
 * Defaults to DEFAULT_REPLY_FIELDS.
 * @param options.limit - Maximum number of replies to request.
 * Defaults to 25 and is constrained to a minimum of 1.
 * @returns A promise resolving to the comment replies and optional
 * pagination information. Returns an empty data array if replies are absent.
 * @throws {Error} If the API request fails.
 */
export async function getInstagramCommentReplies(
  commentId: string,
  accessToken: string,
  options?: {
    fields?: string;
    limit?: number;
  }
): Promise<InstagramCommentRepliesResponse> {
  const limit = Math.max(options?.limit ?? 25, 1);
  const fields = `replies.limit(${limit}){${options?.fields ?? DEFAULT_REPLY_FIELDS}}`;

  const response = await instagramRequest<InstagramCommentRepliesNodeResponse>(`/${commentId}`, {
    accessToken,
    query: {
      fields,
    },
  });

  return {
    data: response.replies?.data ?? [],
    paging: response.replies?.paging,
  };
}
