/**
 * @fileoverview Shared utilities for interacting with the WhatsApp Graph API.
 *
 * @module services/whatsapp/graph-api
 */

/**
 * Constructs a versioned Meta Graph API URL.
 *
 * @param version The Graph API version (e.g. v20.0 or v25.0).
 * @returns The versioned Graph API base URL.
 */
export function getWhatsAppGraphApiBaseUrl(version: string): string {
  return `https://graph.facebook.com/${version}`;
}

/**
 * Safely parses a JSON response from the WhatsApp Graph API.
 *
 * @param response The HTTP response returned by the Graph API.
 * @returns The parsed response body, or null if parsing fails.
 */
export async function parseWhatsAppGraphApiResponse<T>(
  response: Response
): Promise<T | null> {
  return (await response.json().catch(() => null)) as T | null;
}

/**
 * Extracts an error message from a WhatsApp Graph API response body.
 *
 * @param payload The parsed API response body.
 * @param fallback The fallback error message.
 * @returns The API error message or the fallback.
 */
export function getWhatsAppGraphApiErrorMessage(
  payload: unknown,
  fallback: string
): string {
  const error = (payload as { error?: { message?: string } } | null)?.error;

  return error?.message || fallback;
}
