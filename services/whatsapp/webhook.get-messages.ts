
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
import { getWhatsAppFallbackName } from '@/services/whatsapp/recipient';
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
  fromIdentifier: string;
  phoneNumber?: string;
  userId?: string;
  businessPhoneNumberId?: string;
  userProfileName?: string;
  userProfileUsername?: string;
  callEvent?: string | null;
  messageDirection?: 'received' | 'sent';
  callPermission?: {
    response: 'accept' | 'reject';
    isPermanent?: boolean;
    expirationTimestamp?: string;
  };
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
  const fromIdentifier = item.from ?? item.from_user_id ?? item.from_parent_user_id;
  const businessPhoneNumberId = value.metadata?.phone_number_id;
  const normalizeMatchId = (id: unknown) => {
    if (typeof id !== 'string' || !id.trim()) return undefined;
    const trimmed = id.trim();
    return /^\+?\d+$/.test(trimmed) ? trimmed.replace(/^\+/, '') : trimmed;
  };
  const incomingIds = [fromIdentifier, item.from_user_id, item.from_parent_user_id]
    .map(normalizeMatchId)
    .filter((id): id is string => Boolean(id));
  const contact = value.contacts?.find((entry: any) => {
    const contactIds = [entry.wa_id, entry.user_id, entry.parent_user_id]
      .map(normalizeMatchId)
      .filter((id): id is string => Boolean(id));
    return incomingIds.some((id) => contactIds.includes(id));
  });
  const userProfileName = typeof contact?.profile?.name === 'string'
    ? contact.profile.name.trim() || undefined
    : undefined;
  const userProfileUsername = typeof contact?.profile?.username === 'string'
    ? contact.profile.username.trim().replace(/^@/, '') || undefined
    : undefined;
  const phoneNumber = typeof contact?.wa_id === 'string' && /^\+?\d+$/.test(contact.wa_id)
    ? contact.wa_id
    : typeof fromIdentifier === 'string' && /^\+?\d+$/.test(fromIdentifier)
      ? fromIdentifier
      : undefined;

  return {
    fromIdentifier,
    phoneNumber,
    userId: typeof contact?.user_id === 'string'
      ? contact.user_id
      : typeof item.from_user_id === 'string'
        ? item.from_user_id
        : typeof contact?.parent_user_id === 'string'
          ? contact.parent_user_id
          : typeof item.from_parent_user_id === 'string'
            ? item.from_parent_user_id
            : undefined,
    businessPhoneNumberId,
    userProfileName,
    userProfileUsername,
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

function normalizeWhatsAppContactId(identifier: string) {
  if (!/^\+?\d+$/.test(identifier) || identifier.startsWith('+')) return identifier;
  return `+${identifier}`;
}

function getWhatsAppProfileDetails(conversation: any) {
  const details = conversation.moreDetails && typeof conversation.moreDetails === 'object'
    ? conversation.moreDetails as Record<string, unknown>
    : {};
  const currentProfile = details.whatsappProfile && typeof details.whatsappProfile === 'object'
    ? details.whatsappProfile as Record<string, unknown>
    : {};

  return { details, currentProfile };
}

function getWhatsAppAvatarLabel(name: string | undefined, contactId: string) {
  if (name) {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length) {
      return (words.length > 1
        ? words.slice(0, 2).map((word) => word[0]).join('')
        : words[0].slice(0, 2)
      ).toUpperCase();
    }
  }

  return contactId.replace(/\D/g, '').slice(-2) || 'WA';
}

