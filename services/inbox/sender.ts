'use server';

/**
 * @module services/inbox/sender
 *
 * @fileoverview Provides a unified server-side interface for sending outgoing messages
 * through supported social media platforms.
 *
 * Resolves connected accounts, decrypts platform credentials, delegates
 * message delivery, and handles delivery errors.
 */

import { logError } from "@/services/error-logging";
import { sendTextMessage as sendWhatsAppMessage } from '@/services/whatsapp/api.send-message';
import { sendFacebookMessage } from '@/services/platform/facebook/message.send';
import { decrypt } from "@neup/core/helpers/crypto";
import { recordOutgoingMessageAction } from '@/services/messages/actions';
import { getInboxAccount, getOwnedInboxConversation } from '@/services/inbox/account-data';
import {
    getWhatsAppFallbackName,
    resolveWhatsAppRecipient,
} from '@/services/whatsapp/recipient';

/**
 * Represents the result of an outgoing message operation.
 *
 * @property success - Whether the operation completed successfully.
 * @property messageId - The platform-generated or simulated message identifier.
 * @property statusCode - An optional response status code.
 * @property error - The error message when the operation fails.
 */
type SendMessageResult = {
  success: boolean;
  messageId?: string;
  statusCode?: number;
    error?: string;
}

/**
 * Sends an outgoing reply through a supported social media platform.
 *
 * Resolves the connected account and decrypts its stored access token
 * before delegating message delivery to the appropriate platform service.
 *
 * Supports WhatsApp text messages, Instagram direct messages, Facebook
 * Messenger messages, and Facebook private comment replies.
 *
 * For Instagram, the recipient may be resolved using local conversation
 * metadata or platform conversation participants.
 *
 * For Facebook, outgoing messages are recorded in the unified messaging
 * system following the platform delivery operation.
 *
 * Unsupported platforms return a simulated successful response without
 * delivering an actual message.
 *
 * Processing errors are logged and returned as unsuccessful operation results.
 *
 * @param platform - The target social media platform.
 * @param channelId - The internal or platform-specific connected account ID.
 * @param recipientId - The platform-specific identifier of the message recipient.
 * @param message - The text content of the outgoing message.
 * @param contactName - Optional display name used when recording Facebook messages.
 * @param commentId - Optional Facebook comment ID for private comment replies.
 * @param pageId - Optional Facebook Page ID used to determine the reply flow.
 * @param replyToMessageId - Optional platform message ID being replied to on Instagram.
 * @param conversationId - Optional internal conversation ID used for Instagram
 * recipient resolution and message delivery.
 * @returns A result containing the operation status, message identifier,
 * or error information.
 */
