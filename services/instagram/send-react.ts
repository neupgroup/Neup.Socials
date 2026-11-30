/**
 * @fileoverview Provides server-side functionality for sending
 * reaction text to Instagram messaging recipients.
 *
 * Uses the Instagram Graph API messaging endpoint and the shared
 * authenticated API request utility.
 * 
 * @module services/instagram/send-react
 */

'use server';

import { instagramApiRequest } from './api';

/**
 * Sends reaction text to a specified Instagram messaging recipient.
 *
 * Constructs an authenticated POST request to the Instagram account's
 * messages endpoint using the supplied recipient identifier
 * and reaction text.
 *
 * @param options - Configuration options for sending the reaction.
 * @param options.igUserId - The platform-specific identifier of the
 * Instagram account sending the reaction.
 * @param options.recipientId - The platform-specific identifier of
 * the intended recipient.
 * @param options.accessToken - The Instagram access token used
 * for authentication.
 * @param options.reaction - The reaction text or emoji to send.
 * @returns A promise resolving to the Instagram API response
 * as a generic key-value object.
 * @throws {Error} If the API request fails.
 *
 * @remarks
 * The current implementation sends the reaction value as a standard
 * text message rather than applying a native Instagram reaction
 * to an existing message.
 *
 * This function does not accept a target message identifier,
 * validate reaction content, or create local message records.
 *
 * @see instagramApiRequest
 */
export async function sendInstagramReaction({ igUserId, recipientId, accessToken, reaction }: {
  igUserId: string; recipientId: string; accessToken: string; reaction: string;
}) {
  return instagramApiRequest<Record<string, unknown>>(`/${encodeURIComponent(igUserId)}/messages`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: recipientId }, message: { text: reaction } }),
  });
}
