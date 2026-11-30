/**
 * @fileoverview Server-side actions for Instagram comment retrieval,
 * moderation, public replies, private messaging, and commenting settings.
 *
 * Handles local post resolution, connected account authentication,
 * response normalization, and centralized error logging.
 * 
 * @module services/instagram/comments
 */

'use server';

import { dataStore } from '@/services/repositories';
import { decrypt } from '@neup/core/helpers/crypto';
import { logError } from '@/services/error-logging';
import { getInstagramMediaComments } from '@/services/instagram/comments/get-comments';
import { getInstagramCommentReplies } from '@/services/instagram/comments/get-comment-replies';
import { replyToInstagramComment } from '@/services/instagram/comments/reply-comment';
import { setInstagramCommentHidden } from '@/services/instagram/comments/hide-comment';
import { deleteInstagramComment } from '@/services/instagram/comments/delete-comment';
import { setInstagramMediaCommentsEnabled } from '@/services/instagram/comments/disable-enable-comment';
import { instagramRequest } from '@/services/instagram/comments/shared';
import { sendInstagramPrivateReply } from '@/services/instagram/private-reply';

/**
 * Determines whether a platform identifier represents Instagram.
 *
 * Performs a case-insensitive comparison and safely handles null
 * or undefined platform values.
 *
 * @param platform - The platform identifier to evaluate.
 * @returns Whether the platform represents Instagram.
 */
const isInstagramPlatform = (platform: string | null | undefined) =>
  (platform ?? '').toLowerCase() === 'instagram';

/**
 * Represents a normalized Instagram comment reply used for moderation.
 *
 * @property id - The unique identifier of the reply.
 * @property text - The text content of the reply.
 * @property timestamp - Optional creation timestamp.
 * @property username - The username of the reply author.
 * @property hidden - Whether the reply is hidden.
 * @property likeCount - The number of likes received by the reply.
 */
export type InstagramModerationReply = {
  id: string;
  text: string;
  timestamp?: string;
  username: string;
  hidden: boolean;
  likeCount: number;
};

/**
 * Represents a normalized Instagram comment and its associated replies.
 *
 * @property id - The unique identifier of the comment.
 * @property text - The text content of the comment.
 * @property timestamp - Optional creation timestamp.
 * @property username - The username of the comment author.
 * @property hidden - Whether the comment is hidden.
 * @property likeCount - The number of likes received by the comment.
 * @property replies - Array of normalized replies associated with the comment.
 */
export type InstagramModerationComment = {
  id: string;
  text: string;
  timestamp?: string;
  username: string;
  hidden: boolean;
  likeCount: number;
  replies: InstagramModerationReply[];
};

/**
 * Represents the API response containing an Instagram media item's
 * commenting configuration.
 *
 * @property comment_enabled - Whether commenting is enabled on the media.
 */
type InstagramCommentsEnabledResponse = {
  comment_enabled?: boolean;
};

/**
 * Represents the result of retrieving Instagram post comments.
 *
 * @property success - Whether the retrieval operation completed successfully.
 * @property comments - Optional array of normalized Instagram comments.
 * @property commentsEnabled - Optional current commenting status.
 * @property error - Optional error message describing a failure.
 */
type InstagramCommentsResult = {
  success: boolean;
  comments?: InstagramModerationComment[];
  commentsEnabled?: boolean;
  error?: string;
};

/**
 * Represents the result of retrieving Instagram comment replies.
 *
 * @property success - Whether the retrieval operation completed successfully.
 * @property replies - Optional array of normalized comment replies.
 * @property error - Optional error message describing a failure.
 */
type InstagramRepliesResult = {
  success: boolean;
  replies?: InstagramModerationReply[];
  error?: string;
};

/**
 * Represents the result of an Instagram comment moderation action.
 *
 * @property success - Whether the action completed without throwing an error.
 * @property error - Optional error message describing a failure.
 */
type InstagramActionResult = {
  success: boolean;
  error?: string;
};

/**
 * Represents the result of sending a private reply to an Instagram comment.
 *
 * @property success - Whether the private reply operation completed successfully.
 * @property recipientId - Optional identifier of the message recipient.
 * @property messageId - Optional identifier of the sent message.
 * @property error - Optional error message describing a failure.
 */
type InstagramPrivateReplyResult = {
  success: boolean;
  recipientId?: string;
  messageId?: string;
  error?: string;
};

/**
 * Retrieves the post, connected account, and decrypted access token
 * required for Instagram moderation operations.
 *
 * Validates that the local post belongs to Instagram and that its
 * connected account contains the required platform credentials.
 *
 * @param postId - The unique identifier of the local post record.
 * @returns A promise resolving to the post, connected account,
 * and decrypted Instagram access token.
 * @throws {Error} If the post is invalid, account credentials are missing,
 * token decryption fails, or no valid access token is available.
 */
