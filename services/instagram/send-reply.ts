/**
 * @fileoverview Provides server-side functionality for sending Instagram
 * direct messages and replies to existing messages.
 *
 * Handles message text validation, recipient configuration, optional
 * reply references, and authenticated Instagram Graph API requests.
 * 
 * @module services/instagram/send-reply
 */

'use server';

import { instagramApiRequest } from './api';

/**
 * Represents the API response returned after sending an Instagram message.
 *
 * @property recipient_id - The platform-specific identifier of the
 * message recipient.
 * @property message_id - The unique identifier of the newly sent message.
 */
export type InstagramSendMessageResponse = { recipient_id: string; message_id: string };

/**
 * Sends a direct text message or a reply to an existing Instagram message.
 *
 * Validates that the supplied message contains non-empty text after
 * removing leading and trailing whitespace.
 *
 * Constructs an authenticated POST request to the Instagram account's
 * messages endpoint and conditionally includes a reply reference
 * when a target message identifier is provided.
 *
 * @param options - Configuration options for sending the Instagram message.
 * @param options.igUserId - The platform-specific identifier of the
 * Instagram account sending the message.
 * @param options.recipientId - The platform-specific identifier of the
 * intended message recipient.
 * @param options.accessToken - The Instagram access token used
 * for authentication.
 * @param options.text - The text content of the outgoing message.
 * Leading and trailing whitespace is removed before submission.
 * @param options.replyToMessageId - Optional platform-specific identifier
 * of the existing message being replied to.
 * @returns A promise resolving to the Instagram API response containing
 * the recipient identifier and newly sent message identifier.
 * @throws {Error} If the message text is empty after trimming
 * or the Instagram API request fails.
 *
 * @remarks
 * When no reply message identifier is provided, the request is
 * submitted as a standard direct message.
 *
 * The function delegates authentication, response parsing, and
 * HTTP error handling to instagramApiRequest.
 *
 * This function does not create or update local conversation
 * or message records.
 *
 * @see instagramApiRequest
 */
export async function sendInstagramReply({ igUserId, recipientId, accessToken, text, replyToMessageId }: {
  igUserId: string; recipientId: string; accessToken: string; text: string; replyToMessageId?: string;
}) {
  if (!text.trim()) throw new Error('Instagram message text is required.');
  return instagramApiRequest<InstagramSendMessageResponse>(`/${encodeURIComponent(igUserId)}/messages`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: recipientId }, message: { text: text.trim() }, ...(replyToMessageId ? { reply_to: { message_id: replyToMessageId } } : {}) }),
  });
}
