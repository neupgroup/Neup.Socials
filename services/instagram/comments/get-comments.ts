/**
 * @fileoverview Provides functionality for retrieving comments associated
 * with Instagram media, including field selection and cursor-based pagination.
 * 
 * @module services/instagram/comments/get-comments
 */

import { instagramRequest, type InstagramCommentsResponse } from './shared';

/**
 * Default comma-separated fields requested when retrieving media comments.
 *
 * Includes identifiers, text, timestamps, usernames, visibility status,
 * like counts, and parent comment identifiers.
 */
const DEFAULT_COMMENT_FIELDS = 'id,text,timestamp,username,hidden,like_count,parent_id';

/**
 * Retrieves comments associated with a specified Instagram media item.
 *
 * Supports customizable response fields, result limits, and cursor-based
 * pagination through the Instagram Graph API.
 *
 * @param mediaId - The unique identifier of the Instagram media item.
 * @param accessToken - The Instagram access token used for authentication.
 * @param options - Optional configuration for retrieving comments.
 * @param options.fields - Comma-separated fields to retrieve for each comment.
 * Defaults to DEFAULT_COMMENT_FIELDS.
 * @param options.limit - Maximum number of comments to request.
 * Defaults to 25 and is constrained between 1 and 50.
 * @param options.after - Pagination cursor used to retrieve the next
 * set of comments.
 * @returns A promise resolving to an array of Instagram comments
 * and optional pagination information.
 * @throws {Error} If the API request fails.
 */
export async function getInstagramMediaComments(
  mediaId: string,
  accessToken: string,
  options?: {
    fields?: string;
    limit?: number;
    after?: string;
  }
): Promise<InstagramCommentsResponse> {
  const limit = Math.min(Math.max(options?.limit ?? 25, 1), 50);

  return instagramRequest<InstagramCommentsResponse>(`/${mediaId}/comments`, {
    accessToken,
    query: {
      fields: options?.fields ?? DEFAULT_COMMENT_FIELDS,
      limit,
      after: options?.after,
    },
  });
}
