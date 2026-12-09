
/**
 * @fileoverview Provides webhook handlers for incoming WhatsApp text messages
 * and call events.
 *
 * Processes webhook batches, prevents duplicate message records, resolves
 * connected WhatsApp accounts, manages conversations, and persists incoming
 * messages and call events through the data repository.
 *
 * @module services/whatsapp/webhook.get-messages
 */

'use server';

import { dataStore } from '@/services/repositories';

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

function extractCommonInfo(value: any, item: any) {
  const fromPhoneNumber = item.from;
  const businessPhoneNumberId = value.metadata?.phone_number_id;
  const contact = value.contacts?.find(
    (entry: any) => entry.wa_id === fromPhoneNumber
  );
  const userProfileName = contact?.profile?.name || 'Unknown User';

  return {
    fromPhoneNumber,
    businessPhoneNumberId,
    userProfileName,
  };
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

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

  if (
    !platformMessageId ||
    !fromPhoneNumber ||
    !businessPhoneNumberId ||
    !timestamp
  ) {
    console.warn('[WhatsApp Webhook] Skipping event with missing required fields.');
    return;
  }

  const timestampSeconds = Number(timestamp);

  if (!Number.isFinite(timestampSeconds)) {
    console.warn(
      `[WhatsApp Webhook] Skipping event with invalid timestamp: ${timestamp}`
    );
    return;
  }

  const msgTimestamp = new Date(timestampSeconds * 1000);

  if (Number.isNaN(msgTimestamp.getTime())) {
    console.warn('[WhatsApp Webhook] Skipping event with invalid date.');
    return;
  }

  console.log(
    `[WhatsApp Webhook] Processing ${type} from ${fromPhoneNumber}`
  );

  const existingMessage =
    await dataStore.messages.findByPlatformMessageId(platformMessageId);

  if (existingMessage) {
    console.log(
      `[WhatsApp Webhook] Duplicate event ${platformMessageId}; skipping.`
    );
    return;
  }

  const account =
    await dataStore.accounts.findWhatsAppAccount(businessPhoneNumberId);

  if (!account) {
    throw new Error(
      `No connected WhatsApp account found for phone number ID: ${businessPhoneNumberId}`
    );
  }

  const channelId = account.id;

  let conversation =
    (await dataStore.conversations.findByContactAndChannel(
      fromPhoneNumber,
      channelId
    )) ??
    (await dataStore.conversations.findByContactAndChannel(
      fromPhoneNumber.startsWith('+')
        ? fromPhoneNumber.slice(1)
        : `+${fromPhoneNumber}`,
      channelId
    ));

  const finalContactId = fromPhoneNumber.startsWith('+')
    ? fromPhoneNumber
    : `+${fromPhoneNumber}`;

  const lastMessage = type === 'call' ? `Call: ${callEvent}` : text;

  if (!conversation) {
    conversation = await dataStore.conversations.create({
      contactId: finalContactId,
      contactName: userProfileName || 'Unknown User',
      platform: 'WhatsApp',
      channelId,
      lastMessage: null,
      lastMessageAt: null,
      unread: false,
      avatar: '',
    });
  }

  try {
    await dataStore.messages.create({
      conversationId: conversation.id,
      platform: 'WhatsApp',
      platformMessageId,
      content: text,
      senderId: null,
      direction: 'received',
      messageTime: msgTimestamp,
      type,
      platformInfo: {
        sender: fromPhoneNumber,
        receiver: channelId,
        ...(callEvent ? { callEvent } : {}),
      },
    });
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      console.log(
        `[WhatsApp Webhook] Duplicate event ${platformMessageId}; skipping.`
      );
      return;
    }

    throw error;
  }

  await dataStore.conversations.update(conversation.id, {
    lastMessage,
    lastMessageAt: msgTimestamp,
    unread: true,
  });

  console.log(
    `[WhatsApp Webhook] Successfully processed ${type}: ${platformMessageId}`
  );
}

async function updateWhatsAppMessageStatus(statusEvent: any) {
  const { id, status, timestamp, errors } = statusEvent;

  if (!id || !['sent', 'delivered', 'read', 'failed'].includes(status)) {
    console.warn('[WhatsApp Webhook] Skipping invalid message status event.');
    return;
  }

  const message = await dataStore.messages.findByPlatformMessageId(id);

  if (!message) {
    throw new Error(
      `WhatsApp status ${status} arrived before outgoing message ${id} was found.`
    );
  }

  if (message.platform !== 'WhatsApp' || message.direction !== 'sent') {
    console.warn('[WhatsApp Webhook] Status does not match an outgoing WhatsApp message.');
    return;
  }

  const currentInfo =
    message.platformInfo && typeof message.platformInfo === 'object'
      ? message.platformInfo as Record<string, any>
      : {};

  const currentStatus = currentInfo.status;
  const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

  if (
    currentStatus === 'read' ||
    currentStatus === 'failed' ||
    (status === 'failed' && ['delivered', 'read'].includes(currentStatus)) ||
    (rank[currentStatus] !== undefined &&
      rank[status] !== undefined &&
      rank[status] <= rank[currentStatus])
  ) {
    return;
  }

  const timestampSeconds = Number(timestamp);
  const statusTimestamp = Number.isFinite(timestampSeconds)
    ? new Date(timestampSeconds * 1000).toISOString()
    : null;

  await dataStore.messages.update(message.id, {
    platformInfo: {
      ...currentInfo,
      status,
      ...(statusTimestamp ? { statusTimestamp } : {}),
      ...(Array.isArray(errors) ? { statusErrors: errors } : {}),
    },
  });

  console.log(`[WhatsApp Webhook] Message status updated: ${status}`);
}

export async function handleWhatsAppMessages(value: any) {
  if (Array.isArray(value.statuses)) {
    for (const statusEvent of value.statuses) {
      await updateWhatsAppMessageStatus(statusEvent);
    }
  }

  if (!Array.isArray(value.messages) || value.messages.length === 0) {
    return;
  }

  for (const message of value.messages) {
    if (message.type !== 'text') {
      console.log(
        `[WhatsApp Webhook] Skipping unsupported message type: ${message.type}`
      );
      continue;
    }

    if (typeof message.text?.body !== 'string') {
      console.warn('[WhatsApp Webhook] Skipping text message with missing body.');
      continue;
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
}

export async function handleWhatsAppCalls(value: any) {
  if (!Array.isArray(value.calls) || value.calls.length === 0) {
    return;
  }

  for (const call of value.calls) {
    if (!call.id || !call.from || !call.timestamp || !call.event) {
      console.warn('[WhatsApp Webhook] Skipping incomplete call event.');
      continue;
    }

    const context: MessageContext = {
      platformMessageId: call.id,
      text: `Call ${call.event} - from ${call.from}`,
      timestamp: call.timestamp,
      type: 'call',
      callEvent: call.event,
      ...extractCommonInfo(value, call),
    };

    await saveMessageToConversation(context);
  }
}
