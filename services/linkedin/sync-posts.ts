/**
 * @fileoverview LinkedIn post synchronization services.
 *
 * Retrieves posts from connected LinkedIn member accounts, identifies
 * previously synchronized posts, persists new posts through the repository
 * layer, and records synchronization results.
 * 
 * @module services/linkedin/sync-posts
 */

'use server';

import { dataStore } from '@/services/repositories';
import { decrypt } from '@neup/core/helpers/crypto';
import { getLinkedInPosts } from '@/services/linkedin/api';
import { logError } from '@/services/error-logging';

/**
 * Represents the result of a LinkedIn post synchronization operation.
 *
 * @property success - Whether the synchronization completed successfully.
 * @property postsSynced - Number of newly synchronized posts reported by the operation.
 * @property error - Optional error message describing a synchronization failure.
 */
type SyncResult = {
  success: boolean;
  postsSynced: number;
  error?: string;
};

/**
 * Synchronizes posts from a connected LinkedIn member account.
 *
 * Retrieves and validates the connected account, decrypts its stored access
 * token, constructs the member's author URN, and fetches posts from LinkedIn.
 *
 * Previously synchronized posts are identified using their platform post IDs.
 * Only new posts are persisted through the repository layer, preventing
 * reinsertion of posts already identified in the local data store.
 *
 * Successfully processed LinkedIn accounts have their synchronization and
 * update timestamps refreshed, including accounts with no available posts.
 * Synchronization results are recorded in the synchronization log repository.
 *
 * Non-LinkedIn accounts are skipped and return a successful result with
 * zero synchronized posts.
 *
 * Errors encountered during synchronization are recorded in the synchronization
 * and centralized error logs before returning a failure result.
 *
 * @param accountId - Internal ID of the connected account to synchronize.
 * @returns A promise resolving to the synchronization status, number of newly
 * synchronized posts, and an optional error message.
 */
export async function syncLinkedInPostsAction(accountId: string): Promise<SyncResult> {
  try {
    const account = await dataStore.accounts.getById(accountId);
    if (!account) {
      throw new Error('Account not found.');
    }

    if (account.platform !== 'LinkedIn') {
      return { success: true, postsSynced: 0 }; // Not a LinkedIn account.
    }
    if (!account.encryptedToken || !account.platformId) {
      throw new Error('LinkedIn account is missing required credentials.');
    }

    const accessToken = await decrypt(account.encryptedToken);
    const authorUrn = `urn:li:person:${account.platformId}`;

    const feedResponse = await getLinkedInPosts(accessToken, authorUrn);
    const fetchedPosts = feedResponse.elements;

    if (!fetchedPosts || fetchedPosts.length === 0) {
      await dataStore.accounts.update(accountId, {
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      });

      await dataStore.syncLogEntries.create({
        type: 'posts',
        platform: 'linkedin',
        forProfile: accountId,
        moreInfo: {
          status: 'Success',
          postsSynced: 0,
          source: 'syncLinkedInPostsAction',
        },
      });

      return { success: true, postsSynced: 0 };
    }

    const platformPostIds = fetchedPosts.map(p => p.id);
    const existingPosts = await dataStore.posts.findExistingPlatformPostIds(accountId, platformPostIds);
    const existingPostIds = new Set(existingPosts.map((post) => post.platformPostId).filter(Boolean) as string[]);

    const newPosts = fetchedPosts.filter(p => !existingPostIds.has(p.id));

    if (newPosts.length > 0) {
      await dataStore.posts.createMany(
        newPosts.map((post) => ({
          accountId: accountId,
          platform: 'LinkedIn',
          platformPostId: post.id,
          message: post.commentary || '',
          postLink: `https://www.linkedin.com/feed/update/${post.id}/`,
          createdOn: new Date(post.createdAt),
          createdBy: account.owner,
          logs: ['Synced from LinkedIn'],
        }))
      );
    }

    await dataStore.accounts.update(accountId, {
      lastSyncedAt: new Date(),
      updatedAt: new Date(),
    });

    await dataStore.syncLogEntries.create({
      type: 'posts',
      platform: 'linkedin',
      forProfile: accountId,
      moreInfo: {
        status: 'Success',
        postsSynced: newPosts.length,
        fetchedPosts: fetchedPosts.length,
        source: 'syncLinkedInPostsAction',
      },
    });

    return { success: true, postsSynced: newPosts.length };
  } catch (error: any) {
    await dataStore.syncLogEntries.create({
      type: 'info',
      platform: 'linkedin',
      forProfile: accountId,
      moreInfo: {
        status: 'Failed',
        operation: 'posts',
        errorMessage: error.message,
        source: 'syncLinkedInPostsAction',
      },
    });

    await logError({
      process: 'syncLinkedInPostsAction',
      location: 'Sync Posts Action',
      errorMessage: error.message,
      context: { accountId },
    });
    return { success: false, postsSynced: 0, error: error.message };
  }
}
