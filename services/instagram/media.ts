/**
 * @fileoverview Provides server-side functionality for retrieving Instagram
 * media metadata associated with locally stored posts.
 *
 * Handles post validation, connected account authentication,
 * media information retrieval, and error logging.
 * 
 * @module services/instagram/media
 */

'use server';

import { dataStore } from '@/services/repositories';
import { decrypt } from '@neup/core/helpers/crypto';
import { logError } from '@/services/error-logging';
import { instagramRequest } from '@/services/instagram/comments/shared';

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
 * Represents media metadata returned by the Instagram Graph API.
 *
 * @property id - The unique identifier of the Instagram media object.
 * @property media_type - The type of media returned by Instagram.
 * @property media_product_type - The Instagram product category associated
 * with the media, such as feed, reels, or stories.
 * @property permalink - The permanent URL associated with the media object.
 */
type InstagramMediaResponse = {
  id?: string;
  media_type?: string;
  media_product_type?: string;
  permalink?: string;
};

/**
 * Represents the result of retrieving Instagram post media metadata.
 *
 * @property success - Whether media retrieval completed successfully.
 * @property mediaId - The platform-specific identifier of the media object.
 * @property mediaType - The type of Instagram media.
 * @property mediaProductType - The Instagram product category of the media.
 * @property permalink - The permanent URL of the Instagram media.
 * @property error - Optional error message describing a retrieval failure.
 */
export type InstagramPostMediaResult = {
  success: boolean;
  mediaId?: string;
  mediaType?: string;
  mediaProductType?: string;
  permalink?: string;
  error?: string;
};

/**
 * Retrieves Instagram media metadata for a specified local post.
 *
 * Validates the post and its connected account, decrypts the Instagram
 * access token, and requests the media identifier, media type,
 * media product type, and permalink from the Instagram Graph API.
 *
 * @param postId - The unique identifier of the local post record.
 * @returns A promise resolving to the operation status, Instagram
 * media metadata, or an error message.
 *
 * @remarks
 * Falls back to the locally stored platform post identifier when the
 * API response does not include a media identifier.
 */
export async function getInstagramPostMediaAction(
  postId: string
): Promise<InstagramPostMediaResult> {
  try {
    const post = await dataStore.posts.getById(postId);
    if (!post?.platformPostId || !isInstagramPlatform(post.platform)) {
      return { success: false, error: 'Post not found or not an Instagram post.' };
    }

    const account = post.accountId
      ? await dataStore.accounts.getById(post.accountId)
      : null;

    if (!account?.encryptedToken || !account.platformId) {
      return { success: false, error: 'Instagram account credentials were not found.' };
    }

    const accessToken = await decrypt(account.encryptedToken);
    if (!accessToken) {
      return { success: false, error: 'No valid Instagram access token found.' };
    }

    const media = await instagramRequest<InstagramMediaResponse>(`/${post.platformPostId}`, {
      accessToken,
      query: {
        fields: 'id,media_type,media_product_type,permalink',
      },
    });

    return {
      success: true,
      mediaId: media.id ?? post.platformPostId,
      mediaType: media.media_type,
      mediaProductType: media.media_product_type,
      permalink: media.permalink,
    };
  } catch (error) {
    const err = error as Error;
    await logError({
      process: 'Get Instagram Post Media',
      location: 'getInstagramPostMediaAction',
      errorMessage: err.message,
      context: { postId, stack: err.stack },
    });

    return { success: false, error: err.message };
  }
}