function isGeneratedWhatsAppName(name: string) {
  return /^(?:unknown user|whatsapp user(?:\s+\d+)?)$/i.test(name.trim());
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
    fromIdentifier,
    phoneNumber,
    userId,
    businessPhoneNumberId,
    userProfileName,
    userProfileUsername,
    callEvent,
    messageDirection,
    callPermission,
    media,
    interactive,
  } = context;

  if (
    !platformMessageId ||
    !fromIdentifier ||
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
    `[WhatsApp Webhook] Processing ${type} from ${fromIdentifier}`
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

  const phoneContactId = phoneNumber ? normalizeWhatsAppContactId(phoneNumber) : undefined;
  const finalContactId = userId || phoneContactId || normalizeWhatsAppContactId(fromIdentifier);
  const contactIdCandidates = [...new Set([
    finalContactId,
    ...(phoneContactId ? [phoneContactId] : []),
    ...(phoneContactId?.startsWith('+') ? [phoneContactId.slice(1)] : []),
    fromIdentifier,
  ])];
  let conversation: any = null;
  for (const contactId of contactIdCandidates) {
    conversation = await dataStore.conversations.findByContactAndChannel(contactId, channelId);
    if (conversation) break;
  }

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

  const usernameLabel = userProfileUsername ? `@${userProfileUsername}` : undefined;
  const contactName = userProfileName || usernameLabel || getWhatsAppFallbackName(phoneNumber);
  const whatsappProfile = {
    ...(userProfileName ? { name: userProfileName } : {}),
    ...(userProfileUsername ? { username: userProfileUsername } : {}),
    ...(phoneNumber ? { phoneNumber: normalizeWhatsAppContactId(phoneNumber) } : {}),
    ...(userId ? { userId } : {}),
  };
  const hasWhatsAppProfileDetails = Object.keys(whatsappProfile).length > 0;

  if (!conversation) {
    conversation = await dataStore.conversations.create({
      contactId: finalContactId,
      contactName,
      platform: 'WhatsApp',
      channelId,
      lastMessage: null,
      lastMessageAt: null,
      unread: false,
      avatar: getWhatsAppAvatarLabel(userProfileName, finalContactId),
      ...(hasWhatsAppProfileDetails ? { moreDetails: { whatsappProfile } } : {}),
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
      direction: messageDirection ?? 'received',
      messageTime: msgTimestamp,
      type,
      platformInfo: {
        sender: fromIdentifier,
        receiver: channelId,
        ...(callEvent ? { callEvent } : {}),
        ...(callPermission ? { callPermission } : {}),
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

  const { details: currentDetails, currentProfile } = getWhatsAppProfileDetails(conversation);
  const currentUsername = typeof currentProfile.username === 'string'
    ? currentProfile.username.replace(/^@+/, '')
    : '';
  const currentProfileName = typeof currentProfile.name === 'string'
    ? currentProfile.name
    : '';
  const currentManualUsername = typeof currentProfile.manualUsername === 'string'
    ? currentProfile.manualUsername.replace(/^@+/, '')
    : '';
  const knownProfileName = userProfileName || (
    typeof currentProfile.name === 'string' ? currentProfile.name : undefined
  );
  const knownProfileUsername = userProfileUsername || currentUsername || undefined;
  const knownPhoneNumber = phoneNumber || (
    typeof currentProfile.phoneNumber === 'string'
      ? currentProfile.phoneNumber
      : undefined
  );
  const refreshedContactName =
    knownProfileName ||
    (knownProfileUsername ? `@${knownProfileUsername}` : getWhatsAppFallbackName(knownPhoneNumber));
  const isLocallyOverriddenDisplayName = Boolean(
    currentManualUsername && conversation.contactName === `@${currentManualUsername}`
  );
  const canRefreshContactName = !isLocallyOverriddenDisplayName && (
    isGeneratedWhatsAppName(conversation.contactName) ||
    Boolean(currentProfileName && conversation.contactName === currentProfileName) ||
    Boolean(currentUsername && conversation.contactName === `@${currentUsername}`)
  );
  await dataStore.conversations.update(conversation.id, {
    ...(userId && conversation.contactId !== userId ? { contactId: userId } : {}),
    lastMessage,
    lastMessageAt: msgTimestamp,
    unread: messageDirection === 'sent' ? false : true,
    ...((knownProfileName || knownProfileUsername || knownPhoneNumber) && canRefreshContactName
      ? {
          contactName: refreshedContactName,
          ...(knownProfileName || knownProfileUsername
            ? { avatar: getWhatsAppAvatarLabel(knownProfileName || `@${knownProfileUsername}`, finalContactId) }
            : {}),
        }
      : {}),
    ...(hasWhatsAppProfileDetails || callPermission
      ? {
          moreDetails: {
            ...currentDetails,
            ...(hasWhatsAppProfileDetails
              ? { whatsappProfile: { ...currentProfile, ...whatsappProfile } }
              : {}),
            ...(callPermission
              ? {
                  whatsappCallPermission: {
                    response: callPermission.response,
                    isPermanent: callPermission.isPermanent ?? false,
                    ...(callPermission.expirationTimestamp
                      ? { expirationTimestamp: callPermission.expirationTimestamp }
                      : {}),
                    updatedAt: msgTimestamp.toISOString(),
                  },
                }
              : {}),
          },
        }
      : {}),
  });

  console.log(
    `[WhatsApp Webhook] Successfully processed ${type}: ${platformMessageId}`
  );
}

function parseCallAttemptCallback(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('neup-call:v1:')) {
    return null;
  }

  const remainder = value.slice('neup-call:v1:'.length);
  const separator = remainder.lastIndexOf(':');
  if (separator < 1) return null;

  const conversationId = remainder.slice(0, separator);
  const attemptId = remainder.slice(separator + 1);
  if (!/^[0-9a-f-]{36}$/i.test(attemptId)) return null;
  return { conversationId, attemptId };
}

async function updateBusinessInitiatedCallState(
  call: any,
  account: any,
  statusEvent?: any,
) {
  const callback = parseCallAttemptCallback(
    call?.biz_opaque_callback_data ?? statusEvent?.biz_opaque_callback_data,
  );
  if (!callback) return;

  const conversation = await dataStore.conversations.getById(callback.conversationId);
  if (
    !conversation ||
    conversation.platform !== 'WhatsApp' ||
    (conversation.channelId !== account.id && conversation.channelId !== account.platformId)
  ) {
    console.warn('[WhatsApp Webhook] Call callback does not match a WhatsApp conversation.');
    return;
  }

  const details = conversation.moreDetails && typeof conversation.moreDetails === 'object'
    ? conversation.moreDetails as Record<string, unknown>
    : {};
  const savedCall = details.whatsappCall && typeof details.whatsappCall === 'object'
    ? details.whatsappCall as Record<string, unknown>
    : {};
  if (savedCall.attemptId !== callback.attemptId) return;
  if (['ended', 'rejected', 'failed'].includes(String(savedCall.status))) return;

  const event = typeof call?.event === 'string' ? call.event.toLowerCase() : '';
  const status = typeof statusEvent?.status === 'string'
    ? statusEvent.status.toUpperCase()
    : '';
  let nextStatus = typeof savedCall.status === 'string' ? savedCall.status : 'initiating';

  if (event === 'connect') nextStatus = 'connecting';
  if (status === 'RINGING') nextStatus = 'ringing';
  if (status === 'ACCEPTED') nextStatus = 'accepted';
  if (status === 'REJECTED') nextStatus = 'rejected';
  if (event === 'terminate') {
    const outcomes = Array.isArray(call?.status)
      ? call.status.map((entry: unknown) => String(entry).toLowerCase())
      : [];
    nextStatus = outcomes.includes('failed') ? 'failed' : 'ended';
  }

  const session = call?.session;
  const answerSdp =
    event === 'connect' &&
    session?.sdp_type === 'answer' &&
    typeof session.sdp === 'string' &&
    !savedCall.answerConsumedAt
      ? session.sdp
      : undefined;
  const timestamp = new Date().toISOString();

  await dataStore.conversations.update(conversation.id, {
    moreDetails: {
      ...details,
      whatsappCall: {
        ...savedCall,
        attemptId: callback.attemptId,
        ...(typeof call?.id === 'string' ? { callId: call.id } : {}),
        ...(typeof statusEvent?.id === 'string' ? { callId: statusEvent.id } : {}),
        status: nextStatus,
        ...(answerSdp ? { answerSdp } : {}),
        ...(event === 'terminate' ? { answerSdp: null } : {}),
        ...(typeof call?.event === 'string' ? { lastEvent: call.event } : {}),
        ...(status ? { lastStatus: status } : {}),
        updatedAt: timestamp,
      },
    },
  });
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

      if (replyType === 'call_permission_reply') {
        const permissionReply = interactivePayload.call_permission_reply;
        if (!['accept', 'reject'].includes(permissionReply?.response)) {
          console.warn('[WhatsApp Webhook] Skipping invalid call permission reply.');
          continue;
        }

        const response = permissionReply.response as 'accept' | 'reject';
        const context: MessageContext = {
          platformMessageId: message.id,
          text: response === 'accept'
            ? 'Customer accepted WhatsApp call permission'
            : 'Customer declined WhatsApp call permission',
          timestamp: message.timestamp,
          type: 'interactive',
          ...extractCommonInfo(value, message),
          callPermission: {
            response,
            ...(typeof permissionReply.is_permanent === 'boolean'
              ? { isPermanent: permissionReply.is_permanent }
              : {}),
            ...(typeof permissionReply.expiration_timestamp === 'string'
              ? { expirationTimestamp: permissionReply.expiration_timestamp }
              : {}),
          },
        };

        await saveMessageToConversation(context);
        continue;
      }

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
  const businessPhoneNumberId = value?.metadata?.phone_number_id;
  if (typeof businessPhoneNumberId !== 'string' || !businessPhoneNumberId) return;
  const account = await findUniqueWhatsAppAccount(businessPhoneNumberId);

  if (Array.isArray(value.statuses)) {
    for (const statusEvent of value.statuses) {
      if (statusEvent?.type !== 'call') continue;
      await updateBusinessInitiatedCallState(undefined, account, statusEvent);
    }
  }

  if (!Array.isArray(value.calls) || value.calls.length === 0) return;

  for (const call of value.calls) {
    if (!call?.id || !call?.timestamp || !call?.event) {
      console.warn('[WhatsApp Webhook] Skipping incomplete call event.');
      continue;
    }

    const businessInitiated = call.direction === 'BUSINESS_INITIATED';
    const sender = businessInitiated
      ? {
          from: call.to ?? call.to_user_id ?? call.to_parent_user_id,
          from_user_id: call.to_user_id,
          from_parent_user_id: call.to_parent_user_id,
        }
      : call;
    const fromIdentifier = sender.from ?? sender.from_user_id ?? sender.from_parent_user_id;
    if (typeof fromIdentifier !== 'string' || !fromIdentifier) {
      console.warn('[WhatsApp Webhook] Skipping call event with no WhatsApp recipient.');
      continue;
    }

    if (businessInitiated) {
      await updateBusinessInitiatedCallState(call, account);
    }

    const context: MessageContext = {
      platformMessageId: call.id,
      text: `WhatsApp voice call (${call.event})`,
      timestamp: call.timestamp,
      type: 'call',
      callEvent: call.event,
      messageDirection: businessInitiated ? 'sent' : 'received',
      ...extractCommonInfo(value, sender),
    };

    await saveMessageToConversation(context);
  }
}