async function getInstagramPostContext(postId: string) {
  const post = await dataStore.posts.getById(postId);
  if (!post?.platformPostId || !isInstagramPlatform(post.platform)) {
    throw new Error('Post not found or not an Instagram post.');
  }

  const account = post.accountId
    ? await dataStore.accounts.getById(post.accountId)
    : null;

  if (!account?.encryptedToken || !account.platformId) {
    throw new Error('Instagram account credentials were not found.');
  }

  const accessToken = await decrypt(account.encryptedToken);
  if (!accessToken) {
    throw new Error('No valid Instagram access token found.');
  }

  return {
    post,
    account,
    accessToken,
  };
}

/**
 * Converts an Instagram API comment reply into a normalized moderation record.
 *
 * Provides default values for missing text, usernames, visibility status,
 * and like counts.
 *
 * @param reply - The raw Instagram comment reply.
 * @returns The normalized Instagram moderation reply.
 */
function mapInstagramReply(reply: {
  id: string;
  text?: string;
  timestamp?: string;
  username?: string;
  hidden?: boolean;
  like_count?: number;
}): InstagramModerationReply {
  return {
    id: reply.id,
    text: reply.text ?? '',
    timestamp: reply.timestamp,
    username: reply.username?.trim() || 'Instagram User',
    hidden: Boolean(reply.hidden),
    likeCount: reply.like_count ?? 0,
  };
}

/**
 * Converts an Instagram API comment into a normalized moderation record.
 *
 * Normalizes comment properties, supplies fallback values for missing
 * fields, and converts nested replies using mapInstagramReply.
 *
 * @param comment - The raw Instagram comment containing optional nested replies.
 * @returns The normalized Instagram moderation comment.
 * @see mapInstagramReply
 */
function mapInstagramComment(comment: {
  id: string;
  text?: string;
  timestamp?: string;
  username?: string;
  hidden?: boolean;
  like_count?: number;
  replies?: {
    data?: Array<{
      id: string;
      text?: string;
      timestamp?: string;
      username?: string;
      hidden?: boolean;
      like_count?: number;
    }>;
  };
}): InstagramModerationComment {
  return {
    id: comment.id,
    text: comment.text ?? '',
    timestamp: comment.timestamp,
    username: comment.username?.trim() || 'Instagram User',
    hidden: Boolean(comment.hidden),
    likeCount: comment.like_count ?? 0,
    replies: (comment.replies?.data ?? []).map(mapInstagramReply),
  };
}

/**
 * Retrieves comments and commenting settings for a local Instagram post.
 *
 * Requests up to 50 comments with up to 10 nested replies per comment.
 * Normalizes the returned comments and independently retrieves the
 * media item's commenting configuration.
 *
 * @param postId - The unique identifier of the local post record.
 * @returns A promise resolving to the operation status, normalized comments,
 * optional commenting status, or an error message.
 *
 * @remarks
 * Failure to retrieve commenting settings does not cause the entire
 * comment retrieval operation to fail. The commenting status is
 * returned as undefined in that case.
 */
