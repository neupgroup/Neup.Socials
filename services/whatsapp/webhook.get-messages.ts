/**
 * @fileoverview Provides webhook handlers for incoming WhatsApp text messages
 * and call events.
 *
 * Extracts common event information, prevents duplicate message processing,
 * resolves connected WhatsApp accounts, manages conversations, and persists
 * incoming messages and call events through the data repository.
 * 
 * @module services/whatsapp/webhook.get-messages
 */

'use server';

import { dataStore } from '@/services/repositories';

/**
 * Represents the normalized context of an incoming WhatsApp message or call event.
 *
 * @property platformMessageId The unique message or call identifier assigned by WhatsApp.
 * @property text The message content or generated call event description.
 * @property timestamp The Unix timestamp of the event in seconds, represented as a string.
 * @property type The type of incoming event, either text or call.
 * @property fromPhoneNumber The phone number of the sender or caller.
 * @property businessPhoneNumberId The WhatsApp Business phone number identifier.
 * @property userProfileName The display name associated with the sender's profile.
 * @property callEvent The optional event describing the WhatsApp call.
 */
type MessageContext = {
  platformMessageId: string;
  text: string;
  timestamp: string;
  type: 'text' | 'call';
  fromPhoneNumber: string;
  businessPhoneNumberId?: string;
  userProfileName?: string;
  callEvent?: string | null;
};

/**
 * Extracts common sender, account, and profile information from an incoming
 * WhatsApp webhook event.
 *
 * Uses the first contact in the webhook payload to resolve the user's profile
 * name and falls back to 'Unknown User' when the name is unavailable.
 *
 * @param value The webhook event value containing metadata and contact information.
 * @param item The individual message or call event containing sender information.
 * @returns An object containing the sender's phone number, business phone number
 * ID, and user profile name.
 */
function extractCommonInfo(value: any, item: any) {
  const fromPhoneNumber = item.from;
  const metadata = value.metadata;
  const businessPhoneNumberId = metadata?.phone_number_id;
  const contact = value.contacts?.[0];
  const userProfileName = contact?.profile?.name || 'Unknown User';

  return {
    fromPhoneNumber,
    businessPhoneNumberId,
    userProfileName,
  };
}

/**
 * Persists an incoming WhatsApp message or call event to its associated conversation.
 *
 * Checks for previously processed events using the platform message ID to
 * prevent duplicate processing. Resolves the connected WhatsApp account
 * using the business phone number ID.
 *
 * Searches for an existing conversation using both phone number formats,
 * with and without the leading '+' character. Creates a new conversation
 * when no matching conversation exists, or updates the existing conversation
 * with the latest message information and unread status.
 *
 * Converts the incoming Unix timestamp from seconds to a JavaScript Date
 * and stores the event as a received WhatsApp message.
 *
 * @param context The normalized message or call event context containing
 * sender, account, content, timestamp, and event information.
 * @returns A promise that resolves after the event is successfully persisted
 * or skipped because it has already been processed.
 * @throws {Error} When no connected WhatsApp account can be found for the
 * supplied business phone number ID or a repository operation fails.
 */
async function saveMessageToConversation(context: MessageContext) {
  const {
    platformMessageId,
    text,
    timestamp,
    type,
    fromPhoneNumber,
    businessPhoneNumberId,
    userProfileName,
    callEvent,
  } = context;

  console.log(`📨 [Service] Processing ${type} from ${fromPhoneNumber}`);

  const existingMessage = await dataStore.messages.findByPlatformMessageId(platformMessageId);

  if (existingMessage) {
    console.log(`⚠️ [Service] Message ${platformMessageId} ALREADY PROCESSED (Global Check), skipping.`);
    return;
  }

  const account = await dataStore.accounts.findWhatsAppAccount(businessPhoneNumberId);
  if (!account) {
    throw new Error(`No connected WhatsApp account found for phone number ID: ${businessPhoneNumberId}`);
  }
  const channelId = account.id;

  let conversation =
    (await dataStore.conversations.findByContactAndChannel(fromPhoneNumber, channelId)) ??
    (await dataStore.conversations.findByContactAndChannel(
      fromPhoneNumber.startsWith('+') ? fromPhoneNumber.slice(1) : `+${fromPhoneNumber}`,
      channelId
    ));

  const msgTimestamp = new Date(parseInt(timestamp, 10) * 1000);

  if (!conversation) {
    const finalContactId = fromPhoneNumber.startsWith('+') ? fromPhoneNumber : `+${fromPhoneNumber}`;
    console.log(`🆕 [Service] Creating NEW conversation for ${finalContactId}`);
    conversation = await dataStore.conversations.create({
      contactId: finalContactId,
      contactName: userProfileName,
      platform: 'WhatsApp',
      channelId: channelId,
      lastMessage: type === 'call' ? `Call: ${callEvent}` : text,
      lastMessageAt: msgTimestamp,
      unread: true,
      avatar: '',
    });
  } else {
    conversation = await dataStore.conversations.update(conversation.id, {
      lastMessage: type === 'call' ? `Call: ${callEvent}` : text,
      lastMessageAt: msgTimestamp,
      unread: true,
    });
  }

  await dataStore.messages.create({
    conversationId: conversation.id,
    platform: 'WhatsApp',
    platformMessageId: platformMessageId,
    content: text,
    senderId: null,
    direction: 'received',
    messageTime: msgTimestamp,
    type: type,
    platformInfo: { sender: fromPhoneNumber, receiver: conversation.channelId, ...(callEvent ? { callEvent } : {}) },
  });
  console.log(`✅ [Service] Successfully processed ${type}`);
}

/**
 * Handles incoming WhatsApp text message webhook events.
 *
 * Processes the first message in the webhook payload and ignores payloads
 * containing no messages or messages with unsupported non-text types.
 *
 * Extracts the message content, identifier, timestamp, and common sender
 * information before delegating conversation management and message persistence
 * to the shared message-saving service.
 *
 * @param value The WhatsApp webhook event value containing messages,
 * business account metadata, and contact information.
 * @returns A promise that resolves after the message is processed or skipped.
 * @throws {Error} When message extraction or persistence fails.
 */
export async function handleWhatsAppMessages(value: any) {
  if (!value.messages || !value.messages.length) return;

  const message = value.messages[0];
  if (message.type !== 'text') {
    console.log('⚠️ [Service] Skipping non-text message.');
    return;
  }

  const context: MessageContext = {
    platformMessageId: message.id,
    text: message.text.body,
    timestamp: message.timestamp,
    type: 'text',
    ...extractCommonInfo(value, message),
  };

  await saveMessageToConversation(context);
}

/**
 * Handles incoming WhatsApp call webhook events.
 *
 * Processes the first call in the webhook payload and skips payloads
 * that contain no call events.
 *
 * Generates a descriptive message using the call event and caller's phone
 * number, extracts common account and sender information, and delegates
 * conversation management and call event persistence to the shared
 * message-saving service.
 *
 * @param value The WhatsApp webhook event value containing calls,
 * business account metadata, and contact information.
 * @returns A promise that resolves after the call event is processed or skipped.
 * @throws {Error} When call event extraction or persistence fails.
 */
export async function handleWhatsAppCalls(value: any) {
  if (!value.calls || !value.calls.length) return;

  const call = value.calls[0];
  const context: MessageContext = {
    platformMessageId: call.id,
    text: `Call ${call.event} - from ${call.from}`,
    timestamp: call.timestamp,
    type: 'call',
    callEvent: call.event,
    ...extractCommonInfo(value, call),
  };

  context.fromPhoneNumber = call.from;

  await saveMessageToConversation(context);
}
