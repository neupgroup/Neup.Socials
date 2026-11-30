/**
 * @module services/inbox/instagram-messages
 *
 * @fileoverview Handles Instagram messaging webhook events, including incoming messages,
 * message edits, and read receipts.
 *
 * Persists messaging events as individual database records while retaining
 * their original webhook payloads for historical reference.
 */

import { prisma } from '@neup/core/database/prisma';

/**
 * Represents Instagram messaging event data, including participant identifiers,
 * timestamps, message content, attachments, edit information, and read receipts.
 */
type InstagramMessageEditPayload = {
  sender?: {
    id?: string;
  };
  recipient?: {
    id?: string;
  };
  timestamp?: number | string;
  message?: {
    mid?: string;
    text?: string;
    attachments?: { data?: Array<Record<string, unknown>> };
  };
  message_edit?: {
    mid?: string;
    text?: string;
    num_edit?: number;
  };
  read?: {
    mid?: string;
  };
};

/**
 * Represents an Instagram webhook change containing a message edit event.
 */
type InstagramMessageEditChange = {
  field?: string;
  value?: InstagramMessageEditPayload;
};

/**
 * Represents an Instagram webhook change containing messaging event data.
 */
type InstagramMessageChange = {
  field?: string;
  value?: InstagramMessageEditPayload;
};

/**
 * Converts a Unix timestamp expressed in seconds into a JavaScript Date.
 *
 * Falls back to the current date and time when the supplied value
 * is missing, non-finite, or non-positive.
 *
 * @param value - The Unix timestamp in seconds as a number or string.
 * @returns The parsed event date or the current date and time.
 */
function parseEventTimestamp(value: number | string | undefined): Date {
  const timestampValue = Number(value ?? 0);

  if (Number.isFinite(timestampValue) && timestampValue > 0) {
    return new Date(timestampValue * 1000);
  }

  return new Date();
}

/**
 * Extracts incoming Instagram message changes from a webhook payload.
 *
 * Supports complete Meta webhook envelopes and individual field/value payloads.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns An array of changes matching the 'messages' field.
 */