export async function fetchInstagramPostCommentsAction(postId: string): Promise<InstagramCommentsResult> {
  try {
    const { post, accessToken } = await getInstagramPostContext(postId);

    const commentsResponse = await getInstagramMediaComments(post.platformPostId!, accessToken, {
      limit: 50,
      fields:
        'id,text,timestamp,username,hidden,like_count,parent_id,replies.limit(10){id,text,timestamp,username,hidden,like_count,parent_id}',
    });

    let commentsEnabled: boolean | undefined;
    try {
      const settingsResponse = await instagramRequest<InstagramCommentsEnabledResponse>(
        `/${post.platformPostId}`,
        {
          accessToken,
          query: {
            fields: 'comment_enabled',
          },
        }
      );
      commentsEnabled = settingsResponse.comment_enabled;
    } catch {
      commentsEnabled = undefined;
    }

    return {
      success: true,
      comments: (commentsResponse.data ?? []).map(mapInstagramComment),
      commentsEnabled,
    };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: 'Fetch Instagram Post Comments',
      location: 'fetchInstagramPostCommentsAction',
      errorMessage: err.message,
      context: { postId, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}

/**
 * Retrieves replies associated with a specified Instagram comment.
 *
 * Resolves the connected account credentials, requests up to 25 replies,
 * and normalizes the returned reply records.
 *
 * @param postId - The unique identifier of the local post record.
 * @param commentId - The unique identifier of the parent Instagram comment.
 * @returns A promise resolving to the operation status and normalized
 * replies or an error message.
 */
export async function fetchInstagramCommentRepliesAction(
  postId: string,
  commentId: string
): Promise<InstagramRepliesResult> {
  try {
    const { accessToken } = await getInstagramPostContext(postId);
    const response = await getInstagramCommentReplies(commentId, accessToken, {
      limit: 25,
      fields: 'id,text,timestamp,username,hidden,like_count,parent_id',
    });

    return {
      success: true,
      replies: (response.data ?? []).map(mapInstagramReply),
    };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: 'Fetch Instagram Comment Replies',
      location: 'fetchInstagramCommentRepliesAction',
      errorMessage: err.message,
      context: { postId, commentId, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}

/**
 * Publishes a public reply to a specified Instagram comment.
 *
 * Resolves the connected account access token and delegates reply
 * creation to the Instagram comment service.
 *
 * @param postId - The unique identifier of the local post record.
 * @param commentId - The unique identifier of the Instagram comment.
 * @param message - The text content of the public reply.
 * @returns A promise resolving to the operation status or an error message.
 */
export async function replyToInstagramCommentAction(
  postId: string,
  commentId: string,
  message: string
): Promise<InstagramActionResult> {
  try {
    const { accessToken } = await getInstagramPostContext(postId);
    await replyToInstagramComment(commentId, accessToken, message);
    return { success: true };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: 'Reply To Instagram Comment',
      location: 'replyToInstagramCommentAction',
      errorMessage: err.message,
      context: { postId, commentId, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}

/**
 * Sends a private message in response to an Instagram comment.
 *
 * Uses the connected Instagram account identifier and decrypted access
 * token to send a private reply through the Instagram messaging service.
 *
 * @param postId - The unique identifier of the local post record.
 * @param commentId - The unique identifier of the Instagram comment.
 * @param message - The text content of the private reply.
 * @returns A promise resolving to the operation status, recipient identifier,
 * message identifier, or an error message.
 */
export async function sendInstagramCommentMessageAction(
  postId: string,
  commentId: string,
  message: string
): Promise<InstagramPrivateReplyResult> {
  try {
    const { account, accessToken } = await getInstagramPostContext(postId);
    const result = await sendInstagramPrivateReply(account.platformId!, accessToken, commentId, message);

    return {
      success: true,
      recipientId: result.recipientId,
      messageId: result.messageId,
    };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: 'Send Instagram Private Reply',
      location: 'sendInstagramCommentMessageAction',
      errorMessage: err.message,
      context: { postId, commentId, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}

/**
 * Updates the visibility of a specified Instagram comment.
 *
 * Supports hiding and unhiding comments using the credentials
 * associated with the local Instagram post.
 *
 * @param postId - The unique identifier of the local post record.
 * @param commentId - The unique identifier of the Instagram comment.
 * @param hidden - Whether the comment should be hidden.
 * @returns A promise resolving to the operation status or an error message.
 */
export async function setInstagramCommentHiddenAction(
  postId: string,
  commentId: string,
  hidden: boolean
): Promise<InstagramActionResult> {
  try {
    const { accessToken } = await getInstagramPostContext(postId);
    await setInstagramCommentHidden(commentId, accessToken, hidden);
    return { success: true };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: hidden ? 'Hide Instagram Comment' : 'Unhide Instagram Comment',
      location: 'setInstagramCommentHiddenAction',
      errorMessage: err.message,
      context: { postId, commentId, hidden, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}

/**
 * Deletes a specified Instagram comment through the connected account.
 *
 * @param postId - The unique identifier of the local post record.
 * @param commentId - The unique identifier of the Instagram comment to delete.
 * @returns A promise resolving to the operation status or an error message.
 */
export async function deleteInstagramCommentAction(
  postId: string,
  commentId: string
): Promise<InstagramActionResult> {
  try {
    const { accessToken } = await getInstagramPostContext(postId);
    await deleteInstagramComment(commentId, accessToken);
    return { success: true };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: 'Delete Instagram Comment',
      location: 'deleteInstagramCommentAction',
      errorMessage: err.message,
      context: { postId, commentId, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}

/**
 * Enables or disables commenting on an Instagram media item.
 *
 * Resolves the platform media identifier and connected account credentials
 * from the local post before updating its commenting configuration.
 *
 * @param postId - The unique identifier of the local post record.
 * @param enabled - Whether commenting should be enabled.
 * @returns A promise resolving to the operation status or an error message.
 */
export async function setInstagramCommentsEnabledAction(
  postId: string,
  enabled: boolean
): Promise<InstagramActionResult> {
  try {
    const { post, accessToken } = await getInstagramPostContext(postId);
    await setInstagramMediaCommentsEnabled(post.platformPostId!, accessToken, enabled);
    return { success: true };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: enabled ? 'Enable Instagram Comments' : 'Disable Instagram Comments',
      location: 'setInstagramCommentsEnabledAction',
      errorMessage: err.message,
      context: { postId, enabled, stack: err.stack },
    });
    return { success: false, error: err.message };
  }
}
