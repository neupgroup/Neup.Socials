/**
 * @fileoverview Core Instagram Graph API utilities for authenticated requests,
 * conversation retrieval, OAuth token exchange, and user profile retrieval.
 * 
 *@module services/instagram/api
 */

'use server';

import data from '@base/data.json';

/** Base URL and API version used for Instagram Graph API requests. */
const GRAPH_API_BASE_URL = 'https://graph.instagram.com/v23.0';

/**
 * Represents an error response returned by the Instagram Graph API.
 *
 * @property error - Optional API error details.
 * @property error.message - Human-readable error message.
 * @property error.type - API error classification.
 * @property error.code - Numeric API error code.
 * @property error.fbtrace_id - Trace identifier used for API diagnostics.
 */
export type InstagramApiError = { error?: { message?: string; type?: string; code?: number; fbtrace_id?: string } };

/**
 * Executes an authenticated request to the Instagram Graph API.
 *
 * Supports custom request configuration, merges request headers,
 * disables caching, and handles unsuccessful HTTP responses.
 *
 * @template T - The expected API response type.
 * @param path - The endpoint path relative to the Graph API base URL.
 * @param accessToken - The Instagram access token used for authentication.
 * @param init - Optional Fetch API request configuration.
 * @returns A promise resolving to the parsed API response.
 * @throws {Error} If the request fails or the API returns an unsuccessful response.
 *
 * @remarks
 * Invalid JSON responses are converted to null. Successful responses
 * are cast to the expected type without runtime schema validation.
 */
export async function instagramApiRequest<T>(path: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${GRAPH_API_BASE_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null) as T | InstagramApiError | null;
  if (!response.ok) throw new Error((payload as InstagramApiError | null)?.error?.message || `Instagram API request failed (${response.status}).`);
  return payload as T;
}

/**
 * Represents the API response containing Instagram conversations.
 *
 * @property data - Optional array of conversation identifiers.
 * @property paging - Optional pagination information.
 * @property paging.next - URL for retrieving the next page of conversations.
 */
export type InstagramConversationListResponse = { data?: Array<{ id: string }>; paging?: { next?: string } };

/**
 * Represents an Instagram conversation and its associated messages.
 *
 * @property id - The unique identifier of the conversation.
 * @property messages - Optional collection of conversation messages.
 * @property messages.data - Array of message records returned by the API.
 * @property messages.paging - Optional message pagination information.
 * @property messages.paging.next - URL for retrieving the next page.
 * @property messages.paging.previous - URL for retrieving the previous page.
 */
export type InstagramConversationMessagesResponse = {
  id: string;
  messages?: { data?: Array<Record<string, any>>; paging?: { next?: string; previous?: string } };
};

/**
 * Retrieves conversations associated with an Instagram account.
 *
 * @param igUserId - The unique identifier of the Instagram user.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the conversation list and pagination metadata.
 * @throws {Error} If the API request fails.
 */
export async function getInstagramConversations(igUserId: string, accessToken: string) {
  return instagramApiRequest<InstagramConversationListResponse>(`/${encodeURIComponent(igUserId)}/conversations?platform=instagram`, accessToken);
}

/**
 * Retrieves messages belonging to a specified Instagram conversation.
 *
 * Requests message identifiers, sender and recipient information,
 * message content, timestamps, attachments, and reply references.
 *
 * @param conversationId - The unique identifier of the Instagram conversation.
 * @param accessToken - The Instagram access token used for authentication.
 * @param after - Optional pagination cursor included in the request.
 * @returns A promise resolving to the conversation and its messages.
 * @throws {Error} If the API request fails.
 */
export async function getInstagramConversationMessages(conversationId: string, accessToken: string, after?: string) {
  const params = new URLSearchParams({ fields: 'messages{id,from,to,message,created_time,attachments,reply_to}' });
  if (after) params.set('after', after);
  return instagramApiRequest<InstagramConversationMessagesResponse>(`/${encodeURIComponent(conversationId)}?${params}`, accessToken);
}

/**
 * Represents the response returned after exchanging an OAuth authorization code.
 *
 * @property access_token - The issued Instagram access token.
 * @property user_id - The numeric identifier of the authenticated Instagram user.
 * @property permissions - Optional permissions associated with the access token.
 */
type AccessTokenResponse = { access_token: string; user_id: number; permissions?: string };

/**
 * Represents the response returned after exchanging a short-lived access token.
 *
 * @property access_token - The issued long-lived Instagram access token.
 * @property token_type - The type of access token issued.
 * @property expires_in - The token validity duration in seconds.
 */
type LongLivedTokenResponse = { access_token: string; token_type: string; expires_in: number };

/**
 * Represents basic profile information for an authenticated Instagram user.
 *
 * @property user_id - The unique identifier of the Instagram user.
 * @property username - The Instagram username associated with the account.
 */
type UserProfile = { user_id: string; username: string };

/**
 * Exchanges an Instagram OAuth authorization code for an access token.
 *
 * Uses application credentials from environment variables and submits
 * a URL-encoded request to the Instagram OAuth token endpoint.
 *
 * @param code - The authorization code received from Instagram.
 * @param redirectUri - Optional OAuth redirect URI. Defaults to the
 * Instagram redirect URI defined in the application configuration.
 * @returns A promise resolving to the issued access token and user information.
 * @throws {Error} If the OAuth token exchange fails.
 */
export async function exchangeCodeForToken(code: string, redirectUri?: string): Promise<AccessTokenResponse> {
  const params = new URLSearchParams({
    client_id: process.env.SOCIALS_INSTAGRAM_APP_ID!,
    client_secret: process.env.SOCIALS_INSTAGRAM_APP_SECRET!,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri ?? data.instagram.redirect_uri,
    code,
  });
  const response = await fetch('https://api.instagram.com/oauth/access_token', { method: 'POST', body: params, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error_message || 'Instagram OAuth token exchange failed.');
  return payload as AccessTokenResponse;
}

/**
 * Exchanges a short-lived Instagram access token for a long-lived token.
 *
 * Includes the application secret and token exchange grant type
 * in the Graph API request parameters.
 *
 * @param shortLivedToken - The short-lived Instagram access token.
 * @returns A promise resolving to the long-lived token, token type,
 * and expiration duration.
 * @throws {Error} If the token exchange request fails.
 */

export async function exchangeForLongLivedToken(
  shortLivedToken: string,
): Promise<LongLivedTokenResponse> {
  const params = new URLSearchParams({
    grant_type: 'ig_exchange_token',
    client_secret: process.env.SOCIALS_INSTAGRAM_APP_SECRET!,
    access_token: shortLivedToken,
  });

  const response = await fetch(
    `https://graph.instagram.com/access_token?${params.toString()}`,
    {
      method: 'GET',
      cache: 'no-store',
    },
  );

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(
      payload?.error?.message ||
        'Instagram long-lived token exchange failed.',
    );
  }

  return payload as LongLivedTokenResponse;
}

/**
 * Retrieves basic profile information for the authenticated Instagram user.
 *
 * @param longLivedToken - The long-lived Instagram access token.
 * @returns A promise resolving to the Instagram user identifier and username.
 * @throws {Error} If the profile retrieval request fails.
 */
export async function getUserProfile(longLivedToken: string): Promise<UserProfile> {
  return instagramApiRequest<UserProfile>('/me?fields=user_id,username', longLivedToken);
}