function getMessageChanges(payload: any): InstagramMessageChange[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  // Supports both full Meta webhook envelopes and a direct single change payload.
  if (payload.field === 'messages' && payload.value) {
    return [payload as InstagramMessageChange];
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  return entries.flatMap((entry: any) => {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    return changes.filter((change: InstagramMessageChange) => change?.field === 'messages');
  });
}

/**
 * Extracts Instagram message edit changes from a webhook payload.
 *
 * Supports complete Meta webhook envelopes and individual field/value payloads.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns An array of changes matching the 'message_edit' field.
 */
function getMessageEditChanges(payload: any): InstagramMessageEditChange[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  // Supports both full Meta webhook envelopes and a direct single change payload.
  if (payload.field === 'message_edit' && payload.value) {
    return [payload as InstagramMessageEditChange];
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  return entries.flatMap((entry: any) => {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    return changes.filter((change: InstagramMessageEditChange) => change?.field === 'message_edit');
  });
}

/**
 * Extracts Instagram message read receipt changes from a webhook payload.
 *
 * Supports complete Meta webhook envelopes and individual field/value payloads.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns An array of changes matching the 'messaging_seen' field.
 */
function getMessagingSeenChanges(payload: any): InstagramMessageChange[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  // Supports both full Meta webhook envelopes and a direct single change payload.
  if (payload.field === 'messaging_seen' && payload.value) {
    return [payload as InstagramMessageChange];
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  return entries.flatMap((entry: any) => {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    return changes.filter((change: InstagramMessageChange) => change?.field === 'messaging_seen');
  });
}

/**
 * Persists an Instagram message edit as an independent messaging event.
 *
 * Extracts participant identifiers, the edited message ID, updated content,
 * edit count, and event timestamp.
 *
 * Always inserts a new database record rather than updating the original
 * message, preserving the history of message edit events.
 *
 * @param payload - The Instagram message edit event data.
 * @returns A promise that resolves when the edit event is stored.
 * @throws If the database insertion fails.
 */
async function saveInstagramMessageEdit(payload: InstagramMessageEditPayload) {
  const senderId = String(payload?.sender?.id ?? '').trim();
  const recipientId = String(payload?.recipient?.id ?? '').trim();
  const messageMid = String(payload?.message_edit?.mid ?? '').trim();
  const messageText = String(payload?.message_edit?.text ?? '').trim();
  const numEditValue = Number(payload?.message_edit?.num_edit ?? 0);

  const eventTimestamp = parseEventTimestamp(payload?.timestamp);

  const numEdit = Number.isFinite(numEditValue) && numEditValue > 0 ? numEditValue : null;
  const payloadJson = JSON.stringify(payload);

  // Intentionally always INSERT: each edit is stored as a new row/event.
  await prisma.$executeRaw`
    INSERT INTO instagram_messages (
      sender_id,
      recipient_id,
      event_timestamp,
      message_mid,
      message_text,
      num_edit,
      payload,
      created_at
    )
    VALUES (
      ${senderId || null},
      ${recipientId || null},
      ${eventTimestamp},
      ${messageMid || null},
      ${messageText || null},
      ${numEdit},
      CAST(${payloadJson} AS jsonb),
      NOW()
    )
  `;
}

/**
 * Persists an incoming Instagram message in the database.
 *
 * Normalizes participant identifiers, message content, and event timestamps
 * while retaining the complete webhook payload as JSONB.
 *
 * Messages without a valid platform message ID are ignored.
 *
 * @param payload - The incoming Instagram message event data.
 * @returns A promise that resolves when the message is stored or skipped.
 * @throws If the database insertion fails.
 */
async function saveInstagramMessage(payload: InstagramMessageEditPayload) {
  const senderId = String(payload?.sender?.id ?? '').trim();
  const recipientId = String(payload?.recipient?.id ?? '').trim();
  const messageMid = String(payload?.message?.mid ?? '').trim();
  const messageText = String(payload?.message?.text ?? '').trim();

  if (!messageMid) {
    return;
  }

  const eventTimestamp = parseEventTimestamp(payload?.timestamp);
  const payloadJson = JSON.stringify(payload);

  await prisma.$executeRaw`
    INSERT INTO instagram_messages (
      sender_id,
      recipient_id,
      event_timestamp,
      message_mid,
      message_text,
      payload,
      created_at
    )
    VALUES (
      ${senderId || null},
      ${recipientId || null},
      ${eventTimestamp},
      ${messageMid},
      ${messageText || null},
      CAST(${payloadJson} AS jsonb),
      NOW()
    )
  `;
}

/**
 * Persists an Instagram message read receipt as an independent event.
 *
 * Records participant identifiers, the referenced message ID, event timestamp,
 * and original webhook payload without modifying existing message records.
 *
 * @param payload - The Instagram message read receipt event data.
 * @returns A promise that resolves when the read receipt is stored.
 * @throws If the database insertion fails.
 */
async function saveInstagramMessagingSeen(payload: InstagramMessageEditPayload) {
  const senderId = String(payload?.sender?.id ?? '').trim();
  const recipientId = String(payload?.recipient?.id ?? '').trim();
  const messageMid = String(payload?.read?.mid ?? '').trim();
  const eventTimestamp = parseEventTimestamp(payload?.timestamp);
  const payloadJson = JSON.stringify(payload);

  await prisma.$executeRaw`
    INSERT INTO instagram_messages (
      sender_id,
      recipient_id,
      event_timestamp,
      message_mid,
      payload,
      created_at
    )
    VALUES (
      ${senderId || null},
      ${recipientId || null},
      ${eventTimestamp},
      ${messageMid || null},
      CAST(${payloadJson} AS jsonb),
      NOW()
    )
  `;
}

/**
 * Processes incoming Instagram messaging webhook events.
 *
 * Extracts and sequentially processes incoming messages, message edits,
 * and message read receipts, in that order.
 *
 * Changes without an associated value are ignored.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns A promise that resolves when all supported messaging events are processed.
 * @throws If any messaging event persistence operation fails.
 */
export async function processInstagramMessagesWebhook(payload: any) {
  const messageChanges = getMessageChanges(payload);
  const messageEditChanges = getMessageEditChanges(payload);
  const messagingSeenChanges = getMessagingSeenChanges(payload);

  for (const change of messageChanges) {
    if (!change?.value) {
      continue;
    }

    await saveInstagramMessage(change.value);
  }

  for (const change of messageEditChanges) {
    if (!change?.value) {
      continue;
    }

    await saveInstagramMessageEdit(change.value);
  }

  for (const change of messagingSeenChanges) {
    if (!change?.value) {
      continue;
    }

    await saveInstagramMessagingSeen(change.value);
  }
}

/**
 * Delegates Instagram messaging webhook processing to the shared message processor.
 *
 * Processes all supported messaging event types, including incoming messages,
 * message edits, and read receipts.
 *
 * @param payload - The incoming Instagram webhook payload.
 * @returns A promise that resolves when messaging event processing completes.
 * @throws If the delegated webhook processor fails.
 * @see processInstagramMessagesWebhook
 */
export async function processInstagramMessageEditsWebhook(payload: any) {
  await processInstagramMessagesWebhook(payload);
}