export async function sendReplyAction(
    platform: string,
    channelId: string,
    recipientId: string,
    message: string,
    contactName?: string,
    commentId?: string,
  pageId?: string,
  replyToMessageId?: string,
  conversationId?: string
): Promise<SendMessageResult> {
    try {
        if (platform === 'WhatsApp') {
            if (!channelId) {
                throw new Error("WhatsApp channel ID is missing.");
            }

            const accountData = await getInboxAccount(channelId, 'WhatsApp');

            if (!accountData) {
                throw new Error(`WhatsApp account with ID ${channelId} not found.`);
            }
            const localConversation = conversationId
                ? await getOwnedInboxConversation(conversationId, accountData)
                : null;
            if (conversationId && !localConversation) {
                throw new Error('Conversation not found or access denied.');
            }
            if (!accountData.encryptedToken || !accountData.platformId) {
                throw new Error(`WhatsApp account with ID ${channelId} is missing credentials.`);
            }
            const accessToken = await decrypt(accountData.encryptedToken);
            const phoneNumberId = accountData.platformId;
            const metadata =
              accountData.metadata &&
              typeof accountData.metadata === "object" &&
              !Array.isArray(accountData.metadata)
                ? (accountData.metadata as Record<string, unknown>)
                : {};
            const messagingAccountId =
              typeof metadata.wabaId === "string"
                ? metadata.wabaId
                : undefined;
            const whatsappRecipient = resolveWhatsAppRecipient(
                localConversation?.moreDetails,
                localConversation?.contactId ?? recipientId,
            );

            const result = await sendWhatsAppMessage(
              accessToken,
              phoneNumberId,
              whatsappRecipient,
              message,
              messagingAccountId
            );

            const messageId = result.messages?.[0]?.id;
            if (!messageId) {
                throw new Error('No message ID returned from WhatsApp API.');
            }

            await recordOutgoingMessageAction({
                conversationId,
                channelId,
                contactId: localConversation?.contactId ?? recipientId,
                contactName: contactName || localConversation?.contactName || getWhatsAppFallbackName(whatsappRecipient.to),
                platform: 'WhatsApp',
                text: message,
                platformMessageId: messageId,
            });

            return { success: true, messageId };
        } else if (platform === 'Instagram') {
            const accountData = await getInboxAccount(channelId, 'Instagram');
            if (!accountData?.encryptedToken || !accountData.platformId) throw new Error(`Instagram account with ID ${channelId} is missing credentials.`);
            if (conversationId && !(await getOwnedInboxConversation(conversationId, accountData))) {
                throw new Error('Conversation not found or access denied.');
            }
            const accessToken = await decrypt(accountData.encryptedToken);
            const { sendInstagramMessageFromInbox } = await import('@/services/instagram/send-message');
            let instagramRecipientId = recipientId;
            if (conversationId) {
                const localConversation = await getOwnedInboxConversation(conversationId, accountData);
                if (!localConversation) {
                    throw new Error('Conversation not found or access denied.');
                }
                const platformInfo = localConversation?.moreDetails as { platformInfo?: { recipientId?: string; conversationId?: string } } | null;
                if (!platformInfo?.platformInfo?.recipientId || platformInfo.platformInfo.recipientId === platformInfo.platformInfo.conversationId) {
                    const { getInstagramConversationMessages } = await import('@/services/platform/instagram/conversation.messages.list');
                    const instagramConversationId = platformInfo?.platformInfo?.conversationId || recipientId;
                    const details = await getInstagramConversationMessages({ conversationId: instagramConversationId, accessToken });
                    const participant = details.messages?.data
                        ?.flatMap((item) => [item.from, ...(item.to?.data || [])])
                        .find((item) => item?.id && item.id !== accountData.platformId);
                    if (participant?.id) instagramRecipientId = participant.id;
                } else {
                    instagramRecipientId = platformInfo.platformInfo.recipientId;
                }
            }
            const result = await sendInstagramMessageFromInbox({ channelId, recipientId: instagramRecipientId, message, conversationId, replyToMessageId });
            return { success: true, messageId: result.message_id };
        } else if (platform === 'Facebook') {
            if (!channelId) {
                throw new Error("Facebook channel ID is missing.");
            }

            const accountData = await getInboxAccount(channelId, 'Facebook');
            if (!accountData) {
                throw new Error(`Facebook account with ID ${channelId} not found.`);
            }
            if (conversationId && !(await getOwnedInboxConversation(conversationId, accountData))) {
                throw new Error('Conversation not found or access denied.');
            }
            if (!accountData.encryptedToken || !accountData.platformId) {
                throw new Error(`Facebook account with ID ${channelId} is missing credentials.`);
            }

            const pageToken = await decrypt(accountData.encryptedToken);
            const resolvedPageId = pageId || accountData.platformId;
            if (!resolvedPageId) {
                throw new Error(`Facebook account with ID ${channelId} is missing a page ID.`);
            }

            let facebookMessageId: string;
            if (commentId && pageId) {
                const result = await sendFacebookMessage({ recipientId, accessToken: pageToken, text: message });
                facebookMessageId = result.message_id;
            } else if (commentId) {
                const { sendFacebookPrivateReply } = await import('@/services/facebook/api');
                const result = await sendFacebookPrivateReply(commentId, pageToken, message);
                facebookMessageId = result.messageId;
            } else {
                const result = await sendFacebookMessage({ recipientId, accessToken: pageToken, text: message });
                facebookMessageId = result.message_id;
            }
            await recordOutgoingMessageAction({
                conversationId,
                channelId,
                contactId: recipientId,
                contactName: contactName || `Facebook User ${recipientId.slice(-6)}`,
                platform: 'Facebook',
                text: message,
            });

            return { success: true, messageId: facebookMessageId };
        } else {
            console.warn(`Sending messages via ${platform} is not yet implemented.`);
            return { success: true, messageId: `simulated_${Date.now()}` };
        }
    } catch (error: any) {
        await logError({
            process: 'sendReplyAction',
            location: 'Inbox Sender Action',
            errorMessage: error.message,
            context: { platform, channelId, recipientId, commentId },
        });
        return { success: false, error: error.message };
    }
}
