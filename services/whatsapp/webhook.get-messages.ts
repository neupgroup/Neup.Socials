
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
import { decrypt } from '@neup/core/helpers/crypto';
import {
  downloadAndStoreWhatsAppMedia,
  removeStoredWhatsAppMedia,
  WhatsAppMediaTooLargeError,
  type StoredWhatsAppAttachment,
  type WhatsAppMediaType,
} from '@/services/whatsapp/media-storage';

type MessageContext = {
  platformMessageId: string;
  text: string;
  timestamp: string;
  type: 'text' | 'call' | 'interactive' | WhatsAppMediaType;
  fromPhoneNumber: string;
  businessPhoneNumberId?: string;
  userProfileName?: string;
  callEvent?: string | null;
  media?: {
    mediaId: string;
    fileName?: string;
    expectedSha256?: string;
    voice?: boolean;
  };
  interactive?: {
    type: 'button_reply' | 'list_reply';
    id: string;
    title: string;
    description?: string;
  };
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

async function findUniqueWhatsAppAccount(businessPhoneNumberId: string) {
  if (!businessPhoneNumberId) {
    throw new Error('WhatsApp webhook is missing its business phone number ID.');
  }

  const accounts = await dataStore.accounts.findManyByPlatformPlatformId({
    platform: 'WhatsApp',
    platformId: businessPhoneNumberId,
  });

  if (accounts.length === 0) {
    throw new Error(
      `No connected WhatsApp account found for phone number ID: ${businessPhoneNumberId}`,
    );
  }

  if (accounts.length !== 1) {
    throw new Error(
      `Ambiguous WhatsApp phone number ID: ${businessPhoneNumberId} belongs to multiple connected accounts.`,
    );
  }

  return accounts[0];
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
    media,
    interactive,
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

  const account = await findUniqueWhatsAppAccount(businessPhoneNumberId);
  const channelId = account.id;

  const existingMessage =
    await dataStore.messages.findByPlatformMessageId(platformMessageId);

  if (existingMessage) {
    const existingConversation = await dataStore.conversations.getById(
      existingMessage.conversationId,
    );

    if (
      existingMessage.platform !== 'WhatsApp' ||
      !existingConversation ||
      existingConversation.platform !== 'WhatsApp' ||
      (
        existingConversation.channelId !== channelId &&
        existingConversation.channelId !== businessPhoneNumberId
      )
    ) {
      throw new Error(
        `WhatsApp message ID ${platformMessageId} is already associated with a different account.`,
      );
    }

    console.log(
      `[WhatsApp Webhook] Duplicate event ${platformMessageId}; skipping.`
    );
    return;
  }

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

  const mediaLabels: Record<WhatsAppMediaType, string> = {
    image: 'Photo',
    video: 'Video',
    audio: media?.voice ? 'Voice message' : 'Audio',
    document: media?.fileName || 'Document',
    sticker: 'Sticker',
  };

  const lastMessage =
    type === 'call'
      ? `Call: ${callEvent}`
      : text || (media ? mediaLabels[type as WhatsAppMediaType] : '');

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

  let storedAttachment: StoredWhatsAppAttachment | undefined;
  let unavailableAttachment:
    | {
        type: WhatsAppMediaType;
        reason: 'too_large';
        maxSize: number;
        fileSize?: number;
        fileName?: string;
      }
    | undefined;

  if (media) {
    if (!account.encryptedToken) {
      throw new Error('WhatsApp account is missing its encrypted access token.');
    }

    const accessToken = await decrypt(account.encryptedToken);

    try {
      storedAttachment = await downloadAndStoreWhatsAppMedia({
        mediaId: media.mediaId,
        phoneNumberId: businessPhoneNumberId,
        accessToken,
        type: type as WhatsAppMediaType,
        fileName: media.fileName,
        expectedSha256: media.expectedSha256,
        voice: media.voice,
      });
    } catch (error) {
      if (!(error instanceof WhatsAppMediaTooLargeError)) {
        throw error;
      }

      unavailableAttachment = {
        type: type as WhatsAppMediaType,
        reason: 'too_large',
        maxSize: error.maxBytes,
        ...(error.actualBytes
          ? { fileSize: error.actualBytes }
          : {}),
        ...(media.fileName
          ? { fileName: media.fileName }
          : {}),
      };

      console.warn(
        `[WhatsApp Webhook] ${type} exceeds the supported size. Saving message without its media file.`,
      );
    }
  }

  try {
    await dataStore.messages.create({
      conversationId: conversation.id,
      platform: 'WhatsApp',
      platformMessageId,
      content:
        text ||
        (storedAttachment
          ? `[${storedAttachment.type}]`
          : unavailableAttachment
            ? `[${unavailableAttachment.type} too large]`
            : ''),
      senderId: null,
      direction: 'received',
      messageTime: msgTimestamp,
      type,
      platformInfo: {
        sender: fromPhoneNumber,
        receiver: channelId,
        ...(callEvent ? { callEvent } : {}),
        ...(interactive ? { interactive } : {}),
        ...(
          storedAttachment || unavailableAttachment
            ? { attachments: [storedAttachment ?? unavailableAttachment] }
            : {}
        ),
      },
    });
  } catch (error) {
    if (storedAttachment) {
      await removeStoredWhatsAppMedia(storedAttachment.storageKey)
        .catch(() => undefined);
    }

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

async function updateWhatsAppMessageStatus(
  statusEvent: any,
  businessPhoneNumberId: string,
) {
  const { id, status, timestamp, errors } = statusEvent;

  if (!id || !['sent', 'delivered', 'read', 'failed'].includes(status)) {
    console.warn('[WhatsApp Webhook] Skipping invalid message status event.');
    return;
  }

  const account = await findUniqueWhatsAppAccount(businessPhoneNumberId);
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

  const conversation = await dataStore.conversations.getById(
    message.conversationId,
  );

  if (
    !conversation ||
    conversation.platform !== 'WhatsApp' ||
    (
      conversation.channelId !== account.id &&
      conversation.channelId !== businessPhoneNumberId
    )
  ) {
    console.warn(
      `[WhatsApp Webhook] Status ${status} does not belong to the account identified by phone number ID ${businessPhoneNumberId}.`,
    );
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
    const businessPhoneNumberId = value.metadata?.phone_number_id;

    for (const statusEvent of value.statuses) {
      await updateWhatsAppMessageStatus(
        statusEvent,
        businessPhoneNumberId,
      );
    }
  }

  if (!Array.isArray(value.messages) || value.messages.length === 0) {
    return;
  }

  const mediaTypes: Record<string, WhatsAppMediaType> = {
    image: 'image',
    video: 'video',
    audio: 'audio',
    document: 'document',
    sticker: 'sticker',
  };

  for (const message of value.messages) {
    if (message.type === 'text') {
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
      continue;
    }

    if (message.type === 'interactive') {
      const interactivePayload = message.interactive;
      const replyType = interactivePayload?.type;

      const selectedReply =
        replyType === 'button_reply'
          ? interactivePayload.button_reply
          : replyType === 'list_reply'
            ? interactivePayload.list_reply
            : null;

      if (
        !selectedReply ||
        typeof selectedReply.id !== 'string' ||
        typeof selectedReply.title !== 'string' ||
        !selectedReply.title.trim()
      ) {
        console.warn(
          '[WhatsApp Webhook] Skipping incomplete interactive reply.'
        );
        continue;
      }

      const context: MessageContext = {
        platformMessageId: message.id,
        text: selectedReply.title,
        timestamp: message.timestamp,
        type: 'interactive',
        ...extractCommonInfo(value, message),
        interactive: {
          type: replyType,
          id: selectedReply.id,
          title: selectedReply.title,
          ...(typeof selectedReply.description === 'string'
            ? { description: selectedReply.description }
            : {}),
        },
      };

      await saveMessageToConversation(context);
      continue;
    }

    const mediaType = mediaTypes[message.type];
    const mediaPayload = mediaType ? message[mediaType] : null;

    if (!mediaType || typeof mediaPayload?.id !== 'string') {
      console.log(
        `[WhatsApp Webhook] Skipping unsupported or incomplete message type: ${message.type}`
      );
      continue;
    }

    const context: MessageContext = {
      platformMessageId: message.id,
      text: typeof mediaPayload.caption === 'string'
        ? mediaPayload.caption
        : '',
      timestamp: message.timestamp,
      type: mediaType,
      ...extractCommonInfo(value, message),
      media: {
        mediaId: mediaPayload.id,
        fileName:
          typeof mediaPayload.filename === 'string'
            ? mediaPayload.filename
            : undefined,
        expectedSha256:
          typeof mediaPayload.sha256 === 'string'
            ? mediaPayload.sha256
            : undefined,
        voice:
          typeof mediaPayload.voice === 'boolean'
            ? mediaPayload.voice
            : undefined,
      },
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
