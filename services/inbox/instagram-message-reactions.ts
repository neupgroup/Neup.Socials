/**
 * @module services/inbox/instagram-message-reactions
 *
 * @fileoverview Handles Instagram message reaction webhook events and maintains
 * aggregated reaction counts associated with platform message identifiers.
 */

import { prisma } from '@neup/core/database/prisma';

/**
 * Represents an Instagram message reaction event, including participant
 * identifiers, timestamps, and reaction details.
 */
type InstagramReactionPayload = {
  sender?: {
    id?: string;
  };
  recipient?: {
    id?: string;
  };
  timestamp?: number;
  reaction?: {
    mid?: string;
    action?: string;
    reaction?: string;
    emoji?: string;
  };
};

/**
 * Represents an Instagram webhook change containing a message reaction event.
 */
type InstagramReactionChange = {
  field?: string;
  value?: InstagramReactionPayload;
};

/**
 * Maps normalized reaction identifiers to their aggregated occurrence counts.
 */
type ReactionSummary = Record<string, number>;

/**
 * Extracts Instagram message reaction changes from an incoming webhook payload.
 *
 * Supports complete Meta webhook envelopes and individual field/value payloads.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns An array of changes matching the 'message_reactions' field.
 */
function getMessageReactionChanges(payload: any): InstagramReactionChange[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  // Supports both full Meta webhook envelopes and a direct single change payload.
  if (payload.field === 'message_reactions' && payload.value) {
    return [payload as InstagramReactionChange];
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  return entries.flatMap((entry: any) => {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    return changes.filter((change: InstagramReactionChange) => change?.field === 'message_reactions');
  });
}

/**
 * Resolves a normalized identifier for an Instagram message reaction.
 *
 * Prioritizes the lowercase named reaction, falls back to the reaction
 * emoji, and uses 'unknown' when neither value is available.
 *
 * @param payload - The Instagram message reaction event data.
 * @returns The normalized reaction identifier.
 */
function normalizeReactionKey(payload: InstagramReactionPayload): string {
  const namedReaction = String(payload?.reaction?.reaction ?? '').trim().toLowerCase();
  if (namedReaction) {
    return namedReaction;
  }

  const emoji = String(payload?.reaction?.emoji ?? '').trim();
  if (emoji) {
    return emoji;
  }

  return 'unknown';
}

/**
 * Converts an unknown value into a normalized reaction summary.
 *
 * Accepts non-array objects, converts their values into numeric counts,
 * and retains finite positive values after rounding them down to integers.
 *
 * @param value - The raw reaction summary retrieved from the database.
 * @returns A normalized reaction summary or an empty object for invalid input.
 */
function toReactionSummary(value: unknown): ReactionSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const summary: ReactionSummary = {};

  for (const [key, count] of Object.entries(value as Record<string, unknown>)) {
    const numericCount = Number(count);
    if (Number.isFinite(numericCount) && numericCount > 0) {
      summary[key] = Math.floor(numericCount);
    }
  }

  return summary;
}

/**
 * Applies an Instagram message reaction event to the stored reaction aggregate.
 *
 * Retrieves the latest message record associated with the platform message ID.
 * An 'unreact' action decreases the reaction count without allowing negative
 * values, while other actions increase the count.
 *
 * Removes reaction entries when their count reaches zero through removal.
 * Creates a placeholder message record when no matching message exists.
 *
 * @param payload - The Instagram message reaction event data.
 * @returns A promise that resolves when the reaction is persisted or skipped.
 * @throws If a database query or persistence operation fails.
 */
async function applyReactionAggregate(payload: InstagramReactionPayload) {
  const messageMid = String(payload?.reaction?.mid ?? '').trim();
  if (!messageMid) {
    return;
  }

  const action = String(payload?.reaction?.action ?? '').trim().toLowerCase();
  const reactionKey = normalizeReactionKey(payload);

  const existingRows = await prisma.$queryRaw<Array<{ id: string; reaction_summary: unknown }>>`
    SELECT id, reaction_summary
    FROM instagram_messages
    WHERE message_mid = ${messageMid}
    ORDER BY created_at DESC
    LIMIT 1
  `;

  const existingMessage = existingRows[0];
  const summary = toReactionSummary(existingMessage?.reaction_summary);
  const current = summary[reactionKey] ?? 0;

  if (action === 'unreact') {
    const next = Math.max(0, current - 1);
    if (next === 0) {
      delete summary[reactionKey];
    } else {
      summary[reactionKey] = next;
    }
  } else {
    summary[reactionKey] = current + 1;
  }

  if (existingMessage?.id) {
    const summaryJson = JSON.stringify(summary);

    await prisma.$executeRaw`
      UPDATE instagram_messages
      SET reaction_summary = CAST(${summaryJson} AS jsonb)
      WHERE id = ${existingMessage.id}
    `;

    return;
  }

  const summaryJson = JSON.stringify(summary);

  await prisma.$executeRaw`
    INSERT INTO instagram_messages (
      event_timestamp,
      message_mid,
      reaction_summary,
      created_at
    )
    VALUES (
      NOW(),
      ${messageMid},
      CAST(${summaryJson} AS jsonb),
      NOW()
    )
  `;
}

/**
 * Processes incoming Instagram message reaction webhook events.
 *
 * Extracts supported reaction changes and sequentially applies each
 * available reaction payload to its corresponding message aggregate.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns A promise that resolves when all reaction changes are processed.
 * @throws If a reaction aggregation operation fails.
 */
export async function processInstagramMessageReactionsWebhook(payload: any) {
  const reactionChanges = getMessageReactionChanges(payload);

  for (const change of reactionChanges) {
    if (!change?.value) {
      continue;
    }

    await applyReactionAggregate(change.value);
  }
}
