/**
 * @module services/inbox/instagram
 *
 * @fileoverview Provides the primary entry point for incoming Instagram webhook events.
 *
 * Handles Instagram media comments and delegates Live comment and messaging
 * events to their respective processing services.
 */

import { prisma } from '@neup/core/database/prisma';
import { logError } from '@/services/error-logging';
import { processInstagramLiveCommentsWebhook } from '@/services/inbox/instagram-live-comments';
import { receiveInstagramMessages } from '@/services/instagram/receive-messages';

/**
 * Represents an Instagram media comment event containing commenter information,
 * media references, comment identifiers, parent references, and comment content.
 */
type InstagramCommentPayload = {
  from?: {
    id?: string;
    username?: string;
  };
  media?: {
    id?: string;
    media_product_type?: string;
  };
  id?: string;
  parent_id?: string;
  text?: string;
};

/**
 * Represents an Instagram webhook change containing a media comment event.
 */
type InstagramCommentChange = {
  field?: string;
  value?: InstagramCommentPayload;
};

/**
 * Extracts Instagram media comment changes from an incoming webhook payload.
 *
 * Supports complete Meta webhook envelopes and individual field/value payloads.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns An array of changes matching the 'comments' field.
 */
function getCommentChanges(payload: any): InstagramCommentChange[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  // Supports both full Meta webhook envelopes and a direct single change payload.
  if (payload.field === 'comments' && payload.value) {
    return [payload as InstagramCommentChange];
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  return entries.flatMap((entry: any) => {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    return changes.filter((change: InstagramCommentChange) => change?.field === 'comments');
  });
}

/**
 * Persists an Instagram media comment in the database.
 *
 * Normalizes comment identifiers, parent comment references, media information,
 * commenter details, and comment content.
 *
 * Inserts a new comment or updates an existing record using the platform
 * comment ID as the conflict key. Preserves the original payload as JSONB.
 *
 * Comments without a valid platform comment ID are ignored.
 *
 * @param payload - The Instagram media comment event data.
 * @returns A promise that resolves when the comment is persisted or skipped.
 * @throws If the database operation fails.
 */
async function saveInstagramComment(payload: InstagramCommentPayload) {
  const commentId = String(payload?.id ?? '').trim();
  const parentId = String(payload?.parent_id ?? '').trim();
  const mediaId = String(payload?.media?.id ?? '').trim();
  const mediaProductType = String(payload?.media?.media_product_type ?? '').trim();
  const fromId = String(payload?.from?.id ?? '').trim();
  const fromUsername = String(payload?.from?.username ?? '').trim();
  const commentText = String(payload?.text ?? '').trim();

  if (!commentId) {
    return;
  }

  const payloadJson = JSON.stringify(payload);

  await prisma.$executeRaw`
    INSERT INTO instagram_comments (
      comment_id,
      parent_id,
      media_id,
      media_product_type,
      from_id,
      from_username,
      text,
      payload,
      created_at,
      updated_at
    )
    VALUES (
      ${commentId},
      ${parentId || null},
      ${mediaId || null},
      ${mediaProductType || null},
      ${fromId || null},
      ${fromUsername || null},
      ${commentText || null},
      CAST(${payloadJson} AS jsonb),
      NOW(),
      NOW()
    )
    ON CONFLICT (comment_id)
    DO UPDATE SET
      parent_id = EXCLUDED.parent_id,
      media_id = EXCLUDED.media_id,
      media_product_type = EXCLUDED.media_product_type,
      from_id = EXCLUDED.from_id,
      from_username = EXCLUDED.from_username,
      text = EXCLUDED.text,
      payload = EXCLUDED.payload,
      updated_at = NOW()
  `;
}

/**
 * Processes incoming Instagram webhook events.
 *
 * Extracts and persists media comments before delegating Live comment
 * processing and incoming messaging events to their respective services.
 *
 * Processing errors are recorded through the centralized error logging
 * service and subsequently rethrown to the caller.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns A promise that resolves when all delegated processing completes.
 * @throws If comment persistence or delegated webhook processing fails.
 * @see processInstagramLiveCommentsWebhook
 * @see receiveInstagramMessages
 */
export async function processInstagramWebhook(payload: any) {
  try {
    const commentChanges = getCommentChanges(payload);

    for (const change of commentChanges) {
      if (!change?.value) {
        continue;
      }

      await saveInstagramComment(change.value);
    }

    await processInstagramLiveCommentsWebhook(payload);
    await receiveInstagramMessages(payload);
  } catch (error: any) {
    await logError({
      process: 'processInstagramWebhook',
      location: 'Instagram Webhook Service',
      errorMessage: error?.message || 'Failed to process Instagram webhook payload.',
      context: {
        error: String(error),
      },
    });

    throw error;
  }
}
