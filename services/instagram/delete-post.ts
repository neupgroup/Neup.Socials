/**
 * @fileoverview Provides server-side utilities for checking Instagram media
 * availability and deleting published Instagram posts.
 *
 * Resolves locally stored posts and connected account credentials before
 * performing authenticated operations through the Instagram Graph API.
 * 
 * @module services/instagram/delete-post
 */

'use server';

import { dataStore } from '@/services/repositories';
import { decrypt } from '@neup/core/helpers/crypto';
import { instagramRequest } from '@/services/instagram/comments/shared';

/**
 * Represents the Instagram API response for a media deletion request.
 *
 * @property success - Whether Instagram confirmed the deletion.
 */
type InstagramDeleteResponse = {
  success: boolean;
};

/**
 * Represents the result of an Instagram post deletion operation.
 *
 * @property success - Whether the deletion completed successfully.
 * @property mediaId - Optional platform-specific identifier of the Instagram media.
 * @property error - Optional error message describing a deletion failure.
 */
export type DeleteInstagramPostResult = {
  success: boolean;
  mediaId?: string;
  error?: string;
};

/**
 * Represents the availability status of an Instagram post.
 *
 * @property exists - Whether the Instagram media was confirmed to exist.
 * @property mediaId - Optional platform-specific identifier of the Instagram media.
 * @property error - Optional error message describing an availability check failure.
 */
export type InstagramPostAvailability = {
  exists: boolean;
  mediaId?: string;
  error?: string;
};

/**
 * Checks whether the local Instagram post still exists on Instagram.
 *
 * Validates the local post and connected account, decrypts the account
 * access token, and requests the corresponding media object from Instagram.
 *
 * @param postId - The unique identifier of the local post record.
 * @returns A promise resolving to the media availability status,
 * optional Instagram media identifier, and error information.
 *
 * @remarks
 * Missing local records, unavailable account credentials, and failed API
 * requests return an exists value of false. This does not necessarily
 * indicate that the media has been deleted from Instagram.
 */
export async function checkInstagramPostExists(postId: string): Promise<InstagramPostAvailability> {
  try {
    const post = await dataStore.posts.getById(postId);
    if (!post?.platformPostId || post.platform?.toLowerCase() !== 'instagram' || !post.accountId) {
      return { exists: false, error: 'Instagram post not found locally.' };
    }

    const account = await dataStore.accounts.getById(post.accountId);
    if (!account?.encryptedToken) {
      return { exists: false, mediaId: post.platformPostId, error: 'Instagram account credentials were not found.' };
    }

    const accessToken = await decrypt(account.encryptedToken);
    const media = await instagramRequest<{ id?: string }>(`/${post.platformPostId}?fields=id,media_type,permalink,timestamp`, {
      accessToken,
    });

    return { exists: Boolean(media.id), mediaId: post.platformPostId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Instagram post could not be checked.';
    console.warn('[Instagram Publishing] Media availability check failed', { postId, errorMessage: message });
    return { exists: false, error: message };
  }
}

/**
 * Deletes an Instagram media object using the token belonging to its connected account.
 * The local Post record is intentionally preserved until the caller confirms cleanup.
 *
 * Validates the local post, resolves its connected account, decrypts the
 * access token, and sends an authenticated DELETE request to Instagram.
 *
 * @param postId - The unique identifier of the local post record.
 * @returns A promise resolving to the deletion status, optional
 * Instagram media identifier, or an error message.
 *
 * @remarks
 * The operation is considered successful only when Instagram explicitly
 * confirms deletion through its success response.
 */
export async function deleteInstagramPost(postId: string): Promise<DeleteInstagramPostResult> {
  try {
    const post = await dataStore.posts.getById(postId);

    if (!post?.platformPostId || post.platform?.toLowerCase() !== 'instagram') {
      return { success: false, error: 'Instagram post not found.' };
    }

    if (!post.accountId) {
      return { success: false, error: 'The Instagram post has no connected account.' };
    }

    const account = await dataStore.accounts.getById(post.accountId);
    if (!account?.encryptedToken) {
      return { success: false, error: 'Instagram account credentials were not found.' };
    }

    const accessToken = await decrypt(account.encryptedToken);
    if (!accessToken) {
      return { success: false, error: 'No valid Instagram access token found.' };
    }

    console.info('[Instagram Publishing] Deleting media', {
      postId,
      mediaId: post.platformPostId,
      accountId: post.accountId,
    });

    const response = await instagramRequest<InstagramDeleteResponse>(`/${post.platformPostId}`, {
      method: 'DELETE',
      accessToken,
    });

    if (!response.success) {
      return { success: false, mediaId: post.platformPostId, error: 'Instagram did not confirm deletion.' };
    }

    console.info('[Instagram Publishing] Media deleted', {
      postId,
      mediaId: post.platformPostId,
    });

    return { success: true, mediaId: post.platformPostId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete Instagram post.';
    console.error('[Instagram Publishing] Media deletion failed', {
      postId,
      errorMessage: message,
    });
    return { success: false, error: message };
  }
}
