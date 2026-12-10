/**
 * @fileoverview Provides server-side functionality for sending Instagram
 * messages from the application's unified inbox.
 *
 * Handles connected account resolution, access token decryption,
 * recipient identification, optional message reply references,
 * and local outgoing message persistence.
 * 
 * @module services/instagram/send-message
 */

'use server';


import { recordOutgoingMessageAction } from '@/services/messages/actions';
import { decrypt } from '@neup/core/helpers/crypto';
import { getInboxAccount, getOwnedInboxConversation } from '@/services/inbox/account-data';
import { sendInstagramReply } from './send-reply';

/**
 * Sends an Instagram message from the application's inbox and records
 * the outgoing message in the local messaging system.
 *
 * Resolves the connected account using the supplied channel identifier
 * and decrypts its Instagram access token.
 *
 * If a conversation is provided and its platform metadata contains
 * a recipient identifier, that identifier takes precedence over the
 * supplied recipient identifier.
 *
 * Delegates message delivery to the Instagram messaging service
 * and records the outgoing message after the API request completes.
 *
 * @param options - Configuration options for sending the Instagram message.
 * @param options.channelId - The connected account or channel identifier
 * used to resolve the Instagram account.
 * @param options.recipientId - The platform-specific identifier of the
 * intended message recipient.
 * @param options.message - The text content of the outgoing message.
 * @param options.conversationId - Optional identifier of the existing
 * local conversation associated with the message.
 * @param options.replyToMessageId - Optional platform-specific identifier
 * of the Instagram message being replied to.
 * @returns A promise resolving to the Instagram API response containing
 * the recipient identifier and sent message identifier.
 * @throws {Error} If connected account credentials are missing,
 * access token decryption fails, message delivery fails, or local
 * message persistence fails.
 *
 * @remarks
 * When an existing conversation does not provide a contact name,
 * a fallback name is generated using the last six characters
 * of the resolved recipient identifier.
 *
 * The outgoing message is recorded locally only after the Instagram
 * API request completes successfully.
 *
 * If local message persistence fails after successful API delivery,
 * the function may reject even though the message has already
 * been sent to Instagram.
 *
 * @see getInboxAccount
 * @see getConversation
 * @see sendInstagramReply
 * @see recordOutgoingMessageAction
 */
export async function sendInstagramMessageFromInbox({ channelId, recipientId, message, conversationId, replyToMessageId }: {
  channelId: string; recipientId: string; message: string; conversationId?: string; replyToMessageId?: string;
}) {
  const account = await getInboxAccount(channelId, 'Instagram');
  if (!account?.encryptedToken || !account.platformId) throw new Error('Instagram account credentials are missing.');
  const accessToken = await decrypt(account.encryptedToken);
  let actualRecipientId = recipientId;
  const conversation = conversationId
    ? await getOwnedInboxConversation(conversationId, account)
    : null;
  if (conversationId && !conversation) {
    throw new Error('Conversation not found or access denied.');
  }
  const details = conversation?.moreDetails as { platformInfo?: { recipientId?: string } } | null;
  if (details?.platformInfo?.recipientId) actualRecipientId = details.platformInfo.recipientId;

  const result = await sendInstagramReply({ igUserId: account.platformId, recipientId: actualRecipientId, accessToken, text: message, replyToMessageId });
  await recordOutgoingMessageAction({
    conversationId,
    channelId,
    contactId: actualRecipientId,
    contactName: conversation?.contactName ?? `Instagram User ${actualRecipientId.slice(-6)}`,
    platform: 'Instagram',
    text: message,
    platformMessageId: result.message_id,
  });
  return result;
}
