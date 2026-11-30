/**
 * @fileoverview Provides functionality for sending private Instagram
 * messages in response to comments on professional account content.
 *
 * Handles message validation, authenticated API requests, response
 * parsing, and recipient and message identifier extraction.
 * 
 * @module services/instagram/private-reply
 */

/** Base URL and API version used for Instagram private reply requests. */
const INSTAGRAM_GRAPH_API_BASE_URL = 'https://graph.instagram.com/v25.0';

/**
 * Represents the error response structure returned by the Instagram Graph API.
 *
 * @property error - Optional details describing the API error.
 * @property error.message - Human-readable error message.
 * @property error.type - API error classification.
 * @property error.code - Numeric API error code.
 * @property error.error_subcode - Additional numeric error classification.
 * @property error.fbtrace_id - Trace identifier used for API diagnostics.
 */
type InstagramApiErrorResponse = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

/**
 * Represents the API response returned after sending an Instagram private reply.
 *
 * @property recipient_id - Optional identifier of the message recipient.
 * @property message_id - Optional identifier of the newly sent message.
 */
export type InstagramPrivateReplyResponse = {
  recipient_id?: string;
  message_id?: string;
};

/**
 * Parses and validates an HTTP response from the Instagram Graph API.
 *
 * Reads the response body as text and parses non-empty responses as JSON.
 * Empty response bodies are represented by an empty object.
 *
 * For unsuccessful HTTP responses, throws an error containing the
 * API-provided error message or a fallback HTTP status message.
 *
 * @template T - The expected type of the successful API response.
 * @param res - The HTTP response returned by the Fetch API.
 * @returns A promise resolving to the parsed API response as type T.
 * @throws {Error} If the HTTP response indicates an unsuccessful request.
 * @throws {SyntaxError} If the response body contains invalid JSON.
 *
 * @remarks
 * The parsed response is cast to the expected type without runtime
 * schema validation.
 */
async function handleInstagramApiResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  const json = raw ? (JSON.parse(raw) as T | InstagramApiErrorResponse) : ({} as T);

  if (!res.ok) {
    const error = json as InstagramApiErrorResponse;
    throw new Error(error.error?.message || `Instagram API request failed with status ${res.status}.`);
  }

  return json as T;
}

/**
 * Sends a private Instagram DM reply to a user who commented on the app user's
 * professional post, reel, story, or live item.
 *
 * Meta limitation notes:
 * - Only one private reply can be sent per commenter
 * - The reply must be sent within 7 days of the comment
 * - For Instagram Live, replies can only be sent during the live broadcast
 *
 * Validates the account identifier, comment identifier, and message text
 * before submitting an authenticated request to the Instagram messages
 * endpoint.
 *
 * Trims the message text and validates that the response contains both
 * recipient and message identifiers before returning the result.
 *
 * @param instagramAccountId - The platform-specific identifier of the
 * Instagram professional account sending the private reply.
 * @param accessToken - The Instagram access token used for authentication.
 * @param commentId - The unique identifier of the Instagram comment
 * associated with the private reply.
 * @param text - The text content of the private message.
 * @returns A promise resolving to an object containing the recipient
 * identifier and the newly sent message identifier.
 * @throws {Error} If the account identifier, comment identifier, or
 * message text is missing, the API request fails, or the response
 * does not contain the required identifiers.
 * @throws {SyntaxError} If the API response contains invalid JSON.
 *
 * @remarks
 * The platform limitations listed above are not independently validated
 * by this function. Eligibility and timing restrictions are enforced
 * by the Instagram API.
 *
 * This function does not create or update local conversation or
 * message records.
 *
 * @see https://developers.facebook.com/docs/instagram-platform/private-replies
 */
export async function sendInstagramPrivateReply(
  instagramAccountId: string,
  accessToken: string,
  commentId: string,
  text: string
): Promise<{ recipientId: string; messageId: string }> {
  const trimmedText = text.trim();

  if (!instagramAccountId || !commentId || !trimmedText) {
    throw new Error('Instagram account ID, comment ID, and message text are required.');
  }

  const res = await fetch(`${INSTAGRAM_GRAPH_API_BASE_URL}/${instagramAccountId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient: {
        comment_id: commentId,
      },
      message: {
        text: trimmedText,
      },
    }),
    cache: 'no-store',
  });

  const payload = await handleInstagramApiResponse<InstagramPrivateReplyResponse>(res);
  const recipientId = String(payload.recipient_id ?? '').trim();
  const messageId = String(payload.message_id ?? '').trim();

  if (!recipientId || !messageId) {
    throw new Error('Instagram private reply succeeded but did not return recipient or message IDs.');
  }

  return {
    recipientId,
    messageId,
  };
}
