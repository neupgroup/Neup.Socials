/**
 * @fileoverview Handles incoming Instagram messaging webhook events
 * and stores supported messages in the local conversation system.
 *
 * Supports incoming text messages, message edits, reactions, links,
 * and media attachment classification.
 *
 * Handles webhook payload normalization, connected account resolution,
 * duplicate message detection, conversation creation, and message persistence.
 * 
 * @module services/instagram/receive-messages
 */

'use server';

import { createConversation, findConversationByContactAndChannel, findConversationByPlatformId } from '@/services/conversations';
import { createMessage, findMessageByPlatformMessageId, type MessageContentType } from '@/services/messages';
import { listAccounts } from '@/services/accounts';

/**
 * Represents an incoming Instagram messaging webhook event.
 *
 * Supports standard messaging events, message edits, reactions,
 * and associated attachment metadata.
 *
 * @property sender - Optional information about the event sender.
 * @property sender.id - The platform-specific identifier of the sender.
 * @property recipient - Optional information about the event recipient.
 * @property recipient.id - The platform-specific identifier of the recipient.
 * @property timestamp - The timestamp associated with the event.
 * @property message - Optional incoming message information.
 * @property message.mid - The platform-specific message identifier.
 * @property message.text - The text content of the incoming message.
 * @property message.attachments - Optional attachment collection.
 * @property message.attachments.data - Array of message attachments.
 * @property message.attachments.data[].type - The attachment media type.
 * @property message.attachments.data[].url - The attachment URL.
 * @property message_edit - Optional information about a message edit.
 * @property message_edit.mid - The identifier of the edited message.
 * @property message_edit.text - The updated message text.
 * @property message_edit.num_edit - The number of message edits.
 * @property reaction - Optional information about a message reaction.
 * @property reaction.mid - The identifier of the message receiving the reaction.
 * @property reaction.action - The action associated with the reaction.
 * @property reaction.emoji - The emoji associated with the reaction.
 */
type InstagramEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: { mid?: string; text?: string; attachments?: { data?: Array<{ type?: string; url?: string }> } };
  message_edit?: { mid?: string; text?: string; num_edit?: number };
  reaction?: { mid?: string; action?: string; emoji?: string };
};

/**
 * Extracts and normalizes Instagram messaging events from a webhook payload.
 *
 * Supports both directly supplied messaging events and structured
 * webhook payloads containing entry, messaging, and changes collections.
 *
 * Converts message edit and reaction changes into their corresponding
 * event properties and supplies the entry identifier as a fallback
 * recipient identifier when necessary.
 *
 * @param payload - The raw Instagram webhook payload or individual
 * messaging event.
 * @returns An array of normalized Instagram messaging events.
 *
 * @remarks
 * The payload is not validated against a runtime schema.
 * Direct payloads containing a sender or message are returned
 * as single-event arrays without additional normalization.
 */
function eventsFromPayload(payload: any): InstagramEvent[] {
  if (payload?.sender || payload?.message) return [payload];
  return (payload?.entry ?? []).flatMap((entry: any) => [
    ...(entry?.messaging ?? []),
    ...(entry?.changes ?? []).map((change: any) => ({
      ...(change?.value ?? {}),
      ...(change?.field === 'message_edit' ? { message_edit: change.value } : {}),
      ...(change?.field === 'reaction' ? { reaction: change.value } : {}),
      recipient: change?.value?.recipient ?? { id: entry?.id },
    })),
  ]);
}

/**
 * Processes incoming Instagram messaging events and stores eligible
 * messages in the local conversation system.
 *
 * Extracts normalized events from the webhook payload and retrieves
 * connected accounts belonging to the configured account owner.
 *
 * For each event, the function:
 *
 * - Resolves sender, recipient, and platform message identifiers.
 * - Skips events containing missing identifiers.
 * - Checks whether the platform message identifier already exists locally.
 * - Resolves the connected Instagram account.
 * - Retrieves an existing conversation or creates a new conversation.
 * - Classifies the message content based on the event and attachment type.
 * - Stores the incoming message and associated platform metadata.
 *
 * @param payload - The raw Instagram messaging webhook payload or
 * individual messaging event.
 * @returns A promise resolving to an object containing the number
 * of successfully stored messages.
 * @throws {Error} If account retrieval, conversation resolution,
 * conversation creation, or message persistence fails.
 *
 * @remarks
 * Connected accounts are retrieved using the hardcoded owner identifier
 * 'neupkishor'.
 *
 * Events with existing platform message identifiers are skipped,
 * including message edits and reactions referencing previously stored
 * messages.
 *
 * All reaction events are classified as 'reaction.like', while message
 * edits are classified as 'text'.
 *
 * Attachment classification is based on the first attachment in the
 * event. Events without non-empty message or reaction content are
 * skipped, including attachment-only messages without text.
 *
 * Event timestamps are multiplied by 1000 before being converted
 * into Date objects, including the Date.now() fallback.
 *
 * Events are processed sequentially, and the function does not
 * independently catch errors for individual events.
 *
 * @see eventsFromPayload
 * @see createConversation
 * @see createMessage
 * @see findMessageByPlatformMessageId
 */
export async function receiveInstagramMessages(payload: any) {
  const events = eventsFromPayload(payload);
  const accounts = await listAccounts({ owner: 'neupkishor' });
  let stored = 0;

  for (const event of events) {
    const senderId = String(event.sender?.id ?? '').trim();
    const igUserId = String(event.recipient?.id ?? payload?.entry?.[0]?.id ?? '').trim();
    const messageId = String(event.message?.mid ?? event.message_edit?.mid ?? event.reaction?.mid ?? '').trim();
    if (!senderId || !igUserId || !messageId) continue;
    if (await findMessageByPlatformMessageId(messageId)) continue;

    const account = accounts.find((item) => item.platform.toLowerCase() === 'instagram' && item.platformId === igUserId);
    if (!account) continue;
    const conversation = await findConversationByPlatformId(messageId)
      ?? await findConversationByContactAndChannel(senderId, account.id)
      ?? await createConversation({ contactId: senderId, contactName: senderId, channelId: account.id, platform: 'Instagram', lastMessage: event.message?.text ?? event.message_edit?.text ?? '', lastMessageAt: new Date(Number(event.timestamp ?? Date.now()) * 1000), unread: true, avatar: senderId.slice(-2) });

    const attachmentType = event.message?.attachments?.data?.[0]?.type?.toLowerCase();
    const type: MessageContentType = event.reaction
      ? 'reaction.like'
      : event.message_edit
        ? 'text'
        : attachmentType === 'audio'
          ? 'voice_message'
          : attachmentType === 'video'
            ? 'media_video'
            : attachmentType === 'image'
              ? 'media_image'
              : event.message?.text?.includes('http')
                ? 'link'
                : 'text';
    const content = event.reaction
      ? `${event.reaction.action ?? 'reaction'}${event.reaction.emoji ? `:${event.reaction.emoji}` : ''}`
      : event.message_edit?.text ?? event.message?.text ?? '';
    if (!content) continue;
    const attachments = event.message?.attachments;

    await createMessage({ conversationId: conversation.id, platform: 'Instagram', platformMessageId: messageId, content, direction: 'received', senderId: null, messageTime: new Date(Number(event.timestamp ?? Date.now()) * 1000), type, platformInfo: { sender: senderId, receiver: igUserId, ...(event.message_edit ? { edit: event.message_edit } : {}), ...(event.reaction ? { reaction: event.reaction } : {}), ...(attachments ? { attachments } : {}) } });
    stored += 1;
  }
  return { stored };
}
